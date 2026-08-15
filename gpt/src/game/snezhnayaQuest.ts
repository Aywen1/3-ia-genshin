import {
  Color3,
  Mesh,
  MeshBuilder,
  Quaternion,
  StandardMaterial,
  TransformNode,
  Vector3
} from "@babylonjs/core";
import type { AbstractMesh, Scene } from "@babylonjs/core";
import type {
  QuestGuidanceTarget,
  QuestSnapshot,
  QuestWeatherMode,
  RuntimeAssets
} from "../core/contracts";
import type { MovementIntent } from "./input";
import {
  normalizeModelHierarchy,
  stabilizeAnimationRootMotion
} from "./modelNormalization";
import {
  createInitialQuestState,
  loadQuestCheckpoint,
  questSnapshot,
  reduceQuest,
  saveQuestCheckpoint
} from "./quest";
import type { QuestEvent, QuestState } from "./quest";
import {
  placementFoundationRange,
  SNEZHNAYA_LAKE_CENTER,
  SNEZHNAYA_OBSERVATORY,
  SNEZHNAYA_QUEST_GIVER,
  snezhnayaSurfaceHeight
} from "./snezhnayaLayout";

export interface SnezhnayaQuestBuild {
  renderMeshes: AbstractMesh[];
  shadowCasters: AbstractMesh[];
  setEnabled: (enabled: boolean) => void;
  update: (
    deltaSeconds: number,
    playerPosition: Vector3,
    intent: MovementIntent,
    playerKo: boolean,
    damagePlayer: (damage: number) => void
  ) => void;
  interactionLabel: (playerPosition: Vector3) => string | undefined;
  interact: (playerPosition: Vector3) => boolean;
  setTrainPassenger: (aboard: boolean) => void;
  dispose: () => void;
  readonly snapshot: QuestSnapshot;
  readonly weather: QuestWeatherMode;
}

interface QuestNode {
  root: TransformNode;
  position: Vector3;
  index: number;
  kind: "pylon" | "memory" | "mirror";
  requiredWeather: QuestWeatherMode;
}

const PYLONS = [
  { x: -18, z: 10, weather: "clear" },
  { x: 19, z: 15, weather: "whiteout" },
  { x: 0, z: 35, weather: "aurora" }
] as const;

const MEMORIES = [
  { x: -43, z: -13, weather: "aurora" },
  { x: -58, z: -6, weather: "whiteout" },
  { x: -49, z: -27, weather: "clear" }
] as const;

const MIRRORS = [
  { x: 55, z: -35, weather: "whiteout" },
  { x: 70, z: -48, weather: "clear" },
  { x: 82, z: -43, weather: "aurora" }
] as const;

