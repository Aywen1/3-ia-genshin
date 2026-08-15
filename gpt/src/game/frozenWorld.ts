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
import type { RuntimeAssets } from "../core/contracts";
import type { AdaptiveQuality } from "../core/quality";

export const FROZEN_HALF_EXTENT = 112;
export const FROZEN_LANDING = new Vector3(0, 0, -18);

export interface FrozenWorldBuild {
  renderMeshes: AbstractMesh[];
  shadowCasters: AbstractMesh[];
  shadowReceivers: AbstractMesh[];
  update: (deltaSeconds: number, playerPosition: Vector3) => void;
  setEnabled: (enabled: boolean) => void;
  dispose: () => void;
  readonly particles: number;
}

export function frozenSurfaceHeight(x: number, z: number): number {
  const broad =
    Math.sin(x * 0.031) * 1.45 +
    Math.cos(z * 0.026) * 1.1 +
    Math.sin((x - z) * 0.017) * 0.75;
  const landingFlatten = smoothstep(8, 32, Math.hypot(x, z + 18));
  const lakeDistance = Math.hypot((x + 32) / 1.25, (z - 10) / 0.78);
  const lake = 1 - smoothstep(18, 25, lakeDistance);
  const gorgeDistance = Math.abs(x - 48 - Math.sin(z * 0.035) * 4);
  const gorge = (1 - smoothstep(4, 9, gorgeDistance)) * smoothstep(18, 34, Math.abs(z));
  const edge = smoothstep(78, FROZEN_HALF_EXTENT, Math.max(Math.abs(x), Math.abs(z)));
  const ridge =
    edge *
    (8 +
      Math.sin(Math.atan2(z, x) * 5 + 0.4) * 2.6 +
      Math.max(0, Math.sin(x * 0.08 + z * 0.04)) * 5.5);
  return (
    broad * (0.12 + landingFlatten * 0.88) -
    lake * 1.55 -
    gorge * 8.5 +
    ridge
  );
}

export function frozenPeakBaseHeight(
  x: number,
  z: number,
  footprintRadius: number
): number {
  let lowestSurface = frozenSurfaceHeight(x, z);
  for (let index = 0; index < 16; index += 1) {
    const angle = (index / 16) * Math.PI * 2;
    lowestSurface = Math.min(
      lowestSurface,
      frozenSurfaceHeight(
        x + Math.cos(angle) * footprintRadius,
        z + Math.sin(angle) * footprintRadius
      )
    );
  }
  return lowestSurface - 4;
}

export function buildFrozenWorld(
  scene: Scene,
  assets: RuntimeAssets,
  quality: AdaptiveQuality
): FrozenWorldBuild {
  const root = new TransformNode("frozen-world-root", scene);
  const terrain = createSnowTerrain(scene, assets.textures.get("frozen-snow-albedo"));
  terrain.parent = root;
  const lake = createFrozenLake(scene, assets.textures.get("frozen-ice-albedo"));
  lake.parent = root;
  const peaks = createFrozenPeaks(
    scene,
    root,
    assets.textures.get("frozen-rock-albedo")
  );
  const decor = createFrozenDecor(
    scene,
    root,
    assets,
    assets.textures.get("frozen-glacier-albedo")
  );
  const snow = createSnow(scene, assets.textures.get("frozen-cloud-snow-atlas"));
  const renderMeshes = [terrain, lake, ...peaks, ...decor];
  const shadowCasters = [...peaks, ...decor];
  const shadowReceivers = [...renderMeshes];
  let particleDensity = quality.tuning.particleDensity;
  let enabled = false;
  const unsubscribe = quality.onChanged((profile) => {
    particleDensity = profile.particleDensity;
    snow.emitRate = Math.round(170 * particleDensity);
  });

  root.setEnabled(false);
  snow.stop();
  return {
    renderMeshes,
    shadowCasters,
    shadowReceivers,
    update(_deltaSeconds, playerPosition) {
      if (!enabled) return;
      snow.emitter = new Vector3(playerPosition.x, playerPosition.y + 8, playerPosition.z);
    },
    setEnabled(next) {
      enabled = next;
      root.setEnabled(next);
      if (next) {
        snow.emitRate = Math.round(170 * particleDensity);
        snow.start();
      } else {
        snow.stop();
      }
    },
    dispose() {
      unsubscribe();
      snow.particleTexture?.dispose();
      snow.dispose();
      root.dispose(false, false);
    },
    get particles() {
      return enabled ? snow.getActiveCount() : 0;
    }
  };
}

