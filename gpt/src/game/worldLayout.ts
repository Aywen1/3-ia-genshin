export interface WorldPoint {
  x: number;
  z: number;
}

export type DecorKind =
  | "tree"
  | "shrub"
  | "foliage"
  | "rock"
  | "crystal"
  | "log"
  | "ruin"
  | "prop";

export type WorldBiome =
  | "meadow"
  | "alpine"
  | "rock"
  | "wetland"
  | "path"
  | "chasm";

export interface SurfaceSample {
  height: number;
  normal: { x: number; y: number; z: number };
  slope: number;
  wetness: number;
  pathWeight: number;
  biome: WorldBiome;
}

export interface DecorSpec {
  id: string;
  kind: DecorKind;
  scale: number;
  instances: number;
  seed: number;
  minRadius: number;
  maxRadius: number;
  avoidPath: number;
  shadow: boolean;
}

export interface DecorPlacement {
  assetId: string;
  kind: DecorKind;
  x: number;
  z: number;
  yaw: number;
  scale: number;
  shadow: boolean;
}

export interface RavineSpec {
  id: "east-frost-rift" | "west-deep-rift";
  x: number;
  z: number;
  length: number;
  width: number;
  depth: number;
  rotation: number;
}

export const WORLD_HALF_EXTENT = 128;
export const PLAYER_LIMIT = 122;
export const TERRAIN_SUBDIVISIONS = 192;
export const SECTOR_SIZE = 32;
export const PATH_ELEVATION = 0.055;
export const STREAM_DEEPEST_POINT = 0.78;
export const BRIDGE_CENTER = { x: -56, z: 15 };
export const RAVINES: readonly RavineSpec[] = [
  {
    id: "east-frost-rift",
    x: 29,
    z: 5,
    length: 42,
    width: 14,
    depth: 16,
    rotation: 0.08
  },
  {
    id: "west-deep-rift",
    x: -35,
    z: -13,
    length: 52,
    width: 17,
    depth: 24,
    rotation: -0.31
  }
];

