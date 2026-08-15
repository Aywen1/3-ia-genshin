import { describe, expect, it } from "vitest";
import {
  createSnezhnayaPlacements,
  placementFoundationRange,
  SNEZHNAYA_HALF_EXTENT,
  SNEZHNAYA_LANDING,
  SNEZHNAYA_OBSERVATORY,
  SNEZHNAYA_QUEST_GIVER,
  snezhnayaSurfaceHeight
} from "./snezhnayaLayout";
import { SNEZHNAYA_RAIL_HEIGHT } from "./snezhnayaTrain";

describe("Snezhnaya layout", () => {
  it("keeps the compact 240 metre hub finite and bounded", () => {
    expect(SNEZHNAYA_HALF_EXTENT).toBe(120);
    for (let z = -SNEZHNAYA_HALF_EXTENT; z <= SNEZHNAYA_HALF_EXTENT; z += 8) {
      for (let x = -SNEZHNAYA_HALF_EXTENT; x <= SNEZHNAYA_HALF_EXTENT; x += 8) {
        const height = snezhnayaSurfaceHeight(x, z);
        expect(Number.isFinite(height)).toBe(true);
        expect(Math.abs(height)).toBeLessThan(80);
      }
    }
  });

  it("puts the quest giver inside interaction range at the landing", () => {
    expect(
      Math.hypot(
        SNEZHNAYA_QUEST_GIVER.x - SNEZHNAYA_LANDING.x,
        SNEZHNAYA_QUEST_GIVER.z - SNEZHNAYA_LANDING.z
      )
    ).toBeLessThanOrEqual(5);
  });

  it("provides a stable arrival plateau", () => {
    const center = snezhnayaSurfaceHeight(SNEZHNAYA_LANDING.x, SNEZHNAYA_LANDING.z);
    const samples = [
      snezhnayaSurfaceHeight(SNEZHNAYA_LANDING.x + 2, SNEZHNAYA_LANDING.z),
      snezhnayaSurfaceHeight(SNEZHNAYA_LANDING.x - 2, SNEZHNAYA_LANDING.z),
      snezhnayaSurfaceHeight(SNEZHNAYA_LANDING.x, SNEZHNAYA_LANDING.z + 2),
      snezhnayaSurfaceHeight(SNEZHNAYA_LANDING.x, SNEZHNAYA_LANDING.z - 2)
    ];
    samples.forEach((height) => expect(Math.abs(height - center)).toBeLessThan(0.4));
  });

  it("places 38 static families alongside the two train families", () => {
    const unique = new Set(createSnezhnayaPlacements().map((entry) => entry.asset));
    expect(unique.size).toBe(38);
    expect(unique.has("snez-central-station")).toBe(true);
    expect(unique.has("snez-frozen-reeds")).toBe(true);
  });

  it("samples adaptive foundations across every large footprint", () => {
    const supported = createSnezhnayaPlacements().filter(
      (placement) => placement.footprint
    );
    expect(supported.length).toBeGreaterThanOrEqual(12);
    supported.forEach((placement) => {
      const range = placementFoundationRange(placement);
      expect(Number.isFinite(range.top)).toBe(true);
      expect(Number.isFinite(range.bottom)).toBe(true);
      expect(range.top).toBeGreaterThanOrEqual(range.bottom);
      expect(range.top - range.bottom).toBeLessThan(12);
    });
  });

  it("supports the cliff observatory across its complete footprint", () => {
    const range = placementFoundationRange({
      asset: "quest-observatory",
      x: SNEZHNAYA_OBSERVATORY.x,
      z: SNEZHNAYA_OBSERVATORY.z,
      yaw: 0,
      scale: 1,
      footprint: {
        halfWidth: 8.5,
        halfDepth: 9.2,
        foundationDepth: 1.8
      }
    });

    expect(range.top - range.bottom).toBeGreaterThan(4);
    expect(range.top - range.bottom).toBeLessThan(8);
  });

  it("keeps rail sleepers on the snow instead of suspending the loop", () => {
    expect(SNEZHNAYA_RAIL_HEIGHT).toBeGreaterThanOrEqual(0.12);
    expect(SNEZHNAYA_RAIL_HEIGHT).toBeLessThanOrEqual(0.2);
  });
});