function createSnowTerrain(scene: Scene, texture?: Texture): Mesh {
  const terrain = MeshBuilder.CreateGround(
    "frozen-terrain",
    {
      width: FROZEN_HALF_EXTENT * 2,
      height: FROZEN_HALF_EXTENT * 2,
      subdivisions: 176
    },
    scene
  );
  const positions = terrain.getVerticesData(VertexBuffer.PositionKind);
  if (positions) {
    for (let index = 0; index < positions.length; index += 3) {
      positions[index + 1] = frozenSurfaceHeight(
        positions[index] ?? 0,
        positions[index + 2] ?? 0
      );
    }
    terrain.updateVerticesData(VertexBuffer.PositionKind, positions, false, false);
    terrain.createNormals(true);
  }
  const material = new PBRMaterial("frozen-terrain-material", scene);
  material.albedoColor = new Color3(0.79, 0.88, 0.94);
  material.roughness = 0.93;
  material.metallic = 0;
  if (texture) {
    const snowTexture = texture.clone();
    snowTexture.uScale = 9;
    snowTexture.vScale = 9;
    material.albedoTexture = snowTexture;
  }
  terrain.material = material;
  terrain.receiveShadows = true;
  return terrain;
}

function createFrozenLake(scene: Scene, texture?: Texture): Mesh {
  const lake = MeshBuilder.CreateDisc(
    "frozen-lake",
    { radius: 23, tessellation: 64 },
    scene
  );
  lake.rotation.x = Math.PI / 2;
  lake.scaling.set(1.25, 0.78, 1);
  lake.position.set(-32, frozenSurfaceHeight(-32, 10) + 0.12, 10);
  const material = new PBRMaterial("frozen-lake-material", scene);
  material.albedoColor = new Color3(0.34, 0.68, 0.82);
  material.metallic = 0.08;
  material.roughness = 0.19;
  material.alpha = 0.92;
  material.indexOfRefraction = 1.31;
  if (texture) {
    const iceTexture = texture.clone();
    iceTexture.uScale = 3;
    iceTexture.vScale = 3;
    material.albedoTexture = iceTexture;
  }
  lake.material = material;
  lake.receiveShadows = true;
  return lake;
}

function createFrozenPeaks(
  scene: Scene,
  root: TransformNode,
  texture?: Texture
): Mesh[] {
  const material = new StandardMaterial("frozen-peak-material", scene);
  material.diffuseColor = new Color3(0.56, 0.66, 0.73);
  material.ambientColor = new Color3(0.18, 0.23, 0.28);
  material.specularColor = new Color3(0.12, 0.18, 0.22);
  if (texture) {
    const rockTexture = texture.clone();
    rockTexture.uScale = 2.5;
    rockTexture.vScale = 2.5;
    material.diffuseTexture = rockTexture;
  }
  const snow = new StandardMaterial("frozen-peak-snow", scene);
  snow.diffuseColor = new Color3(0.9, 0.95, 0.98);
  snow.specularColor = new Color3(0.08, 0.12, 0.14);
  const peaks: Mesh[] = [];
  for (let index = 0; index < 14; index += 1) {
    const angle = (index / 14) * Math.PI * 2;
    const radius = 82 + (index % 3) * 5;
    const height = 18 + (index % 5) * 4.5;
    const bottomDiameter = 18 + (index % 4) * 3;
    const peak = MeshBuilder.CreateCylinder(
      `frozen-peak-${index}`,
      {
        height,
        diameterTop: 1.2 + (index % 2),
        diameterBottom: bottomDiameter,
        tessellation: 8
      },
      scene
    );
    peak.parent = root;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const buriedBase = frozenPeakBaseHeight(x, z, bottomDiameter * 0.5);
    peak.position.set(x, buriedBase + height * 0.5, z);
    peak.rotation.y = angle + index * 0.37;
    peak.scaling.z = 0.72 + (index % 3) * 0.12;
    peak.material = index % 3 === 0 ? snow : material;
    peaks.push(peak);
  }
  return peaks;
}

