import { describe, expect, it } from "vitest";
import { QUALITY_PROFILES } from "../core/quality";
import {
  buildStylizedPeakGeometry,
  decorVisibilityDistance,
  meadowHeight,
  worldSurfaceHeight
} from "./world";
import {
  BRIDGE_CENTER,
  DECOR_SPECS,
  RAVINES,
  generateDecorPlacements,
  ravineAt,
  sampleSurface,
  streamCenterX,
  terrainHeight,
  terrainHeightWithoutRavines,
  waterSurfaceHeight
} from "./worldLayout";

describe("meadowHeight", () => {
  it("is deterministic and finite throughout the playable bounds", () => {
    for (let x = -120; x <= 120; x += 20) {
      for (let z = -120; z <= 120; z += 20) {
      const first = meadowHeight(x, z);
      expect(Number.isFinite(first)).toBe(true);
      expect(meadowHeight(x, z)).toBe(first);
      expect(Math.abs(first)).toBeLessThan(72);
      }
    }
  });

  it("keeps the spawn area gently sloped", () => {
    const center = meadowHeight(0, 0);
    expect(Math.abs(meadowHeight(1, 0) - center)).toBeLessThan(0.2);
    expect(Math.abs(meadowHeight(0, 1) - center)).toBeLessThan(0.2);
  });

  it("raises several unmistakable mountain massifs inside the playable terrain", () => {
    expect(meadowHeight(-91, 79)).toBeGreaterThan(20);
    expect(meadowHeight(88, 91)).toBeGreaterThan(24);
    expect(meadowHeight(96, -58)).toBeGreaterThan(20);
  });

  it("builds closed mountain tops without needle-like or invalid triangles", () => {
    const width = 20;
    const geometry = buildStylizedPeakGeometry(
      84,
      -51,
      12,
      width,
      40,
      16,
      5.2,
      4
    );
    const vertexCount = geometry.positions.length / 3;
    const topCenter = vertexCount - 2;
    const topCenterX = geometry.positions[topCenter * 3] ?? 0;
    const topCenterZ = geometry.positions[topCenter * 3 + 2] ?? 0;

    expect(geometry.positions.every(Number.isFinite)).toBe(true);
    expect(geometry.normals.every(Number.isFinite)).toBe(true);
    expect(
      geometry.indices.every((index) => index >= 0 && index < vertexCount)
    ).toBe(true);
    expect(geometry.indices).toContain(topCenter);

    const topRadii = Array.from({ length: geometry.segments }, (_, segment) => {
      const vertex = geometry.topRingStart + segment;
      return Math.hypot(
        (geometry.positions[vertex * 3] ?? 0) - topCenterX,
        (geometry.positions[vertex * 3 + 2] ?? 0) - topCenterZ
      );
    });
    expect(Math.min(...topRadii)).toBeGreaterThan(width * 0.19);
    expect(
      maxTriangleEdge(geometry.positions, geometry.indices, vertexCount - 1)
    ).toBeLessThan(18);
  });

  it("grounds the player on the visible path instead of the terrain below it", () => {
    expect(worldSurfaceHeight(0, 0) - meadowHeight(0, 0)).toBeCloseTo(0.055);
    expect(worldSurfaceHeight(20, -22)).toBe(terrainHeight(20, -22));
  });

  it("carves a shallow stream while keeping the bridge walkable", () => {
    const z = BRIDGE_CENTER.z;
    const x = streamCenterX(z);
    expect(terrainHeight(x, z)).toBeLessThan(meadowHeight(x, z) - 0.5);
    expect(waterSurfaceHeight(x, z)).toBeGreaterThan(terrainHeight(x, z));
    expect(worldSurfaceHeight(BRIDGE_CENTER.x, z)).toBeGreaterThan(
      waterSurfaceHeight(BRIDGE_CENTER.x, z) + 0.9
    );
  });

  it("samples a normalized terrain-aware surface", () => {
    const meadow = sampleSurface(24, 24);
    const length = Math.hypot(meadow.normal.x, meadow.normal.y, meadow.normal.z);
    expect(length).toBeCloseTo(1, 5);
    expect(meadow.slope).toBeGreaterThanOrEqual(0);
    expect(["meadow", "alpine", "rock", "wetland", "path", "chasm"]).toContain(
      meadow.biome
    );
  });

  it("cuts two deep finite ravines next to but not across the spawn", () => {
    expect(RAVINES).toHaveLength(2);
    expect(ravineAt(0, 0)).toBeUndefined();
    for (const ravine of RAVINES) {
      expect(Math.hypot(ravine.x, ravine.z)).toBeLessThan(45);
      const rim = terrainHeightWithoutRavines(ravine.x, ravine.z);
      const floor = worldSurfaceHeight(ravine.x, ravine.z);
      expect(Number.isFinite(floor)).toBe(true);
      expect(rim - floor).toBeGreaterThan(ravine.depth - 0.5);
    }
  });

  it("places all twenty-eight Meshy decor families deterministically outside the spawn", () => {
    const first = generateDecorPlacements();
    const second = generateDecorPlacements();
    expect(DECOR_SPECS).toHaveLength(28);
    expect(first).toEqual(second);
    expect(new Set(first.map((placement) => placement.assetId)).size).toBe(28);
    expect(first.length).toBeGreaterThanOrEqual(400);
    expect(
      first
        .filter((placement) => placement.assetId !== "wooden-signpost")
        .every((placement) => Math.hypot(placement.x, placement.z) > 14)
    ).toBe(true);
  });

  it("keeps real runtime models visible without a distant proxy tier", () => {
    expect(decorVisibilityDistance("tree", QUALITY_PROFILES.balanced)).toBe(
      QUALITY_PROFILES.balanced.farDecorDistance
    );
    expect(decorVisibilityDistance("rock", QUALITY_PROFILES.high)).toBe(
      QUALITY_PROFILES.high.farDecorDistance
    );
    expect(decorVisibilityDistance("foliage", QUALITY_PROFILES.balanced)).toBe(
      QUALITY_PROFILES.balanced.foliageDistance
    );
  });
});

function maxTriangleEdge(
  positions: number[],
  indices: number[],
  ignoredVertex: number
): number {
  let maximum = 0;
  for (let index = 0; index < indices.length; index += 3) {
    const triangle = [
      indices[index] ?? 0,
      indices[index + 1] ?? 0,
      indices[index + 2] ?? 0
    ];
    if (triangle.includes(ignoredVertex)) continue;
    for (let edge = 0; edge < 3; edge += 1) {
      const start = triangle[edge] ?? 0;
      const end = triangle[(edge + 1) % 3] ?? 0;
      maximum = Math.max(
        maximum,
        Math.hypot(
          (positions[start * 3] ?? 0) - (positions[end * 3] ?? 0),
          (positions[start * 3 + 1] ?? 0) - (positions[end * 3 + 1] ?? 0),
          (positions[start * 3 + 2] ?? 0) - (positions[end * 3 + 2] ?? 0)
        )
      );
    }
  }
  return maximum;
}
