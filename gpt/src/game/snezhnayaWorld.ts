import {
  Color3,
  Color4,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  PBRMaterial,
  Quaternion,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer
} from "@babylonjs/core";
import type { AbstractMesh, AssetContainer, Scene } from "@babylonjs/core";
import type {
  QuestSnapshot,
  QuestWeatherMode,
  RuntimeAssets
} from "../core/contracts";
import type { AdaptiveQuality, RenderQualityProfile } from "../core/quality";
import {
  createSnezhnayaPlacements,
  SNEZHNAYA_HALF_EXTENT,
  SNEZHNAYA_LANDING,
  SNEZHNAYA_LAKE_CENTER,
  SNEZHNAYA_SECTOR_SIZE,
  placementFoundationRange,
  snezhnayaSectorKey,
  snezhnayaSurfaceHeight
} from "./snezhnayaLayout";
import type { SnezhnayaPlacement } from "./snezhnayaLayout";
import { buildSnezhnayaLife } from "./snezhnayaLife";
import { buildSnezhnayaQuest } from "./snezhnayaQuest";
import { buildSnezhnayaTrain } from "./snezhnayaTrain";
import type { MovementIntent } from "./input";
import {
  normalizeModelHierarchy
} from "./modelNormalization";
import type {
  ModelNormalization
} from "./modelNormalization";
import type {
  TrainInteraction
} from "./snezhnayaTrain";

export interface SnezhnayaWorldDiagnostics {
  activeSectors: number;
  activeDecor: number;
  activeCitizens: number;
  activeCitizenAnimations: number;
  citizenRetargetedClips: number;
  particles: number;
  trainState: string;
  trainPassengers: number;
  trainRouteSamples: number;
  trainIndependentCarriages: boolean;
  weather: "calm-snow" | "city-flurry" | "tundra-blizzard";
}

export interface SnezhnayaWorldBuild {
  renderMeshes: AbstractMesh[];
  shadowCasters: AbstractMesh[];
  shadowReceivers: AbstractMesh[];
  lightAnchors: TransformNode[];
  update: (deltaSeconds: number, playerPosition: Vector3) => void;
  setEnabled: (enabled: boolean) => void;
  interactionLabel: (playerPosition: Vector3, aboard: boolean) => string | undefined;
  interactTrain: (playerPosition: Vector3, aboard: boolean) => TrainInteraction | undefined;
  setTrainPassenger: (aboard: boolean) => void;
  updateQuest: (
    deltaSeconds: number,
    playerPosition: Vector3,
    intent: MovementIntent,
    playerKo: boolean,
    damagePlayer: (damage: number) => void
  ) => void;
  interactQuest: (playerPosition: Vector3) => boolean;
  dispose: () => void;
  readonly quest: QuestSnapshot;
  readonly questWeather: QuestWeatherMode;
  readonly diagnostics: SnezhnayaWorldDiagnostics;
}

interface DecorEntry {
  root: TransformNode;
  placement: SnezhnayaPlacement;
  sector: string;
  baseRotation: Quaternion;
  animation: "none" | "wind" | "pulse" | "clock" | "crane" | "signal" | "flame";
}

interface AuroraRibbon {
  mesh: Mesh;
  basePositions: number[];
  phase: number;
}

const GENERATED_DECOR_SIZE: Readonly<Record<string, ModelNormalization>> = {
  "snez-central-station": { axis: "x", targetSize: 20, groundInset: 0.55 },
  "snez-palace-gate": { axis: "x", targetSize: 18, groundInset: 0.45 },
  "snez-noble-house": { axis: "y", targetSize: 10, groundInset: 0.38 },
  "snez-citizen-house": { axis: "y", targetSize: 8.5, groundInset: 0.36 },
  "snez-workshop": { axis: "y", targetSize: 9, groundInset: 0.42 },
  "snez-winter-kiosk": { axis: "x", targetSize: 5.2, groundInset: 0.18 },
  "snez-clock-tower": { axis: "y", targetSize: 20, groundInset: 0.45 },
  "snez-stone-bridge": { axis: "x", targetSize: 18, groundInset: 0.15 },
  "snez-iron-balcony": { axis: "z", targetSize: 6, groundInset: 0.12 },
  "snez-retaining-stairs": { axis: "z", targetSize: 11, groundInset: 0.1 },
  "snez-city-gate": { axis: "x", targetSize: 18, groundInset: 0.45 },
  "snez-chimney-cluster": { axis: "y", targetSize: 10, groundInset: 0.25 },
  "snez-rail-signal": { axis: "y", targetSize: 3.8 },
  "snez-track-switch": { axis: "x", targetSize: 4.2 },
  "snez-platform-canopy": { axis: "x", targetSize: 13, groundInset: 0.18 },
  "snez-cargo-crane": { axis: "y", targetSize: 7.5 },
  "snez-steam-pipes": { axis: "x", targetSize: 7 },
  "snez-water-tower": { axis: "y", targetSize: 11, groundInset: 0.25 },
  "snez-street-lamp": { axis: "y", targetSize: 4.5 },
  "snez-bench": { axis: "x", targetSize: 2.6 },
  "snez-direction-board": { axis: "y", targetSize: 2.8 },
  "snez-market-stall": { axis: "y", targetSize: 3.7, groundInset: 0.15 },
  "snez-brazier": { axis: "y", targetSize: 1.4 },
  "snez-snow-barrier": { axis: "x", targetSize: 3.2 },
  "snez-mailbox": { axis: "y", targetSize: 1.5 },
  "snez-luggage-stack": { axis: "y", targetSize: 1.8 },
  "snez-cargo-crates": { axis: "x", targetSize: 2.4 },
  "snez-frozen-fountain": { axis: "x", targetSize: 7, groundInset: 0.18 },
  "snez-fir-a": { axis: "y", targetSize: 12 },
  "snez-fir-b": { axis: "y", targetSize: 11 },
  "snez-fir-c": { axis: "y", targetSize: 10 },
  "snez-frost-bush": { axis: "y", targetSize: 1.6 },
  "snez-dead-tree": { axis: "y", targetSize: 9 },
  "snez-glacier-boulder": { axis: "x", targetSize: 5 },
  "snez-rock-outcrop": { axis: "x", targetSize: 8 },
  "snez-ice-crystals": { axis: "y", targetSize: 3.5 },
  "snez-snowdrift": { axis: "x", targetSize: 6 },
  "snez-frozen-reeds": { axis: "y", targetSize: 1.5 }
};