export const DECOR_SPECS: readonly DecorSpec[] = [
  {
    id: "broadleaf-tree",
    kind: "tree",
    scale: 6.6,
    instances: 22,
    seed: 101,
    minRadius: 20,
    maxRadius: 112,
    avoidPath: 13,
    shadow: true
  },
  {
    id: "liyue-pine",
    kind: "tree",
    scale: 7.4,
    instances: 18,
    seed: 173,
    minRadius: 28,
    maxRadius: 116,
    avoidPath: 12,
    shadow: true
  },
  {
    id: "flowering-tree",
    kind: "tree",
    scale: 5.6,
    instances: 16,
    seed: 229,
    minRadius: 24,
    maxRadius: 105,
    avoidPath: 11,
    shadow: true
  },
  {
    id: "dense-shrub",
    kind: "shrub",
    scale: 1.35,
    instances: 70,
    seed: 307,
    minRadius: 13,
    maxRadius: 112,
    avoidPath: 7,
    shadow: false
  },
  {
    id: "flowering-bush",
    kind: "shrub",
    scale: 1.15,
    instances: 60,
    seed: 389,
    minRadius: 13,
    maxRadius: 104,
    avoidPath: 6,
    shadow: false
  },
  {
    id: "fern-reed-cluster",
    kind: "foliage",
    scale: 1.05,
    instances: 100,
    seed: 461,
    minRadius: 12,
    maxRadius: 116,
    avoidPath: 5,
    shadow: false
  },
  {
    id: "mossy-boulder",
    kind: "rock",
    scale: 1.7,
    instances: 18,
    seed: 557,
    minRadius: 24,
    maxRadius: 118,
    avoidPath: 8,
    shadow: true
  },
  {
    id: "cliff-outcrop",
    kind: "rock",
    scale: 3.6,
    instances: 10,
    seed: 641,
    minRadius: 72,
    maxRadius: 120,
    avoidPath: 10,
    shadow: true
  },
  {
    id: "teal-crystal",
    kind: "crystal",
    scale: 1.1,
    instances: 12,
    seed: 719,
    minRadius: 44,
    maxRadius: 112,
    avoidPath: 8,
    shadow: false
  },
  {
    id: "fallen-log",
    kind: "log",
    scale: 1.8,
    instances: 8,
    seed: 811,
    minRadius: 36,
    maxRadius: 104,
    avoidPath: 9,
    shadow: true
  },
  {
    id: "broken-wind-arch",
    kind: "ruin",
    scale: 3.7,
    instances: 1,
    seed: 907,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "ruined-wall",
    kind: "ruin",
    scale: 2.9,
    instances: 2,
    seed: 977,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "carved-pillar",
    kind: "ruin",
    scale: 3.3,
    instances: 3,
    seed: 1051,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "circular-wind-altar",
    kind: "ruin",
    scale: 4.6,
    instances: 1,
    seed: 1151,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "liyue-stone-lantern",
    kind: "ruin",
    scale: 1.45,
    instances: 4,
    seed: 1229,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "ancient-stairs",
    kind: "ruin",
    scale: 3.4,
    instances: 1,
    seed: 1297,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "wooden-footbridge",
    kind: "prop",
    scale: 1,
    instances: 1,
    seed: 1361,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "wooden-signpost",
    kind: "prop",
    scale: 1.15,
    instances: 3,
    seed: 1433,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "fence-gate",
    kind: "prop",
    scale: 1.3,
    instances: 3,
    seed: 1523,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "traveler-camp",
    kind: "prop",
    scale: 1.5,
    instances: 1,
    seed: 1601,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "rooted-tree-stump",
    kind: "log",
    scale: 1.65,
    instances: 12,
    seed: 1693,
    minRadius: 20,
    maxRadius: 112,
    avoidPath: 7,
    shadow: true
  },
  {
    id: "mushroom-cluster",
    kind: "foliage",
    scale: 0.72,
    instances: 30,
    seed: 1777,
    minRadius: 12,
    maxRadius: 110,
    avoidPath: 4,
    shadow: false
  },
  {
    id: "rocky-flower-patch",
    kind: "foliage",
    scale: 1.08,
    instances: 24,
    seed: 1871,
    minRadius: 14,
    maxRadius: 108,
    avoidPath: 4,
    shadow: false
  },
  {
    id: "exposed-root-cluster",
    kind: "log",
    scale: 1.75,
    instances: 10,
    seed: 1951,
    minRadius: 24,
    maxRadius: 112,
    avoidPath: 7,
    shadow: true
  },
  {
    id: "stone-cairn",
    kind: "prop",
    scale: 1.05,
    instances: 12,
    seed: 2029,
    minRadius: 20,
    maxRadius: 114,
    avoidPath: 5,
    shadow: true
  },
  {
    id: "broken-handcart",
    kind: "prop",
    scale: 2.1,
    instances: 2,
    seed: 2111,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "small-wind-shrine",
    kind: "ruin",
    scale: 2.35,
    instances: 2,
    seed: 2203,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  },
  {
    id: "supply-crates",
    kind: "prop",
    scale: 1.25,
    instances: 5,
    seed: 2293,
    minRadius: 0,
    maxRadius: 0,
    avoidPath: 0,
    shadow: true
  }
] as const;

