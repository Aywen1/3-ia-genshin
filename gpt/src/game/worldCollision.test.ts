import { describe, expect, it } from "vitest";
import { Vector3 } from "@babylonjs/core";
import {
  BRIDGE_CENTER,
  RAVINES,
  fromRavineLocal,
  worldSurfaceHeight
} from "./worldLayout";
import { createWorldCollision } from "./worldCollision";
import {
  SPRING_CENTER,
  SPRING_RADIUS,
  SPRING_TOP_HEIGHT
} from "./spring";
import {
  SNEZHNAYA_LAKE_CENTER,
  snezhnayaSurfaceHeight
} from "./snezhnayaLayout";

describe("ravine climbing collision", () => {
  it("finds a bounded inward-facing climb surface on every ravine wall", () => {
    const collision = createWorldCollision();
    for (const ravine of RAVINES) {
      const localZ = ravine.width * 0.5 - 0.35;
      const point = fromRavineLocal(ravine, 0, localZ);
      const floor = worldSurfaceHeight(ravine.x, ravine.z);
      const surface = collision.probeClimbSurface(
        new Vector3(point.x, floor + 4, point.z),
        new Vector3(0, 0, 1),
        1
      );
      expect(surface).toBeDefined();
      expect(surface?.normal.length()).toBeCloseTo(1, 5);
      expect(surface?.topY).toBeGreaterThan(surface?.bottomY ?? 0);
      expect(surface?.topY).toBeGreaterThan(floor + ravine.depth - 1);
    }
  });

  it("does not report climbable walls at the safe spawn", () => {
    expect(
      createWorldCollision().probeClimbSurface(new Vector3(0, 1, 0))
    ).toBeUndefined();
  });

  it("launches only a descending airborne player crossing the spring plate", () => {
    const collision = createWorldCollision();
    expect(
      collision.probeSpringPad(
        SPRING_CENTER.x,
        SPRING_CENTER.z,
        SPRING_TOP_HEIGHT + 0.2,
        SPRING_TOP_HEIGHT - 0.1,
        -2
      )
    ).toBe(true);
    expect(
      collision.probeSpringPad(
        SPRING_CENTER.x,
        SPRING_CENTER.z,
        SPRING_TOP_HEIGHT - 0.1,
        SPRING_TOP_HEIGHT + 0.2,
        2
      )
    ).toBe(false);
    expect(
      collision.probeSpringPad(
        SPRING_CENTER.x + SPRING_RADIUS + 1,
        SPRING_CENTER.z,
        SPRING_TOP_HEIGHT + 0.2,
        SPRING_TOP_HEIGHT - 0.1,
        -2
      )
    ).toBe(false);
  });

  it("switches ground sampling and disables meadow interactions in Snezhnaya", () => {
    const collision = createWorldCollision();
    collision.setRegion("snezhnaya");
    expect(collision.region).toBe("snezhnaya");
    expect(collision.sampleGround(18, -22)).toBeCloseTo(
      snezhnayaSurfaceHeight(18, -22),
      6
    );
    expect(
      collision.probeSpringPad(
        SPRING_CENTER.x,
        SPRING_CENTER.z,
        SPRING_TOP_HEIGHT + 0.2,
        SPRING_TOP_HEIGHT - 0.1,
        -2
      )
    ).toBe(false);
    expect(
      collision.probeClimbSurface(new Vector3(29, 2, 5))
    ).toBeUndefined();
  });

  it("exposes only the frozen lake as a skating surface", () => {
    const collision = createWorldCollision();
    expect(
      collision.isIce(SNEZHNAYA_LAKE_CENTER.x, SNEZHNAYA_LAKE_CENTER.z)
    ).toBe(false);
    collision.setRegion("snezhnaya");
    expect(
      collision.isIce(SNEZHNAYA_LAKE_CENTER.x, SNEZHNAYA_LAKE_CENTER.z)
    ).toBe(true);
    expect(collision.isIce(0, 25)).toBe(false);
  });

  it("classifies deterministic materials for surface-aware footsteps", () => {
    const collision = createWorldCollision();
    expect(collision.surfaceAt(0, 0)).toBe("dirt");
    expect(collision.surfaceAt(BRIDGE_CENTER.x, BRIDGE_CENTER.z)).toBe("wood");
    collision.setRegion("snezhnaya");
    expect(
      collision.surfaceAt(
        SNEZHNAYA_LAKE_CENTER.x,
        SNEZHNAYA_LAKE_CENTER.z
      )
    ).toBe("ice");
    expect(collision.surfaceAt(90, 80)).toBe("snow");
    expect(collision.surfaceAt(0, 0)).toBe("stone");
  });
});