export function buildSnezhnayaWorld(
  scene: Scene,
  assets: RuntimeAssets,
  quality: AdaptiveQuality
): SnezhnayaWorldBuild {
  const root = new TransformNode("snezhnaya-world-root", scene);
  const terrain = createTerrainSectors(
    scene,
    root,
    assets.textures.get("snezhnaya-snow-albedo") ??
      assets.textures.get("frozen-snow-albedo")
  );
  const lake = createFrozenLake(
    scene,
    root,
    assets.textures.get("snezhnaya-ice-albedo") ??
      assets.textures.get("frozen-ice-albedo")
  );
  const roads = createCityRoads(
    scene,
    root,
    assets.textures.get("snezhnaya-city-albedo")
  );
  const mountains = createMountainRing(
    scene,
    root,
    assets,
    assets.textures.get("snezhnaya-stone-albedo") ??
      assets.textures.get("frozen-rock-albedo")
  );
  const decor = createDecor(scene, root, assets);
  const aurora = createAurora(
    scene,
    root,
    assets.textures.get("snezhnaya-aurora-atlas")
  );
  const trainRoot = new TransformNode("snezhnaya-train-system", scene);
  trainRoot.parent = root;
  const train = buildSnezhnayaTrain(
    scene,
    assets,
    trainRoot,
    assets.textures.get("snezhnaya-aurora-atlas") ??
      assets.textures.get("frozen-cloud-snow-atlas")
  );
  const lifeRoot = new TransformNode("snezhnaya-citizens", scene);
  lifeRoot.parent = root;
  const life = buildSnezhnayaLife(scene, assets, lifeRoot);
  const quest = buildSnezhnayaQuest(scene, assets, () => undefined);
  const snow = createSnowSystems(
    scene,
    assets.textures.get("snezhnaya-aurora-atlas") ??
      assets.textures.get("frozen-cloud-snow-atlas")
  );
  const lightAnchors = decor
    .filter((entry) =>
      entry.placement.asset === "snez-street-lamp" ||
      entry.placement.asset === "snez-brazier"
    )
    .map((entry) => entry.root);

  const renderMeshes = [
    ...terrain,
    lake,
    ...roads,
    ...mountains,
    ...decor.flatMap((entry) => entry.root.getChildMeshes(false)),
    ...aurora.map((entry) => entry.mesh),
    ...train.renderMeshes,
    ...life.renderMeshes,
    ...quest.renderMeshes
  ];
  const shadowCasters = [
    ...mountains,
    ...decor.flatMap((entry) => entry.root.getChildMeshes(false)),
    ...train.shadowCasters,
    ...life.shadowCasters,
    ...quest.shadowCasters
  ];
  const shadowReceivers = [...terrain, lake, ...roads, ...mountains, ...train.renderMeshes];
  let profile = quality.tuning;
  let sectorElapsed = Number.POSITIVE_INFINITY;
  let elapsed = 0;
  let enabled = false;
  let activeSectors = 0;
  let activeDecor = 0;
  let weather: SnezhnayaWorldDiagnostics["weather"] = "calm-snow";
  const unsubscribe = quality.onChanged((next) => {
    profile = next;
    life.applyQuality(next.faunaDistance);
    snow.city.emitRate = Math.round(145 * next.particleDensity);
    snow.blizzard.emitRate = Math.round(520 * next.particleDensity);
    sectorElapsed = Number.POSITIVE_INFINITY;
  });

  root.setEnabled(false);
  snow.city.stop();
  snow.blizzard.stop();
  const updateVisibility = (playerPosition: Vector3): void => {
    const active = new Set<string>();
    terrain.forEach((mesh) => {
      const centerX = mesh.position.x;
      const centerZ = mesh.position.z;
      const distance = Math.hypot(centerX - playerPosition.x, centerZ - playerPosition.z);
      const visible = distance <= Math.max(185, profile.farDecorDistance + 70);
      mesh.setEnabled(visible);
      if (visible) active.add(snezhnayaSectorKey(centerX, centerZ));
    });
    let visibleDecor = 0;
    decor.forEach((entry) => {
      const distance = Math.hypot(
        entry.root.position.x - playerPosition.x,
        entry.root.position.z - playerPosition.z
      );
      const cutoff = entry.placement.hero
        ? Math.max(220, profile.farDecorDistance + 92)
        : Math.max(104, profile.farDecorDistance);
      const visible = distance <= cutoff;
      entry.root.setEnabled(visible);
      if (visible) {
        visibleDecor += 1;
        active.add(entry.sector);
      }
    });
    activeSectors = active.size;
    activeDecor = visibleDecor;
  };

  return {
    renderMeshes,
    shadowCasters,
    shadowReceivers,
    lightAnchors,
    update(deltaSeconds, playerPosition) {
      if (!enabled) return;
      elapsed += deltaSeconds;
      sectorElapsed += deltaSeconds;
      if (sectorElapsed >= 0.25) {
        sectorElapsed = 0;
        updateVisibility(playerPosition);
      }
      const inCity = playerPosition.z > 5 && Math.abs(playerPosition.x) < 72;
      const inBlizzard = playerPosition.x > 70 && playerPosition.z < -18;
      weather = inBlizzard
        ? "tundra-blizzard"
        : inCity
          ? "city-flurry"
          : "calm-snow";
      updateSnow(
        snow,
        playerPosition,
        quest.snapshot.active ? quest.weather : weather,
        profile
      );
      animateAurora(aurora, elapsed);
      animateDecor(decor, elapsed, deltaSeconds);
      train.update(deltaSeconds);
      life.update(deltaSeconds, playerPosition, train.state, inBlizzard);
    },
    setEnabled(next) {
      enabled = next;
      root.setEnabled(next);
      train.setEnabled(next);
      life.setEnabled(next);
      quest.setEnabled(next);
      if (next) {
        updateVisibility(SNEZHNAYA_LANDING);
        snow.city.start();
      } else {
        snow.city.stop();
        snow.blizzard.stop();
      }
    },
    interactionLabel: (playerPosition, aboard) =>
      quest.interactionLabel(playerPosition) ??
      train.interactionLabel(playerPosition, aboard),
    interactTrain: (playerPosition, aboard) =>
      train.interact(playerPosition, aboard),
    setTrainPassenger(aboard) {
      train.setPassenger(aboard);
      quest.setTrainPassenger(aboard);
    },
    updateQuest: (deltaSeconds, playerPosition, intent, playerKo, damagePlayer) =>
      quest.update(deltaSeconds, playerPosition, intent, playerKo, damagePlayer),
    interactQuest: (playerPosition) => quest.interact(playerPosition),
    dispose() {
      unsubscribe();
      train.dispose();
      life.dispose();
      quest.dispose();
      snow.city.particleTexture?.dispose();
      snow.blizzard.particleTexture?.dispose();
      snow.city.dispose();
      snow.blizzard.dispose();
      root.dispose(false, false);
    },
    get quest() {
      return quest.snapshot;
    },
    get questWeather() {
      return quest.weather;
    },
    get diagnostics() {
      return {
        activeSectors,
        activeDecor,
        activeCitizens: life.activeCitizens,
        activeCitizenAnimations: life.activeAnimations,
        citizenRetargetedClips: life.retargetedClips,
        particles:
          snow.city.getActiveCount() +
          snow.blizzard.getActiveCount() +
          train.particles,
        trainState: train.state,
        trainPassengers: train.passengers,
        trainRouteSamples: train.routeSamples,
        trainIndependentCarriages: train.independentCarriages,
        weather
      };
    }
  };
}

