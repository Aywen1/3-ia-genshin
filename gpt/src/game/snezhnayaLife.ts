import {
  AnimationGroup,
  Color3,
  Mesh,
  MeshBuilder,
  Quaternion,
  StandardMaterial,
  TransformNode,
  Vector3
} from "@babylonjs/core";
import type {
  AbstractMesh,
  Bone,
  Node,
  Scene
} from "@babylonjs/core";
import type { RuntimeAssets } from "../core/contracts";
import {
  groundModelHierarchy,
  normalizeModelHierarchy,
  stabilizeAnimationRootMotion
} from "./modelNormalization";
import type { TrainMotionState } from "./snezhnayaTrain";
import { snezhnayaSurfaceHeight } from "./snezhnayaLayout";

export type CitizenState =
  | "idle"
  | "walk"
  | "work"
  | "talk"
  | "warm"
  | "watch_train"
  | "seek_shelter";

interface Citizen {
  root: TransformNode;
  home: Vector3;
  target: Vector3;
  state: CitizenState;
  timer: number;
  phase: number;
  speed: number;
  limbs: Mesh[];
  animations: Map<CitizenState, AnimationGroup>;
  currentAnimation?: AnimationGroup;
  visible: boolean;
}

interface CitizenVisual {
  limbs: Mesh[];
  animations: Map<CitizenState, AnimationGroup>;
}

export interface SnezhnayaLifeBuild {
  renderMeshes: AbstractMesh[];
  shadowCasters: AbstractMesh[];
  setEnabled: (enabled: boolean) => void;
  update: (
    deltaSeconds: number,
    playerPosition: Vector3,
    trainState: TrainMotionState,
    blizzard: boolean
  ) => void;
  applyQuality: (distance: number) => void;
  dispose: () => void;
  readonly activeCitizens: number;
  readonly activeAnimations: number;
  readonly retargetedClips: number;
}

const OUTFIT_COLORS = [
  new Color3(0.11, 0.22, 0.36),
  new Color3(0.24, 0.11, 0.2),
  new Color3(0.13, 0.3, 0.31),
  new Color3(0.38, 0.2, 0.13),
  new Color3(0.22, 0.18, 0.42),
  new Color3(0.16, 0.31, 0.21),
  new Color3(0.31, 0.15, 0.16),
  new Color3(0.18, 0.24, 0.31),
  new Color3(0.4, 0.28, 0.12),
  new Color3(0.1, 0.28, 0.42),
  new Color3(0.36, 0.15, 0.31),
  new Color3(0.22, 0.32, 0.42)
] as const;

const CITIZEN_HOMES = [
  [-16, 20], [-8, 24], [3, 21], [14, 25], [24, 20], [-27, 33],
  [-17, 37], [-7, 34], [7, 38], [19, 36], [29, 41], [-22, 47],
  [-9, 50], [4, 48], [16, 53], [27, 49], [17, 0], [25, -3],
  [33, -4], [41, 2], [51, 11], [49, 21], [61, -47], [70, -51]
] as const;

const CITIZEN_CLIPS: Readonly<Record<CitizenState, string>> = {
  idle: "snez-citizen-idle",
  walk: "snez-citizen-walk",
  work: "snez-citizen-work",
  talk: "snez-citizen-talk",
  warm: "snez-citizen-warm",
  watch_train: "snez-citizen-watch-train",
  seek_shelter: "snez-citizen-seek-shelter"
};

