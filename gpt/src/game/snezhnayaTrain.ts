import {
  Color3,
  Color4,
  Curve3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  Quaternion,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3
} from "@babylonjs/core";
import type { AbstractMesh, AssetContainer, Scene } from "@babylonjs/core";
import type { RuntimeAssets } from "../core/contracts";
import { normalizeModelHierarchy } from "./modelNormalization";
import { snezhnayaSurfaceHeight } from "./snezhnayaLayout";

export type TrainMotionState = "approach" | "dwell" | "depart" | "cruise";

export interface TrainInteraction {
  action: "board" | "exit";
  anchor?: TransformNode;
  position?: Vector3;
}

export interface SnezhnayaTrainBuild {
  renderMeshes: AbstractMesh[];
  shadowCasters: AbstractMesh[];
  seatAnchor: TransformNode;
  setEnabled: (enabled: boolean) => void;
  setPassenger: (aboard: boolean) => void;
  interactionLabel: (playerPosition: Vector3, aboard: boolean) => string | undefined;
  interact: (playerPosition: Vector3, aboard: boolean) => TrainInteraction | undefined;
  update: (deltaSeconds: number) => void;
  dispose: () => void;
  readonly state: TrainMotionState;
  readonly passengers: number;
  readonly particles: number;
  readonly routeSamples: number;
  readonly independentCarriages: boolean;
}

interface RouteSample {
  position: Vector3;
  tangent: Vector3;
}

const DWELL_SECONDS = 8;
const CRUISE_SPEED = 13.5;
export const SNEZHNAYA_RAIL_HEIGHT = 0.16;
const RAIL_RADIUS = 0.075;