function createTerrainSectors(
  scene: Scene,
  root: TransformNode,
  texture?: Texture
): Mesh[] {
  const material = new PBRMaterial("snezhnaya-snow-material", scene);
  material.albedoColor = new Color3(0.78, 0.88, 0.96);
  material.roughness = 0.94;
  material.metallic = 0;
  if (texture) {
    const snow = texture.clone();
    // UVs span the entire 240 m region. Four repetitions keep the painted
    // detail broad enough to avoid a visibly tiled snowfield.
    snow.wrapU = Texture.WRAP_ADDRESSMODE;
    snow.wrapV = Texture.WRAP_ADDRESSMODE;
    snow.uScale = 4;
    snow.vScale = 4;
    material.albedoTexture = snow;
  }
  const sectors: Mesh[] = [];
  const count = (SNEZHNAYA_HALF_EXTENT * 2) / SNEZHNAYA_SECTOR_SIZE;
  for (let zIndex = 0; zIndex < count; zIndex += 1) {
    for (let xIndex = 0; xIndex < count; xIndex += 1) {
      const centerX =
        -SNEZHNAYA_HALF_EXTENT + SNEZHNAYA_SECTOR_SIZE * (xIndex + 0.5);
      const centerZ =
        -SNEZHNAYA_HALF_EXTENT + SNEZHNAYA_SECTOR_SIZE * (zIndex + 0.5);
      const mesh = MeshBuilder.CreateGround(
        `snezhnaya-terrain-${xIndex}-${zIndex}`,
        {
          width: SNEZHNAYA_SECTOR_SIZE,
          height: SNEZHNAYA_SECTOR_SIZE,
          subdivisions: 24
        },
        scene
      );
      mesh.parent = root;
      mesh.position.set(centerX, 0, centerZ);
      const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
      const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
      if (positions) {
        const colors = new Array<number>((positions.length / 3) * 4);
        const normals = new Array<number>(positions.length).fill(0);
        for (let index = 0; index < positions.length; index += 3) {
          const worldX = centerX + (positions[index] ?? 0);
          const worldZ = centerZ + (positions[index + 2] ?? 0);
          const height = snezhnayaSurfaceHeight(worldX, worldZ);
          positions[index + 1] = height;
          const normalStep = 0.55;
          const heightX =
            (snezhnayaSurfaceHeight(worldX + normalStep, worldZ) -
              snezhnayaSurfaceHeight(worldX - normalStep, worldZ)) /
            (normalStep * 2);
          const heightZ =
            (snezhnayaSurfaceHeight(worldX, worldZ + normalStep) -
              snezhnayaSurfaceHeight(worldX, worldZ - normalStep)) /
            (normalStep * 2);
          const normal = new Vector3(-heightX, 1, -heightZ).normalize();
          normals[index] = normal.x;
          normals[index + 1] = normal.y;
          normals[index + 2] = normal.z;
          const vertexIndex = index / 3;
          if (uvs) {
            uvs[vertexIndex * 2] =
              (worldX + SNEZHNAYA_HALF_EXTENT) /
              (SNEZHNAYA_HALF_EXTENT * 2);
            uvs[vertexIndex * 2 + 1] =
              (worldZ + SNEZHNAYA_HALF_EXTENT) /
              (SNEZHNAYA_HALF_EXTENT * 2);
          }
          const slope = Math.min(
            1,
            Math.hypot(heightX, heightZ) * 0.72
          );
          const tint = Color3.Lerp(
            new Color3(0.93, 0.97, 1),
            new Color3(0.63, 0.75, 0.84),
            slope * 0.48
          );
          const colorIndex = (index / 3) * 4;
          colors[colorIndex] = tint.r;
          colors[colorIndex + 1] = tint.g;
          colors[colorIndex + 2] = tint.b;
          colors[colorIndex + 3] = 1;
        }
        mesh.setVerticesData(VertexBuffer.PositionKind, positions);
        mesh.setVerticesData(VertexBuffer.NormalKind, normals);
        if (uvs) mesh.setVerticesData(VertexBuffer.UVKind, uvs);
        mesh.setVerticesData(VertexBuffer.ColorKind, colors);
        mesh.useVertexColors = true;
        mesh.refreshBoundingInfo();
      }
      mesh.material = material;
      mesh.receiveShadows = true;
      sectors.push(mesh);
    }
  }
  return sectors;
}

function createFrozenLake(
  scene: Scene,
  root: TransformNode,
  texture?: Texture
): Mesh {
  const lake = MeshBuilder.CreateDisc(
    "snezhnaya-frozen-lake",
    { radius: 35.5, tessellation: 96 },
    scene
  );
  lake.parent = root;
  lake.rotation.x = Math.PI / 2;
  lake.scaling.set(1.48, 0.92, 1);
  lake.position.set(
    SNEZHNAYA_LAKE_CENTER.x,
    snezhnayaSurfaceHeight(SNEZHNAYA_LAKE_CENTER.x, SNEZHNAYA_LAKE_CENTER.z) + 0.16,
    SNEZHNAYA_LAKE_CENTER.z
  );
  const material = new PBRMaterial("snezhnaya-lake-material", scene);
  material.albedoColor = new Color3(0.22, 0.57, 0.76);
  material.emissiveColor = new Color3(0.015, 0.055, 0.09);
  material.metallic = 0.04;
  material.roughness = 0.16;
  material.alpha = 0.94;
  material.indexOfRefraction = 1.31;
  if (texture) {
    const ice = texture.clone();
    ice.uScale = 4;
    ice.vScale = 3;
    material.albedoTexture = ice;
  }
  lake.material = material;
  lake.receiveShadows = true;
  return lake;
}

function createCityRoads(
  scene: Scene,
  root: TransformNode,
  texture?: Texture
): Mesh[] {
  const stone = new StandardMaterial("snezhnaya-road-material", scene);
  stone.diffuseColor = new Color3(0.27, 0.38, 0.5);
  stone.specularColor = new Color3(0.12, 0.18, 0.24);
  if (texture) {
    const cobbles = texture.clone();
    cobbles.uScale = 9;
    cobbles.vScale = 12;
    stone.diffuseTexture = cobbles;
  }
  const definitions = [
    { x: 0, z: 22, width: 16, depth: 62, yaw: 0 },
    { x: 2, z: 34, width: 70, depth: 9, yaw: 0 },
    { x: 22, z: 8, width: 52, depth: 8, yaw: -0.48 }
  ];
  return definitions.map((definition, index) => {
    const road = MeshBuilder.CreateBox(
      `snezhnaya-road-${index}`,
      {
        width: definition.width,
        height: 0.12,
        depth: definition.depth
      },
      scene
    );
    road.parent = root;
    road.position.set(
      definition.x,
      snezhnayaSurfaceHeight(definition.x, definition.z) + 0.08,
      definition.z
    );
    road.rotation.y = definition.yaw;
    road.material = stone;
    return road;
  });
}

function createMountainRing(
  scene: Scene,
  root: TransformNode,
  assets: RuntimeAssets,
  texture?: Texture
): AbstractMesh[] {
  const generatedRock = assets.containers.get("snez-rock-outcrop");
  const generatedSnow = assets.containers.get("snez-snowdrift");
  if (generatedRock && generatedSnow) {
    const result: AbstractMesh[] = [];
    for (let index = 0; index < 18; index += 1) {
      const angle = (index / 18) * Math.PI * 2;
      const radius = 142 + (index % 3) * 4;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const height = 25 + (index % 6) * 5.5;
      const diameter = 22 + (index % 4) * 4.5;
      const base = lowestSurfaceAround(x, z, diameter * 0.5) - 5;
      const mountainRoot = new TransformNode(`snezhnaya-mountain-${index}`, scene);
      mountainRoot.parent = root;
      mountainRoot.position.set(x, base, z);
      mountainRoot.rotation.y = angle + index * 0.39;

      const rockRoot = new TransformNode(
        `snezhnaya-mountain-rock-${index}`,
        scene
      );
      rockRoot.parent = mountainRoot;
      const rockEntries = generatedRock.instantiateModelsToScene(
        (name) => `snezhnaya-mountain-${index}-${name}`,
        false
      );
      rockEntries.rootNodes.forEach((node) => {
        node.parent = rockRoot;
      });
      normalizeModelHierarchy(rockRoot, { axis: "y", targetSize: height });
      rockRoot.scaling.x *= 0.54 + (index % 3) * 0.06;
      rockRoot.scaling.z *= 0.46 + (index % 4) * 0.055;

      const capRoot = new TransformNode(
        `snezhnaya-mountain-snow-${index}`,
        scene
      );
      capRoot.parent = mountainRoot;
      const capEntries = generatedSnow.instantiateModelsToScene(
        (name) => `snezhnaya-mountain-cap-${index}-${name}`,
        false
      );
      capEntries.rootNodes.forEach((node) => {
        node.parent = capRoot;
      });
      normalizeModelHierarchy(capRoot, {
        axis: "x",
        targetSize: diameter * 0.56
      });
      capRoot.position.y += height * 0.67;
      capRoot.scaling.y *= 0.52;
      capRoot.scaling.z *= 0.72;

      mountainRoot.getChildMeshes(false).forEach((mesh) => {
        mesh.receiveShadows = true;
        result.push(mesh);
      });
    }
    return result;
  }

  const rock = new StandardMaterial("snezhnaya-mountain-rock", scene);
  rock.diffuseColor = new Color3(0.31, 0.4, 0.5);
  rock.ambientColor = new Color3(0.12, 0.17, 0.23);
  rock.specularColor = new Color3(0.08, 0.12, 0.16);
  if (texture) {
    const clone = texture.clone();
    clone.uScale = 2.4;
    clone.vScale = 2.4;
    rock.diffuseTexture = clone;
  }
  const snow = new StandardMaterial("snezhnaya-mountain-snow", scene);
  snow.diffuseColor = new Color3(0.83, 0.91, 0.97);
  snow.specularColor = new Color3(0.08, 0.11, 0.14);
  const result: Mesh[] = [];
  for (let index = 0; index < 18; index += 1) {
    const angle = (index / 18) * Math.PI * 2;
    const radius = 142 + (index % 3) * 4;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const height = 25 + (index % 6) * 5.5;
    const diameter = 22 + (index % 4) * 4.5;
    const base = lowestSurfaceAround(x, z, diameter * 0.5) - 5;
    const peak = MeshBuilder.CreateCylinder(
      `snezhnaya-peak-${index}`,
      {
        height,
        diameterTop: 1 + (index % 2),
        diameterBottom: diameter,
        tessellation: 8
      },
      scene
    );
    peak.parent = root;
    peak.position.set(x, base + height * 0.5, z);
    peak.rotation.y = angle + index * 0.39;
    peak.scaling.z = 0.68 + (index % 3) * 0.11;
    peak.material = rock;
    const cap = MeshBuilder.CreateCylinder(
      `snezhnaya-peak-cap-${index}`,
      {
        height: height * 0.34,
        diameterTop: 0.8,
        diameterBottom: diameter * 0.44,
        tessellation: 8
      },
      scene
    );
    cap.parent = root;
    cap.position.set(x, base + height * 0.83, z);
    cap.rotation.copyFrom(peak.rotation);
    cap.scaling.z = peak.scaling.z;
    cap.material = snow;
    result.push(peak, cap);
  }
  return result;
}