const FIXED_PLACEMENTS: Readonly<Record<string, readonly WorldPoint[]>> = {
  "broken-wind-arch": [{ x: 72, z: 62 }],
  "ruined-wall": [
    { x: 61, z: 55 },
    { x: 82, z: 70 }
  ],
  "carved-pillar": [
    { x: 65, z: 68 },
    { x: 77, z: 56 },
    { x: 87, z: 76 }
  ],
  "circular-wind-altar": [{ x: 73, z: 64 }],
  "liyue-stone-lantern": [
    { x: 52, z: 43 },
    { x: 60, z: 51 },
    { x: -37, z: 13 },
    { x: -77, z: 29 }
  ],
  "ancient-stairs": [{ x: 55, z: 48 }],
  "wooden-footbridge": [BRIDGE_CENTER],
  "wooden-signpost": [
    { x: 7, z: 18 },
    { x: -27, z: 15 },
    { x: 44, z: 39 }
  ],
  "fence-gate": [
    { x: -16, z: -38 },
    { x: -22, z: -34 },
    { x: -11, z: -42 }
  ],
  "traveler-camp": [{ x: -27, z: -43 }],
  "broken-handcart": [
    { x: 37, z: 50 },
    { x: -74, z: 34 }
  ],
  "small-wind-shrine": [
    { x: 55, z: 76 },
    { x: -89, z: 66 }
  ],
  "supply-crates": [
    { x: -31, z: -46 },
    { x: -24, z: -41 },
    { x: 42, z: 53 },
    { x: 47, z: 57 },
    { x: -70, z: 36 }
  ]
};

const SCENIC_GROVE: readonly {
  assetId: "broadleaf-tree" | "liyue-pine" | "flowering-tree" | "dense-shrub" | "flowering-bush";
  x: number;
  z: number;
  scale: number;
}[] = [
  { assetId: "broadleaf-tree", x: -20, z: 32, scale: 0.92 },
  { assetId: "broadleaf-tree", x: 24, z: 46, scale: 0.88 },
  { assetId: "broadleaf-tree", x: -36, z: 58, scale: 1.04 },
  { assetId: "broadleaf-tree", x: 48, z: 74, scale: 0.96 },
  { assetId: "liyue-pine", x: -67, z: 43, scale: 0.9 },
  { assetId: "liyue-pine", x: 67, z: 82, scale: 0.94 },
  { assetId: "flowering-tree", x: -26, z: 70, scale: 0.9 },
  { assetId: "flowering-tree", x: 32, z: 86, scale: 0.96 },
  { assetId: "dense-shrub", x: -16, z: 25, scale: 1.12 },
  { assetId: "dense-shrub", x: 18, z: 32, scale: 0.96 },
  { assetId: "dense-shrub", x: -31, z: 42, scale: 1.08 },
  { assetId: "dense-shrub", x: 34, z: 55, scale: 1.04 },
  { assetId: "flowering-bush", x: -24, z: 43, scale: 1.1 },
  { assetId: "flowering-bush", x: 27, z: 58, scale: 0.94 },
  { assetId: "flowering-bush", x: -42, z: 72, scale: 1.06 },
  { assetId: "flowering-bush", x: 46, z: 88, scale: 1.02 }
];

const WEST_PATH: readonly WorldPoint[] = [
  { x: 2, z: 12 },
  { x: -25, z: 15 },
  { x: -56, z: 15 },
  { x: -84, z: 30 }
];

const EAST_PATH: readonly WorldPoint[] = [
  { x: 1, z: 22 },
  { x: 24, z: 31 },
  { x: 48, z: 46 },
  { x: 72, z: 62 }
];

export function meadowHeight(x: number, z: number): number {
  const broad =
    Math.sin(x * 0.026) * 1.2 +
    Math.cos(z * 0.032) * 0.95 +
    Math.sin((x + z) * 0.013) * 0.72;
  const detail =
    Math.sin((x + z) * 0.081) * 0.2 +
    Math.cos((x - z) * 0.057) * 0.16;
  const centerFlatten = smoothstep(9, 38, Math.hypot(x, z));
  const edge = Math.max(Math.abs(x), Math.abs(z));
  const foothills = smoothstep(94, 128, edge);
  const angle = Math.atan2(z, x);
  const ridgeShape =
    3.8 +
    Math.sin(angle * 3 + 0.7) * 1.8 +
    Math.sin(angle * 7 - 0.4) * 0.9 +
    Math.max(0, Math.sin(angle * 11 + 1.2)) * 1.4;
  const liyuePeaks =
    smoothstep(104, 128, edge) *
    Math.max(0, Math.sin(x * 0.067 + z * 0.019)) *
    4.5;
  const mountainMass =
    mountainHeight(x, z, -91, 79, 38, 46, 50, 0.7) +
    mountainHeight(x, z, 88, 91, 43, 38, 58, 2.1) +
    mountainHeight(x, z, -103, -56, 35, 43, 44, 3.6) +
    mountainHeight(x, z, 96, -58, 38, 42, 52, 5.2) +
    mountainHeight(x, z, 28, 112, 29, 34, 42, 1.4) +
    mountainHeight(x, z, -116, 10, 28, 48, 38, 4.3);
  return (
    (broad + detail) * (0.08 + centerFlatten * 0.92) +
    foothills * ridgeShape +
    liyuePeaks +
    mountainMass
  );
}