export function buildSnezhnayaTrain(
  scene: Scene,
  assets: RuntimeAssets,
  parent: TransformNode,
  particleTexture?: Texture
): SnezhnayaTrainBuild {
  const route = createRoute();
  const track = createTrack(scene, route.points, parent);
  const trainRoot = new TransformNode("snezhnaya-train", scene);
  trainRoot.parent = parent;
  trainRoot.rotationQuaternion = Quaternion.Identity();

  const locomotive = new TransformNode("snezhnaya-locomotive-root", scene);
  locomotive.parent = trainRoot;
  instantiateVehicle(
    scene,
    locomotive,
    assets.containers.get("snez-locomotive"),
    "locomotive"
  );

  const carriageA = new TransformNode("snezhnaya-carriage-a", scene);
  carriageA.parent = parent;
  instantiateVehicle(
    scene,
    carriageA,
    assets.containers.get("snez-passenger-carriage"),
    "carriage"
  );

  const carriageB = new TransformNode("snezhnaya-carriage-b", scene);
  carriageB.parent = parent;
  instantiateVehicle(
    scene,
    carriageB,
    assets.containers.get("snez-passenger-carriage"),
    "carriage"
  );

  const seatAnchor = new TransformNode("snezhnaya-train-seat", scene);
  seatAnchor.parent = carriageA;
  seatAnchor.position.set(0, 1.2, -0.3);

  const steam = createSteam(scene, particleTexture);
  steam.emitter = locomotive.getChildMeshes(false)[0] ?? trainRoot.position;
  steam.createSphereEmitter(0.35);

  const stopDistances = [
    route.closestDistance(new Vector3(24, 0, 2)),
    route.closestDistance(new Vector3(70, 0, -51))
  ];
  let nextStopIndex = 0;
  let distance = stopDistances[0] ?? 0;
  let dwell = DWELL_SECONDS * 0.45;
  let speed = 0;
  let motionState: TrainMotionState = "dwell";
  let passenger = false;
  let enabled = false;
  const trainMeshes = [
    ...trainRoot.getChildMeshes(false),
    ...carriageA.getChildMeshes(false),
    ...carriageB.getChildMeshes(false)
  ];
  const renderMeshes = [...track, ...trainMeshes];

  const placeVehicle = (
    root: TransformNode,
    routeDistance: number,
    deltaSeconds: number,
    snap: boolean
  ): void => {
    const sample = route.sample(routeDistance);
    root.position.copyFrom(sample.position);
    root.position.y += RAIL_RADIUS;
    const target = Quaternion.FromEulerAngles(
      0,
      Math.atan2(sample.tangent.x, sample.tangent.z),
      0
    );
    root.rotationQuaternion =
      snap || !root.rotationQuaternion
        ? target
        : Quaternion.Slerp(
            root.rotationQuaternion,
            target,
            1 - Math.exp(-12 * deltaSeconds)
          );
    root.computeWorldMatrix(true);
  };
  const placeTrain = (deltaSeconds = 0, snap = false): void => {
    placeVehicle(trainRoot, distance, deltaSeconds, snap);
    placeVehicle(carriageA, distance - 8.4, deltaSeconds, snap);
    placeVehicle(carriageB, distance - 16.8, deltaSeconds, snap);
  };
  placeTrain(0, true);
  parent.setEnabled(false);
  steam.stop();

  return {
    renderMeshes,
    shadowCasters: trainMeshes,
    seatAnchor,
    setEnabled(next) {
      enabled = next;
      parent.setEnabled(next);
      if (next) steam.start();
      else steam.stop();
    },
    setPassenger(aboard) {
      passenger = aboard;
    },
    interactionLabel(playerPosition, aboard) {
      if (aboard) {
        return motionState === "dwell" ? "F · Descendre du train" : undefined;
      }
      return canBoard(playerPosition, trainRoot.position, motionState)
        ? "F · Monter dans le train panoramique"
        : undefined;
    },
    interact(playerPosition, aboard) {
      if (aboard && motionState === "dwell") {
        const sample = route.sample(distance);
        const side = new Vector3(sample.tangent.z, 0, -sample.tangent.x).normalize();
        const position = trainRoot.position.add(side.scale(4.4));
        position.y = snezhnayaSurfaceHeight(position.x, position.z);
        return { action: "exit", position };
      }
      if (!aboard && canBoard(playerPosition, trainRoot.position, motionState)) {
        return { action: "board", anchor: seatAnchor };
      }
      return undefined;
    },
    update(deltaSeconds) {
      if (!enabled) return;
      if (motionState === "dwell") {
        dwell = Math.max(0, dwell - deltaSeconds);
        speed = 0;
        if (dwell === 0) {
          motionState = "depart";
          nextStopIndex = (nextStopIndex + 1) % stopDistances.length;
        }
      } else {
        const nextStop = stopDistances[nextStopIndex] ?? 0;
        const remaining = forwardDistance(distance, nextStop, route.length);
        const targetSpeed = remaining < 38
          ? Math.max(2.2, Math.sqrt(Math.max(0, remaining) * 6))
          : CRUISE_SPEED;
        speed = approach(speed, targetSpeed, deltaSeconds * 5.4);
        distance = wrapDistance(distance + speed * deltaSeconds, route.length);
        if (remaining <= Math.max(0.7, speed * deltaSeconds + 0.2)) {
          distance = nextStop;
          dwell = DWELL_SECONDS;
          speed = 0;
          motionState = "dwell";
        } else if (remaining < 38) {
          motionState = "approach";
        } else if (forwardDistance(nextStop, distance, route.length) < 28) {
          motionState = "depart";
        } else {
          motionState = "cruise";
        }
      }
      placeTrain(deltaSeconds);
      steam.emitRate = motionState === "dwell" ? 18 : 54;
      steam.minEmitPower = motionState === "dwell" ? 0.3 : 0.7;
      [locomotive, carriageA, carriageB].forEach((vehicle) => {
        vehicle.getChildMeshes(false).forEach((mesh, index) => {
          if (!mesh.name.toLowerCase().includes("wheel")) return;
          mesh.rotation.x +=
            deltaSeconds * speed * (index % 2 === 0 ? 1 : -1);
        });
      });
    },
    dispose() {
      steam.particleTexture?.dispose();
      steam.dispose();
      parent.dispose(false, false);
    },
    get state() {
      return motionState;
    },
    get passengers() {
      return passenger ? 1 : 0;
    },
    get particles() {
      return enabled ? steam.getActiveCount() : 0;
    },
    get routeSamples() {
      return route.points.length;
    },
    get independentCarriages() {
      return carriageA.parent === parent && carriageB.parent === parent;
    }
  };
}