export function buildSnezhnayaLife(
  scene: Scene,
  assets: RuntimeAssets,
  parent: TransformNode
): SnezhnayaLifeBuild {
  const citizens = CITIZEN_HOMES.map(([x, z], index) => {
    const root = new TransformNode(`snezhnaya-citizen-${index}`, scene);
    root.parent = parent;
    const visual = instantiateCitizen(
      scene,
      root,
      assets,
      index % 2 === 0 ? "snez-citizen-female" : "snez-citizen-male",
      index
    );
    const y = snezhnayaSurfaceHeight(x, z);
    const home = new Vector3(x, y, z);
    root.position.copyFrom(home);
    root.rotationQuaternion = Quaternion.FromEulerAngles(0, (index * 1.71) % 6.28, 0);
    root.setEnabled(false);
    const citizen: Citizen = {
      root,
      home,
      target: home.clone(),
      state: initialState(index),
      timer: 3.5 + (index % 7) * 1.1,
      phase: index * 0.71,
      speed: 0,
      limbs: visual.limbs,
      animations: visual.animations,
      currentAnimation: undefined,
      visible: false
    };
    setCitizenState(citizen, citizen.state);
    return citizen;
  });
  const renderMeshes = citizens.flatMap((citizen) => citizen.root.getChildMeshes(false));
  let enabled = false;
  let visibilityDistance = 72;
  let activeCitizens = 0;
  let activeAnimations = 0;
  let logicElapsed = 0;
  let elapsed = 0;

  return {
    renderMeshes,
    shadowCasters: renderMeshes,
    setEnabled(next) {
      enabled = next;
      parent.setEnabled(next);
      if (!next) {
        citizens.forEach((citizen) => {
          citizen.currentAnimation?.stop(true);
          citizen.visible = false;
        });
      }
    },
    update(deltaSeconds, playerPosition, trainState, blizzard) {
      if (!enabled) return;
      elapsed += deltaSeconds;
      logicElapsed += deltaSeconds;
      const runLogic = logicElapsed >= 0.2;
      if (runLogic) logicElapsed = 0;
      activeCitizens = 0;
      activeAnimations = 0;
      citizens.forEach((citizen, index) => {
        const distanceSquared = Vector3.DistanceSquared(citizen.root.position, playerPosition);
        const visible = distanceSquared <= visibilityDistance * visibilityDistance;
        setCitizenVisibility(citizen, visible);
        if (!visible) {
          if (runLogic) simulateOffscreen(citizen, logicElapsed + 0.2);
          return;
        }
        activeCitizens += 1;
        if (citizen.currentAnimation?.isPlaying) activeAnimations += 1;
        if (runLogic) {
          citizen.timer -= 0.2;
          if (citizen.timer <= 0) {
            chooseState(citizen, index, trainState, blizzard, elapsed);
          }
        }
        animateCitizen(citizen, deltaSeconds, elapsed);
      });
    },
    applyQuality(distance) {
      visibilityDistance = Math.max(44, distance);
    },
    dispose() {
      parent.dispose(false, false);
    },
    get activeCitizens() {
      return activeCitizens;
    },
    get activeAnimations() {
      return activeAnimations;
    },
    get retargetedClips() {
      return Math.min(...citizens.map((citizen) => citizen.animations.size));
    }
  };
}

