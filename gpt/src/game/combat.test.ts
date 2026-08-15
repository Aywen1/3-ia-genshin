import { Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { resolveProjectileDirection } from "./combat";

describe("resolveProjectileDirection", () => {
  it("removes the camera pitch so an unaimed projectile travels forward", () => {
    const direction = resolveProjectileDirection(
      new Vector3(2, -3, 4),
      new Vector3(0, 1.2, 0)
    );

    expect(direction.y).toBe(0);
    expect(direction.x).toBeGreaterThan(0);
    expect(direction.z).toBeGreaterThan(0);
    expect(direction.length()).toBeCloseTo(1);
  });

  it("aims from the projectile origin when an assisted target is valid", () => {
    const origin = new Vector3(3, 1.2, -2);
    const target = new Vector3(9, 2.1, 10);
    const direction = resolveProjectileDirection(
      new Vector3(0, -1, 1),
      origin,
      target
    );
    const expected = target.subtract(origin).normalize();

    expect(direction.x).toBeCloseTo(expected.x);
    expect(direction.y).toBeCloseTo(expected.y);
    expect(direction.z).toBeCloseTo(expected.z);
  });
});