export function buildSnezhnayaQuest(
  scene: Scene,
  assets: RuntimeAssets,
  onComplete: () => void
): SnezhnayaQuestBuild {
  const root = new TransformNode("silent-aurora-quest", scene);
  const materials = createQuestMaterials(scene);
  const ilyana = createIlyana(scene, root, assets, materials);
  const nodes = [
    ...PYLONS.map((entry, index) =>
      createQuestNode(scene, root, assets, materials, "pylon", index, entry)
    ),
    ...MEMORIES.map((entry, index) =>
      createQuestNode(scene, root, assets, materials, "memory", index, entry)
    ),
    ...MIRRORS.map((entry, index) =>
      createQuestNode(scene, root, assets, materials, "mirror", index, entry)
    )
  ];
  const observatory = createQuestObservatory(scene, root, assets, materials);
  const ice = createQuestIce(scene, root, materials);
  const boss = createBoss(scene, root, assets, materials);
  const marker = createQuestMarker(scene, root, materials);
  let state = createInitialQuestState(loadQuestCheckpoint());
  let enabled = false;
  let elapsed = 0;
  let bossAttack = 2.8;
  let finaleElapsed = 0;
  // A completed persisted checkpoint has already emitted its ending in a
  // previous session. Only a live finale -> complete transition is an event.
  let completionSent = state.phase === "complete";
  const lastPlayerPosition = SNEZHNAYA_QUEST_GIVER.clone();
  let aboardTrain = false;

  const syncVisuals = (): void => {
    const snapshot = questSnapshot(state);
    ilyana.setEnabled(state.phase !== "complete");
    nodes.forEach((node) => {
      const active =
        (node.kind === "pylon" &&
          state.phase === "city_pylons" &&
          !state.pylons.includes(node.index)) ||
        (node.kind === "memory" &&
          state.phase === "lake_memories" &&
          !state.memories.includes(node.index)) ||
        (node.kind === "mirror" &&
          state.phase === "observatory" &&
          !state.mirrors.includes(node.index));
      node.root.setEnabled(active);
    });
    boss.setEnabled(state.phase === "boss" || state.phase === "finale");
    const guidance = questGuidanceTarget(state, lastPlayerPosition, aboardTrain);
    marker.setEnabled(Boolean(guidance));
    if (guidance) {
      marker.position.set(
        guidance.position.x,
        guidance.position.y,
        guidance.position.z
      );
    }
    ice.forEach((tile) => {
      tile.setEnabled(
        state.phase === "lake_memories" ||
        state.phase === "boss" ||
        state.phase === "finale"
      );
    });
    boss.metadata = {
      ...(boss.metadata as object | null),
      health: snapshot.boss?.health ?? 0,
      phase: snapshot.boss?.phase ?? 0
    };
  };

  const dispatch = (event: QuestEvent): void => {
    const previous = state;
    state = reduceQuest(state, event);
    if (state.checkpoint !== previous.checkpoint) {
      try {
        saveQuestCheckpoint(state);
      } catch {
        // Storage can be disabled by the browser; the in-memory quest remains playable.
      }
    }
    syncVisuals();
  };

  syncVisuals();
  root.setEnabled(false);

  return {
    renderMeshes: root.getChildMeshes(false),
    shadowCasters: [
      ...ilyana.getChildMeshes(false),
      ...observatory.getChildMeshes(false),
      ...boss.getChildMeshes(false)
    ],
    setEnabled(next) {
      enabled = next;
      root.setEnabled(next);
      if (next) syncVisuals();
    },
    update(deltaSeconds, playerPosition, intent, playerKo, damagePlayer) {
      if (!enabled) return;
      lastPlayerPosition.copyFrom(playerPosition);
      elapsed += deltaSeconds;
      if (intent.questAbilityPressed && questSnapshot(state).prismUnlocked) {
        dispatch({ type: "cycle_weather" });
      }
      if (
        state.phase === "train_escape" &&
        Vector3.DistanceSquared(playerPosition, SNEZHNAYA_OBSERVATORY) < 14 * 14
      ) {
        dispatch({ type: "reach_observatory" });
      }
      if (state.phase === "boss") {
        const snapshot = questSnapshot(state);
        const phase = snapshot.boss?.phase ?? 1;
        const distance = Vector3.Distance(playerPosition, boss.position);
        if (distance < 46) {
          const damage =
            (intent.attackPressed ? 260 : 0) +
            (intent.skillPressed ? 680 : 0) +
            (intent.burstPressed ? 1_400 : 0);
          if (damage > 0) dispatch({ type: "damage_boss", damage });
          bossAttack -= deltaSeconds;
          if (bossAttack <= 0 && !playerKo) {
            damagePlayer(phase === 1 ? 170 : phase === 2 ? 220 : 285);
            bossAttack = phase === 1 ? 3.2 : phase === 2 ? 2.6 : 2.05;
          }
        }
      }
      if (state.phase === "finale") {
        finaleElapsed += deltaSeconds;
        if (finaleElapsed >= 8) dispatch({ type: "finish_finale" });
      }
      if (state.phase === "complete" && !completionSent) {
        completionSent = true;
        onComplete();
      }
      syncMarker(marker, state, lastPlayerPosition, aboardTrain);
      animateQuest(
        ilyana,
        nodes,
        ice,
        boss,
        marker,
        elapsed,
        state.weather,
        questSnapshot(state).boss?.phase ?? 0
      );
    },
    interactionLabel(playerPosition) {
      if (state.phase === "not_started" && near(playerPosition, SNEZHNAYA_QUEST_GIVER, 5)) {
        return "F · Parler à Ilyana";
      }
      if (state.phase === "briefing" && near(playerPosition, SNEZHNAYA_QUEST_GIVER, 7)) {
        const dialogue = questSnapshot(state).dialogue;
        return dialogue?.line === dialogue?.total
          ? "F · Accepter la quête"
          : "F · Continuer";
      }
      const node = interactiveNode(state, nodes, playerPosition);
      if (!node) return undefined;
      if (node.requiredWeather !== state.weather) {
        return `C · Invoquer ${weatherLabel(node.requiredWeather)}`;
      }
      if (node.kind === "pylon") return "F · Réveiller le pylône";
      if (node.kind === "memory") return "F · Libérer le souvenir";
      return "F · Aligner le miroir";
    },
    interact(playerPosition) {
      if (state.phase === "not_started" && near(playerPosition, SNEZHNAYA_QUEST_GIVER, 5)) {
        dispatch({ type: "start_briefing" });
        return true;
      }
      if (state.phase === "briefing" && near(playerPosition, SNEZHNAYA_QUEST_GIVER, 7)) {
        dispatch({ type: "advance_dialogue" });
        return true;
      }
      const node = interactiveNode(state, nodes, playerPosition);
      if (!node || node.requiredWeather !== state.weather) return false;
      dispatch(
        node.kind === "pylon"
          ? { type: "activate_pylon", index: node.index }
          : node.kind === "memory"
            ? { type: "collect_memory", index: node.index }
            : { type: "align_mirror", index: node.index }
      );
      return true;
    },
    setTrainPassenger(next) {
      aboardTrain = next;
      syncMarker(marker, state, lastPlayerPosition, aboardTrain);
    },
    dispose() {
      materials.forEach((material) => material.dispose());
      root.dispose(false, false);
    },
    get snapshot() {
      return {
        ...questSnapshot(state),
        guidance: questGuidanceTarget(state, lastPlayerPosition, aboardTrain)
      };
    },
    get weather() {
      return state.weather;
    }
  };
}

