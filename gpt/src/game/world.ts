import {
  Color3,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  PhysicsAggregate,
  PhysicsShapeType,
  PBRMaterial,
  Quaternion,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData
} from "@babylonjs/core";
import type { AbstractMesh, AssetContainer, Scene } from "@babylonjs/core";
import type {
  QuestSnapshot,
  QuestWeatherMode,
  RuntimeAssets
} from "../core/contracts";
import type { WorldRegion } from "../core/contracts";
import type { AdaptiveQuality, RenderQualityProfile } from "../core/quality";
import {
  BRIDGE_CENTER,
  PATH_ELEVATION,
  RAVINES,
  TERRAIN_SUBDIVISIONS,
  WORLD_HALF_EXTENT,
  fromRavineLocal,
  generateDecorPlacements,
  mainPathShape,
  pathInfluence,
  sampleSurface,
  sectorKey,
  streamCenterX,
  streamHalfWidth,
  streamInfluence,
  terrainHeight,
  terrainHeightWithoutRavines,
  waterSurfaceHeight,
  worldSurfaceHeight
} from "./worldLayout";
import type { DecorKind, DecorPlacement, WorldPoint } from "./worldLayout";
import { WorldLife } from "./worldLife";
import { createWorldCollision } from "./worldCollision";
import type { WorldCollision } from "./worldCollision";
import { buildSnezhnayaWorld } from "./snezhnayaWorld";
import type { SnezhnayaWorldBuild } from "./snezhnayaWorld";
import type { TrainInteraction } from "./snezhnayaTrain";
import { buildSpring } from "./spring";
import type { MovementIntent } from "./input";

export { meadowHeight, sampleSurface, worldSurfaceHeight } from "./worldLayout";

export interface WorldDiagnostics {
  activeSectors: number;
  activeDecor: number;
  activeFauna: number;
  birds: number;
  particles: number;
  activeCitizens: number;
  activeCitizenAnimations: number;
  citizenRetargetedClips: number;
  trainState: string;
  trainPassengers: number;
  trainRouteSamples: number;
  trainIndependentCarriages: boolean;
  weather: string;
}

export interface RegionActivation {
  renderMeshes: AbstractMesh[];
  shadowCasters: AbstractMesh[];
  shadowReceivers: AbstractMesh[];
  lightAnchors: TransformNode[];
}

export interface WorldBuild {
  ground: Mesh;
  renderMeshes: AbstractMesh[];
  shadowCasters: AbstractMesh[];
  shadowReceivers: AbstractMesh[];
  sampleHeight: (x: number, z: number) => number;
  collision: WorldCollision;
  triggerSpring: () => void;
  activateSnezhnaya: () => Promise<RegionActivation>;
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
  readonly region: WorldRegion;
  readonly quest?: QuestSnapshot;
  readonly questWeather?: QuestWeatherMode;
  update: (deltaSeconds: number, playerPosition: Vector3) => void;
  dispose: () => void;
  readonly diagnostics: WorldDiagnostics;
}

interface PlacedDecor {
  root: TransformNode;
  sector: string;
  kind: DecorKind;
  baseYaw: number;
  phase: number;
  castsShadow: boolean;
}

const WEST_BRANCH: readonly WorldPoint[] = [
  { x: 2, z: 12 },
  { x: -25, z: 15 },
  { x: -56, z: 15 },
  { x: -84, z: 30 }
];

const EAST_BRANCH: readonly WorldPoint[] = [
  { x: 1, z: 22 },
  { x: 24, z: 31 },
  { x: 48, z: 46 },
  { x: 72, z: 62 }
];

export async function buildWorld(
  scene: Scene,
  assets: RuntimeAssets,
  quality: AdaptiveQuality,
  prepareSnezhnayaAssets: () => Promise<void> = async () => undefined
): Promise<WorldBuild> {
  const ground = createTerrain(scene, assets.textures.get("grass-albedo"));
  ground.receiveShadows = true;
  try {
    new PhysicsAggregate(ground, PhysicsShapeType.MESH, { mass: 0, restitution: 0 }, scene);
  } catch (error) {
    console.warn("Collider Havok du terrain indisponible; contrôleur heightfield actif.", error);
  }

  const paths = createPaths(scene, assets.textures.get("dirt-albedo"));
  const stream = createStream(scene);
  const ravines = createRavines(
    scene,
    assets.textures.get("chasm-surface-atlas") ??
      assets.textures.get("rock-albedo")
  );
  const peaks = createDistantPeaks(scene, assets.textures.get("rock-albedo"));
  const decor = await createDecor(scene, assets);
  const grass = createGrass(scene, assets.textures.get("grass-card"), quality.tuning.grassDensity);
  const wildflowers = createWildflowers(scene, quality.tuning.grassDensity);
  const life = new WorldLife(scene, assets, worldSurfaceHeight);
  const spring = buildSpring(scene, assets);
  const collision = createWorldCollision();
  const shadowCasters = [
    ...ravines,
    ...spring.shadowCasters,
    ...decor
      .filter((entry) => entry.castsShadow)
      .flatMap((entry) => entry.root.getChildMeshes(false)),
    ...life.shadowCasters
  ];
  const shadowReceivers = [
    ground,
    ...paths,
    stream,
    ...ravines,
    grass,
    ...peaks,
    ...spring.renderMeshes,
    ...shadowCasters
  ];
  const renderMeshes = [
    ground,
    ...paths,
    stream,
    ...ravines,
    grass,
    ...wildflowers,
    ...peaks,
    ...spring.renderMeshes,
    ...decor.flatMap((entry) => entry.root.getChildMeshes(false)),
    ...life.shadowCasters
  ];
  let sectorElapsed = Number.POSITIVE_INFINITY;
  let activeSectors = 0;
  let activeDecor = 0;
  let elapsed = 0;
  let profile = quality.tuning;
  let activeRegion: WorldRegion = "meadow";
  let snezhnaya: SnezhnayaWorldBuild | undefined;
  let snezhnayaPromise: Promise<SnezhnayaWorldBuild> | undefined;
  const unsubscribe = quality.onChanged((next) => {
    profile = next;
    grass.thinInstanceCount = Math.floor(grass.metadata.fullInstanceCount * next.grassDensity);
    wildflowers.forEach((flowers) => {
      flowers.thinInstanceCount = Math.floor(
        flowers.metadata.fullInstanceCount * next.grassDensity
      );
    });
    life.applyQuality(next.particleDensity, next.faunaDistance);
    sectorElapsed = Number.POSITIVE_INFINITY;
  });

  const updateSectors = (playerPosition: Vector3): void => {
    if (activeRegion !== "meadow") {
      activeSectors = 0;
      activeDecor = 0;
      return;
    }
    const active = new Set<string>();
    let enabledDecor = 0;
    decor.forEach((entry) => {
      const distance = Math.hypot(
        entry.root.position.x - playerPosition.x,
        entry.root.position.z - playerPosition.z
      );
      const enabled = distance <= decorVisibilityDistance(entry.kind, profile);
      entry.root.setEnabled(enabled);
      if (enabled) {
        enabledDecor += 1;
        active.add(entry.sector);
      }
    });
    activeSectors = active.size;
    activeDecor = enabledDecor;
  };

  updateSectors(Vector3.Zero());

  const setMeadowEnabled = (enabled: boolean): void => {
    [
      ground,
      ...paths,
      stream,
      ...ravines,
      grass,
      ...wildflowers,
      ...peaks,
      ...spring.renderMeshes
    ].forEach((mesh) => mesh.setEnabled(enabled));
    decor.forEach((entry) => entry.root.setEnabled(enabled));
    life.setActive(enabled);
  };

  const prepareSnezhnaya = async (): Promise<SnezhnayaWorldBuild> => {
    if (snezhnaya) return snezhnaya;
    snezhnayaPromise ??= (async () => {
      await prepareSnezhnayaAssets();
      const built = buildSnezhnayaWorld(scene, assets, quality);
      renderMeshes.push(...built.renderMeshes);
      shadowCasters.push(...built.shadowCasters);
      shadowReceivers.push(...built.shadowReceivers);
      snezhnaya = built;
      return built;
    })();
    return await snezhnayaPromise;
  };

  const world: WorldBuild = {
    ground,
    renderMeshes,
    shadowCasters,
    shadowReceivers,
    sampleHeight: collision.sampleGround,
    collision,
    triggerSpring: spring.trigger,
    async activateSnezhnaya() {
      const built = await prepareSnezhnaya();
      if (activeRegion === "snezhnaya") {
        return {
          renderMeshes: built.renderMeshes,
          shadowCasters: built.shadowCasters,
          shadowReceivers: built.shadowReceivers,
          lightAnchors: built.lightAnchors
        };
      }
      activeRegion = "snezhnaya";
      collision.setRegion("snezhnaya");
      setMeadowEnabled(false);
      built.setEnabled(true);
      activeSectors = 0;
      activeDecor = 0;
      return {
        renderMeshes: built.renderMeshes,
        shadowCasters: built.shadowCasters,
        shadowReceivers: built.shadowReceivers,
        lightAnchors: built.lightAnchors
      };
    },
    interactionLabel(playerPosition, aboard) {
      return activeRegion === "snezhnaya"
        ? snezhnaya?.interactionLabel(playerPosition, aboard)
        : undefined;
    },
    interactTrain(playerPosition, aboard) {
      return activeRegion === "snezhnaya"
        ? snezhnaya?.interactTrain(playerPosition, aboard)
        : undefined;
    },
    setTrainPassenger(aboard) {
      snezhnaya?.setTrainPassenger(aboard);
    },
    updateQuest(deltaSeconds, playerPosition, intent, playerKo, damagePlayer) {
      if (activeRegion !== "snezhnaya") return;
      snezhnaya?.updateQuest(
        deltaSeconds,
        playerPosition,
        intent,
        playerKo,
        damagePlayer
      );
    },
    interactQuest(playerPosition) {
      return activeRegion === "snezhnaya"
        ? snezhnaya?.interactQuest(playerPosition) ?? false
        : false;
    },
    update(deltaSeconds, playerPosition) {
      elapsed += deltaSeconds;
      sectorElapsed += deltaSeconds;
      if (activeRegion === "meadow" && sectorElapsed >= 0.25) {
        sectorElapsed = 0;
        updateSectors(playerPosition);
      }
      if (activeRegion === "meadow") {
        animateWorld(decor, grass, stream, elapsed);
        life.update(deltaSeconds, playerPosition);
        spring.update(deltaSeconds);
      } else {
        snezhnaya?.update(deltaSeconds, playerPosition);
      }
    },
    dispose() {
      unsubscribe();
      life.dispose();
      spring.dispose();
      snezhnaya?.dispose();
    },
    get region() {
      return activeRegion;
    },
    get quest() {
      return activeRegion === "snezhnaya" ? snezhnaya?.quest : undefined;
    },
    get questWeather() {
      return activeRegion === "snezhnaya"
        ? snezhnaya?.questWeather
        : undefined;
    },
    get diagnostics() {
      const living = life.diagnostics;
      const polar = snezhnaya?.diagnostics;
      return {
        activeSectors:
          activeRegion === "snezhnaya"
            ? polar?.activeSectors ?? 0
            : activeSectors,
        activeDecor:
          activeRegion === "snezhnaya"
            ? polar?.activeDecor ?? 0
            : activeDecor,
        activeFauna: activeRegion === "snezhnaya" ? 0 : living.activeFauna,
        birds: activeRegion === "snezhnaya" ? 0 : living.birds,
        particles:
          activeRegion === "snezhnaya"
            ? polar?.particles ?? 0
            : living.particles,
        activeCitizens:
          activeRegion === "snezhnaya" ? polar?.activeCitizens ?? 0 : 0,
        activeCitizenAnimations:
          activeRegion === "snezhnaya"
            ? polar?.activeCitizenAnimations ?? 0
            : 0,
        citizenRetargetedClips:
          activeRegion === "snezhnaya"
            ? polar?.citizenRetargetedClips ?? 0
            : 0,
        trainState:
          activeRegion === "snezhnaya" ? polar?.trainState ?? "loading" : "inactive",
        trainPassengers:
          activeRegion === "snezhnaya" ? polar?.trainPassengers ?? 0 : 0,
        trainRouteSamples:
          activeRegion === "snezhnaya" ? polar?.trainRouteSamples ?? 0 : 0,
        trainIndependentCarriages:
          activeRegion === "snezhnaya"
            ? polar?.trainIndependentCarriages ?? false
            : false,
        weather:
          activeRegion === "snezhnaya" ? polar?.weather ?? "calm-snow" : "clear"
      };
    }
  };
  return world;
}

