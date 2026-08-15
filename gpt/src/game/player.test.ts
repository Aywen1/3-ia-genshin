import { Animation, Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import {
  normalizeRootHeightTrack,
  resolveCameraRelativeDirection,
  resolveClimbAnchor,
  resolveFootGroundingOffset
} from "./player";

describe("resolveCameraRelativeDirection", () => {
  const cameraForward = new Vector3(0, -0.25, 1);

  it.each([
    ["Z avance", 1, 0, 0, 1],
    ["S recule", -1, 0, 0, -1],
    ["D va à droite", 0, 1, 1, 0],
    ["Q va à gauche", 0, -1, -1, 0]
  ])("%s relativement à la caméra", (_label, forward, right, expectedX, expectedZ) => {
    const direction = resolveCameraRelativeDirection(cameraForward, { forward, right });

    expect(direction.x).toBeCloseTo(expectedX);
    expect(direction.y).toBe(0);
    expect(direction.z).toBeCloseTo(expectedZ);
  });
});

describe("normalizeRootHeightTrack", () => {
  it("recenters Meshy Hips motion and bounds excessive vertical displacement", () => {
    const animation = new Animation(
      "meshy-hips",
      "position",
      30,
      Animation.ANIMATIONTYPE_VECTOR3,
      Animation.ANIMATIONLOOPMODE_CYCLE
    );
    animation.setKeys([
      { frame: 0, value: new Vector3(0, 44, 0) },
      { frame: 15, value: new Vector3(0, 96, 0) }
    ]);

    expect(normalizeRootHeightTrack(animation, 89, 6)).toBe(true);
    const heights = animation.getKeys().map((key) => (key.value as Vector3).y);
    expect(heights).toEqual([83, 95]);
  });

  it("locks planar Meshy root motion while climbing", () => {
    const animation = new Animation(
      "meshy-climb-hips",
      "position",
      30,
      Animation.ANIMATIONTYPE_VECTOR3,
      Animation.ANIMATIONLOOPMODE_CYCLE
    );
    animation.setKeys([
      { frame: 0, value: new Vector3(-16, 110, -1) },
      { frame: 30, value: new Vector3(57, 170, 116) }
    ]);

    expect(
      normalizeRootHeightTrack(animation, 89, 4, { x: 1.25, z: 6.46 })
    ).toBe(true);
    const positions = animation
      .getKeys()
      .map((key) => key.value as Vector3);
    expect(positions.every((position) => position.x === 1.25)).toBe(true);
    expect(positions.every((position) => position.z === 6.46)).toBe(true);
    expect(positions.map((position) => position.y)).toEqual([85, 93]);
  });
});

describe("resolveClimbAnchor", () => {
  it("keeps the player body outside the wall contact plane", () => {
    const contact = new Vector3(12, 4, -8);
    const normal = new Vector3(0, 0, -1);
    const anchor = resolveClimbAnchor(contact, normal);

    expect(anchor.x).toBe(contact.x);
    expect(anchor.z).toBeCloseTo(-8.62);
    expect(Vector3.Dot(anchor.subtract(contact), normal)).toBeCloseTo(0.62);
  });
});

describe("resolveFootGroundingOffset", () => {
  it("raises penetrating feet quickly and returns to neutral in the air", () => {
    const raised = resolveFootGroundingOffset(0, 0.08, 1 / 60, true);
    expect(raised).toBeGreaterThan(0.03);
    expect(raised).toBeLessThanOrEqual(0.08);

    const airborne = resolveFootGroundingOffset(raised, 0.08, 0.25, false);
    expect(airborne).toBeLessThan(raised);
    expect(airborne).toBeGreaterThanOrEqual(0);
  });

  it("caps pathological animation displacement", () => {
    const offset = resolveFootGroundingOffset(0.2, 10, 1, true);
    expect(offset).toBeLessThanOrEqual(0.22);
  });

  it("never pushes the character below its calibrated sole height", () => {
    expect(resolveFootGroundingOffset(0, -0.5, 1, true)).toBe(0);
  });
});