function createQuestMaterials(scene: Scene): StandardMaterial[] & {
  gold: StandardMaterial;
  ice: StandardMaterial;
  dark: StandardMaterial;
  aurora: StandardMaterial;
  skin: StandardMaterial;
} {
  const create = (name: string, color: Color3, emissive = Color3.Black()) => {
    const material = new StandardMaterial(name, scene);
    material.diffuseColor = color;
    material.emissiveColor = emissive;
    material.specularColor = color.scale(0.35);
    return material;
  };
  const gold = create(
    "quest-gold",
    new Color3(0.66, 0.5, 0.22),
    new Color3(0.16, 0.1, 0.02)
  );
  const ice = create(
    "quest-ice",
    new Color3(0.38, 0.73, 0.91),
    new Color3(0.06, 0.22, 0.35)
  );
  ice.alpha = 0.84;
  const dark = create("quest-dark", new Color3(0.08, 0.16, 0.28));
  const aurora = create(
    "quest-aurora",
    new Color3(0.38, 0.92, 0.78),
    new Color3(0.18, 0.7, 0.56)
  );
  aurora.alpha = 0.78;
  const skin = create("quest-skin", new Color3(0.84, 0.65, 0.57));
  return Object.assign([gold, ice, dark, aurora, skin], {
    gold,
    ice,
    dark,
    aurora,
    skin
  });
}