function createFrozenDecor(
  scene: Scene,
  root: TransformNode,
  assets: RuntimeAssets,
  glacierTexture?: Texture
): AbstractMesh[] {
  const placements: Array<{
    asset: "liyue-pine" | "mossy-boulder" | "broken-wind-arch" | "teal-crystal";
    x: number;
    z: number;
    scale: number;
    yaw: number;
  }> = [
    { asset: "liyue-pine", x: -18, z: 20, scale: 7.2, yaw: 0.2 },
    { asset: "liyue-pine", x: 20, z: 27, scale: 7.8, yaw: 1.1 },
    { asset: "liyue-pine", x: -54, z: -18, scale: 8.2, yaw: 2.4 },
    { asset: "liyue-pine", x: 56, z: -26, scale: 7.5, yaw: 0.7 },
    { asset: "liyue-pine", x: -67, z: 48, scale: 8.4, yaw: 1.8 },
    { asset: "liyue-pine", x: 63, z: 51, scale: 7.9, yaw: 2.9 },
    { asset: "mossy-boulder", x: -14, z: -42, scale: 2.6, yaw: 0.5 },
    { asset: "mossy-boulder", x: 27, z: -48, scale: 3.1, yaw: 1.7 },
    { asset: "mossy-boulder", x: -58, z: 5, scale: 2.8, yaw: 2.1 },
    { asset: "mossy-boulder", x: 53, z: 8, scale: 3.2, yaw: 0.1 },
    { asset: "broken-wind-arch", x: 5, z: 54, scale: 4.2, yaw: Math.PI },
    { asset: "teal-crystal", x: 43, z: 40, scale: 2.2, yaw: 0.4 },
    { asset: "teal-crystal", x: -48, z: 38, scale: 2.5, yaw: 2.2 },
    { asset: "teal-crystal", x: 37, z: -61, scale: 2.1, yaw: 1.3 }
  ];
  const snow = new PBRMaterial("frozen-decor-snow", scene);
  snow.albedoColor = new Color3(0.72, 0.84, 0.91);
  snow.roughness = 0.82;
  const ice = new PBRMaterial("frozen-decor-ice", scene);
  ice.albedoColor = new Color3(0.16, 0.68, 0.92);
  ice.emissiveColor = new Color3(0.02, 0.16, 0.28);
  ice.roughness = 0.24;
  if (glacierTexture) {
    ice.albedoTexture = glacierTexture.clone();
  }

  const result: AbstractMesh[] = [];
  placements.forEach((placement, index) => {
    const placementRoot = new TransformNode(`frozen-${placement.asset}-${index}`, scene);
    placementRoot.parent = root;
    const container = assets.containers.get(placement.asset);
    instantiateOrFallback(scene, placementRoot, container, placement.asset);
    placementRoot.position.set(
      placement.x,
      frozenSurfaceHeight(placement.x, placement.z),
      placement.z
    );
    placementRoot.scaling.setAll(placement.scale);
    placementRoot.rotationQuaternion = Quaternion.FromEulerAngles(0, placement.yaw, 0);
    const meshes = placementRoot.getChildMeshes(false);
    meshes.forEach((mesh) => {
      mesh.receiveShadows = true;
      if (placement.asset === "teal-crystal") {
        mesh.material = ice;
      } else if (!container) {
        mesh.material = snow;
      } else if (mesh.material) {
        const cloned = mesh.material.clone(`${mesh.material.name}-frozen-${index}`);
        if (cloned instanceof PBRMaterial) {
          cloned.albedoColor = Color3.Lerp(
            cloned.albedoColor,
            new Color3(0.78, 0.88, 0.94),
            placement.asset === "liyue-pine" ? 0.48 : 0.64
          );
          cloned.roughness = Math.max(0.72, cloned.roughness ?? 0.72);
        }
        mesh.material = cloned;
      }
    });
    result.push(...meshes);
  });
  return result;
}