function createDecor(
  scene: Scene,
  root: TransformNode,
  assets: RuntimeAssets
): DecorEntry[] {
  return createSnezhnayaPlacements().map((placement, index) => {
    const placementRoot = new TransformNode(
      `snezhnaya-decor-${placement.asset}-${index}`,
      scene
    );
    placementRoot.parent = root;
    const container = assets.containers.get(placement.asset);
    instantiateOrFallback(scene, placementRoot, container, placement.asset, index);
    const foundation = placementFoundationRange(placement);
    placementRoot.position.set(
      placement.x,
      foundation.top,
      placement.z
    );
    placementRoot.scaling.setAll(placement.scale);
    placementRoot.rotationQuaternion = decorGroundRotation(placement);
    createAdaptiveFoundation(scene, placementRoot, placement, foundation);
    if (!placement.footprint) {
      groundDecorOnTerrain(placementRoot, placement);
    }
    placementRoot.getChildMeshes(false).forEach((mesh) => {
      mesh.receiveShadows = true;
      if (container && mesh.material) {
        const clone = mesh.material.clone(`${mesh.material.name}-snez-${index}`);
        if (clone instanceof PBRMaterial) {
          clone.albedoColor = Color3.Lerp(
            clone.albedoColor,
            new Color3(0.67, 0.78, 0.88),
            0.24
          );
          clone.roughness = Math.max(0.58, clone.roughness ?? 0.58);
        }
        mesh.material = clone;
      }
    });
    return {
      root: placementRoot,
      placement,
      sector: snezhnayaSectorKey(placement.x, placement.z),
      baseRotation:
        placementRoot.rotationQuaternion?.clone() ??
        Quaternion.FromEulerAngles(0, placement.yaw, 0),
      animation: decorAnimation(placement.asset)
    };
  });
}

function decorGroundRotation(placement: SnezhnayaPlacement): Quaternion {
  if (!terrainConformingDecor(placement.asset)) {
    return Quaternion.FromEulerAngles(0, placement.yaw, 0);
  }
  const step = 0.55;
  const heightX =
    (snezhnayaSurfaceHeight(placement.x + step, placement.z) -
      snezhnayaSurfaceHeight(placement.x - step, placement.z)) /
    (step * 2);
  const heightZ =
    (snezhnayaSurfaceHeight(placement.x, placement.z + step) -
      snezhnayaSurfaceHeight(placement.x, placement.z - step)) /
    (step * 2);
  const slope = Math.min(0.28, Math.hypot(heightX, heightZ));
  if (slope <= 0.005) {
    return Quaternion.FromEulerAngles(0, placement.yaw, 0);
  }
  const normal = new Vector3(-heightX, 1, -heightZ).normalize();
  return Quaternion.FromEulerAngles(
    normal.z * slope,
    placement.yaw,
    -normal.x * slope
  );
}

function groundDecorOnTerrain(
  root: TransformNode,
  placement: SnezhnayaPlacement
): void {
  root.computeWorldMatrix(true);
  root.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
  const bounds = root.getHierarchyBoundingVectors(true);
  if (!Number.isFinite(bounds.min.y)) return;
  const radiusX = Math.min(
    2.6,
    Math.max(0.25, (bounds.max.x - bounds.min.x) * 0.32)
  );
  const radiusZ = Math.min(
    2.6,
    Math.max(0.25, (bounds.max.z - bounds.min.z) * 0.32)
  );
  const center = snezhnayaSurfaceHeight(placement.x, placement.z);
  const samples = [
    center,
    snezhnayaSurfaceHeight(placement.x - radiusX, placement.z),
    snezhnayaSurfaceHeight(placement.x + radiusX, placement.z),
    snezhnayaSurfaceHeight(placement.x, placement.z - radiusZ),
    snezhnayaSurfaceHeight(placement.x, placement.z + radiusZ)
  ].sort((first, second) => first - second);
  const supportHeight = singlePointDecor(placement.asset)
    ? center
    : samples[2] ?? center;
  const visibleHeight = Math.max(0, bounds.max.y - bounds.min.y);
  root.position.y +=
    supportHeight -
    bounds.min.y -
    terrainGroundInset(placement.asset, visibleHeight);
  root.computeWorldMatrix(true);
  root.metadata = {
    ...(root.metadata as object | null),
    terrainGrounded: true,
    supportHeight
  };
}

function terrainConformingDecor(asset: string): boolean {
  return (
    asset.startsWith("snez-fir") ||
    asset === "snez-frost-bush" ||
    asset === "snez-dead-tree" ||
    asset === "snez-glacier-boulder" ||
    asset === "snez-rock-outcrop" ||
    asset === "snez-ice-crystals" ||
    asset === "snez-snowdrift" ||
    asset === "snez-frozen-reeds" ||
    asset === "snez-bench" ||
    asset === "snez-snow-barrier" ||
    asset === "snez-luggage-stack" ||
    asset === "snez-cargo-crates"
  );
}

function singlePointDecor(asset: string): boolean {
  return (
    asset.startsWith("snez-fir") ||
    asset === "snez-dead-tree" ||
    asset === "snez-street-lamp" ||
    asset === "snez-direction-board" ||
    asset === "snez-brazier" ||
    asset === "snez-mailbox" ||
    asset === "snez-rail-signal" ||
    asset === "snez-cargo-crane"
  );
}

function terrainGroundInset(asset: string, visibleHeight: number): number {
  if (
    asset === "snez-glacier-boulder" ||
    asset === "snez-rock-outcrop" ||
    asset === "snez-snowdrift"
  ) {
    return Math.min(0.34, visibleHeight * 0.045);
  }
  if (asset.startsWith("snez-fir") || asset === "snez-dead-tree") {
    return Math.min(0.18, visibleHeight * 0.018);
  }
  if (
    asset === "snez-frost-bush" ||
    asset === "snez-ice-crystals" ||
    asset === "snez-frozen-reeds"
  ) {
    return Math.min(0.12, visibleHeight * 0.035);
  }
  return Math.min(0.08, visibleHeight * 0.018);
}

function createAdaptiveFoundation(
  scene: Scene,
  root: TransformNode,
  placement: SnezhnayaPlacement,
  range: { top: number; bottom: number }
): void {
  const footprint = placement.footprint;
  if (!footprint) return;
  const scale = Math.max(0.001, placement.scale);
  const visibleDepth = Math.max(
    0.22,
    range.top - range.bottom + footprint.foundationDepth
  );
  const foundation = MeshBuilder.CreateBox(
    `${root.name}-adaptive-foundation`,
    {
      width: (footprint.halfWidth * 2.04) / scale,
      height: visibleDepth / scale,
      depth: (footprint.halfDepth * 2.04) / scale
    },
    scene
  );
  foundation.parent = root;
  foundation.position.y = (-visibleDepth * 0.5 + 0.06) / scale;
  foundation.material = sharedMaterial(
    scene,
    "snez-adaptive-foundation",
    new Color3(0.3, 0.42, 0.54)
  );
  foundation.receiveShadows = true;
  foundation.metadata = {
    adaptiveFoundation: true,
    sampledTop: range.top,
    sampledBottom: range.bottom
  };
}