function createIlyana(
  scene: Scene,
  parent: TransformNode,
  assets: RuntimeAssets,
  materials: ReturnType<typeof createQuestMaterials>
): TransformNode {
  const root = new TransformNode("quest-ilyana", scene);
  root.parent = parent;
  root.position.set(
    SNEZHNAYA_QUEST_GIVER.x,
    snezhnayaSurfaceHeight(SNEZHNAYA_QUEST_GIVER.x, SNEZHNAYA_QUEST_GIVER.z),
    SNEZHNAYA_QUEST_GIVER.z
  );
  if (instantiateQuestVisual(scene, root, assets, "quest-ilyana", 1.72)) {
    createHeldPrism(scene, root, assets, materials);
    return root;
  }
  const coat = MeshBuilder.CreateCylinder(
    "quest-ilyana-coat",
    { height: 1.25, diameterTop: 0.48, diameterBottom: 0.78, tessellation: 12 },
    scene
  );
  coat.parent = root;
  coat.position.y = 0.68;
  coat.material = materials.dark;
  const head = MeshBuilder.CreateSphere(
    "quest-ilyana-head",
    { diameter: 0.42, segments: 12 },
    scene
  );
  head.parent = root;
  head.position.y = 1.55;
  head.material = materials.skin;
  const hood = MeshBuilder.CreateTorus(
    "quest-ilyana-hood",
    { diameter: 0.52, thickness: 0.1, tessellation: 14 },
    scene
  );
  hood.parent = root;
  hood.position.y = 1.52;
  hood.rotation.x = Math.PI / 2;
  hood.material = materials.ice;
  createHeldPrism(scene, root, assets, materials);
  return root;
}

function createQuestNode(
  scene: Scene,
  parent: TransformNode,
  assets: RuntimeAssets,
  materials: ReturnType<typeof createQuestMaterials>,
  kind: QuestNode["kind"],
  index: number,
  entry: { x: number; z: number; weather: QuestWeatherMode }
): QuestNode {
  const root = new TransformNode(`quest-${kind}-${index}`, scene);
  root.parent = parent;
  const position = new Vector3(
    entry.x,
    snezhnayaSurfaceHeight(entry.x, entry.z),
    entry.z
  );
  root.position.copyFrom(position);
  if (kind === "pylon") {
    if (instantiateQuestVisual(scene, root, assets, "quest-weather-pylon", 3.15)) {
      return { root, position, index, kind, requiredWeather: entry.weather };
    }
    const base = MeshBuilder.CreateCylinder(
      `${root.name}-base`,
      { height: 2.8, diameterTop: 0.45, diameterBottom: 1.15, tessellation: 8 },
      scene
    );
    base.parent = root;
    base.position.y = 1.4;
    base.material = materials.dark;
    const crown = MeshBuilder.CreateTorus(
      `${root.name}-crown`,
      { diameter: 1.35, thickness: 0.11, tessellation: 18 },
      scene
    );
    crown.parent = root;
    crown.position.y = 2.65;
    crown.rotation.x = Math.PI / 2;
    crown.material = materials.gold;
  } else if (kind === "memory") {
    const crystal = MeshBuilder.CreatePolyhedron(
      `${root.name}-crystal`,
      { type: 1, size: 0.7 },
      scene
    );
    crystal.parent = root;
    crystal.position.y = 0.9;
    crystal.material = materials.aurora;
  } else {
    if (
      instantiateQuestVisual(
        scene,
        root,
        assets,
        "quest-aurora-mirror",
        3.4,
        materials
      )
    ) {
      return { root, position, index, kind, requiredWeather: entry.weather };
    }
    const frame = MeshBuilder.CreateTorus(
      `${root.name}-frame`,
      { diameter: 3.2, thickness: 0.16, tessellation: 24 },
      scene
    );
    frame.parent = root;
    frame.position.y = 2.1;
    frame.material = materials.gold;
    const glass = MeshBuilder.CreateDisc(
      `${root.name}-glass`,
      { radius: 1.48, tessellation: 28 },
      scene
    );
    glass.parent = root;
    glass.position.y = 2.1;
    glass.material = materials.ice;
  }
  return { root, position, index, kind, requiredWeather: entry.weather };
}

