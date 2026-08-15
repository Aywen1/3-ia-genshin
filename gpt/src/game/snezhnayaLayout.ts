import { Vector3 } from "@babylonjs/core";

export const SNEZHNAYA_HALF_EXTENT = 120;
export const SNEZHNAYA_SECTOR_SIZE = 40;
export const SNEZHNAYA_LANDING = new Vector3(0, 0, -46);
export const SNEZHNAYA_QUEST_GIVER = new Vector3(0, 0, -42.25);
export const SNEZHNAYA_LAKE_CENTER = new Vector3(-48, 0, -14);
export const SNEZHNAYA_CITY_CENTER = new Vector3(0, 0, 25);
export const SNEZHNAYA_OBSERVATORY = new Vector3(70, 0, -48);

export interface SnezhnayaFootprint {
  halfWidth: number;
  halfDepth: number;
  foundationDepth: number;
}

export interface SnezhnayaPlacement {
  asset: string;
  x: number;
  z: number;
  yaw: number;
  scale: number;
  hero?: boolean;
  footprint?: SnezhnayaFootprint;
}

export function snezhnayaSurfaceHeight(x: number, z: number): number {
  const distanceToEdge = Math.max(Math.abs(x), Math.abs(z));
  const edge = smoothstep(92, SNEZHNAYA_HALF_EXTENT, distanceToEdge);
  const natural =
    Math.sin(x * 0.027) * 1.55 +
    Math.cos(z * 0.024) * 1.25 +
    Math.sin((x + z) * 0.016) * 0.85 +
    Math.cos((x - z) * 0.041) * 0.42;

  const landingDistance = Math.hypot(x - SNEZHNAYA_LANDING.x, z - SNEZHNAYA_LANDING.z);
  const landing = 1 - smoothstep(13, 31, landingDistance);

  const lakeDistance = Math.hypot((x + 48) / 1.42, (z + 14) / 0.9);
  const lake = 1 - smoothstep(25, 33, lakeDistance);

  const cityDistance = Math.hypot(x / 1.08, (z - 25) / 0.9);
  const cityPlateau = 1 - smoothstep(38, 58, cityDistance);
  const upperTerrace = 1 - smoothstep(15, 28, Math.hypot(x / 1.1, z - 53));
  const gateRoad = 1 - smoothstep(5.5, 12, Math.abs(x));
  const gateReach = 1 - smoothstep(16, 58, Math.abs(z + 4));

  const railGorgeCenter = 80 + Math.sin(z * 0.032) * 6;
  const gorge =
    (1 - smoothstep(5, 15, Math.abs(x - railGorgeCenter))) *
    smoothstep(15, 64, Math.abs(z - 8));

  const tundraRidges =
    smoothstep(52, 112, x) *
    (2.6 + Math.sin(z * 0.052) * 1.9 + Math.cos((x + z) * 0.031) * 1.1);
  const alpineRing =
    edge *
    (11 +
      Math.sin(Math.atan2(z, x) * 7 + 0.8) * 3.4 +
      Math.max(0, Math.sin(x * 0.055 - z * 0.031)) * 7.2);

  let height = natural + tundraRidges - gorge * 5.8;
  height = mix(height, -1.85, lake);
  height = mix(height, 5.4 + Math.sin(x * 0.08) * 0.18, cityPlateau);
  height = mix(height, 10.4, upperTerrace);
  height = mix(height, 2.7 + (z + 4) * 0.035, gateRoad * gateReach * 0.82);
  height = mix(height, 0.2, landing);
  return mix(height + alpineRing, 0.2, landing);
}

export function snezhnayaSectorKey(x: number, z: number): string {
  return `${Math.floor((x + SNEZHNAYA_HALF_EXTENT) / SNEZHNAYA_SECTOR_SIZE)}:${
    Math.floor((z + SNEZHNAYA_HALF_EXTENT) / SNEZHNAYA_SECTOR_SIZE)
  }`;
}

