import { NullEngine, Scene, Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import type { RuntimeAssets } from "../core/contracts";
import { EnemySystem, isWithinAimAssistCone } from "./enemies";

function assets(): RuntimeAssets {
  return {
    containers: new Map(),
    textures: new Map(),
    videos: new Map(),
    audio: new Map(),
    audioData: new Map(),
    failed: []
  };
}

describe("EnemySystem", () => {
  it("spawns the selected eight-enemy population and applies Cryo melt damage", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const enemies = new EnemySystem(scene, assets(), () => 0);

    expect(enemies.snapshot).toMatchObject({
      alive: 8,
      total: 8,
      completeAnimationSets: 0,
      playingSkeletalAnimations: 0,
      proceduralAnimationAgents: 3
    });
    const result = enemies.hitSphere(new Vector3(19, 0.8, 20), 0.8, {
      damage: 700,
      frost: 55,
      heavy: true,
      source: Vector3.Zero()
    });
    expect(result.hits).toBeGreaterThan(0);
    expect(result.defeated).toBeGreaterThan(0);
    expect(enemies.snapshot.alive).toBeLessThan(8);

    enemies.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("telegraphs then delivers an enemy attack at close range", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const enemies = new EnemySystem(scene, assets(), () => 0);
    let damage = 0;
    const player = new Vector3(16, 0, 15.5);
    for (let index = 0; index < 20; index += 1) {
      enemies.update(0.1, player, false, (amount) => {
        damage += amount;
      });
    }
    expect(damage).toBeGreaterThan(0);

    enemies.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("automatically acquires a target near the cast direction and keeps it sticky", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const enemies = new EnemySystem(scene, assets(), () => 0);
    const origin = new Vector3(0, 1.15, 0);

    const acquired = enemies.aimPoint(origin, new Vector3(1, 0, 1));
    expect(acquired).toBeDefined();
    expect(acquired!.x).toBeCloseTo(16);

    const sticky = enemies.aimPoint(origin, Vector3.Forward());
    expect(sticky).toBeDefined();
    expect(sticky!.x).toBeCloseTo(acquired!.x);

    enemies.dispose();
    scene.dispose();
    engine.dispose();
  });
});

describe("isWithinAimAssistCone", () => {
  it("accepts offsets inside the cone and rejects targets too far to the side", () => {
    const threshold = Math.cos((30 * Math.PI) / 180);
    expect(
      isWithinAimAssistCone(
        Vector3.Forward(),
        new Vector3(Math.sin(Math.PI / 9), 0, Math.cos(Math.PI / 9)),
        threshold
      )
    ).toBe(true);
    expect(
      isWithinAimAssistCone(
        Vector3.Forward(),
        new Vector3(1, 0, 1),
        threshold
      )
    ).toBe(false);
  });
});