function createTerrain(scene: Scene, albedo?: Texture): Mesh {
  const ground = MeshBuilder.CreateGround(
    "terrain",
    {
      width: WORLD_HALF_EXTENT * 2,
      height: WORLD_HALF_EXTENT * 2,
      subdivisions: TERRAIN_SUBDIVISIONS,
      updatable: false
    },
    scene
  );
  const positions = ground.getVerticesData(VertexBuffer.PositionKind);
  const indices = ground.getIndices();
  if (positions && indices) {
    const colors = new Array<number>((positions.length / 3) * 4);
    for (let index = 0; index < positions.length; index += 3) {
      const x = positions[index] ?? 0;
      const z = positions[index + 2] ?? 0;
      const height = terrainHeight(x, z);
      positions[index + 1] = height;
      const dx = terrainHeight(x + 0.8, z) - terrainHeight(x - 0.8, z);
      const dz = terrainHeight(x, z + 0.8) - terrainHeight(x, z - 0.8);
      const slope = Math.min(1, Math.hypot(dx, dz) * 0.72);
      const rocky = Math.max(slope, Math.min(1, Math.max(0, (height - 7) / 22)));
      const wet = streamInfluence(x, z);
      const grassColor = new Color3(0.94, 1, 0.86);
      const rockColor = new Color3(0.76, 0.82, 0.78);
      const wetColor = new Color3(0.62, 0.82, 0.67);
      const color = Color3.Lerp(
        Color3.Lerp(grassColor, rockColor, rocky * 0.88),
        wetColor,
        wet * 0.58
      );
      const colorOffset = (index / 3) * 4;
      colors[colorOffset] = color.r;
      colors[colorOffset + 1] = color.g;
      colors[colorOffset + 2] = color.b;
      colors[colorOffset + 3] = 1;
    }
    const normals = new Array<number>(positions.length).fill(0);
    VertexData.ComputeNormals(positions, indices, normals);
    ground.setVerticesData(VertexBuffer.PositionKind, positions);
    ground.setVerticesData(VertexBuffer.NormalKind, normals);
    ground.setVerticesData(VertexBuffer.ColorKind, colors);
    ground.useVertexColors = true;
    ground.refreshBoundingInfo();
  }

  const material = new StandardMaterial("meadow-material", scene);
  material.diffuseColor = Color3.White();
  material.ambientColor = new Color3(0.42, 0.49, 0.35);
  material.specularColor = new Color3(0.025, 0.03, 0.02);
  material.roughness = 0.94;
  if (albedo) {
    albedo.uScale = 48;
    albedo.vScale = 48;
    material.diffuseTexture = albedo;
  }
  ground.material = material;
  return ground;
}