export function streamCenterX(z: number): number {
  return -58 + Math.sin(z * 0.038 + 0.9) * 11 + z * 0.055;
}

export function streamHalfWidth(z: number): number {
  return 2.5 + Math.sin(z * 0.047) * 0.55;
}

export function streamInfluence(x: number, z: number): number {
  const distance = Math.abs(x - streamCenterX(z));
  return 1 - smoothstep(streamHalfWidth(z), streamHalfWidth(z) + 3.4, distance);
}

export function terrainHeightWithoutRavines(x: number, z: number): number {
  const base = meadowHeight(x, z);
  const influence = streamInfluence(x, z);
  const streamBed =
    STREAM_DEEPEST_POINT *
    influence *
    (0.76 + Math.cos((x - streamCenterX(z)) * 0.62) * 0.24);
  const rawHeight = base - streamBed;
  // The path is graded everywhere except inside the stream channel. The
  // footbridge owns the walkable deck there, while the terrain must retain a
  // visible river bed below it.
  const pathWeight = pathInfluence(x, z) * (1 - influence);
  const spawnHeight = meadowHeight(0, 0);
  const gradedPath =
    spawnHeight +
    z * 0.018 +
    Math.sin(z * 0.021) * 0.42 +
    Math.sin(x * 0.034) * 0.16;
  return rawHeight * (1 - pathWeight * 0.9) + gradedPath * pathWeight * 0.9;
}

export function terrainHeight(x: number, z: number): number {
  const surface = terrainHeightWithoutRavines(x, z);
  const ravine = ravineAt(x, z);
  if (!ravine) return surface;
  const floorVariation =
    Math.sin(x * 0.43 + z * 0.17) * 0.24 +
    Math.cos(z * 0.36 - x * 0.11) * 0.16;
  return surface - ravine.spec.depth + floorVariation;
}

export function waterSurfaceHeight(_x: number, z: number): number {
  return meadowHeight(streamCenterX(z), z) - 0.28 + Math.sin(z * 0.045) * 0.035;
}

export function mainPathShape(z: number): {
  centerX: number;
  slopeX: number;
  halfWidth: number;
} {
  return {
    centerX: Math.sin(z * 0.033) * 6 + Math.sin(z * 0.011) * 2,
    slopeX: Math.cos(z * 0.033) * 0.198 + Math.cos(z * 0.011) * 0.022,
    halfWidth: 4.25 + Math.sin(z * 0.041) * 0.65
  };
}

export function pathInfluence(x: number, z: number): number {
  const main = mainPathShape(z);
  const mainDistance = Math.abs(x - main.centerX) / main.halfWidth;
  const mainWeight = 1 - smoothstep(0.72, 1.08, mainDistance);
  const eastWeight = polylineWeight(x, z, EAST_PATH, 4.2);
  const westWeight = polylineWeight(x, z, WEST_PATH, 4);
  return Math.max(mainWeight, eastWeight, westWeight);
}