function instantiateOrFallback(
  scene: Scene,
  root: TransformNode,
  container: AssetContainer | undefined,
  asset: string,
  variant: number
): void {
  if (container) {
    const visualRoot = new TransformNode(`${root.name}-generated`, scene);
    visualRoot.parent = root;
    const entries = container.instantiateModelsToScene(
      (name) => `${root.name}-${name}`,
      false
    );
    entries.rootNodes.forEach((node) => {
      node.parent = visualRoot;
    });
    normalizeModelHierarchy(
      visualRoot,
      GENERATED_DECOR_SIZE[asset] ?? { axis: "max", targetSize: 2 }
    );
    return;
  }
  if (asset.includes("house") || asset.includes("station") || asset.includes("workshop") || asset.includes("kiosk")) {
    createBuildingFallback(scene, root, asset, variant);
    return;
  }
  if (asset.includes("gate")) {
    createGateFallback(scene, root, asset);
    return;
  }
  if (asset === "snez-clock-tower") {
    createClockTowerFallback(scene, root);
    return;
  }
  if (asset === "snez-stone-bridge") {
    createBridgeFallback(scene, root);
    return;
  }
  if (asset === "snez-retaining-stairs") {
    createStairsFallback(scene, root);
    return;
  }
  if (asset === "snez-iron-balcony") {
    createBalconyFallback(scene, root);
    return;
  }
  if (asset === "snez-chimney-cluster" || asset === "snez-steam-pipes") {
    createPipeFallback(scene, root, asset);
    return;
  }
  if (
    asset === "snez-rail-signal" ||
    asset === "snez-track-switch" ||
    asset === "snez-platform-canopy" ||
    asset === "snez-cargo-crane" ||
    asset === "snez-water-tower"
  ) {
    createRailFallback(scene, root, asset);
    return;
  }
  if (asset.startsWith("snez-fir")) {
    createFirFallback(scene, root, asset);
    return;
  }
  if (
    asset === "snez-frost-bush" ||
    asset === "snez-dead-tree" ||
    asset === "snez-glacier-boulder" ||
    asset === "snez-rock-outcrop" ||
    asset === "snez-ice-crystals" ||
    asset === "snez-snowdrift" ||
    asset === "snez-frozen-reeds"
  ) {
    createNatureFallback(scene, root, asset);
    return;
  }
  createStreetFallback(scene, root, asset);
}

function createBuildingFallback(
  scene: Scene,
  root: TransformNode,
  asset: string,
  variant: number
): void {
  const station = asset === "snez-central-station";
  const workshop = asset === "snez-workshop";
  const kiosk = asset === "snez-winter-kiosk";
  const width = station ? 22 : workshop ? 12 : kiosk ? 5.5 : 9 + (variant % 2) * 2;
  const height = station ? 8.5 : kiosk ? 4.2 : 7 + (variant % 3);
  const depth = station ? 9 : kiosk ? 4.8 : 8;
  const wall = sharedMaterial(scene, "snez-building-stone", new Color3(0.3, 0.43, 0.58));
  const roof = sharedMaterial(scene, "snez-building-roof", new Color3(0.08, 0.18, 0.32));
  const snow = sharedMaterial(scene, "snez-building-snow", new Color3(0.88, 0.94, 0.98));
  const warm = windowMaterial(scene, variant);
  box(scene, root, "facade", width, height, depth, new Vector3(0, height * 0.5, 0), wall);
  const roofMesh = MeshBuilder.CreateCylinder(
    `${root.name}-roof`,
    {
      height: depth + 0.7,
      diameter: width * 0.82,
      tessellation: 3
    },
    scene
  );
  roofMesh.parent = root;
  roofMesh.rotation.x = Math.PI / 2;
  roofMesh.rotation.z = Math.PI / 2;
  roofMesh.position.y = height + width * 0.12;
  roofMesh.scaling.y = 0.54;
  roofMesh.material = roof;
  const snowCap = box(
    scene,
    root,
    "snow-cap",
    width + 1,
    0.18,
    depth + 0.8,
    new Vector3(0, height + width * 0.24, 0),
    snow
  );
  snowCap.rotation.z = 0.035;
  const windowRows = station ? 2 : 1;
  for (let row = 0; row < windowRows; row += 1) {
    const count = station ? 8 : Math.max(2, Math.floor(width / 3));
    for (let index = 0; index < count; index += 1) {
      const x = -width * 0.38 + (index / Math.max(1, count - 1)) * width * 0.76;
      box(
        scene,
        root,
        "warm-window",
        1.15,
        1.45,
        0.08,
        new Vector3(x, 2.3 + row * 2.4, -depth * 0.505),
        warm
      );
    }
  }
  if (station) {
    box(scene, root, "platform", width + 14, 0.35, 5, new Vector3(0, 0.18, -7), wall);
  }
}

function createGateFallback(scene: Scene, root: TransformNode, asset: string): void {
  const wall = sharedMaterial(scene, "snez-gate-stone", new Color3(0.24, 0.36, 0.52));
  const roof = sharedMaterial(scene, "snez-gate-roof", new Color3(0.06, 0.14, 0.27));
  const scale = asset === "snez-palace-gate" ? 1.35 : 1;
  for (const side of [-1, 1]) {
    box(scene, root, "tower", 4.5 * scale, 10 * scale, 4.5 * scale, new Vector3(side * 5 * scale, 5 * scale, 0), wall);
    const cap = MeshBuilder.CreateCylinder(
      `${root.name}-spire-${side}`,
      { height: 5 * scale, diameterTop: 0, diameterBottom: 5.5 * scale, tessellation: 6 },
      scene
    );
    cap.parent = root;
    cap.position.set(side * 5 * scale, 12.5 * scale, 0);
    cap.material = roof;
  }
  box(scene, root, "gate-lintel", 8 * scale, 2.2 * scale, 2.8 * scale, new Vector3(0, 8.5 * scale, 0), wall);
}

function createClockTowerFallback(scene: Scene, root: TransformNode): void {
  const stone = sharedMaterial(scene, "snez-clock-stone", new Color3(0.27, 0.41, 0.57));
  const gold = sharedMaterial(scene, "snez-clock-gold", new Color3(0.68, 0.49, 0.19));
  box(scene, root, "clock-base", 5.2, 16, 5.2, new Vector3(0, 8, 0), stone);
  const face = MeshBuilder.CreateCylinder(
    `${root.name}-clock-face`,
    { height: 0.14, diameter: 3.4, tessellation: 32 },
    scene
  );
  face.parent = root;
  face.rotation.x = Math.PI / 2;
  face.position.set(0, 12.2, -2.67);
  face.material = gold;
  const hand = box(scene, root, "clock-hand", 0.12, 1.2, 0.12, new Vector3(0, 12.55, -2.82), stone);
  hand.metadata = { clockHand: true };
}

function createBridgeFallback(scene: Scene, root: TransformNode): void {
  const stone = sharedMaterial(scene, "snez-bridge-stone", new Color3(0.35, 0.45, 0.55));
  for (let index = -4; index <= 4; index += 1) {
    const y = 0.4 + (1 - Math.abs(index) / 5) * 1.7;
    box(scene, root, "bridge-deck", 2.1, 0.45, 7, new Vector3(index * 2, y, 0), stone);
  }
}

function createStairsFallback(scene: Scene, root: TransformNode): void {
  const stone = sharedMaterial(scene, "snez-stair-stone", new Color3(0.32, 0.43, 0.53));
  for (let index = 0; index < 10; index += 1) {
    box(scene, root, "step", 8, 0.35, 1.2, new Vector3(0, index * 0.34, index * 1.02), stone);
  }
}