function createRavines(scene: Scene, rockAlbedo?: Texture): Mesh[] {
  const rock = new StandardMaterial("ravine-rock", scene);
  rock.diffuseColor = new Color3(0.34, 0.41, 0.48);
  rock.specularColor = new Color3(0.08, 0.11, 0.15);
  rock.emissiveColor = new Color3(0.018, 0.032, 0.05);
  if (rockAlbedo) {
    rock.diffuseTexture = rockAlbedo;
    rockAlbedo.uScale = 5;
    rockAlbedo.vScale = 4;
  }

  const ledgeMaterial = new StandardMaterial("ravine-ledge", scene);
  ledgeMaterial.diffuseColor = new Color3(0.42, 0.49, 0.54);
  ledgeMaterial.specularColor = new Color3(0.06, 0.08, 0.1);

  const crystalMaterial = new StandardMaterial("ravine-crystal", scene);
  crystalMaterial.diffuseColor = new Color3(0.2, 0.68, 0.96);
  crystalMaterial.emissiveColor = new Color3(0.08, 0.42, 0.9);
  crystalMaterial.specularColor = new Color3(0.7, 0.9, 1);

  const meshes: Mesh[] = [];
  RAVINES.forEach((spec, ravineIndex) => {
    const centerTop = terrainHeightWithoutRavines(spec.x, spec.z);
    const centerY = centerTop - spec.depth * 0.5;
    const wallThickness = 0.72;
    const sides: Array<{
      name: string;
      width: number;
      depth: number;
      localX: number;
      localZ: number;
    }> = [
      {
        name: "north",
        width: spec.length,
        depth: wallThickness,
        localX: 0,
        localZ: spec.width * 0.5
      },
      {
        name: "south",
        width: spec.length,
        depth: wallThickness,
        localX: 0,
        localZ: -spec.width * 0.5
      },
      {
        name: "east",
        width: wallThickness,
        depth: spec.width,
        localX: spec.length * 0.5,
        localZ: 0
      },
      {
        name: "west",
        width: wallThickness,
        depth: spec.width,
        localX: -spec.length * 0.5,
        localZ: 0
      }
    ];
    sides.forEach((side) => {
      const point = fromRavineLocal(spec, side.localX, side.localZ);
      const wall = MeshBuilder.CreateBox(
        `${spec.id}-wall-${side.name}`,
        { width: side.width, height: spec.depth + 1.2, depth: side.depth },
        scene
      );
      wall.position.set(point.x, centerY - 0.3, point.z);
      wall.rotation.y = spec.rotation;
      wall.material = rock;
      wall.receiveShadows = true;
      wall.metadata = { climbable: true, ravine: spec.id };
      meshes.push(wall);
      try {
        new PhysicsAggregate(
          wall,
          PhysicsShapeType.BOX,
          { mass: 0, restitution: 0 },
          scene
        );
      } catch {
        // Deterministic wall probes remain authoritative when Havok is absent.
      }
    });

    const ledgeLevels = spec.depth > 20 ? [6.5, 13, 19] : [6, 11.5];
    ledgeLevels.forEach((drop, index) => {
      const side = index % 2 === 0 ? 1 : -1;
      const localX = -spec.length * 0.28 + index * spec.length * 0.27;
      const localZ = side * (spec.width * 0.5 - 0.7);
      const point = fromRavineLocal(spec, localX, localZ);
      const ledge = MeshBuilder.CreateBox(
        `${spec.id}-ledge-${index}`,
        { width: 5.4, height: 0.38, depth: 1.45 },
        scene
      );
      ledge.position.set(point.x, centerTop - drop, point.z);
      ledge.rotation.y = spec.rotation;
      ledge.material = ledgeMaterial;
      ledge.receiveShadows = true;
      ledge.metadata = { decorativeLedge: true };
      meshes.push(ledge);
    });

    for (let index = 0; index < 9; index += 1) {
      const localX =
        -spec.length * 0.36 + ((index * 7 + ravineIndex * 3) % 9) * spec.length * 0.09;
      const localZ = (index % 2 === 0 ? -1 : 1) * spec.width * 0.28;
      const point = fromRavineLocal(spec, localX, localZ);
      const crystal = MeshBuilder.CreatePolyhedron(
        `${spec.id}-crystal-${index}`,
        { type: 1, size: 0.42 + (index % 3) * 0.18 },
        scene
      );
      crystal.position.set(
        point.x,
        worldSurfaceHeight(point.x, point.z) + 0.45,
        point.z
      );
      crystal.rotation.set(index * 0.37, spec.rotation + index * 0.9, index * 0.19);
      crystal.scaling.y = 1.8 + (index % 4) * 0.32;
      crystal.material = crystalMaterial;
      meshes.push(crystal);
    }
  });
  return meshes;
}

function createPaths(scene: Scene, albedo?: Texture): Mesh[] {
  const mainPoints: WorldPoint[] = [];
  for (let index = 0; index <= 180; index += 1) {
    const z = -118 + (index / 180) * 236;
    mainPoints.push({ x: mainPathShape(z).centerX, z });
  }
  return [
    createPathRibbon(scene, "windrise-main-path", mainPoints, 4.4, albedo),
    createPathRibbon(scene, "windrise-east-path", EAST_BRANCH, 4.05, albedo),
    createPathRibbon(scene, "windrise-west-path", WEST_BRANCH, 3.85, albedo)
  ];
}