function instantiateOrFallback(
  scene: Scene,
  root: TransformNode,
  container: AssetContainer | undefined,
  asset: string
): void {
  if (container) {
    const entries = container.instantiateModelsToScene(
      (name) => `frozen-${asset}-${name}`,
      false
    );
    entries.rootNodes.forEach((node) => {
      node.parent = root;
    });
    return;
  }
  if (asset === "liyue-pine") {
    const trunk = MeshBuilder.CreateCylinder(
      `${root.name}-trunk`,
      { height: 1.2, diameterTop: 0.1, diameterBottom: 0.2, tessellation: 7 },
      scene
    );
    trunk.parent = root;
    trunk.position.y = 0.6;
    for (let tier = 0; tier < 3; tier += 1) {
      const crown = MeshBuilder.CreateCylinder(
        `${root.name}-crown-${tier}`,
        {
          height: 0.48,
          diameterTop: 0,
          diameterBottom: 1.05 - tier * 0.2,
          tessellation: 8
        },
        scene
      );
      crown.parent = root;
      crown.position.y = 0.88 + tier * 0.29;
    }
    return;
  }
  if (asset === "broken-wind-arch") {
    [-1, 1].forEach((side) => {
      const pillar = MeshBuilder.CreateBox(
        `${root.name}-pillar-${side}`,
        { width: 0.28, height: side > 0 ? 1.65 : 1.25, depth: 0.38 },
        scene
      );
      pillar.parent = root;
      pillar.position.set(side * 0.64, side > 0 ? 0.825 : 0.625, 0);
    });
    return;
  }
  for (let index = 0; index < (asset === "teal-crystal" ? 4 : 3); index += 1) {
    const piece =
      asset === "teal-crystal"
        ? MeshBuilder.CreateCylinder(
            `${root.name}-ice-${index}`,
            {
              height: 0.65 + index * 0.13,
              diameterTop: 0,
              diameterBottom: 0.24,
              tessellation: 6
            },
            scene
          )
        : MeshBuilder.CreateIcoSphere(
            `${root.name}-rock-${index}`,
            { radius: 0.42, subdivisions: 1, flat: true },
            scene
          );
    piece.parent = root;
    piece.position.set((index - 1) * 0.28, 0.3 + index * 0.08, Math.sin(index) * 0.18);
    piece.rotation.z = (index - 1.5) * 0.12;
  }
}

function createSnow(scene: Scene, atlas?: Texture): ParticleSystem {
  const system = new ParticleSystem("frozen-snow", 900, scene, undefined, Boolean(atlas));
  system.particleTexture = atlas ?? createSnowTexture(scene);
  if (atlas) {
    const size = atlas.getSize();
    system.spriteCellWidth = Math.max(1, Math.floor(size.width / 2));
    system.spriteCellHeight = Math.max(1, Math.floor(size.height / 2));
    system.startSpriteCellID = 2;
    system.endSpriteCellID = 2;
  }
  system.emitter = new Vector3(0, 8, 0);
  system.minEmitBox = new Vector3(-22, -3, -22);
  system.maxEmitBox = new Vector3(22, 8, 22);
  system.color1 = new Color4(0.94, 0.98, 1, 0.9);
  system.color2 = new Color4(0.7, 0.86, 1, 0.65);
  system.minSize = 0.045;
  system.maxSize = 0.17;
  system.minLifeTime = 3.5;
  system.maxLifeTime = 8;
  system.emitRate = 170;
  system.direction1 = new Vector3(0.7, -1.6, 0.25);
  system.direction2 = new Vector3(2.2, -0.6, 1.1);
  system.minAngularSpeed = -1.2;
  system.maxAngularSpeed = 1.2;
  system.gravity = new Vector3(0.18, -0.22, 0.08);
  system.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  return system;
}

function createSnowTexture(scene: Scene): DynamicTexture {
  const texture = new DynamicTexture("snow-fallback-texture", 32, scene, false);
  const context = texture.getContext();
  const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 14);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.45, "rgba(225,244,255,.85)");
  gradient.addColorStop(1, "rgba(225,244,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 32, 32);
  texture.hasAlpha = true;
  texture.update();
  return texture;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const ratio = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return ratio * ratio * (3 - 2 * ratio);
}
