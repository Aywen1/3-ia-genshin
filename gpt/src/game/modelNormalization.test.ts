import {
  Animation,
  AnimationGroup,
  MeshBuilder,
  NullEngine,
  Scene,
  TransformNode,
  Vector3
} from "@babylonjs/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  groundModelHierarchy,
  measureModelHierarchy,
  normalizeModelHierarchy,
  stabilizeAnimationRootMotion
} from "./modelNormalization";

describe("model hierarchy grounding", () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });

  it("measures imported unit-conversion transforms in visual-root space", () => {
    const visualRoot = new TransformNode("visual", scene);
    const importedRoot = new TransformNode("imported", scene);
    importedRoot.parent = visualRoot;
    importedRoot.scaling.setAll(0.01);
    const mesh = MeshBuilder.CreateBox(
      "centimetre-model",
      { width: 100, height: 200, depth: 80 },
      scene
    );
    mesh.parent = importedRoot;
    mesh.position.y = 100;

    const bounds = measureModelHierarchy(visualRoot);

    expect(bounds?.minimum.y).toBeCloseTo(0, 5);
    expect(bounds?.maximum.y).toBeCloseTo(2, 5);
  });

  it("grounds centered static models without moving their gameplay root", () => {
    const gameplayRoot = new TransformNode("agent", scene);
    gameplayRoot.position.set(12, 4.5, -7);
    const visualRoot = new TransformNode("agent-visual", scene);
    visualRoot.parent = gameplayRoot;
    const mesh = MeshBuilder.CreateBox("centered-mesh", { size: 2 }, scene);
    mesh.parent = visualRoot;

    const offset = groundModelHierarchy(visualRoot);
    gameplayRoot.computeWorldMatrix(true);
    mesh.computeWorldMatrix(true);
    const worldBounds = gameplayRoot.getHierarchyBoundingVectors(true);

    expect(offset).toBeCloseTo(1, 5);
    expect(gameplayRoot.position.asArray()).toEqual([12, 4.5, -7]);
    expect(worldBounds.min.y).toBeCloseTo(4.5, 5);
  });

  it("normalizes size and applies a deliberate terrain inset", () => {
    const visualRoot = new TransformNode("decor", scene);
    const mesh = MeshBuilder.CreateBox(
      "decor-mesh",
      { width: 2, height: 4, depth: 1 },
      scene
    );
    mesh.parent = visualRoot;

    normalizeModelHierarchy(visualRoot, {
      axis: "y",
      targetSize: 8,
      groundInset: 0.25
    });
    visualRoot.computeWorldMatrix(true);
    mesh.computeWorldMatrix(true);
    const bounds = visualRoot.getHierarchyBoundingVectors(true);

    expect(bounds.max.y - bounds.min.y).toBeCloseTo(8, 5);
    expect(bounds.min.y).toBeCloseTo(-0.25, 5);
  });
});

describe("animation root stabilization", () => {
  it("rebases Meshy Hips keys to the target rig and removes horizontal drift", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const hips = new TransformNode("citizen-Hips", scene);
    hips.position.set(2, 94, -3);
    const animation = new Animation(
      "foreign-root-motion",
      "position",
      30,
      Animation.ANIMATIONTYPE_VECTOR3,
      Animation.ANIMATIONLOOPMODE_CYCLE
    );
    animation.setKeys([
      { frame: 0, value: new Vector3(10, 80, 20) },
      { frame: 12, value: new Vector3(50, 100, -40) }
    ]);
    const group = new AnimationGroup("walk", scene);
    group.addTargetedAnimation(animation, hips);

    expect(
      stabilizeAnimationRootMotion(group, { maxVerticalDelta: 4 })
    ).toBe(1);
    const values = animation
      .getKeys()
      .map((key) => (key.value as Vector3).asArray());

    expect(values).toEqual([
      [2, 94, -3],
      [2, 98, -3]
    ]);
    expect(hips.position.asArray()).toEqual([2, 94, -3]);
    group.dispose();
    scene.dispose();
    engine.dispose();
  });
});