export function createSnezhnayaPlacements(): SnezhnayaPlacement[] {
  const placements: SnezhnayaPlacement[] = [
    place("snez-central-station", 24, 2, -0.38, 1.12, true),
    place("snez-palace-gate", 0, 68, Math.PI, 1.16, true),
    place("snez-noble-house", -21, 48, 0.28, 0.94),
    place("snez-citizen-house", 24, 46, -0.24, 0.98),
    place("snez-workshop", 51, 17, -1.12, 1),
    place("snez-winter-kiosk", -8, 18, 0.35, 0.94),
    place("snez-clock-tower", 2, 51, 0, 1.08, true),
    place("snez-stone-bridge", -33, 3, Math.PI / 2, 0.98, true),
    place("snez-iron-balcony", -18, 42, 0.28, 0.92),
    place("snez-retaining-stairs", 0, 36, 0, 1.02),
    place("snez-city-gate", 0, -8, Math.PI, 1.12, true),
    place("snez-chimney-cluster", 38, 38, 0.1, 0.96),
    place("snez-rail-signal", 43, -10, -0.5, 0.94),
    place("snez-track-switch", 62, -32, -1.08, 0.94),
    place("snez-platform-canopy", 19, -4, -0.42, 1.02),
    place("snez-cargo-crane", 55, 5, -0.9, 0.98),
    place("snez-steam-pipes", 46, 26, 0.2, 0.96),
    place("snez-water-tower", 61, 23, 0.1, 1),
    place("snez-street-lamp", -4, 10, 0, 0.94),
    place("snez-bench", -12, 25, 0.25, 0.94),
    place("snez-direction-board", 9, -35, 0.1, 0.84),
    place("snez-market-stall", 12, 24, -0.25, 0.92),
    place("snez-brazier", -1, 35, 0, 0.94),
    place("snez-snow-barrier", 65, -47, -0.62, 0.94),
    place("snez-mailbox", 28, 39, 0.2, 0.92),
    place("snez-luggage-stack", 31, -5, -0.4, 0.9),
    place("snez-cargo-crates", 58, -1, 0.2, 0.92),
    place("snez-frozen-fountain", -3, 43, 0, 1.04, true),
    place("snez-fir-a", -88, 39, 0.2, 1.14),
    place("snez-fir-b", -92, -58, -0.6, 1.06),
    place("snez-fir-c", 91, -74, 0.8, 1.08),
    place("snez-frost-bush", -38, -78, 0.1, 1.1),
    place("snez-dead-tree", 92, 42, -0.4, 1.08),
    place("snez-glacier-boulder", -96, -5, 0.5, 1.4),
    place("snez-rock-outcrop", 99, 12, -0.2, 1.35),
    place("snez-ice-crystals", -68, -42, 0.4, 1.08),
    place("snez-snowdrift", 83, -88, 0.3, 1.35),
    place("snez-frozen-reeds", -80, -15, -0.1, 1.1)
  ];

  const repeated: Array<[string, number, number, number, number]> = [
    ["snez-citizen-house", -34, 34, 0.55, 0.84],
    ["snez-citizen-house", 35, 51, -0.45, 0.86],
    ["snez-noble-house", -35, 57, 0.25, 0.82],
    ["snez-workshop", 45, 45, -1.2, 0.82],
    ["snez-winter-kiosk", 17, 34, -0.2, 0.86],
    ["snez-platform-canopy", 70, -51, 2.38, 0.94],
    ["snez-street-lamp", -17, 15, 0, 0.94],
    ["snez-street-lamp", 16, 15, 0, 0.94],
    ["snez-street-lamp", -25, 39, 0, 0.94],
    ["snez-street-lamp", 25, 36, 0, 0.94],
    ["snez-street-lamp", -16, 54, 0, 0.94],
    ["snez-street-lamp", 20, 56, 0, 0.94],
    ["snez-bench", 13, 42, -0.3, 0.92],
    ["snez-bench", -20, 50, 0.35, 0.92],
    ["snez-market-stall", -16, 29, 0.2, 0.9],
    ["snez-brazier", 22, 27, 0, 0.92],
    ["snez-brazier", -25, 31, 0, 0.92],
    ["snez-luggage-stack", 23, -5, -0.5, 0.86],
    ["snez-cargo-crates", 48, -3, 0.1, 0.88],
    ["snez-fir-a", -102, 59, 0.5, 1],
    ["snez-fir-a", 102, 70, -0.2, 1.05],
    ["snez-fir-b", -96, -78, 0.4, 0.98],
    ["snez-fir-b", 87, 88, -0.4, 1.02],
    ["snez-fir-c", -66, 84, 0.2, 1],
    ["snez-fir-c", 78, -97, 0.4, 1.02],
    ["snez-frost-bush", -58, -66, 0.5, 0.92],
    ["snez-frost-bush", 67, -81, -0.1, 1],
    ["snez-glacier-boulder", -88, 22, 0.7, 1.05],
    ["snez-rock-outcrop", 96, -25, 0.15, 1.08],
    ["snez-ice-crystals", -44, -47, 0.5, 0.82],
    ["snez-ice-crystals", 79, 54, 0.1, 0.86],
    ["snez-snowdrift", 48, -94, -0.3, 1.1],
    ["snez-frozen-reeds", -43, -36, 0.2, 0.84]
  ];
  repeated.forEach(([asset, x, z, yaw, scale]) => {
    placements.push(place(asset, x, z, yaw, scale));
  });
  return placements;
}