function instantiateCitizen(
  scene: Scene,
  root: TransformNode,
  assets: RuntimeAssets,
  modelId: string,
  index: number
): CitizenVisual {
  const visualRoot = new TransformNode(`${root.name}-visual`, scene);
  visualRoot.parent = root;
  const container = assets.containers.get(modelId);
  if (container) {
    const entries = container.instantiateModelsToScene(
      (name) => `${root.name}-${name}`,
      false
    );
    entries.rootNodes.forEach((node) => {
      node.parent = visualRoot;
    });
    entries.animationGroups.forEach((animation) => animation.stop());
    normalizeModelHierarchy(visualRoot, { axis: "y", targetSize: 1.72 });

    const targets = collectCitizenTargets(root, entries.rootNodes, entries.skeletons);
    const animations = new Map<CitizenState, AnimationGroup>();
    (Object.entries(CITIZEN_CLIPS) as Array<[CitizenState, string]>).forEach(
      ([state, assetId]) => {
        const source = assets.containers.get(assetId)?.animationGroups[0];
        if (!source) return;
        const clone = source.clone(
          `${root.name}-${state}`,
          (target) => targets.get(target.name) ?? null,
          true,
          true
        );
        if (clone.targetedAnimations.length === 0) {
          clone.dispose();
          return;
        }
        if (
          clone.targetedAnimations.length !== source.targetedAnimations.length
        ) {
          console.warn(
            `Animation mapping ${root.name}/${state}: ` +
              `${clone.targetedAnimations.length}/${source.targetedAnimations.length} tracks`
          );
        }
        clone.enableBlending = true;
        clone.blendingSpeed = 0.08;
        stabilizeAnimationRootMotion(clone, { maxVerticalDelta: 2.5 });
        clone.stop();
        animations.set(state, clone);
      }
    );
    return { limbs: [], animations };
  }
  const coat = getMaterial(scene, `snez-coat-${index % OUTFIT_COLORS.length}`, OUTFIT_COLORS[index % OUTFIT_COLORS.length] ?? Color3.Gray());
  const fur = getMaterial(scene, "snez-citizen-fur", new Color3(0.76, 0.82, 0.85));
  const skin = getMaterial(scene, "snez-citizen-skin", new Color3(0.84, 0.61, 0.48));
  const dark = getMaterial(scene, "snez-citizen-dark", new Color3(0.08, 0.1, 0.14));

  const body = MeshBuilder.CreateCylinder(
    `${root.name}-coat`,
    { height: 0.92, diameterTop: 0.38, diameterBottom: 0.62, tessellation: 8 },
    scene
  );
  body.parent = visualRoot;
  body.position.y = 0.94;
  body.material = coat;
  const collar = MeshBuilder.CreateTorus(
    `${root.name}-fur`,
    { diameter: 0.42, thickness: 0.09, tessellation: 10 },
    scene
  );
  collar.parent = visualRoot;
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.39;
  collar.material = fur;
  const head = MeshBuilder.CreateSphere(
    `${root.name}-head`,
    { diameter: 0.34, segments: 8 },
    scene
  );
  head.parent = visualRoot;
  head.position.y = 1.58;
  head.material = skin;
  const hat = MeshBuilder.CreateCylinder(
    `${root.name}-hat`,
    { height: 0.24, diameterTop: 0.32, diameterBottom: 0.39, tessellation: 8 },
    scene
  );
  hat.parent = visualRoot;
  hat.position.y = 1.78;
  hat.material = index % 3 === 0 ? fur : coat;

  const limbs: Mesh[] = [];
  for (const side of [-1, 1]) {
    const arm = MeshBuilder.CreateCylinder(
      `${root.name}-arm-${side}`,
      { height: 0.72, diameter: 0.14, tessellation: 6 },
      scene
    );
    arm.parent = visualRoot;
    arm.position.set(side * 0.31, 1.03, 0);
    arm.rotation.z = side * 0.14;
    arm.material = coat;
    limbs.push(arm);
    const leg = MeshBuilder.CreateCylinder(
      `${root.name}-leg-${side}`,
      { height: 0.67, diameter: 0.17, tessellation: 6 },
      scene
    );
    leg.parent = visualRoot;
    leg.position.set(side * 0.16, 0.34, 0);
    leg.material = dark;
    limbs.push(leg);
  }
  groundModelHierarchy(visualRoot);
  return { limbs, animations: new Map() };
}

function animateCitizen(citizen: Citizen, deltaSeconds: number, elapsed: number): void {
  const walking = citizen.state === "walk" || citizen.state === "seek_shelter";
  const desiredSpeed = walking ? (citizen.state === "seek_shelter" ? 2.2 : 1.15) : 0;
  citizen.speed += (desiredSpeed - citizen.speed) * (1 - Math.exp(-6 * deltaSeconds));
  if (citizen.speed > 0.04) {
    const offset = citizen.target.subtract(citizen.root.position);
    offset.y = 0;
    if (offset.lengthSquared() < 0.45) {
      citizen.timer = 0;
    } else {
      offset.normalize();
      citizen.root.position.addInPlace(offset.scale(citizen.speed * deltaSeconds));
      citizen.root.position.y = snezhnayaSurfaceHeight(
        citizen.root.position.x,
        citizen.root.position.z
      );
      citizen.root.rotationQuaternion = Quaternion.Slerp(
        citizen.root.rotationQuaternion ?? Quaternion.Identity(),
        Quaternion.FromEulerAngles(0, Math.atan2(offset.x, offset.z), 0),
        1 - Math.exp(-7 * deltaSeconds)
      );
    }
  }
  const stride = Math.sin(elapsed * 7.4 + citizen.phase) * Math.min(0.65, citizen.speed * 0.5);
  citizen.limbs.forEach((limb, index) => {
    const side = index % 2 === 0 ? 1 : -1;
    limb.rotation.x = walking
      ? stride * side
      : citizen.state === "warm"
        ? 0.55 + Math.sin(elapsed * 3 + citizen.phase) * 0.08
        : citizen.state === "talk"
          ? Math.sin(elapsed * 2.8 + index) * 0.28
          : 0;
  });
  citizen.root.position.y =
    snezhnayaSurfaceHeight(citizen.root.position.x, citizen.root.position.z) +
    (Math.sin(elapsed * 2.2 + citizen.phase) + 1) * 0.004;
}

