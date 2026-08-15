import { Vector3 } from "@babylonjs/core";
import type { SurfaceMaterial, WorldRegion } from "../core/contracts";
import {
  SNEZHNAYA_HALF_EXTENT,
  SNEZHNAYA_LAKE_CENTER,
  snezhnayaSurfaceHeight
} from "./snezhnayaLayout";
import {
  SPRING_CENTER,
  SPRING_RADIUS,
  SPRING_TOP_HEIGHT
} from "./spring";
import {
  BRIDGE_CENTER,
  RAVINES,
  fromRavineLocal,
  ravineRimHeight,
  sampleSurface,
  toRavineLocal,
  worldSurfaceHeight
} from "./worldLayout";

export interface ClimbSurface {
  id: string;
  point: Vector3;
  normal: Vector3;
  tangent: Vector3;
  topY: number;
  bottomY: number;
}

export interface WorldCollision {
  sampleGround: (x: number, z: number) => number;
  probeClimbSurface: (
    position: Vector3,
    preferredDirection?: Vector3,
    maximumDistance?: number
  ) => ClimbSurface | undefined;
  probeSpringPad: (
    x: number,
    z: number,
    previousHeight: number,
    nextHeight: number,
    verticalSpeed: number
  ) => boolean;
  setRegion: (region: WorldRegion) => void;
  isIce: (x: number, z: number) => boolean;
  surfaceAt: (x: number, z: number) => SurfaceMaterial;
  readonly region: WorldRegion;
  readonly boundaryHalfExtent: number;
}

export function createWorldCollision(): WorldCollision {
  let region: WorldRegion = "meadow";
  return {
    sampleGround(x, z) {
      if (region === "snezhnaya") return snezhnayaSurfaceHeight(x, z);
      const meadow = worldSurfaceHeight(x, z);
      const distance = Math.hypot(x - SPRING_CENTER.x, z - SPRING_CENTER.z);
      return distance <= SPRING_RADIUS ? Math.max(meadow, SPRING_TOP_HEIGHT) : meadow;
    },
    probeClimbSurface(position, preferredDirection, maximumDistance) {
      if (region !== "meadow") return undefined;
      return probeClimbSurface(position, preferredDirection, maximumDistance);
    },
    probeSpringPad(x, z, previousHeight, nextHeight, verticalSpeed) {
      if (region !== "meadow" || verticalSpeed > 0) return false;
      if (Math.hypot(x - SPRING_CENTER.x, z - SPRING_CENTER.z) > SPRING_RADIUS - 0.12) {
        return false;
      }
      return previousHeight >= SPRING_TOP_HEIGHT - 0.04 &&
        nextHeight <= SPRING_TOP_HEIGHT + 0.12;
    },
    setRegion(next) {
      region = next;
    },
    isIce(x, z) {
      if (region !== "snezhnaya") return false;
      return Math.hypot(
        (x - SNEZHNAYA_LAKE_CENTER.x) / 1.42,
        (z - SNEZHNAYA_LAKE_CENTER.z) / 0.9
      ) <= 27;
    },
    surfaceAt(x, z) {
      if (region === "snezhnaya") {
        if (this.isIce(x, z)) return "ice";
        return Math.abs(x) < 38 && Math.abs(z) < 32 ? "stone" : "snow";
      }
      if (
        Math.abs(x - BRIDGE_CENTER.x) <= 9 &&
        Math.abs(z - BRIDGE_CENTER.z) <= 2.2
      ) {
        return "wood";
      }
      const surface = sampleSurface(x, z);
      if (surface.biome === "path") return "dirt";
      if (surface.biome === "rock" || surface.biome === "chasm") return "rock";
      return "grass";
    },
    get region() {
      return region;
    },
    get boundaryHalfExtent() {
      return region === "snezhnaya" ? SNEZHNAYA_HALF_EXTENT - 4 : 122;
    }
  };
}

export function probeClimbSurface(
  position: Vector3,
  preferredDirection = Vector3.Zero(),
  maximumDistance = 0.72
): ClimbSurface | undefined {
  let nearest:
    | {
        surface: ClimbSurface;
        distance: number;
        directionScore: number;
      }
    | undefined;

  for (const spec of RAVINES) {
    const local = toRavineLocal(spec, position.x, position.z);
    const halfLength = spec.length * 0.5;
    const halfWidth = spec.width * 0.5;
    const candidates = [
      wallCandidate(spec.id, spec, local.x, local.z, halfLength, 0, -1, 0),
      wallCandidate(spec.id, spec, local.x, local.z, -halfLength, 0, 1, 0),
      wallCandidate(spec.id, spec, local.x, local.z, 0, halfWidth, 0, -1),
      wallCandidate(spec.id, spec, local.x, local.z, 0, -halfWidth, 0, 1)
    ];

    for (const candidate of candidates) {
      if (!candidate) continue;
      const distance = Vector3.Distance(
        new Vector3(position.x, candidate.point.y, position.z),
        candidate.point
      );
      if (distance > maximumDistance) continue;
      if (position.y < candidate.bottomY - 0.2 || position.y > candidate.topY + 1.1) {
        continue;
      }
      const desired = preferredDirection.lengthSquared() > 0.0001
        ? Vector3.Dot(preferredDirection.normalizeToNew(), candidate.normal.scale(-1))
        : 0;
      if (
        !nearest ||
        distance < nearest.distance - 0.08 ||
        (Math.abs(distance - nearest.distance) <= 0.08 && desired > nearest.directionScore)
      ) {
        nearest = { surface: candidate, distance, directionScore: desired };
      }
    }
  }
  return nearest?.surface;
}

function wallCandidate(
  id: string,
  spec: (typeof RAVINES)[number],
  localX: number,
  localZ: number,
  wallX: number,
  wallZ: number,
  normalX: number,
  normalZ: number
): ClimbSurface | undefined {
  const isEnd = wallX !== 0;
  const along = isEnd ? localZ : localX;
  const extent = (isEnd ? spec.width : spec.length) * 0.5 - 0.45;
  if (Math.abs(along) > extent) return undefined;

  const contactLocalX = isEnd ? wallX : localX;
  const contactLocalZ = isEnd ? localZ : wallZ;
  const point2d = fromRavineLocal(spec, contactLocalX, contactLocalZ);
  const inward2d = rotateLocal(spec.rotation, normalX, normalZ);
  const tangent2d = rotateLocal(spec.rotation, -normalZ, normalX);
  const outside = fromRavineLocal(
    spec,
    contactLocalX - normalX * 0.9,
    contactLocalZ - normalZ * 0.9
  );
  const inside = fromRavineLocal(
    spec,
    contactLocalX + normalX * 1.15,
    contactLocalZ + normalZ * 1.15
  );
  const topY = ravineRimHeight(spec, contactLocalX, contactLocalZ);
  const bottomY = worldSurfaceHeight(inside.x, inside.z);

  return {
    id: `${id}:${wallX}:${wallZ}`,
    point: new Vector3(point2d.x, topY, point2d.z),
    normal: new Vector3(inward2d.x, 0, inward2d.z).normalize(),
    tangent: new Vector3(tangent2d.x, 0, tangent2d.z).normalize(),
    topY: Math.max(topY, worldSurfaceHeight(outside.x, outside.z)),
    bottomY
  };
}

function rotateLocal(
  rotation: number,
  x: number,
  z: number
): { x: number; z: number } {
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  return {
    x: x * cosine - z * sine,
    z: x * sine + z * cosine
  };
}