function createRoute(): {
  points: Vector3[];
  length: number;
  sample: (distance: number) => RouteSample;
  closestDistance: (target: Vector3) => number;
} {
  const control = [
    new Vector3(24, 0, 2),
    new Vector3(50, 0, -8),
    new Vector3(78, 0, -30),
    new Vector3(70, 0, -51),
    new Vector3(43, 0, -78),
    new Vector3(2, 0, -91),
    new Vector3(-39, 0, -79),
    new Vector3(-75, 0, -57),
    new Vector3(-94, 0, -20),
    new Vector3(-84, 0, 24),
    new Vector3(-57, 0, 59),
    new Vector3(-21, 0, 82),
    new Vector3(28, 0, 84),
    new Vector3(65, 0, 62),
    new Vector3(84, 0, 31),
    new Vector3(65, 0, 5)
  ];
  const points = Curve3.CreateCatmullRomSpline(control, 32, true)
    .getPoints()
    .map((point) => new Vector3(
      point.x,
      snezhnayaSurfaceHeight(point.x, point.z) + SNEZHNAYA_RAIL_HEIGHT,
      point.z
    ));
  if (points.length > 0) points.push(points[0]?.clone() ?? Vector3.Zero());
  const cumulative = [0];
  for (let index = 1; index < points.length; index += 1) {
    cumulative.push(
      (cumulative[index - 1] ?? 0) +
        Vector3.Distance(points[index - 1] ?? Vector3.Zero(), points[index] ?? Vector3.Zero())
    );
  }
  const length = cumulative[cumulative.length - 1] ?? 1;

  const samplePosition = (rawDistance: number): Vector3 => {
    const normalized = wrapDistance(rawDistance, length);
    let index = 1;
    while (index < cumulative.length - 1 && (cumulative[index] ?? 0) < normalized) {
      index += 1;
    }
    const fromDistance = cumulative[index - 1] ?? 0;
    const toDistance = cumulative[index] ?? length;
    const amount = (normalized - fromDistance) / Math.max(0.0001, toDistance - fromDistance);
    const from = points[index - 1] ?? Vector3.Zero();
    const to = points[index] ?? from;
    return Vector3.Lerp(from, to, amount);
  };

  const sample = (rawDistance: number): RouteSample => {
    const position = samplePosition(rawDistance);
    const tangent = samplePosition(rawDistance + 0.55)
      .subtract(samplePosition(rawDistance - 0.55))
      .normalize();
    return {
      position,
      tangent
    };
  };

  const closestDistance = (target: Vector3): number => {
    let nearest = 0;
    let nearestSquared = Number.POSITIVE_INFINITY;
    points.forEach((point, index) => {
      const squared = Vector3.DistanceSquared(point, target);
      if (squared < nearestSquared) {
        nearestSquared = squared;
        nearest = cumulative[index] ?? 0;
      }
    });
    return nearest;
  };
  return { points, length, sample, closestDistance };
}