function chooseState(
  citizen: Citizen,
  index: number,
  trainState: TrainMotionState,
  blizzard: boolean,
  elapsed: number
): void {
  if (blizzard && index >= 20) {
    setCitizenState(citizen, "seek_shelter");
    citizen.target.copyFrom(citizen.home).addInPlace(new Vector3(-10, 0, 7));
    citizen.target.y = snezhnayaSurfaceHeight(citizen.target.x, citizen.target.z);
    citizen.timer = 8;
    return;
  }
  if (trainState === "approach" && index >= 16) {
    setCitizenState(citizen, "watch_train");
    citizen.timer = 4.5;
    return;
  }
  const selection = (index * 3 + Math.floor(elapsed / 6)) % 6;
  setCitizenState(
    citizen,
    (["idle", "walk", "work", "talk", "warm", "walk"] as const)[selection] ??
      "idle"
  );
  citizen.timer = 5 + ((index * 7) % 6);
  if (citizen.state === "walk") {
    const angle = index * 1.73 + elapsed * 0.09;
    const radius = 4 + (index % 4) * 1.7;
    citizen.target.set(
      citizen.home.x + Math.cos(angle) * radius,
      0,
      citizen.home.z + Math.sin(angle) * radius
    );
    citizen.target.y = snezhnayaSurfaceHeight(citizen.target.x, citizen.target.z);
  }
}

function simulateOffscreen(citizen: Citizen, deltaSeconds: number): void {
  if (citizen.state !== "walk" && citizen.state !== "seek_shelter") return;
  const direction = citizen.target.subtract(citizen.root.position);
  direction.y = 0;
  if (direction.lengthSquared() < 0.5) return;
  direction.normalize();
  citizen.root.position.addInPlace(direction.scale(citizen.speed * deltaSeconds));
  citizen.root.position.y = snezhnayaSurfaceHeight(
    citizen.root.position.x,
    citizen.root.position.z
  );
}

function initialState(index: number): CitizenState {
  return (["idle", "talk", "walk", "work", "warm"] as const)[index % 5] ?? "idle";
}

function getMaterial(
  scene: Scene,
  name: string,
  color: Color3
): StandardMaterial {
  const existing = scene.getMaterialByName(name);
  if (existing instanceof StandardMaterial) return existing;
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = color;
  material.specularColor = color.scale(0.16);
  material.roughness = 0.88;
  return material;
}

function collectCitizenTargets(
  root: TransformNode,
  rootNodes: Node[],
  skeletons: Array<{ bones: Bone[] }>
): Map<string, Node | Bone> {
  const targets = new Map<string, Node | Bone>();
  const register = (node: Node): void => {
    targets.set(node.name, node);
    targets.set(node.name.replace(`${root.name}-`, ""), node);
  };
  rootNodes.forEach((node) => {
    register(node);
    node.getDescendants(false).forEach(register);
  });
  skeletons.forEach((skeleton) => {
    skeleton.bones.forEach((bone) => {
      if (!targets.has(bone.name)) targets.set(bone.name, bone);
    });
  });
  return targets;
}

function setCitizenState(citizen: Citizen, state: CitizenState): void {
  citizen.state = state;
  const next = citizen.animations.get(state);
  if (next === citizen.currentAnimation) return;
  citizen.currentAnimation?.stop(true);
  citizen.currentAnimation = next;
  if (citizen.visible && next) {
    next.start(true, citizenAnimationSpeed(state));
  }
}

function setCitizenVisibility(citizen: Citizen, visible: boolean): void {
  if (citizen.visible === visible) return;
  citizen.visible = visible;
  citizen.root.setEnabled(visible);
  if (!visible) {
    citizen.currentAnimation?.stop(true);
    return;
  }
  citizen.currentAnimation?.start(
    true,
    citizenAnimationSpeed(citizen.state)
  );
}

function citizenAnimationSpeed(state: CitizenState): number {
  if (state === "walk") return 0.92;
  if (state === "seek_shelter") return 1.18;
  if (state === "warm") return 0.85;
  return 1;
}
