import {
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  TransformNode,
  Vector3
} from "@babylonjs/core";
import type { AbstractMesh, Scene } from "@babylonjs/core";
import type { RuntimeAssets } from "../core/contracts";
import { worldSurfaceHeight } from "./worldLayout";

export const SPRING_CENTER = { x: 0, z: 9 } as const;
export const SPRING_RADIUS = 2.45;
export const SPRING_TOP_HEIGHT =
  worldSurfaceHeight(SPRING_CENTER.x, SPRING_CENTER.z) + 1.08;
export const SPRING_LAUNCH_VELOCITY = new Vector3(14, 58, 18);

export interface SpringBuild {
  renderMeshes: AbstractMesh[];
  shadowCasters: AbstractMesh[];
  trigger: () => void;
  update: (deltaSeconds: number) => void;
  dispose: () => void;
}

export function buildSpring(scene: Scene, assets: RuntimeAssets): SpringBuild {
  const root = new TransformNode("giant-spring-root", scene);
  const visual = new TransformNode("giant-spring-animated", scene);
  visual.parent = root;
  const container = assets.containers.get("giant-spring");
  if (container) {
    const instance = container.instantiateModelsToScene(
      (name) => `giant-spring-${name}`,
      false
    );
    instance.rootNodes.forEach((node) => {
      node.parent = visual;
    });
  }
  if (visual.getChildMeshes(false).length === 0) {
    createFallbackSpring(scene, visual);
  }

  root.position.set(
    SPRING_CENTER.x,
    worldSurfaceHeight(SPRING_CENTER.x, SPRING_CENTER.z),
    SPRING_CENTER.z
  );
  fitSpringVisual(visual);
  const meshes = root.getChildMeshes(false);
  meshes.forEach((mesh) => {
    mesh.receiveShadows = true;
    mesh.isPickable = false;
  });

  let animationTime = Number.POSITIVE_INFINITY;
  return {
    renderMeshes: meshes,
    shadowCasters: meshes,
    trigger() {
      animationTime = 0;
    },
    update(deltaSeconds) {
      animationTime += deltaSeconds;
      const scaleY =
        animationTime < 0.18
          ? lerp(1, 0.28, animationTime / 0.18)
          : animationTime < 0.34
            ? lerp(0.28, 1.18, (animationTime - 0.18) / 0.16)
            : animationTime < 0.58
              ? lerp(1.18, 1, (animationTime - 0.34) / 0.24)
              : 1;
      visual.scaling.y = scaleY;
      const pulse = Math.max(0, 1 - animationTime / 0.62);
      meshes.forEach((mesh) => {
        const material = mesh.material;
        if (material instanceof PBRMaterial) {
          material.emissiveColor = new Color3(0.12, 0.56, 0.82).scale(pulse * 0.55);
        }
      });
    },
    dispose() {
      root.dispose(false, false);
    }
  };
}

function createFallbackSpring(scene: Scene, parent: TransformNode): void {
  const metal = new PBRMaterial("spring-fallback-metal", scene);
  metal.albedoColor = new Color3(0.14, 0.38, 0.53);
  metal.metallic = 0.72;
  metal.roughness = 0.28;
  const gold = new PBRMaterial("spring-fallback-gold", scene);
  gold.albedoColor = new Color3(0.84, 0.61, 0.18);
  gold.metallic = 0.76;
  gold.roughness = 0.24;

  const path: Vector3[] = [];
  const segments = 112;
  for (let index = 0; index <= segments; index += 1) {
    const ratio = index / segments;
    const angle = ratio * Math.PI * 2 * 5.25;
    path.push(
      new Vector3(
        Math.cos(angle) * 2.02,
        0.12 + ratio * 0.76,
        Math.sin(angle) * 2.02
      )
    );
  }
  const coil = MeshBuilder.CreateTube(
    "spring-fallback-coil",
    { path, radius: 0.22, tessellation: 10, cap: Mesh.CAP_ALL },
    scene
  );
  coil.parent = parent;
  coil.material = metal;

  const base = MeshBuilder.CreateCylinder(
    "spring-fallback-base",
    { height: 0.18, diameter: 5.5, tessellation: 32 },
    scene
  );
  base.parent = parent;
  base.position.y = 0.09;
  base.material = gold;
  const plate = MeshBuilder.CreateCylinder(
    "spring-fallback-plate",
    { height: 0.2, diameter: 5.15, tessellation: 32 },
    scene
  );
  plate.parent = parent;
  plate.position.y = 0.98;
  plate.material = gold;
  const rune = MeshBuilder.CreateTorus(
    "spring-fallback-rune",
    { diameter: 3.85, thickness: 0.13, tessellation: 36 },
    scene
  );
  rune.parent = parent;
  rune.position.y = 1.09;
  rune.material = metal;
}

function fitSpringVisual(root: TransformNode): void {
  root.computeWorldMatrix(true);
  root.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
  const bounds = root.getHierarchyBoundingVectors(true);
  const width = Math.max(0.001, bounds.max.x - bounds.min.x);
  const depth = Math.max(0.001, bounds.max.z - bounds.min.z);
  const height = Math.max(0.001, bounds.max.y - bounds.min.y);
  root.scaling.set(5.5 / width, 1.08 / height, 5.5 / depth);
  root.computeWorldMatrix(true);
  const scaled = root.getHierarchyBoundingVectors(true);
  root.position.y -= scaled.min.y;
}

function lerp(start: number, end: number, ratio: number): number {
  return start + (end - start) * Math.max(0, Math.min(1, ratio));
}