function createQuestIce(
  scene: Scene,
  parent: TransformNode,
  materials: ReturnType<typeof createQuestMaterials>
): Mesh[] {
  return Array.from({ length: 18 }, (_, index) => {
    const angle = (index / 18) * Math.PI * 2;
    const radius = 8 + (index % 3) * 5.2;
    const tile = MeshBuilder.CreateCylinder(
      `quest-ice-tile-${index}`,
      {
        height: 0.16,
        diameter: 4.8 + (index % 4) * 0.6,
        tessellation: 7
      },
      scene
    );
    tile.parent = parent;
    const x = SNEZHNAYA_LAKE_CENTER.x + Math.cos(angle) * radius;
    const z = SNEZHNAYA_LAKE_CENTER.z + Math.sin(angle) * radius * 0.72;
    tile.position.set(x, snezhnayaSurfaceHeight(x, z) + 0.24, z);
    tile.rotation.y = angle * 1.7;
    tile.material = materials.ice;
    return tile;
  });
}

function createBoss(
  scene: Scene,
  parent: TransformNode,
  assets: RuntimeAssets,
  materials: ReturnType<typeof createQuestMaterials>
): TransformNode {
  const root = new TransformNode("quest-glass-cantatrice", scene);
  root.parent = parent;
  root.position.set(
    SNEZHNAYA_LAKE_CENTER.x,
    snezhnayaSurfaceHeight(SNEZHNAYA_LAKE_CENTER.x, SNEZHNAYA_LAKE_CENTER.z) + 0.4,
    SNEZHNAYA_LAKE_CENTER.z
  );
  if (instantiateQuestVisual(scene, root, assets, "quest-cantatrice", 5.4)) {
    return root;
  }
  const body = MeshBuilder.CreateCylinder(
    "quest-boss-body",
    { height: 4.8, diameterTop: 0.75, diameterBottom: 3.1, tessellation: 16 },
    scene
  );
  body.parent = root;
  body.position.y = 2.5;
  body.material = materials.ice;
  const mask = MeshBuilder.CreateSphere(
    "quest-boss-mask",
    { diameterX: 1.35, diameterY: 1.7, diameterZ: 0.55, segments: 16 },
    scene
  );
  mask.parent = root;
  mask.position.set(0, 4.9, -0.38);
  mask.material = materials.gold;
  for (let index = 0; index < 6; index += 1) {
    const wing = MeshBuilder.CreatePolyhedron(
      `quest-boss-wing-${index}`,
      { type: 1, size: 1.55 },
      scene
    );
    wing.parent = root;
    const side = index % 2 === 0 ? -1 : 1;
    const tier = Math.floor(index / 2);
    wing.position.set(side * (2.2 + tier * 0.55), 3.8 - tier * 0.8, tier * 0.2);
    wing.scaling.set(1.5, 0.35, 0.72);
    wing.rotation.z = side * (0.55 + tier * 0.18);
    wing.material = materials.aurora;
  }
  return root;
}

function createHeldPrism(
  scene: Scene,
  parent: TransformNode,
  assets: RuntimeAssets,
  materials: ReturnType<typeof createQuestMaterials>
): void {
  const root = new TransformNode("quest-ilyana-prism", scene);
  root.parent = parent;
  root.position.set(0.38, 1.02, 0);
  if (
    instantiateQuestVisual(
      scene,
      root,
      assets,
      "quest-weather-prism",
      0.38,
      materials
    )
  ) {
    return;
  }
  const prism = MeshBuilder.CreatePolyhedron(
    "quest-ilyana-prism-fallback",
    { type: 1, size: 0.18 },
    scene
  );
  prism.parent = root;
  prism.material = materials.aurora;
}