function createTrack(
  scene: Scene,
  path: readonly Vector3[],
  parent: TransformNode
): AbstractMesh[] {
  const railMaterial = new StandardMaterial("snezhnaya-rail-metal", scene);
  railMaterial.diffuseColor = new Color3(0.12, 0.18, 0.24);
  railMaterial.specularColor = new Color3(0.42, 0.56, 0.66);
  const sleeperMaterial = new StandardMaterial("snezhnaya-rail-sleeper", scene);
  sleeperMaterial.diffuseColor = new Color3(0.18, 0.16, 0.17);
  sleeperMaterial.specularColor = new Color3(0.04, 0.05, 0.06);

  const left: Vector3[] = [];
  const right: Vector3[] = [];
  path.forEach((point, index) => {
    const previous = path[Math.max(0, index - 1)] ?? point;
    const next = path[Math.min(path.length - 1, index + 1)] ?? point;
    const tangent = next.subtract(previous).normalize();
    const side = new Vector3(tangent.z, 0, -tangent.x).normalize();
    left.push(point.add(side.scale(0.82)));
    right.push(point.subtract(side.scale(0.82)));
  });
  const railA = MeshBuilder.CreateTube(
    "snezhnaya-rail-left",
    { path: left, radius: 0.075, tessellation: 6, cap: Mesh.CAP_ALL },
    scene
  );
  const railB = MeshBuilder.CreateTube(
    "snezhnaya-rail-right",
    { path: right, radius: 0.075, tessellation: 6, cap: Mesh.CAP_ALL },
    scene
  );
  railA.parent = parent;
  railB.parent = parent;
  railA.material = railMaterial;
  railB.material = railMaterial;

  const sleeper = MeshBuilder.CreateBox(
    "snezhnaya-rail-sleepers",
    { width: 2.25, height: 0.12, depth: 0.26 },
    scene
  );
  sleeper.parent = parent;
  sleeper.material = sleeperMaterial;
  const matrices: number[] = [];
  for (let index = 0; index < path.length - 1; index += 1) {
    const from = path[index] ?? Vector3.Zero();
    const to = path[index + 1] ?? from;
    const segmentLength = Vector3.Distance(from, to);
    const tangent = to.subtract(from).normalize();
    const yaw = Math.atan2(tangent.x, tangent.z);
    for (let offset = 0; offset < segmentLength; offset += 1.35) {
      const point = Vector3.Lerp(from, to, offset / Math.max(0.001, segmentLength));
      Matrix.Compose(
        Vector3.One(),
        Quaternion.FromEulerAngles(0, yaw, 0),
        point.add(new Vector3(0, -0.08, 0))
      ).copyToArray(matrices, matrices.length);
    }
  }
  sleeper.thinInstanceSetBuffer("matrix", new Float32Array(matrices), 16, true);
  return [railA, railB, sleeper];
}

function instantiateVehicle(
  scene: Scene,
  root: TransformNode,
  container: AssetContainer | undefined,
  kind: "locomotive" | "carriage"
): void {
  if (container) {
    const visualRoot = new TransformNode(`snez-${kind}-generated`, scene);
    visualRoot.parent = root;
    const entries = container.instantiateModelsToScene(
      (name) => `snez-${kind}-${name}`,
      false
    );
    entries.rootNodes.forEach((node) => {
      node.parent = visualRoot;
    });
    normalizeModelHierarchy(
      visualRoot,
      kind === "locomotive"
        ? { axis: "x", targetSize: 6.8, yaw: Math.PI / 2 }
        : { axis: "x", targetSize: 7.2, yaw: Math.PI / 2 }
    );
    return;
  }
  const navy = material(scene, "snez-train-navy", new Color3(0.055, 0.11, 0.19));
  const brass = material(scene, "snez-train-brass", new Color3(0.66, 0.46, 0.18));
  const warm = material(
    scene,
    "snez-train-windows",
    new Color3(0.96, 0.62, 0.26),
    new Color3(0.7, 0.28, 0.05)
  );
  if (kind === "locomotive") {
    partBox(scene, root, "body", { width: 3.2, height: 2.3, depth: 6.4 }, new Vector3(0, 1.5, 0), navy);
    const boiler = MeshBuilder.CreateCylinder(
      "snez-locomotive-boiler",
      { height: 4.1, diameter: 1.85, tessellation: 12 },
      scene
    );
    boiler.parent = root;
    boiler.rotation.x = Math.PI / 2;
    boiler.position.set(0, 2.25, 1);
    boiler.material = navy;
    const chimney = MeshBuilder.CreateCylinder(
      "snez-locomotive-chimney",
      { height: 2, diameterTop: 0.9, diameterBottom: 0.54, tessellation: 10 },
      scene
    );
    chimney.parent = root;
    chimney.position.set(0, 3.85, 1.8);
    chimney.material = brass;
  } else {
    partBox(scene, root, "body", { width: 3.3, height: 2.7, depth: 7.2 }, new Vector3(0, 1.65, 0), navy);
    for (const side of [-1, 1]) {
      for (let z = -2.35; z <= 2.35; z += 1.55) {
        partBox(
          scene,
          root,
          "window",
          { width: 0.06, height: 0.82, depth: 0.92 },
          new Vector3(side * 1.67, 2, z),
          warm
        );
      }
    }
  }
  for (const x of [-1.2, 1.2]) {
    for (const z of [-2.2, 2.2]) {
      const wheel = MeshBuilder.CreateCylinder(
        `${root.name}-wheel`,
        { height: 0.28, diameter: 1.15, tessellation: 12 },
        scene
      );
      wheel.parent = root;
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.58, z);
      wheel.material = brass;
    }
  }
}