export function worldSurfaceHeight(x: number, z: number): number {
  const terrain = terrainHeight(x, z);
  if (ravineAt(x, z)) return terrain;
  const pathWeight = pathInfluence(x, z);
  let result = terrain + PATH_ELEVATION * pathWeight;

  const bridgeX = Math.abs(x - BRIDGE_CENTER.x);
  const bridgeZ = Math.abs(z - BRIDGE_CENTER.z);
  if (bridgeX <= 9 && bridgeZ <= 2.2) {
    const deck = waterSurfaceHeight(BRIDGE_CENTER.x, BRIDGE_CENTER.z) + 1.05;
    const edgeWeight = 1 - smoothstep(1.75, 2.2, bridgeZ);
    result = Math.max(result, deck * edgeWeight + result * (1 - edgeWeight));
  }
  return result;
}

export function sampleSurface(x: number, z: number): SurfaceSample {
  const height = worldSurfaceHeight(x, z);
  const step = 0.72;
  const dx =
    worldSurfaceHeight(x + step, z) - worldSurfaceHeight(x - step, z);
  const dz =
    worldSurfaceHeight(x, z + step) - worldSurfaceHeight(x, z - step);
  const length = Math.hypot(dx, step * 2, dz);
  const normal = {
    x: -dx / length,
    y: (step * 2) / length,
    z: -dz / length
  };
  const slope = Math.atan(Math.hypot(dx, dz) / (step * 2));
  const wetness = streamInfluence(x, z);
  const pathWeight = pathInfluence(x, z);
  const altitude = meadowHeight(x, z);
  const biome: WorldBiome =
    ravineAt(x, z)
      ? "chasm"
      : pathWeight > 0.5
      ? "path"
      : wetness > 0.28
        ? "wetland"
        : slope > 0.58
          ? "rock"
          : altitude > 14
            ? "alpine"
            : "meadow";
  return { height, normal, slope, wetness, pathWeight, biome };
}

export interface RavineSample {
  spec: RavineSpec;
  localX: number;
  localZ: number;
}

export function ravineAt(x: number, z: number, margin = 0): RavineSample | undefined {
  for (const spec of RAVINES) {
    const local = toRavineLocal(spec, x, z);
    if (
      Math.abs(local.x) <= spec.length * 0.5 - margin &&
      Math.abs(local.z) <= spec.width * 0.5 - margin
    ) {
      return { spec, localX: local.x, localZ: local.z };
    }
  }
  return undefined;
}

export function ravineRimHeight(spec: RavineSpec, localX: number, localZ: number): number {
  const point = fromRavineLocal(spec, localX, localZ);
  return terrainHeightWithoutRavines(point.x, point.z);
}

export function toRavineLocal(
  spec: RavineSpec,
  x: number,
  z: number
): { x: number; z: number } {
  const dx = x - spec.x;
  const dz = z - spec.z;
  const cosine = Math.cos(spec.rotation);
  const sine = Math.sin(spec.rotation);
  return {
    x: dx * cosine + dz * sine,
    z: -dx * sine + dz * cosine
  };
}

export function fromRavineLocal(
  spec: RavineSpec,
  x: number,
  z: number
): { x: number; z: number } {
  const cosine = Math.cos(spec.rotation);
  const sine = Math.sin(spec.rotation);
  return {
    x: spec.x + x * cosine - z * sine,
    z: spec.z + x * sine + z * cosine
  };
}