function createQuestObservatory(
  scene: Scene,
  parent: TransformNode,
  assets: RuntimeAssets,
  materials: ReturnType<typeof createQuestMaterials>
): TransformNode {
  const root = new TransformNode("quest-generated-observatory", scene);
  root.parent = parent;
  const halfWidth = 8.5;
  const halfDepth = 9.2;
  const foundationInset = 1.8;
  const { top, bottom } = placementFoundationRange({
    asset: "quest-observatory",
    x: SNEZHNAYA_OBSERVATORY.x,
    z: SNEZHNAYA_OBSERVATORY.z,
    yaw: 0,
    scale: 1,
    footprint: {
      halfWidth,
      halfDepth,
      foundationDepth: foundationInset
    }
  });
  root.position.set(
    SNEZHNAYA_OBSERVATORY.x,
    top,
    SNEZHNAYA_OBSERVATORY.z
  );
  instantiateQuestVisual(scene, root, assets, "quest-observatory", 16);
  const foundationDepth = top - bottom + foundationInset;
  const foundation = MeshBuilder.CreateBox(
    "quest-observatory-adaptive-foundation",
    {
      width: halfWidth * 2.04,
      height: foundationDepth,
      depth: halfDepth * 2.04
    },
    scene
  );
  foundation.parent = root;
  foundation.position.y = -foundationDepth * 0.5 + 0.04;
  foundation.material = materials.dark;
  foundation.receiveShadows = true;
  foundation.metadata = {
    adaptiveFoundation: true,
    sampledTop: top,
    sampledBottom: bottom
  };
  return root;
}

function instantiateQuestVisual(
  scene: Scene,
  parent: TransformNode,
  assets: RuntimeAssets,
  assetId: string,
  targetHeight: number,
  fallbackMaterials?: ReturnType<typeof createQuestMaterials>
): boolean {
  const container = assets.containers.get(assetId);
  if (!container) return false;
  const visualRoot = new TransformNode(`${parent.name}-${assetId}-generated`, scene);
  visualRoot.parent = parent;
  const entries = container.instantiateModelsToScene(
    (name) => `${parent.name}-${name}`,
    false
  );
  entries.rootNodes.forEach((node) => {
    node.parent = visualRoot;
  });
  normalizeModelHierarchy(visualRoot, {
    axis: "y",
    targetSize: targetHeight
  });
  if (fallbackMaterials) {
    visualRoot.getChildMeshes(false).forEach((mesh, index) => {
      mesh.material = index % 3 === 0
        ? fallbackMaterials.gold
        : index % 3 === 1
          ? fallbackMaterials.aurora
          : fallbackMaterials.ice;
    });
  }
  entries.animationGroups.forEach((animation) => {
    stabilizeAnimationRootMotion(animation, {
      maxVerticalDelta: assetId === "quest-cantatrice" ? 8 : 2.5
    });
    animation.start(true, 1, animation.from, animation.to, false);
  });
  parent.metadata = {
    ...(parent.metadata as object | null),
    generatedAsset: assetId
  };
  return true;
}

function createQuestMarker(
  scene: Scene,
  parent: TransformNode,
  materials: ReturnType<typeof createQuestMaterials>
): TransformNode {
  const root = new TransformNode("quest-world-marker", scene);
  root.parent = parent;
  const diamond = MeshBuilder.CreatePolyhedron(
    "quest-world-marker-diamond",
    { type: 1, size: 0.38 },
    scene
  );
  diamond.parent = root;
  diamond.position.y = 3.6;
  diamond.material = materials.gold;
  const ring = MeshBuilder.CreateTorus(
    "quest-world-marker-ring",
    { diameter: 0.9, thickness: 0.06, tessellation: 16 },
    scene
  );
  ring.parent = root;
  ring.position.y = 3.6;
  ring.rotation.x = Math.PI / 2;
  ring.material = materials.aurora;
  return root;
}