function partBox(
  scene: Scene,
  parent: TransformNode,
  name: string,
  dimensions: { width: number; height: number; depth: number },
  position: Vector3,
  boxMaterial: StandardMaterial
): Mesh {
  const box = MeshBuilder.CreateBox(`${parent.name}-${name}`, dimensions, scene);
  box.parent = parent;
  box.position.copyFrom(position);
  box.material = boxMaterial;
  return box;
}

function material(
  scene: Scene,
  name: string,
  diffuse: Color3,
  emissive = Color3.Black()
): StandardMaterial {
  const existing = scene.getMaterialByName(name);
  if (existing instanceof StandardMaterial) return existing;
  const result = new StandardMaterial(name, scene);
  result.diffuseColor = diffuse;
  result.emissiveColor = emissive;
  result.specularColor = diffuse.scale(0.35);
  return result;
}

function createSteam(scene: Scene, texture?: Texture): ParticleSystem {
  const system = new ParticleSystem("snezhnaya-train-steam", 120, scene);
  const particleTexture = texture?.clone() ?? createSteamTexture(scene);
  system.particleTexture = particleTexture;
  if (particleTexture instanceof Texture && texture) {
    particleTexture.uScale = 0.5;
    particleTexture.vScale = 0.5;
    particleTexture.uOffset = 0.5;
    particleTexture.vOffset = 0.5;
  }
  system.color1 = new Color4(0.86, 0.93, 0.98, 0.42);
  system.color2 = new Color4(0.62, 0.74, 0.84, 0.16);
  system.colorDead = new Color4(0.5, 0.65, 0.76, 0);
  system.minSize = 0.35;
  system.maxSize = 1.6;
  system.minLifeTime = 0.8;
  system.maxLifeTime = 2.1;
  system.direction1.set(-0.5, 1.2, -0.3);
  system.direction2.set(0.5, 2.3, 0.4);
  system.gravity.set(0, 0.18, 0);
  system.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  system.emitRate = 42;
  return system;
}

function createSteamTexture(scene: Scene): DynamicTexture {
  const texture = new DynamicTexture("snezhnaya-steam-dot", 64, scene, false);
  const context = texture.getContext();
  const gradient = context.createRadialGradient(32, 32, 2, 32, 32, 31);
  gradient.addColorStop(0, "rgba(255,255,255,0.88)");
  gradient.addColorStop(0.55, "rgba(225,240,255,0.35)");
  gradient.addColorStop(1, "rgba(210,230,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  texture.hasAlpha = true;
  texture.update(false);
  return texture;
}

function canBoard(
  playerPosition: Vector3,
  trainPosition: Vector3,
  state: TrainMotionState
): boolean {
  return state === "dwell" && Vector3.DistanceSquared(playerPosition, trainPosition) <= 42;
}

function forwardDistance(from: number, to: number, length: number): number {
  return wrapDistance(to - from, length);
}

function wrapDistance(value: number, length: number): number {
  return ((value % length) + length) % length;
}

function approach(current: number, target: number, amount: number): number {
  if (Math.abs(target - current) <= amount) return target;
  return current + Math.sign(target - current) * amount;
}