function createBalconyFallback(scene: Scene, root: TransformNode): void {
  const iron = sharedMaterial(scene, "snez-iron", new Color3(0.09, 0.14, 0.21));
  box(scene, root, "balcony-floor", 5, 0.25, 2, new Vector3(0, 0.2, 0), iron);
  for (let index = -5; index <= 5; index += 1) {
    box(scene, root, "baluster", 0.09, 1.3, 0.09, new Vector3(index * 0.45, 0.85, -0.9), iron);
  }
  box(scene, root, "rail", 5.2, 0.12, 0.12, new Vector3(0, 1.5, -0.9), iron);
}

function createPipeFallback(scene: Scene, root: TransformNode, asset: string): void {
  const metal = sharedMaterial(scene, "snez-pipe-metal", new Color3(0.2, 0.28, 0.33));
  const count = asset === "snez-chimney-cluster" ? 4 : 6;
  for (let index = 0; index < count; index += 1) {
    const pipe = MeshBuilder.CreateCylinder(
      `${root.name}-pipe-${index}`,
      {
        height: 2.8 + (index % 3) * 1.2,
        diameter: 0.42 + (index % 2) * 0.18,
        tessellation: 8
      },
      scene
    );
    pipe.parent = root;
    pipe.position.set((index % 3) * 0.8 - 0.8, pipe.getBoundingInfo().boundingBox.extendSize.y, Math.floor(index / 3) * 0.8);
    pipe.material = metal;
  }
}

function createRailFallback(scene: Scene, root: TransformNode, asset: string): void {
  const metal = sharedMaterial(scene, "snez-rail-industrial", new Color3(0.15, 0.22, 0.29));
  const brass = sharedMaterial(scene, "snez-rail-brass", new Color3(0.62, 0.43, 0.15));
  if (asset === "snez-rail-signal") {
    box(scene, root, "signal-post", 0.35, 4.6, 0.35, new Vector3(0, 2.3, 0), metal);
    const signal = MeshBuilder.CreateSphere(`${root.name}-signal`, { diameter: 0.72, segments: 8 }, scene);
    signal.parent = root;
    signal.position.y = 4.2;
    signal.material = brass;
  } else if (asset === "snez-track-switch") {
    box(scene, root, "switch-base", 2.8, 0.24, 1.5, new Vector3(0, 0.12, 0), metal);
    const lever = box(scene, root, "switch-lever", 0.18, 2, 0.18, new Vector3(0, 1.1, 0), brass);
    lever.rotation.z = 0.48;
  } else if (asset === "snez-platform-canopy") {
    for (const x of [-5, 0, 5]) {
      box(scene, root, "canopy-post", 0.28, 4, 0.28, new Vector3(x, 2, 0), metal);
    }
    box(scene, root, "canopy-roof", 12, 0.4, 4, new Vector3(0, 4.2, 0), brass);
  } else if (asset === "snez-cargo-crane") {
    box(scene, root, "crane-column", 0.65, 7, 0.65, new Vector3(0, 3.5, 0), metal);
    const arm = box(scene, root, "crane-arm", 7, 0.45, 0.45, new Vector3(2.5, 6.6, 0), brass);
    arm.metadata = { craneArm: true };
    box(scene, arm, "crane-hook", 0.18, 3, 0.18, new Vector3(2.6, -1.5, 0), metal);
  } else {
    for (const side of [-1, 1]) {
      box(scene, root, "tower-leg", 0.38, 7, 0.38, new Vector3(side * 2, 3.5, 0), metal);
    }
    const tank = MeshBuilder.CreateCylinder(
      `${root.name}-tank`,
      { height: 4.2, diameter: 5.4, tessellation: 12 },
      scene
    );
    tank.parent = root;
    tank.position.y = 7.4;
    tank.material = brass;
  }
}

function createStreetFallback(scene: Scene, root: TransformNode, asset: string): void {
  const metal = sharedMaterial(scene, "snez-street-metal", new Color3(0.08, 0.14, 0.21));
  const wood = sharedMaterial(scene, "snez-street-wood", new Color3(0.31, 0.2, 0.14));
  const warm = sharedMaterial(
    scene,
    "snez-street-warm",
    new Color3(0.95, 0.58, 0.2),
    new Color3(0.8, 0.24, 0.035)
  );
  if (asset === "snez-street-lamp") {
    box(scene, root, "lamp-post", 0.18, 4.2, 0.18, new Vector3(0, 2.1, 0), metal);
    const lamp = MeshBuilder.CreateSphere(`${root.name}-lamp`, { diameter: 0.72, segments: 8 }, scene);
    lamp.parent = root;
    lamp.position.y = 4.05;
    lamp.material = warm;
  } else if (asset === "snez-bench") {
    box(scene, root, "bench-seat", 3.4, 0.2, 0.9, new Vector3(0, 1, 0), wood);
    box(scene, root, "bench-back", 3.4, 1, 0.16, new Vector3(0, 1.55, 0.38), metal);
    for (const x of [-1.35, 1.35]) {
      box(scene, root, "bench-leg", 0.16, 1, 0.16, new Vector3(x, 0.5, 0), metal);
    }
  } else if (asset === "snez-direction-board") {
    box(scene, root, "board-post", 0.24, 3, 0.24, new Vector3(0, 1.5, 0), wood);
    for (let index = 0; index < 3; index += 1) {
      const board = box(scene, root, "board-arrow", 2.8 - index * 0.35, 0.5, 0.16, new Vector3(index % 2 ? -0.35 : 0.35, 2.2 + index * 0.58, 0), wood);
      board.rotation.z = (index - 1) * 0.08;
    }
  } else if (asset === "snez-market-stall") {
    box(scene, root, "stall-counter", 4, 1.2, 2, new Vector3(0, 0.6, 0), wood);
    for (const x of [-1.8, 1.8]) {
      box(scene, root, "stall-post", 0.18, 3.6, 0.18, new Vector3(x, 1.8, 0), metal);
    }
    box(scene, root, "stall-awning", 4.8, 0.2, 3, new Vector3(0, 3.5, 0), warm);
  } else if (asset === "snez-brazier") {
    const bowl = MeshBuilder.CreateCylinder(`${root.name}-bowl`, { height: 0.5, diameterTop: 1.5, diameterBottom: 0.8, tessellation: 10 }, scene);
    bowl.parent = root;
    bowl.position.y = 0.9;
    bowl.material = metal;
    const flame = MeshBuilder.CreateSphere(`${root.name}-flame`, { diameter: 0.7, segments: 7 }, scene);
    flame.parent = root;
    flame.position.y = 1.45;
    flame.scaling.y = 1.65;
    flame.material = warm;
  } else if (asset === "snez-snow-barrier") {
    for (const x of [-1.8, 1.8]) {
      box(scene, root, "barrier-post", 0.22, 1.9, 0.22, new Vector3(x, 0.95, 0), metal);
    }
    box(scene, root, "barrier-beam", 4, 0.32, 0.25, new Vector3(0, 1.25, 0), warm);
  } else if (asset === "snez-mailbox") {
    box(scene, root, "mail-post", 0.24, 2, 0.24, new Vector3(0, 1, 0), metal);
    box(scene, root, "mail-box", 1.2, 1.1, 0.8, new Vector3(0, 2.1, 0), warm);
  } else if (asset === "snez-frozen-fountain") {
    const base = MeshBuilder.CreateCylinder(`${root.name}-base`, { height: 0.6, diameter: 6, tessellation: 16 }, scene);
    base.parent = root;
    base.position.y = 0.3;
    base.material = metal;
    const statue = MeshBuilder.CreateCylinder(`${root.name}-statue`, { height: 5.2, diameterTop: 0.4, diameterBottom: 1.8, tessellation: 8 }, scene);
    statue.parent = root;
    statue.position.y = 3.1;
    statue.material = warm;
  } else {
    const count = asset === "snez-luggage-stack" ? 4 : 5;
    for (let index = 0; index < count; index += 1) {
      box(scene, root, "stack", 1.3 + (index % 2) * 0.5, 0.8 + (index % 3) * 0.2, 1 + (index % 2) * 0.4, new Vector3((index % 2) * 1.1 - 0.5, 0.4 + Math.floor(index / 2) * 0.82, (index % 3) * 0.3), index % 2 ? metal : wood);
    }
  }
}