function interactiveNode(
  state: QuestState,
  nodes: QuestNode[],
  playerPosition: Vector3
): QuestNode | undefined {
  const kind =
    state.phase === "city_pylons"
      ? "pylon"
      : state.phase === "lake_memories"
        ? "memory"
        : state.phase === "observatory"
          ? "mirror"
          : undefined;
  if (!kind) return undefined;
  const completed =
    kind === "pylon"
      ? state.pylons
      : kind === "memory"
        ? state.memories
        : state.mirrors;
  let closest: QuestNode | undefined;
  let closestDistanceSquared = Number.POSITIVE_INFINITY;
  nodes.forEach((node) => {
    if (node.kind !== kind || completed.includes(node.index)) return;
    const distanceSquared = Vector3.DistanceSquared(playerPosition, node.position);
    if (distanceSquared < closestDistanceSquared) {
      closest = node;
      closestDistanceSquared = distanceSquared;
    }
  });
  return closest && near(
    playerPosition,
    closest.position,
    kind === "mirror" ? 5.5 : 4.5
  )
    ? closest
    : undefined;
}

export function questGuidanceTarget(
  state: QuestState,
  playerPosition: Readonly<{ x: number; y: number; z: number }>,
  aboardTrain = false
): QuestGuidanceTarget | undefined {
  if (state.phase === "not_started" || state.phase === "briefing") return undefined;
  if (state.phase === "city_pylons") {
    const target = nearestIncomplete(PYLONS, state.pylons, playerPosition);
    return target
      ? guidanceTarget(
          new Vector3(target.entry.x, 0, target.entry.z),
          `Pylône météorologique ${target.index + 1}`,
          weatherAction(
            state.weather,
            target.entry.weather,
            "F · Réveiller le pylône"
          ),
          playerPosition,
          target.entry.weather
        )
      : undefined;
  }
  if (state.phase === "lake_memories") {
    const target = nearestIncomplete(MEMORIES, state.memories, playerPosition);
    return target
      ? guidanceTarget(
          new Vector3(target.entry.x, 0, target.entry.z),
          `Souvenir gelé ${target.index + 1}`,
          weatherAction(
            state.weather,
            target.entry.weather,
            "F · Libérer le souvenir"
          ),
          playerPosition,
          target.entry.weather
        )
      : undefined;
  }
  if (state.phase === "train_escape") {
    return guidanceTarget(
      aboardTrain ? SNEZHNAYA_OBSERVATORY : new Vector3(24, 0, 2),
      aboardTrain ? "Station de l’observatoire" : "Gare centrale",
      aboardTrain ? "Rester à bord jusqu’à l’arrivée" : "Monter dans le train",
      playerPosition
    );
  }
  if (state.phase === "observatory") {
    const target = nearestIncomplete(MIRRORS, state.mirrors, playerPosition);
    return target
      ? guidanceTarget(
          new Vector3(target.entry.x, 0, target.entry.z),
          `Miroir d’aurore ${target.index + 1}`,
          weatherAction(
            state.weather,
            target.entry.weather,
            "F · Aligner le miroir"
          ),
          playerPosition,
          target.entry.weather
        )
      : undefined;
  }
  if (state.phase === "boss") {
    return guidanceTarget(
      SNEZHNAYA_LAKE_CENTER,
      "Cantatrice de Verre",
      "Libérer son cœur",
      playerPosition
    );
  }
  return undefined;
}

function syncMarker(
  marker: TransformNode,
  state: QuestState,
  playerPosition: Vector3,
  aboardTrain: boolean
): void {
  const guidance = questGuidanceTarget(state, playerPosition, aboardTrain);
  marker.setEnabled(Boolean(guidance));
  if (!guidance) return;
  marker.position.set(
    guidance.position.x,
    guidance.position.y,
    guidance.position.z
  );
}

