import { describe, expect, it } from "vitest";
import {
  FROZEN_HALF_EXTENT,
  FROZEN_LANDING,
  frozenPeakBaseHeight,
  frozenSurfaceHeight
} from "./frozenWorld";

describe("frozen world layout", () => {
  it("keeps deterministic finite terrain samples across the playable region", () => {
    for (let x = -FROZEN_HALF_EXTENT; x <= FROZEN_HALF_EXTENT; x += 8) {
      for (let z = -FROZEN_HALF_EXTENT; z <= FROZEN_HALF_EXTENT; z += 8) {
        const height = frozenSurfaceHeight(x, z);
        expect(Number.isFinite(height)).toBe(true);
        expect(Math.abs(height)).toBeLessThan(40);
      }
    }
  });

  it("provides a safe, gently graded landing area", () => {
    const center = frozenSurfaceHeight(FROZEN_LANDING.x, FROZEN_LANDING.z);
    const samples = [
      frozenSurfaceHeight(FROZEN_LANDING.x + 2, FROZEN_LANDING.z),
      frozenSurfaceHeight(FROZEN_LANDING.x - 2, FROZEN_LANDING.z),
      frozenSurfaceHeight(FROZEN_LANDING.x, FROZEN_LANDING.z + 2),
      frozenSurfaceHeight(FROZEN_LANDING.x, FROZEN_LANDING.z - 2)
    ];
    samples.forEach((height) => {
      expect(Math.abs(height - center)).toBeLessThan(0.45);
    });
  });

  it("buries every mountain footprint below its surrounding terrain", () => {
    for (let index = 0; index < 14; index += 1) {
      const angle = (index / 14) * Math.PI * 2;
      const radius = 82 + (index % 3) * 5;
      const footprint = (18 + (index % 4) * 3) * 0.5;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const base = frozenPeakBaseHeight(x, z, footprint);
      for (let sample = 0; sample < 16; sample += 1) {
        const sampleAngle = (sample / 16) * Math.PI * 2;
        expect(base).toBeLessThan(
          frozenSurfaceHeight(
            x + Math.cos(sampleAngle) * footprint,
            z + Math.sin(sampleAngle) * footprint
          )
        );
      }
    }
  });
});