function createFirFallback(scene: Scene, root: TransformNode, asset: string): void {
  const trunk = sharedMaterial(scene, "snez-fir-trunk", new Color3(0.14, 0.12, 0.13));
  const needles = sharedMaterial(scene, "snez-fir-needles", new Color3(0.08, 0.24, 0.26));
  const snow = sharedMaterial(scene, "snez-fir-snow", new Color3(0.85, 0.93, 0.97));
  const height = asset.endsWith("-a") ? 10 : asset.endsWith("-b") ? 8.5 : 6.8;
  const stem = MeshBuilder.CreateCylinder(`${root.name}-trunk`, { height, diameterTop: 0.25, diameterBottom: 0.65, tessellation: 7 }, scene);
  stem.parent = root;
  stem.position.y = height * 0.5;
  stem.material = trunk;
  for (let tier = 0; tier < 5; tier += 1) {
    const crown = MeshBuilder.CreateCylinder(
      `${root.name}-crown-${tier}`,
      {
        height: 2.6,
        diameterTop: 0,
        diameterBottom: 5.2 - tier * 0.72,
        tessellation: 9
      },
      scene
    );
    crown.parent = root;
    crown.position.y = 3.2 + tier * 1.42;
    crown.material = tier % 2 === 0 ? snow : needles;
  }
}

function createNatureFallback(scene: Scene, root: TransformNode, asset: string): void {
  const ice = sharedMaterial(
    scene,
    "snez-nature-ice",
    new Color3(0.18, 0.62, 0.84),
    new Color3(0.025, 0.15, 0.24)
  );
  const rock = sharedMaterial(scene, "snez-nature-rock", new Color3(0.28, 0.37, 0.44));
  const snow = sharedMaterial(scene, "snez-nature-snow", new Color3(0.86, 0.93, 0.97));
  if (asset === "snez-frost-bush") {
    for (let index = 0; index < 7; index += 1) {
      const branch = MeshBuilder.CreateCylinder(`${root.name}-branch-${index}`, { height: 1.8, diameter: 0.08, tessellation: 5 }, scene);
      branch.parent = root;
      branch.position.set(Math.sin(index) * 0.6, 0.8, Math.cos(index) * 0.55);
      branch.rotation.z = (index - 3) * 0.12;
      branch.material = ice;
    }
  } else if (asset === "snez-dead-tree") {
    const trunk = MeshBuilder.CreateCylinder(`${root.name}-dead-trunk`, { height: 7, diameterTop: 0.35, diameterBottom: 1.1, tessellation: 7 }, scene);
    trunk.parent = root;
    trunk.position.y = 3.5;
    trunk.material = rock;
    for (const side of [-1, 1]) {
      const branch = MeshBuilder.CreateCylinder(`${root.name}-dead-branch-${side}`, { height: 4, diameterTop: 0.15, diameterBottom: 0.45, tessellation: 6 }, scene);
      branch.parent = root;
      branch.position.set(side * 1.2, 5.7, 0);
      branch.rotation.z = side * 0.75;
      branch.material = rock;
    }
  } else if (asset === "snez-ice-crystals") {
    for (let index = 0; index < 7; index += 1) {
      const crystal = MeshBuilder.CreateCylinder(`${root.name}-crystal-${index}`, { height: 1.8 + (index % 3), diameterTop: 0, diameterBottom: 0.65, tessellation: 6 }, scene);
      crystal.parent = root;
      crystal.position.set(Math.sin(index * 1.7) * 1.2, crystal.getBoundingInfo().boundingBox.extendSize.y, Math.cos(index * 1.7) * 1.2);
      crystal.rotation.z = (index - 3) * 0.08;
      crystal.material = ice;
    }
  } else if (asset === "snez-frozen-reeds") {
    for (let index = 0; index < 14; index += 1) {
      const reed = MeshBuilder.CreateCylinder(`${root.name}-reed-${index}`, { height: 1.1 + (index % 4) * 0.25, diameter: 0.035, tessellation: 4 }, scene);
      reed.parent = root;
      reed.position.set(Math.sin(index * 2.1) * 1.8, 0.65, Math.cos(index * 1.7) * 1.1);
      reed.material = ice;
    }
  } else {
    const boulder = MeshBuilder.CreateIcoSphere(
      `${root.name}-mass`,
      { radius: asset === "snez-snowdrift" ? 2.7 : 2.1, subdivisions: 2 },
      scene
    );
    boulder.parent = root;
    boulder.position.y = asset === "snez-snowdrift" ? 0.25 : 1.2;
    boulder.scaling.set(1.45, asset === "snez-snowdrift" ? 0.28 : 0.75, 0.92);
    boulder.material = asset === "snez-glacier-boulder" ? ice : asset === "snez-snowdrift" ? snow : rock;
  }
}

function createAurora(
  scene: Scene,
  root: TransformNode,
  texture?: Texture
): AuroraRibbon[] {
  const colors = [
    new Color3(0.1, 0.95, 0.72),
    new Color3(0.23, 0.66, 1),
    new Color3(0.68, 0.28, 1)
  ];
  return colors.map((color, ribbonIndex) => {
    const paths: Vector3[][] = [[], []];
    for (let index = 0; index < 34; index += 1) {
      const x = -150 + index * 9.2;
      const z = -55 + ribbonIndex * 42 + Math.sin(index * 0.22) * 18;
      const y = 76 + ribbonIndex * 7 + Math.sin(index * 0.35 + ribbonIndex) * 6;
      paths[0]?.push(new Vector3(x, y, z));
      paths[1]?.push(new Vector3(x, y + 15 + Math.sin(index * 0.19) * 5, z + 2));
    }
    const mesh = MeshBuilder.CreateRibbon(
      `snezhnaya-aurora-${ribbonIndex}`,
      { pathArray: paths, sideOrientation: Mesh.DOUBLESIDE, updatable: true },
      scene
    );
    mesh.parent = root;
    mesh.isPickable = false;
    const material = new StandardMaterial(`snezhnaya-aurora-material-${ribbonIndex}`, scene);
    material.diffuseColor = Color3.Black();
    material.emissiveColor = color;
    material.alpha = 0.2;
    material.backFaceCulling = false;
    material.disableLighting = true;
    if (texture) {
      const clone = texture.clone();
      clone.hasAlpha = true;
      clone.uScale = 0.5;
      clone.vScale = 0.5;
      material.opacityTexture = clone;
    }
    mesh.material = material;
    return {
      mesh,
      basePositions: [...(mesh.getVerticesData(VertexBuffer.PositionKind) ?? [])],
      phase: ribbonIndex * 1.7
    };
  });
}

function animateAurora(ribbons: AuroraRibbon[], elapsed: number): void {
  ribbons.forEach((ribbon, ribbonIndex) => {
    const positions = ribbon.mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!positions) return;
    for (let index = 0; index < positions.length; index += 3) {
      positions[index] = (ribbon.basePositions[index] ?? 0) +
        Math.sin(elapsed * 0.09 + index * 0.013 + ribbon.phase) * 1.2;
      positions[index + 1] = (ribbon.basePositions[index + 1] ?? 0) +
        Math.sin(elapsed * 0.31 + index * 0.025 + ribbon.phase) * 2.4;
      positions[index + 2] = (ribbon.basePositions[index + 2] ?? 0) +
        Math.sin(elapsed * 0.14 + index * 0.019 + ribbonIndex) * 1.5;
    }
    ribbon.mesh.updateVerticesData(VertexBuffer.PositionKind, positions, false, false);
    if (ribbon.mesh.material instanceof StandardMaterial) {
      ribbon.mesh.material.alpha =
        0.17 + Math.sin(elapsed * 0.22 + ribbon.phase) * 0.035;
    }
  });
}