function guidanceTarget(
  position: Vector3,
  label: string,
  hint: string,
  playerPosition: Readonly<{ x: number; y: number; z: number }>,
  requiredWeather?: QuestWeatherMode
): QuestGuidanceTarget {
  const target = grounded(position);
  return {
    label,
    hint,
    distance: Math.hypot(
      playerPosition.x - target.x,
      playerPosition.z - target.z
    ),
    position: {
      x: target.x,
      y: target.y,
      z: target.z
    },
    requiredWeather
  };
}

function nearestIncomplete<T extends { x: number; z: number }>(
  entries: readonly T[],
  completed: readonly number[],
  playerPosition: Readonly<{ x: number; z: number }>
): { entry: T; index: number } | undefined {
  let closest: { entry: T; index: number; distanceSquared: number } | undefined;
  entries.forEach((entry, index) => {
    if (completed.includes(index)) return;
    const distanceSquared =
      (entry.x - playerPosition.x) ** 2 +
      (entry.z - playerPosition.z) ** 2;
    if (!closest || distanceSquared < closest.distanceSquared) {
      closest = { entry, index, distanceSquared };
    }
  });
  return closest;
}

function weatherAction(
  current: QuestWeatherMode,
  required: QuestWeatherMode,
  action: string
): string {
  return current === required
    ? action
    : `C · Invoquer ${weatherLabel(required)}`;
}

function grounded(position: Vector3): Vector3 {
  return new Vector3(
    position.x,
    snezhnayaSurfaceHeight(position.x, position.z),
    position.z
  );
}

function near(from: Vector3, to: Vector3, distance: number): boolean {
  return Math.hypot(from.x - to.x, from.z - to.z) <= distance;
}

function weatherLabel(weather: QuestWeatherMode): string {
  if (weather === "whiteout") return "le Voile blanc";
  if (weather === "aurora") return "l’Aurore";
  return "le Ciel clair";
}

function animateQuest(
  ilyana: TransformNode,
  nodes: QuestNode[],
  ice: Mesh[],
  boss: TransformNode,
  marker: TransformNode,
  elapsed: number,
  weather: QuestWeatherMode,
  phase: number
): void {
  ilyana.rotation.y = Math.sin(elapsed * 0.55) * 0.04;
  nodes.forEach((node) => {
    if (!node.root.isEnabled()) return;
    node.root.rotationQuaternion = Quaternion.FromEulerAngles(
      0,
      elapsed * (node.kind === "memory" ? 0.42 : 0.08) + node.index,
      node.kind === "mirror" ? Math.sin(elapsed * 0.35 + node.index) * 0.08 : 0
    );
  });
  ice.forEach((tile, index) => {
    if (!tile.isEnabled()) return;
    const lift = weather === "aurora" ? 0.22 : weather === "whiteout" ? 0.08 : 0;
    tile.position.y =
      snezhnayaSurfaceHeight(tile.position.x, tile.position.z) +
      0.24 +
      lift +
      Math.sin(elapsed * 0.7 + index) * 0.025;
  });
  if (boss.isEnabled()) {
    boss.position.y =
      snezhnayaSurfaceHeight(boss.position.x, boss.position.z) +
      0.4 +
      Math.sin(elapsed * (phase === 3 ? 1.4 : 0.7)) * (phase === 3 ? 0.5 : 0.22);
    boss.rotation.y = elapsed * (phase === 3 ? 0.24 : 0.08);
    boss.getChildMeshes(false).forEach((mesh, index) => {
      if (!mesh.name.includes("wing")) return;
      mesh.rotation.y = Math.sin(elapsed * 1.3 + index) * 0.28;
    });
  }
  if (marker.isEnabled()) {
    marker.rotation.y = elapsed * 0.9;
    marker.position.y =
      snezhnayaSurfaceHeight(marker.position.x, marker.position.z) +
      Math.sin(elapsed * 2) * 0.12;
  }
}