function createPathRibbon(
  scene: Scene,
  name: string,
  controls: readonly WorldPoint[],
  halfWidth: number,
  albedo?: Texture
): Mesh {
  const samples = samplePolyline(controls, controls.length > 20 ? 1 : 18);
  const path = new Mesh(name, scene);
  const positions: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const bands = [-1, -0.78, 0, 0.78, 1];
  const edgeAlpha = [0, 0.92, 1, 0.92, 0];

  samples.forEach((sample, row) => {
    const previous = samples[Math.max(0, row - 1)]!;
    const next = samples[Math.min(samples.length - 1, row + 1)]!;
    const tangentX = next.x - previous.x;
    const tangentZ = next.z - previous.z;
    const tangentLength = Math.max(0.001, Math.hypot(tangentX, tangentZ));
    const normalX = tangentZ / tangentLength;
    const normalZ = -tangentX / tangentLength;
    bands.forEach((band, column) => {
      const x = sample.x + normalX * halfWidth * band;
      const z = sample.z + normalZ * halfWidth * band;
      positions.push(x, terrainHeight(x, z) + PATH_ELEVATION, z);
      uvs.push((band + 1) * 0.5, row * 0.35);
      colors.push(1, 1, 1, edgeAlpha[column] ?? 1);
    });
  });

  for (let row = 0; row < samples.length - 1; row += 1) {
    for (let column = 0; column < bands.length - 1; column += 1) {
      const current = row * bands.length + column;
      const next = current + bands.length;
      indices.push(current, next, current + 1, current + 1, next, next + 1);
    }
  }
  VertexData.ComputeNormals(positions, indices, normals);
  orientNormalsUp(normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = uvs;
  data.colors = colors;
  data.applyToMesh(path);
  path.useVertexColors = true;
  path.hasVertexAlpha = true;

  const material = new StandardMaterial(`${name}-material`, scene);
  material.diffuseColor = new Color3(1, 0.96, 0.82);
  material.ambientColor = new Color3(0.66, 0.56, 0.42);
  material.emissiveColor = new Color3(0.022, 0.015, 0.008);
  material.specularColor = Color3.Black();
  material.roughness = 0.98;
  material.backFaceCulling = false;
  material.transparencyMode = Material.MATERIAL_ALPHABLEND;
  if (albedo) {
    material.diffuseTexture = albedo;
  }
  path.material = material;
  path.receiveShadows = true;
  return path;
}

function createStream(scene: Scene): Mesh {
  const stream = new Mesh("silverwind-stream", scene);
  const positions: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const columns = [-1, -0.72, 0, 0.72, 1];
  const edgeAlpha = [0, 0.72, 0.9, 0.72, 0];
  const segments = 150;
  for (let row = 0; row <= segments; row += 1) {
    const z = -118 + (row / segments) * 236;
    const centerX = streamCenterX(z);
    const halfWidth = streamHalfWidth(z) + 0.85;
    columns.forEach((column, index) => {
      const x = centerX + halfWidth * column;
      positions.push(x, waterSurfaceHeight(x, z), z);
      uvs.push((column + 1) * 0.5, row * 0.22);
      colors.push(1, 1, 1, edgeAlpha[index] ?? 0.7);
    });
  }
  for (let row = 0; row < segments; row += 1) {
    for (let column = 0; column < columns.length - 1; column += 1) {
      const current = row * columns.length + column;
      const next = current + columns.length;
      indices.push(current, next, current + 1, current + 1, next, next + 1);
    }
  }
  VertexData.ComputeNormals(positions, indices, normals);
  orientNormalsUp(normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = uvs;
  data.colors = colors;
  data.applyToMesh(stream);
  stream.useVertexColors = true;
  stream.hasVertexAlpha = true;
  stream.isPickable = false;

  const water = new PBRMaterial("silverwind-water", scene);
  water.albedoColor = new Color3(0.14, 0.68, 0.84);
  water.emissiveColor = new Color3(0.015, 0.13, 0.17);
  water.metallic = 0;
  water.roughness = 0.19;
  water.alpha = 0.68;
  water.transparencyMode = Material.MATERIAL_ALPHABLEND;
  water.backFaceCulling = false;
  water.indexOfRefraction = 1.33;
  water.subSurface.isRefractionEnabled = false;
  water.clearCoat.isEnabled = true;
  water.clearCoat.intensity = 0.72;
  water.clearCoat.roughness = 0.13;
  stream.material = water;
  return stream;
}

function createDistantPeaks(scene: Scene, albedo?: Texture): Mesh[] {
  const material = new PBRMaterial("distant-peaks-material", scene);
  material.albedoColor = new Color3(0.82, 0.9, 0.84);
  material.metallic = 0;
  material.roughness = 0.94;
  material.directIntensity = 1;
  material.environmentIntensity = 0.4;
  material.specularIntensity = 0.22;
  material.enableSpecularAntiAliasing = true;
  material.useHorizonOcclusion = true;
  material.useRadianceOcclusion = true;
  if (albedo) {
    albedo.uScale = 2.8;
    albedo.vScale = 2.2;
    material.albedoTexture = albedo;
  }

  const peaks: Mesh[] = [];
  for (let index = 0; index < 11; index += 1) {
    const angle = (index / 11) * Math.PI * 2 + 0.08;
    const radius = 164 + (index % 4) * 10;
    const height = 24 + ((index * 13) % 17);
    const width = 20 + (index % 5) * 3;
    const depth = width * (0.72 + (index % 3) * 0.08);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const ground = terrainHeight(Math.cos(angle) * 120, Math.sin(angle) * 120);
    peaks.push(
      createStylizedPeak(
        scene,
        `distant-peak-${index}`,
        x,
        z,
        ground - 3,
        width,
        height,
        depth,
        angle,
        index,
        material
      )
    );
  }
  const cliffFaces = [
    [-80, 68, 16, 24, 0.7],
    [77, 80, 18, 27, 2.1],
    [-91, -49, 15, 21, 3.6],
    [84, -51, 17, 25, 5.2],
    [25, 103, 13, 18, 1.4]
  ] as const;
  cliffFaces.forEach(([x, z, width, height, rotation], index) => {
    peaks.push(
      createStylizedPeak(
        scene,
        `playable-cliff-face-${index}`,
        x,
        z,
        terrainHeight(x, z) - height * 0.36,
        width,
        height,
        width * 0.72,
        rotation,
        index + 21,
        material
      )
    );
  });
  return peaks;
}

function createStylizedPeak(
  scene: Scene,
  name: string,
  x: number,
  z: number,
  ground: number,
  width: number,
  height: number,
  depth: number,
  rotation: number,
  seed: number,
  material: PBRMaterial
): Mesh {
  const peak = new Mesh(name, scene);
  const geometry = buildStylizedPeakGeometry(
    x,
    z,
    ground,
    width,
    height,
    depth,
    rotation,
    seed
  );
  const data = new VertexData();
  data.positions = geometry.positions;
  data.indices = geometry.indices;
  data.normals = geometry.normals;
  data.uvs = geometry.uvs;
  data.colors = geometry.colors;
  data.applyToMesh(peak);
  peak.useVertexColors = true;
  peak.material = material;
  peak.receiveShadows = true;
  peak.isPickable = false;
  return peak;
}

export interface StylizedPeakGeometry {
  positions: number[];
  indices: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  segments: number;
  topRingStart: number;
}

export function buildStylizedPeakGeometry(
  x: number,
  z: number,
  ground: number,
  width: number,
  height: number,
  depth: number,
  rotation: number,
  seed: number
): StylizedPeakGeometry {
  const segments = 16;
  const ringHeights = [0, 0.18, 0.38, 0.57, 0.73, 0.86, 0.95];
  const ringWidths = [1, 0.96, 0.83, 0.68, 0.53, 0.4, 0.28];
  const positions: number[] = [];
  const indices: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const greenStone = new Color3(0.7, 0.83, 0.66);
  const cliffStone = new Color3(0.76, 0.8, 0.76);
  const mistStone = new Color3(0.82, 0.86, 0.83);

  ringHeights.forEach((heightRatio, ring) => {
    for (let segment = 0; segment < segments; segment += 1) {
      const theta = (segment / segments) * Math.PI * 2;
      const irregularity =
        1 +
        Math.sin(segment * 2.17 + seed * 1.91 + ring * 0.73) * 0.09 +
        Math.cos(segment * 3.11 + seed) * 0.045;
      const ledge = ring === 2 || ring === 4 ? 1.08 : 1;
      const radius = (ringWidths[ring] ?? 0) * irregularity * ledge;
      const localX = Math.cos(theta) * width * radius;
      const localZ = Math.sin(theta) * depth * radius;
      const rotatedX = localX * Math.cos(rotation) - localZ * Math.sin(rotation);
      const rotatedZ = localX * Math.sin(rotation) + localZ * Math.cos(rotation);
      const lean = Math.sin(seed * 2.4) * width * heightRatio * 0.12;
      positions.push(x + rotatedX + lean, ground + height * heightRatio, z + rotatedZ);
      uvs.push(segment / segments, heightRatio * 2.2);
      const baseBlend = Math.min(1, heightRatio * 2.2);
      const color = Color3.Lerp(
        Color3.Lerp(greenStone, cliffStone, baseBlend),
        mistStone,
        Math.max(0, (heightRatio - 0.72) / 0.28) * 0.5
      );
      colors.push(color.r, color.g, color.b, 1);
    }
  });

  for (let ring = 0; ring < ringHeights.length - 1; ring += 1) {
    for (let segment = 0; segment < segments; segment += 1) {
      const current = ring * segments + segment;
      const next = ring * segments + ((segment + 1) % segments);
      const upper = current + segments;
      const upperNext = next + segments;
      indices.push(current, next, upper, next, upperNext, upper);
    }
  }

  const topRingStart = (ringHeights.length - 1) * segments;
  const topCenter = positions.length / 3;
  const topHeightRatio = 0.965;
  const topLean = Math.sin(seed * 2.4) * width * topHeightRatio * 0.12;
  positions.push(x + topLean, ground + height * topHeightRatio, z);
  uvs.push(0.5, topHeightRatio * 2.2);
  colors.push(mistStone.r, mistStone.g, mistStone.b, 1);

  const bottomCenter = positions.length / 3;
  positions.push(x, ground, z);
  uvs.push(0.5, 0);
  colors.push(greenStone.r, greenStone.g, greenStone.b, 1);

  for (let segment = 0; segment < segments; segment += 1) {
    const next = (segment + 1) % segments;
    indices.push(topRingStart + segment, topCenter, topRingStart + next);
    indices.push(segment, next, bottomCenter);
  }

  VertexData.ComputeNormals(positions, indices, normals);
  return {
    positions,
    indices,
    normals,
    uvs,
    colors,
    segments,
    topRingStart
  };
}

async function createDecor(scene: Scene, assets: RuntimeAssets): Promise<PlacedDecor[]> {
  const placements = generateDecorPlacements();
  const prototypes = new Map<string, TransformNode>();
  const occurrences = new Map<string, number>();
  const decor: PlacedDecor[] = [];
  placements.forEach((placement, index) => {
    const occurrence = occurrences.get(placement.assetId) ?? 0;
    occurrences.set(placement.assetId, occurrence + 1);
    const dedicatedContainer = assets.containers.get(placement.assetId);
    const legacyHeroId =
      !dedicatedContainer &&
      occurrence < 2 &&
      placement.assetId === "mossy-boulder"
        ? "mondstadt-rocks"
        : undefined;
    const container =
      dedicatedContainer ??
      (legacyHeroId ? assets.containers.get(legacyHeroId) : undefined);
    const prototypeKey = `${placement.assetId}:${container ? legacyHeroId ?? "dedicated" : "fallback"}`;
    const prototype =
      prototypes.get(prototypeKey) ??
      createDecorPrototype(scene, container, placement);
    prototypes.set(prototypeKey, prototype);
    const root = prototype.clone(
      `${placement.assetId}-${index}`,
      null,
      false
    ) as TransformNode;
    root.setEnabled(true);
    placeDecorRoot(root, placement);
    root.getChildMeshes(false).forEach((mesh) => {
      mesh.receiveShadows = true;
      mesh.isPickable = placement.kind === "ruin" || placement.kind === "prop";
    });
    decor.push({
      root,
      sector: sectorKey(placement.x, placement.z),
      kind: placement.kind,
      baseYaw: placement.yaw,
      phase: index * 0.73,
      castsShadow: placement.shadow
    });
  });
  prototypes.forEach((prototype) => prototype.dispose(false, false));
  return decor;
}

export function decorVisibilityDistance(
  kind: DecorKind,
  profile: RenderQualityProfile
): number {
  if (kind === "shrub" || kind === "foliage") {
    return Math.min(profile.foliageDistance, profile.farDecorDistance);
  }
  return profile.farDecorDistance;
}

function placeDecorRoot(root: TransformNode, placement: DecorPlacement): void {
  root.setEnabled(true);
  const centerSurface =
    placement.assetId === "wooden-footbridge"
      ? waterSurfaceHeight(BRIDGE_CENTER.x, BRIDGE_CENTER.z) + 1.05
      : worldSurfaceHeight(placement.x, placement.z);
  root.position.set(placement.x, centerSurface, placement.z);
  root.scaling.setAll(placement.scale);
  const surface = sampleSurface(placement.x, placement.z);
  const alignToSlope =
    placement.kind === "rock" ||
    placement.kind === "log" ||
    placement.kind === "crystal" ||
    placement.kind === "prop";
  const tilt = Math.min(0.31, surface.slope);
  root.rotationQuaternion = Quaternion.FromEulerAngles(
    alignToSlope ? surface.normal.z * tilt : 0,
    placement.yaw,
    alignToSlope ? -surface.normal.x * tilt : 0
  );
  root.computeWorldMatrix(true);
  root.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
  const bounds = root.getHierarchyBoundingVectors(true);
  if (Number.isFinite(bounds.min.y)) {
    const radiusX = Math.min(2.4, Math.max(0.3, (bounds.max.x - bounds.min.x) * 0.32));
    const radiusZ = Math.min(2.4, Math.max(0.3, (bounds.max.z - bounds.min.z) * 0.32));
    const samples = [
      centerSurface,
      worldSurfaceHeight(placement.x - radiusX, placement.z),
      worldSurfaceHeight(placement.x + radiusX, placement.z),
      worldSurfaceHeight(placement.x, placement.z - radiusZ),
      worldSurfaceHeight(placement.x, placement.z + radiusZ)
    ].sort((a, b) => a - b);
    const supportHeight =
      placement.kind === "tree" || placement.assetId === "wooden-footbridge"
        ? centerSurface
        : samples[2] ?? centerSurface;
    root.position.y +=
      supportHeight - bounds.min.y - Math.min(0.07, placement.scale * 0.014);
    root.computeWorldMatrix(true);
  }
}

function createDecorPrototype(
  scene: Scene,
  container: AssetContainer | undefined,
  placement: DecorPlacement
): TransformNode {
  const root = new TransformNode(`${placement.assetId}-prototype`, scene);
  if (container) {
    const entries = container.instantiateModelsToScene(
      (name) => `${placement.assetId}-prototype-${name}`,
      false
    );
    entries.rootNodes.forEach((node) => {
      node.parent = root;
    });
  } else {
    createFallbackDecor(scene, root, placement.assetId, placement.kind);
  }
  root.setEnabled(false);
  return root;
}

function createFallbackDecor(
  scene: Scene,
  root: TransformNode,
  id: string,
  kind: DecorKind
): void {
  if (
    id === "rooted-tree-stump" ||
    id === "mushroom-cluster" ||
    id === "rocky-flower-patch" ||
    id === "exposed-root-cluster"
  ) {
    createFallbackNatureDetail(scene, root, id);
    return;
  }
  if (id === "small-wind-shrine") {
    createFallbackProp(scene, root, id);
    return;
  }
  if (kind === "tree") {
    createFallbackTree(scene, root, id);
    return;
  }
  if (kind === "shrub" || kind === "foliage") {
    createFallbackFoliage(scene, root, id, kind === "foliage");
    return;
  }
  if (kind === "rock") {
    createFallbackRock(scene, root, id);
    return;
  }
  if (kind === "crystal") {
    createFallbackCrystal(scene, root);
    return;
  }
  if (kind === "log") {
    createFallbackLog(scene, root);
    return;
  }
  if (kind === "ruin") {
    createFallbackRuin(scene, root, id);
    return;
  }
  createFallbackProp(scene, root, id);
}

function createFallbackTree(scene: Scene, root: TransformNode, id: string): void {
  const trunkMaterial = makeMaterial(scene, `${id}-bark`, new Color3(0.28, 0.16, 0.075));
  const leafColor =
    id === "flowering-tree"
      ? new Color3(0.94, 0.53, 0.72)
      : id === "liyue-pine"
        ? new Color3(0.1, 0.35, 0.23)
        : new Color3(0.22, 0.58, 0.2);
  const leafMaterial = makeMaterial(scene, `${id}-leaves`, leafColor);
  const trunk = MeshBuilder.CreateCylinder(
    `${id}-trunk`,
    { height: 1.35, diameterTop: 0.13, diameterBottom: 0.22, tessellation: 8 },
    scene
  );
  trunk.parent = root;
  trunk.position.y = 0.66;
  trunk.material = trunkMaterial;
  const crowns =
    id === "liyue-pine"
      ? [
          [0, 0.9, 0, 1.02, 0.34],
          [0, 1.2, 0, 0.82, 0.4],
          [0, 1.5, 0, 0.6, 0.46]
        ]
      : [
          [-0.28, 1.05, 0.02, 1.14, 0.68],
          [0.3, 1.12, -0.12, 1.2, 0.72],
          [0, 1.47, 0.04, 1.08, 0.7],
          [-0.24, 1.36, 0.34, 0.92, 0.62],
          [0.36, 1.4, 0.28, 0.88, 0.58]
        ];
  crowns.forEach(([x, y, z, width, height], index) => {
    const crown =
      id === "liyue-pine"
        ? MeshBuilder.CreateCylinder(
            `${id}-crown-${index}`,
            {
              height: height ?? 0.4,
              diameterTop: 0,
              diameterBottom: width ?? 0.6,
              tessellation: 9
            },
            scene
          )
        : MeshBuilder.CreateIcoSphere(
            `${id}-crown-${index}`,
            { radius: (width ?? 0.65) / 2, subdivisions: 1, flat: true },
            scene
          );
    crown.parent = root;
    crown.position.set(x ?? 0, y ?? 1, z ?? 0);
    if (id !== "liyue-pine") crown.scaling.y = (height ?? 0.5) / (width ?? 0.65);
    crown.material = leafMaterial;
  });
}

function createFallbackFoliage(
  scene: Scene,
  root: TransformNode,
  id: string,
  reeds: boolean
): void {
  const color =
    id === "flowering-bush"
      ? new Color3(0.57, 0.77, 0.3)
      : reeds
        ? new Color3(0.28, 0.62, 0.32)
        : new Color3(0.22, 0.54, 0.18);
  const material = makeMaterial(scene, `${id}-material`, color);
  const flower = makeMaterial(scene, `${id}-flower`, new Color3(0.94, 0.56, 0.84));
  for (let index = 0; index < (reeds ? 7 : 4); index += 1) {
    const mesh = reeds
      ? MeshBuilder.CreateCylinder(
          `${id}-leaf-${index}`,
          {
            height: 0.82 + (index % 3) * 0.11,
            diameterTop: 0.025,
            diameterBottom: 0.12,
            tessellation: 5
          },
          scene
        )
      : MeshBuilder.CreateIcoSphere(
          `${id}-clump-${index}`,
          { radius: 0.34, subdivisions: 1, flat: true },
          scene
        );
    mesh.parent = root;
    mesh.position.set(
      Math.sin(index * 2.1) * 0.35,
      reeds ? 0.41 + (index % 3) * 0.055 : 0.28 + (index % 2) * 0.12,
      Math.cos(index * 1.7) * 0.3
    );
    mesh.rotation.y = index * 1.17;
    if (reeds) {
      mesh.rotation.z = Math.sin(index * 2.3) * 0.18;
      mesh.rotation.x = Math.cos(index * 1.7) * 0.12;
    }
    if (!reeds) mesh.scaling.set(1.25, 0.78, 1);
    mesh.material = id === "flowering-bush" && index === 3 ? flower : material;
  }
}

function createFallbackRock(scene: Scene, root: TransformNode, id: string): void {
  const material = makeMaterial(
    scene,
    `${id}-material`,
    id === "cliff-outcrop" ? new Color3(0.5, 0.55, 0.51) : new Color3(0.43, 0.5, 0.42)
  );
  const count = id === "cliff-outcrop" ? 3 : 2;
  for (let index = 0; index < count; index += 1) {
    const rock = MeshBuilder.CreateIcoSphere(
      `${id}-rock-${index}`,
      { radius: 0.48, subdivisions: 1, flat: true },
      scene
    );
    rock.parent = root;
    rock.position.set(index * 0.42 - 0.25, 0.28 + index * 0.08, index * 0.16);
    rock.scaling.set(1.25 - index * 0.12, 0.72 + index * 0.24, 0.9);
    rock.rotation.set(index * 0.17, index * 1.3, index * 0.09);
    rock.material = material;
  }
}

function createFallbackCrystal(scene: Scene, root: TransformNode): void {
  const material = makeMaterial(scene, "teal-crystal-material", new Color3(0.16, 0.82, 0.86));
  material.emissiveColor = new Color3(0.03, 0.22, 0.24);
  for (let index = 0; index < 4; index += 1) {
    const crystal = MeshBuilder.CreateCylinder(
      `teal-crystal-${index}`,
      {
        height: 0.75 + index * 0.12,
        diameterTop: 0,
        diameterBottom: 0.26,
        tessellation: 6
      },
      scene
    );
    crystal.parent = root;
    crystal.position.set((index - 1.5) * 0.16, crystal.getBoundingInfo().boundingBox.extendSize.y, Math.sin(index) * 0.14);
    crystal.rotation.z = (index - 1.5) * 0.12;
    crystal.material = material;
  }
}

function createFallbackLog(scene: Scene, root: TransformNode): void {
  const bark = makeMaterial(scene, "fallen-log-bark", new Color3(0.26, 0.15, 0.075));
  const moss = makeMaterial(scene, "fallen-log-moss", new Color3(0.28, 0.52, 0.18));
  const log = MeshBuilder.CreateCylinder(
    "fallen-log-body",
    { height: 1.9, diameter: 0.48, tessellation: 9 },
    scene
  );
  log.parent = root;
  log.rotation.z = Math.PI / 2;
  log.position.y = 0.28;
  log.material = bark;
  const mossPatch = MeshBuilder.CreateSphere(
    "fallen-log-moss",
    { diameter: 0.5, segments: 8, slice: 0.5 },
    scene
  );
  mossPatch.parent = root;
  mossPatch.position.set(0.2, 0.43, 0);
  mossPatch.scaling.set(1.7, 0.22, 0.72);
  mossPatch.material = moss;
}

function createFallbackNatureDetail(
  scene: Scene,
  root: TransformNode,
  id: string
): void {
  const bark = makeMaterial(scene, `${id}-bark`, new Color3(0.3, 0.18, 0.08));
  const moss = makeMaterial(scene, `${id}-moss`, new Color3(0.32, 0.58, 0.2));
  const stone = makeMaterial(scene, `${id}-stone`, new Color3(0.56, 0.62, 0.56));
  const flower = makeMaterial(scene, `${id}-flower`, new Color3(0.72, 0.58, 0.96));

  if (id === "rooted-tree-stump") {
    const stump = MeshBuilder.CreateCylinder(
      `${id}-body`,
      { height: 0.82, diameterTop: 0.82, diameterBottom: 1.05, tessellation: 10 },
      scene
    );
    stump.parent = root;
    stump.position.y = 0.41;
    stump.material = bark;
    for (let index = 0; index < 5; index += 1) {
      const rootMesh = MeshBuilder.CreateCylinder(
        `${id}-root-${index}`,
        { height: 1.15, diameterTop: 0.08, diameterBottom: 0.22, tessellation: 7 },
        scene
      );
      rootMesh.parent = root;
      rootMesh.position.set(
        Math.sin(index * 1.26) * 0.46,
        0.13,
        Math.cos(index * 1.26) * 0.46
      );
      rootMesh.rotation.set(Math.PI / 2.35, index * 1.26, 0);
      rootMesh.material = index % 2 ? moss : bark;
    }
    return;
  }

  if (id === "mushroom-cluster") {
    for (let index = 0; index < 7; index += 1) {
      const height = 0.24 + (index % 3) * 0.09;
      const stem = MeshBuilder.CreateCylinder(
        `${id}-stem-${index}`,
        { height, diameter: 0.07, tessellation: 7 },
        scene
      );
      stem.parent = root;
      stem.position.set(
        Math.sin(index * 2.17) * 0.36,
        height * 0.5,
        Math.cos(index * 1.73) * 0.3
      );
      stem.material = stone;
      const cap = MeshBuilder.CreateSphere(
        `${id}-cap-${index}`,
        { diameter: 0.22 + (index % 2) * 0.07, segments: 7, slice: 0.55 },
        scene
      );
      cap.parent = root;
      cap.position.copyFrom(stem.position);
      cap.position.y = height;
      cap.material = index % 2 ? flower : moss;
    }
    return;
  }

  if (id === "rocky-flower-patch") {
    for (let index = 0; index < 5; index += 1) {
      const rock = MeshBuilder.CreateIcoSphere(
        `${id}-rock-${index}`,
        { radius: 0.22 + (index % 2) * 0.08, subdivisions: 1, flat: true },
        scene
      );
      rock.parent = root;
      rock.position.set(
        Math.sin(index * 1.9) * 0.52,
        0.16,
        Math.cos(index * 2.3) * 0.42
      );
      rock.scaling.y = 0.62;
      rock.material = stone;
    }
    for (let index = 0; index < 9; index += 1) {
      const bloom = MeshBuilder.CreateSphere(
        `${id}-bloom-${index}`,
        { diameter: 0.12, segments: 6 },
        scene
      );
      bloom.parent = root;
      bloom.position.set(
        Math.sin(index * 2.4) * 0.62,
        0.18 + (index % 3) * 0.06,
        Math.cos(index * 1.8) * 0.48
      );
      bloom.material = index % 3 ? flower : moss;
    }
    return;
  }

  for (let index = 0; index < 6; index += 1) {
    const rootMesh = MeshBuilder.CreateCylinder(
      `${id}-root-${index}`,
      {
        height: 1.35 + (index % 2) * 0.35,
        diameterTop: 0.08,
        diameterBottom: 0.18,
        tessellation: 7
      },
      scene
    );
    rootMesh.parent = root;
    rootMesh.position.set(
      (index - 2.5) * 0.2,
      0.13 + (index % 2) * 0.05,
      Math.sin(index * 1.7) * 0.3
    );
    rootMesh.rotation.set(Math.PI / 2.2, index * 0.42, Math.sin(index) * 0.16);
    rootMesh.material = index % 3 ? bark : moss;
  }
}

function createFallbackRuin(scene: Scene, root: TransformNode, id: string): void {
  const stone = makeMaterial(scene, `${id}-stone`, new Color3(0.66, 0.7, 0.66));
  const moss = makeMaterial(scene, `${id}-moss`, new Color3(0.32, 0.52, 0.24));
  if (id === "circular-wind-altar") {
    const base = MeshBuilder.CreateCylinder(
      `${id}-base`,
      { height: 0.18, diameter: 1.6, tessellation: 16 },
      scene
    );
    base.parent = root;
    base.position.y = 0.09;
    base.material = stone;
    const ring = MeshBuilder.CreateTorus(
      `${id}-ring`,
      { diameter: 1.1, thickness: 0.12, tessellation: 20 },
      scene
    );
    ring.parent = root;
    ring.position.y = 0.22;
    ring.material = moss;
    return;
  }
  if (id === "liyue-stone-lantern") {
    const stem = MeshBuilder.CreateBox(`${id}-stem`, { size: 0.28, height: 0.9 }, scene);
    stem.parent = root;
    stem.position.y = 0.45;
    stem.material = stone;
    const cap = MeshBuilder.CreateCylinder(
      `${id}-cap`,
      { height: 0.18, diameterTop: 0.36, diameterBottom: 0.62, tessellation: 4 },
      scene
    );
    cap.parent = root;
    cap.position.y = 1.02;
    cap.rotation.y = Math.PI / 4;
    cap.material = stone;
    return;
  }
  if (id === "ancient-stairs") {
    for (let index = 0; index < 5; index += 1) {
      const step = MeshBuilder.CreateBox(
        `${id}-step-${index}`,
        { width: 1.7, height: 0.14, depth: 0.5 },
        scene
      );
      step.parent = root;
      step.position.set(0, 0.07 + index * 0.12, index * 0.35);
      step.material = index === 4 ? moss : stone;
    }
    return;
  }
  if (id === "broken-wind-arch") {
    [-1, 1].forEach((side) => {
      const pillar = MeshBuilder.CreateBox(
        `${id}-pillar-${side}`,
        { width: 0.3, height: side > 0 ? 1.8 : 1.35, depth: 0.38 },
        scene
      );
      pillar.parent = root;
      pillar.position.set(side * 0.72, pillar.getBoundingInfo().boundingBox.extendSize.y, 0);
      pillar.material = stone;
    });
    const lintel = MeshBuilder.CreateBox(
      `${id}-lintel`,
      { width: 1.45, height: 0.28, depth: 0.42 },
      scene
    );
    lintel.parent = root;
    lintel.position.set(0.15, 1.68, 0);
    lintel.rotation.z = -0.12;
    lintel.material = stone;
    return;
  }
  const pieces = id === "carved-pillar" ? 1 : 3;
  for (let index = 0; index < pieces; index += 1) {
    const block = MeshBuilder.CreateBox(
      `${id}-block-${index}`,
      {
        width: id === "carved-pillar" ? 0.38 : 0.85,
        height: id === "carved-pillar" ? 1.55 : 0.62 + index * 0.15,
        depth: id === "carved-pillar" ? 0.38 : 0.32
      },
      scene
    );
    block.parent = root;
    block.position.set(index * 0.72 - (pieces - 1) * 0.36, block.getBoundingInfo().boundingBox.extendSize.y, 0);
    block.rotation.z = id === "carved-pillar" ? 0.04 : (index - 1) * 0.08;
    block.material = index === pieces - 1 ? moss : stone;
  }
}

function createFallbackProp(scene: Scene, root: TransformNode, id: string): void {
  const wood = makeMaterial(scene, `${id}-wood`, new Color3(0.34, 0.19, 0.085));
  const cloth = makeMaterial(scene, `${id}-cloth`, new Color3(0.22, 0.48, 0.62));
  const stone = makeMaterial(scene, `${id}-stone`, new Color3(0.58, 0.64, 0.6));
  if (id === "stone-cairn") {
    for (let index = 0; index < 4; index += 1) {
      const rock = MeshBuilder.CreateIcoSphere(
        `${id}-rock-${index}`,
        { radius: 0.34 - index * 0.045, subdivisions: 1, flat: true },
        scene
      );
      rock.parent = root;
      rock.position.set(
        Math.sin(index * 1.7) * 0.035,
        0.2 + index * 0.34,
        Math.cos(index * 1.3) * 0.025
      );
      rock.scaling.y = 0.64;
      rock.rotation.y = index * 1.2;
      rock.material = stone;
    }
    return;
  }
  if (id === "broken-handcart") {
    const bed = MeshBuilder.CreateBox(
      `${id}-bed`,
      { width: 1.25, height: 0.32, depth: 0.78 },
      scene
    );
    bed.parent = root;
    bed.position.y = 0.72;
    bed.rotation.z = -0.08;
    bed.material = wood;
    [-1, 1].forEach((side) => {
      const wheel = MeshBuilder.CreateTorus(
        `${id}-wheel-${side}`,
        { diameter: 0.72, thickness: 0.1, tessellation: 14 },
        scene
      );
      wheel.parent = root;
      wheel.position.set(side * 0.68, 0.43, 0);
      wheel.rotation.z = Math.PI / 2;
      wheel.material = wood;
    });
    return;
  }
  if (id === "small-wind-shrine") {
    const base = MeshBuilder.CreateCylinder(
      `${id}-base`,
      { height: 0.32, diameter: 1.25, tessellation: 12 },
      scene
    );
    base.parent = root;
    base.position.y = 0.16;
    base.material = stone;
    const pillar = MeshBuilder.CreateBox(
      `${id}-pillar`,
      { width: 0.42, height: 1.35, depth: 0.42 },
      scene
    );
    pillar.parent = root;
    pillar.position.y = 0.95;
    pillar.material = stone;
    const sigil = MeshBuilder.CreateTorus(
      `${id}-sigil`,
      { diameter: 0.64, thickness: 0.09, tessellation: 16 },
      scene
    );
    sigil.parent = root;
    sigil.position.set(0, 1.42, -0.27);
    sigil.material = cloth;
    return;
  }
  if (id === "supply-crates") {
    for (let index = 0; index < 3; index += 1) {
      const crate = MeshBuilder.CreateBox(
        `${id}-crate-${index}`,
        { width: 0.58, height: 0.56, depth: 0.58 },
        scene
      );
      crate.parent = root;
      crate.position.set((index - 1) * 0.5, 0.28 + (index === 1 ? 0.48 : 0), 0);
      crate.rotation.y = index * 0.18;
      crate.material = wood;
    }
    return;
  }
  if (id === "wooden-footbridge") {
    for (let index = 0; index < 13; index += 1) {
      const plank = MeshBuilder.CreateBox(
        `${id}-plank-${index}`,
        { width: 0.42, height: 0.1, depth: 2.7 },
        scene
      );
      plank.parent = root;
      plank.position.set((index - 6) * 0.48, Math.sin(index * 0.42) * 0.06, 0);
      plank.rotation.y = (index % 2 ? 1 : -1) * 0.018;
      plank.material = wood;
    }
    return;
  }
  if (id === "wooden-signpost") {
    const post = MeshBuilder.CreateCylinder(
      `${id}-post`,
      { height: 1.55, diameter: 0.12, tessellation: 7 },
      scene
    );
    post.parent = root;
    post.position.y = 0.78;
    post.material = wood;
    const board = MeshBuilder.CreateBox(
      `${id}-board`,
      { width: 0.85, height: 0.3, depth: 0.11 },
      scene
    );
    board.parent = root;
    board.position.set(0.22, 1.25, 0);
    board.rotation.z = -0.08;
    board.material = wood;
    return;
  }
  if (id === "fence-gate") {
    [-0.7, 0.7].forEach((x) => {
      const post = MeshBuilder.CreateBox(
        `${id}-post-${x}`,
        { width: 0.15, height: 1.05, depth: 0.15 },
        scene
      );
      post.parent = root;
      post.position.set(x, 0.52, 0);
      post.material = wood;
    });
    [0.35, 0.78].forEach((y) => {
      const rail = MeshBuilder.CreateBox(
        `${id}-rail-${y}`,
        { width: 1.55, height: 0.1, depth: 0.1 },
        scene
      );
      rail.parent = root;
      rail.position.y = y;
      rail.material = wood;
    });
    return;
  }
  const tent = MeshBuilder.CreateCylinder(
    `${id}-tent`,
    { height: 1.3, diameterTop: 0, diameterBottom: 1.7, tessellation: 4 },
    scene
  );
  tent.parent = root;
  tent.position.y = 0.65;
  tent.rotation.y = Math.PI / 4;
  tent.scaling.z = 1.35;
  tent.material = cloth;
  const crate = MeshBuilder.CreateBox(
    `${id}-crate`,
    { width: 0.55, height: 0.55, depth: 0.55 },
    scene
  );
  crate.parent = root;
  crate.position.set(1.05, 0.28, 0.2);
  crate.material = wood;
}

function createGrass(scene: Scene, grassTexture: Texture | undefined, density: number): Mesh {
  const blade = createCrossedGrassBlade(scene);
  const material = new StandardMaterial("grass-material", scene);
  // Keep the hand-painted texture close to its authored value. The previous
  // dark-green multiplier crushed the shaded parts of the card to near-black.
  material.diffuseColor = new Color3(0.88, 0.98, 0.78);
  material.ambientColor = new Color3(0.36, 0.43, 0.25);
  material.emissiveColor = new Color3(0.075, 0.105, 0.032);
  material.specularColor = Color3.Black();
  material.backFaceCulling = false;
  material.twoSidedLighting = true;
  if (grassTexture) {
    grassTexture.hasAlpha = true;
    grassTexture.gammaSpace = true;
    grassTexture.anisotropicFilteringLevel = 4;
    grassTexture.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
    material.diffuseTexture = grassTexture;
    material.useAlphaFromDiffuseTexture = true;
    material.transparencyMode = Material.MATERIAL_ALPHATEST;
    material.alphaCutOff = 0.43;
  }
  blade.material = material;
  const fullCount = 36_000;
  const matrices = new Float32Array(fullCount * 16);
  let matrixIndex = 0;
  let seed = 1207;
  for (let index = 0; index < fullCount; index += 1) {
    seed = (seed * 16807) % 2147483647;
    const x = ((seed / 2147483647) * 2 - 1) * 116;
    seed = (seed * 16807) % 2147483647;
    const z = ((seed / 2147483647) * 2 - 1) * 116;
    const surface = sampleSurface(x, z);
    if (
      surface.pathWeight > 0.12 ||
      surface.wetness > 0.2 ||
      surface.slope > 0.68 ||
      surface.biome === "rock"
    ) {
      continue;
    }
    const scale = 0.58 + ((index * 17) % 66) / 100;
    Matrix.Compose(
      new Vector3(scale * (0.88 + (index % 5) * 0.035), scale, scale),
      Quaternion.FromEulerAngles(0, index * 2.399, 0),
      new Vector3(x, surface.height - 0.025, z)
    ).copyToArray(matrices, matrixIndex);
    matrixIndex += 16;
  }
  const instanceCount = matrixIndex / 16;
  blade.thinInstanceSetBuffer("matrix", matrices.slice(0, matrixIndex), 16, true);
  blade.thinInstanceCount = Math.floor(instanceCount * density);
  blade.metadata = {
    fullInstanceCount: instanceCount,
    calmPositions: blade.getVerticesData(VertexBuffer.PositionKind)?.slice() ?? []
  };
  blade.alwaysSelectAsActiveMesh = true;
  blade.isPickable = false;
  return blade;
}

function createCrossedGrassBlade(scene: Scene): Mesh {
  const blade = new Mesh("grass-blade-source", scene);
  const positions: number[] = [];
  const indices: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const addCard = (axis: "x" | "z"): void => {
    const offset = positions.length / 3;
    const levels = [
      // Babylon's loaded texture orientation maps v=0 to the authored bottom
      // of this atlas. The inverse mapping put the root at the tip, producing
      // the hanging "dark pine" silhouette visible in the reported frame.
      { y: 0, halfWidth: 0.31, v: 0 },
      { y: 0.56, halfWidth: 0.24, v: 0.52 },
      { y: 1.08, halfWidth: 0.055, v: 1 }
    ];
    levels.forEach(({ y, halfWidth, v }) => {
      if (axis === "x") {
        positions.push(-halfWidth, y, 0, halfWidth, y, 0);
      } else {
        positions.push(0, y, -halfWidth, 0, y, halfWidth);
      }
      uvs.push(0, v, 1, v);
    });
    indices.push(
      offset,
      offset + 1,
      offset + 2,
      offset + 1,
      offset + 3,
      offset + 2,
      offset + 2,
      offset + 3,
      offset + 4,
      offset + 3,
      offset + 5,
      offset + 4
    );
  };
  addCard("x");
  addCard("z");
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = uvs;
  data.applyToMesh(blade, true);
  return blade;
}

function createWildflowers(scene: Scene, density: number): Mesh[] {
  const palette = [
    new Color3(0.42, 0.68, 1),
    new Color3(1, 0.62, 0.82),
    new Color3(1, 0.92, 0.58)
  ];
  return palette.map((color, colorIndex) => {
    const flower = MeshBuilder.CreateDisc(
      `wildflowers-${colorIndex}`,
      {
        radius: 0.11,
        tessellation: 8,
        sideOrientation: Mesh.DOUBLESIDE
      },
      scene
    );
    const material = new StandardMaterial(`wildflowers-${colorIndex}-material`, scene);
    material.diffuseColor = color;
    material.emissiveColor = color.scale(0.12);
    material.specularColor = Color3.Black();
    flower.material = material;
    const fullCount = 1_300;
    const matrices = new Float32Array(fullCount * 16);
    let matrixIndex = 0;
    let seed = 2107 + colorIndex * 997;
    for (let index = 0; index < fullCount; index += 1) {
      seed = (seed * 16807) % 2147483647;
      const x = ((seed / 2147483647) * 2 - 1) * 112;
      seed = (seed * 16807) % 2147483647;
      const z = ((seed / 2147483647) * 2 - 1) * 112;
      if (pathInfluence(x, z) > 0.08 || streamInfluence(x, z) > 0.24) continue;
      const scale = 0.72 + ((index * 23 + colorIndex * 11) % 54) / 100;
      Matrix.Compose(
        new Vector3(scale, scale, scale),
        Quaternion.FromEulerAngles(
          Math.PI / 2,
          index * 1.913 + colorIndex,
          0
        ),
        new Vector3(x, terrainHeight(x, z) + 0.025, z)
      ).copyToArray(matrices, matrixIndex);
      matrixIndex += 16;
    }
    const instanceCount = matrixIndex / 16;
    flower.thinInstanceSetBuffer("matrix", matrices.slice(0, matrixIndex), 16, true);
    flower.thinInstanceCount = Math.floor(instanceCount * density);
    flower.metadata = { fullInstanceCount: instanceCount };
    flower.alwaysSelectAsActiveMesh = true;
    flower.isPickable = false;
    return flower;
  });
}

function animateWorld(
  decor: PlacedDecor[],
  grass: Mesh,
  stream: Mesh,
  elapsed: number
): void {
  const calmGrass = grass.metadata?.calmPositions as number[] | undefined;
  if (calmGrass?.length) {
    const animated = calmGrass.slice();
    const primaryWind = Math.sin(elapsed * 1.35) * 0.065;
    const gust = Math.sin(elapsed * 0.43 + 1.7) * 0.034;
    for (let index = 0; index < animated.length; index += 3) {
      const y = calmGrass[index + 1] ?? 0;
      const bend = Math.pow(Math.min(1, y / 1.08), 1.7);
      animated[index] = (calmGrass[index] ?? 0) + (primaryWind + gust) * bend;
      animated[index + 2] =
        (calmGrass[index + 2] ?? 0) +
        Math.cos(elapsed * 1.08) * 0.035 * bend;
    }
    grass.updateVerticesData(VertexBuffer.PositionKind, animated, false, false);
  }
  stream.position.y = Math.sin(elapsed * 0.72) * 0.018;
  const water = stream.material;
  if (water instanceof PBRMaterial) {
    water.alpha = 0.66 + Math.sin(elapsed * 0.55) * 0.025;
    water.emissiveColor.set(
      0.014 + Math.sin(elapsed * 0.31) * 0.004,
      0.13,
      0.17
    );
  }
  decor.forEach((entry) => {
    if (entry.kind !== "tree" && entry.kind !== "shrub" && entry.kind !== "foliage") return;
    const sway = Math.sin(elapsed * 0.85 + entry.phase) * (entry.kind === "tree" ? 0.008 : 0.018);
    if (!entry.root.isEnabled()) return;
    entry.root.rotationQuaternion = Quaternion.FromEulerAngles(
      sway * 0.35,
      entry.baseYaw,
      sway
    );
  });
}

function samplePolyline(
  controls: readonly WorldPoint[],
  subdivisionsPerSegment: number
): WorldPoint[] {
  if (subdivisionsPerSegment <= 1) return [...controls];
  const samples: WorldPoint[] = [];
  for (let index = 0; index < controls.length - 1; index += 1) {
    const start = controls[index]!;
    const end = controls[index + 1]!;
    for (let step = 0; step < subdivisionsPerSegment; step += 1) {
      const ratio = step / subdivisionsPerSegment;
      samples.push({
        x: start.x + (end.x - start.x) * ratio,
        z: start.z + (end.z - start.z) * ratio
      });
    }
  }
  samples.push(controls.at(-1)!);
  return samples;
}

function orientNormalsUp(normals: number[]): void {
  for (let index = 0; index < normals.length; index += 3) {
    if ((normals[index + 1] ?? 0) >= 0) continue;
    normals[index] = -(normals[index] ?? 0);
    normals[index + 1] = -(normals[index + 1] ?? 0);
    normals[index + 2] = -(normals[index + 2] ?? 0);
  }
}

function makeMaterial(scene: Scene, name: string, color: Color3): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = color;
  material.ambientColor = color.scale(0.35);
  material.specularColor = new Color3(0.025, 0.03, 0.025);
  material.roughness = 0.92;
  return material;
}