function animateDecor(
  entries: DecorEntry[],
  elapsed: number,
  deltaSeconds: number
): void {
  entries.forEach((entry, index) => {
    if (!entry.root.isEnabled()) return;
    const wave = Math.sin(elapsed * 1.2 + index * 0.73);
    if (entry.animation === "wind") {
      entry.root.rotationQuaternion = entry.baseRotation.multiply(
        Quaternion.FromEulerAngles(
          wave * 0.012,
          0,
          wave * 0.016
        )
      );
    } else if (entry.animation === "pulse") {
      const scale = entry.placement.scale * (1 + wave * 0.018);
      entry.root.scaling.setAll(scale);
    } else if (entry.animation === "clock") {
      entry.root.getChildMeshes(false).forEach((mesh) => {
        if ((mesh.metadata as { clockHand?: boolean } | null)?.clockHand) {
          mesh.rotation.z -= deltaSeconds * 0.08;
        }
      });
    } else if (entry.animation === "crane") {
      entry.root.getChildMeshes(false).forEach((mesh) => {
        if ((mesh.metadata as { craneArm?: boolean } | null)?.craneArm) {
          mesh.rotation.y = wave * 0.16;
        }
      });
    } else if (entry.animation === "signal") {
      entry.root.scaling.y = entry.placement.scale * (1 + Math.max(0, wave) * 0.01);
    } else if (entry.animation === "flame") {
      entry.root.getChildMeshes(false).forEach((mesh) => {
        if (mesh.name.includes("flame")) {
          mesh.scaling.y = 1.4 + Math.max(0, wave) * 0.55;
        }
      });
    }
  });
}

function decorAnimation(asset: string): DecorEntry["animation"] {
  if (asset.startsWith("snez-fir") || asset === "snez-frost-bush" || asset === "snez-frozen-reeds") return "wind";
  if (asset === "snez-ice-crystals") return "pulse";
  if (asset === "snez-clock-tower") return "clock";
  if (asset === "snez-cargo-crane") return "crane";
  if (asset === "snez-rail-signal") return "signal";
  if (asset === "snez-brazier") return "flame";
  return "none";
}

function createSnowSystems(
  scene: Scene,
  texture?: Texture
): { city: ParticleSystem; blizzard: ParticleSystem } {
  const particleTexture = texture?.clone() ?? createSnowTexture(scene);
  if (texture) {
    particleTexture.uScale = 0.5;
    particleTexture.vScale = 0.5;
    particleTexture.uOffset = 0.5;
  }
  const city = new ParticleSystem("snezhnaya-city-snow", 900, scene);
  city.particleTexture = particleTexture;
  city.color1 = new Color4(0.94, 0.98, 1, 0.86);
  city.color2 = new Color4(0.68, 0.83, 0.94, 0.5);
  city.minSize = 0.035;
  city.maxSize = 0.15;
  city.minLifeTime = 2.5;
  city.maxLifeTime = 5.5;
  city.minEmitBox.set(-18, 7, -18);
  city.maxEmitBox.set(18, 12, 18);
  city.direction1.set(-0.6, -1.7, -0.3);
  city.direction2.set(0.4, -0.9, 0.4);
  city.gravity.set(0.04, -0.22, 0);
  city.emitRate = 145;

  const blizzard = new ParticleSystem("snezhnaya-tundra-blizzard", 1700, scene);
  blizzard.particleTexture = particleTexture.clone();
  blizzard.color1 = new Color4(0.9, 0.97, 1, 0.72);
  blizzard.color2 = new Color4(0.55, 0.72, 0.86, 0.3);
  blizzard.minSize = 0.035;
  blizzard.maxSize = 0.19;
  blizzard.minLifeTime = 0.9;
  blizzard.maxLifeTime = 2.2;
  blizzard.minEmitBox.set(-20, 4, -14);
  blizzard.maxEmitBox.set(20, 13, 14);
  blizzard.direction1.set(-8, -1.2, -2);
  blizzard.direction2.set(-12, 0.5, 2);
  blizzard.gravity.set(-0.6, -0.1, 0);
  blizzard.emitRate = 520;
  return { city, blizzard };
}

function updateSnow(
  systems: { city: ParticleSystem; blizzard: ParticleSystem },
  playerPosition: Vector3,
  weather: SnezhnayaWorldDiagnostics["weather"] | QuestWeatherMode,
  profile: RenderQualityProfile
): void {
  systems.city.emitter = playerPosition.add(new Vector3(0, 8, 0));
  systems.blizzard.emitter = playerPosition.add(new Vector3(10, 7, 0));
  const blizzard = weather === "tundra-blizzard" || weather === "whiteout";
  if (blizzard && !systems.blizzard.isStarted()) systems.blizzard.start();
  if (!blizzard && systems.blizzard.isStarted()) systems.blizzard.stop();
  systems.city.emitRate = Math.round(
    (
      weather === "city-flurry"
        ? 190
        : weather === "whiteout"
          ? 60
          : weather === "clear" || weather === "aurora"
            ? 35
            : 95
    ) * profile.particleDensity
  );
  systems.blizzard.emitRate = Math.round(520 * profile.particleDensity);
}

function createSnowTexture(scene: Scene): DynamicTexture {
  const texture = new DynamicTexture("snezhnaya-snowflake", 64, scene, false);
  const context = texture.getContext();
  const gradient = context.createRadialGradient(32, 32, 1, 32, 32, 29);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.34, "rgba(230,246,255,0.9)");
  gradient.addColorStop(1, "rgba(220,240,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  texture.hasAlpha = true;
  texture.update(false);
  return texture;
}

function box(
  scene: Scene,
  parent: TransformNode,
  name: string,
  width: number,
  height: number,
  depth: number,
  position: Vector3,
  material: StandardMaterial
): Mesh {
  const mesh = MeshBuilder.CreateBox(
    `${parent.name}-${name}`,
    { width, height, depth },
    scene
  );
  mesh.parent = parent;
  mesh.position.copyFrom(position);
  mesh.material = material;
  return mesh;
}

function sharedMaterial(
  scene: Scene,
  name: string,
  diffuse: Color3,
  emissive = Color3.Black()
): StandardMaterial {
  const existing = scene.getMaterialByName(name);
  if (existing instanceof StandardMaterial) return existing;
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = diffuse;
  material.emissiveColor = emissive;
  material.specularColor = diffuse.scale(0.2);
  material.roughness = 0.8;
  return material;
}

function windowMaterial(scene: Scene, variant: number): StandardMaterial {
  const name = `snez-building-window-${variant % 4}`;
  const existing = scene.getMaterialByName(name);
  if (existing instanceof StandardMaterial) return existing;
  const material = sharedMaterial(
    scene,
    name,
    new Color3(0.88, 0.52, 0.18),
    new Color3(0.68, 0.26, 0.035)
  );
  const atlas = scene.textures.find((texture) =>
    texture.name.includes("snezhnaya-window-atlas")
  );
  if (atlas instanceof Texture) {
    const cell = atlas.clone();
    cell.hasAlpha = true;
    cell.uScale = 0.25;
    cell.vScale = 0.25;
    cell.uOffset = (variant % 4) * 0.25;
    cell.vOffset = Math.floor((variant % 8) / 4) * 0.25;
    material.diffuseTexture = cell;
    material.opacityTexture = cell;
    material.useAlphaFromDiffuseTexture = true;
  }
  return material;
}

function lowestSurfaceAround(x: number, z: number, radius: number): number {
  let lowest = snezhnayaSurfaceHeight(x, z);
  for (let index = 0; index < 16; index += 1) {
    const angle = (index / 16) * Math.PI * 2;
    lowest = Math.min(
      lowest,
      snezhnayaSurfaceHeight(
        x + Math.cos(angle) * radius,
        z + Math.sin(angle) * radius
      )
    );
  }
  return lowest;
}