export function generateDecorPlacements(): DecorPlacement[] {
  const placements: DecorPlacement[] = [];
  DECOR_SPECS.forEach((spec) => {
    const fixed = FIXED_PLACEMENTS[spec.id];
    if (fixed) {
      fixed.forEach((point, index) => {
        placements.push({
          assetId: spec.id,
          kind: spec.kind,
          x: point.x,
          z: point.z,
          yaw: seededUnit(spec.seed + index * 41) * Math.PI * 2,
          scale: spec.scale * (0.92 + seededUnit(spec.seed + index * 79) * 0.16),
          shadow: spec.shadow
        });
      });
      return;
    }

    let accepted = 0;
    let attempt = 0;
    while (accepted < spec.instances && attempt < spec.instances * 80) {
      const first = seededUnit(spec.seed + attempt * 2);
      const second = seededUnit(spec.seed + attempt * 2 + 1);
      const angle = first * Math.PI * 2;
      const radius =
        spec.minRadius +
        Math.pow(second, 1.42) * (spec.maxRadius - spec.minRadius);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      attempt += 1;
      if (ravineAt(x, z, -4)) continue;
      if (pathInfluence(x, z) > 0.08 && distanceToMainPath(x, z) < spec.avoidPath) continue;
      if (streamInfluence(x, z) > (spec.kind === "foliage" ? 0.74 : 0.18)) continue;
      if (Math.hypot(x, z) < 15) continue;
      const slope = Math.hypot(
        terrainHeight(x + 0.65, z) - terrainHeight(x - 0.65, z),
        terrainHeight(x, z + 0.65) - terrainHeight(x, z - 0.65)
      );
      if (slope > (spec.kind === "rock" || spec.kind === "foliage" ? 1.35 : 0.78)) continue;
      placements.push({
        assetId: spec.id,
        kind: spec.kind,
        x,
        z,
        yaw: seededUnit(spec.seed + attempt * 13) * Math.PI * 2,
        scale: spec.scale * (0.82 + seededUnit(spec.seed + attempt * 17) * 0.36),
        shadow: spec.shadow
      });
      accepted += 1;
    }
  });
  SCENIC_GROVE.forEach((anchor, index) => {
    const spec = DECOR_SPECS.find((candidate) => candidate.id === anchor.assetId);
    if (!spec) return;
    placements.push({
      assetId: anchor.assetId,
      kind: spec.kind,
      x: anchor.x,
      z: anchor.z,
      yaw: seededUnit(1901 + index * 67) * Math.PI * 2,
      scale: spec.scale * anchor.scale,
      shadow: spec.shadow
    });
  });
  return placements;
}

export function sectorKey(x: number, z: number): string {
  return `${Math.floor((x + WORLD_HALF_EXTENT) / SECTOR_SIZE)}:${Math.floor(
    (z + WORLD_HALF_EXTENT) / SECTOR_SIZE
  )}`;
}

export function distanceToMainPath(x: number, z: number): number {
  return Math.abs(x - mainPathShape(z).centerX);
}

function polylineWeight(
  x: number,
  z: number,
  points: readonly WorldPoint[],
  halfWidth: number
): number {
  let nearest = Number.POSITIVE_INFINITY;
  for (let index = 0; index < points.length - 1; index += 1) {
    nearest = Math.min(nearest, pointSegmentDistance(x, z, points[index]!, points[index + 1]!));
  }
  return 1 - smoothstep(halfWidth * 0.72, halfWidth * 1.12, nearest);
}

function pointSegmentDistance(
  x: number,
  z: number,
  start: WorldPoint,
  end: WorldPoint
): number {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  const t =
    lengthSquared <= 0.0001
      ? 0
      : Math.min(1, Math.max(0, ((x - start.x) * dx + (z - start.z) * dz) / lengthSquared));
  return Math.hypot(x - (start.x + dx * t), z - (start.z + dz * t));
}

function seededUnit(seed: number): number {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function mountainHeight(
  x: number,
  z: number,
  centerX: number,
  centerZ: number,
  radiusX: number,
  radiusZ: number,
  height: number,
  phase: number
): number {
  const normalizedX = (x - centerX) / radiusX;
  const normalizedZ = (z - centerZ) / radiusZ;
  const distance = Math.hypot(normalizedX, normalizedZ);
  if (distance >= 1) return 0;
  const mass = 1 - smoothstep(0.02, 1, distance);
  const ridges =
    0.82 +
    Math.sin((normalizedX * 5.2 + normalizedZ * 2.7 + phase) * Math.PI) * 0.09 +
    Math.cos((normalizedX * 2.1 - normalizedZ * 6.4 - phase) * Math.PI) * 0.07;
  const terrace = Math.round(mass * 5) / 5;
  return height * (mass * 0.83 + terrace * 0.17) * Math.max(0.64, ridges);
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const ratio = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return ratio * ratio * (3 - 2 * ratio);
}