function place(
  asset: string,
  x: number,
  z: number,
  yaw: number,
  scale: number,
  hero = false
): SnezhnayaPlacement {
  return {
    asset,
    x,
    z,
    yaw,
    scale,
    hero,
    footprint: placementFootprint(asset, scale)
  };
}

export function placementGroundSamples(
  placement: SnezhnayaPlacement
): Array<{ x: number; z: number; height: number }> {
  const footprint = placement.footprint;
  if (!footprint) {
    return [{
      x: placement.x,
      z: placement.z,
      height: snezhnayaSurfaceHeight(placement.x, placement.z)
    }];
  }
  const cosine = Math.cos(placement.yaw);
  const sine = Math.sin(placement.yaw);
  const offsets = [
    [0, 0],
    [-1, -1], [0, -1], [1, -1],
    [-1, 0], [1, 0],
    [-1, 1], [0, 1], [1, 1]
  ] as const;
  return offsets.map(([xFactor, zFactor]) => {
    const localX = xFactor * footprint.halfWidth;
    const localZ = zFactor * footprint.halfDepth;
    const x = placement.x + localX * cosine + localZ * sine;
    const z = placement.z - localX * sine + localZ * cosine;
    return { x, z, height: snezhnayaSurfaceHeight(x, z) };
  });
}

export function placementFoundationRange(placement: SnezhnayaPlacement): {
  top: number;
  bottom: number;
} {
  const heights = placementGroundSamples(placement).map((sample) => sample.height);
  return {
    top: Math.max(...heights),
    bottom: Math.min(...heights)
  };
}

function placementFootprint(
  asset: string,
  scale: number
): SnezhnayaFootprint | undefined {
  const sizes: Readonly<Record<string, readonly [number, number, number]>> = {
    "snez-central-station": [10, 6.5, 2.8],
    "snez-palace-gate": [9, 3.2, 2.4],
    "snez-noble-house": [5.2, 4.2, 2.2],
    "snez-citizen-house": [4.3, 3.6, 2],
    "snez-workshop": [5, 4.5, 2.2],
    "snez-winter-kiosk": [2.6, 2.2, 1.2],
    "snez-clock-tower": [4, 4, 2.5],
    "snez-stone-bridge": [9, 2.2, 1.5],
    "snez-retaining-stairs": [5.5, 4.2, 1.4],
    "snez-city-gate": [9, 3, 2.4],
    "snez-platform-canopy": [6.5, 3.4, 1.5],
    "snez-water-tower": [3.5, 3.5, 1.8],
    "snez-market-stall": [2.3, 2, 1],
    "snez-frozen-fountain": [3.5, 3.5, 1.2]
  };
  const size = sizes[asset];
  if (!size) return undefined;
  return {
    halfWidth: size[0] * scale,
    halfDepth: size[1] * scale,
    foundationDepth: size[2]
  };
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const ratio = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return ratio * ratio * (3 - 2 * ratio);
}

function mix(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}
