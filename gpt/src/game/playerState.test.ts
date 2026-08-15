import { describe, expect, it } from "vitest";
import type { MovementIntent } from "./input";
import { PlayerStateMachine } from "./playerState";

const idle: MovementIntent = {
  forward: 0,
  right: 0,
  sprint: false,
  walk: false,
  jumpPressed: false,
  dropPressed: false,
  attackPressed: false,
  attackHeld: false,
  attackReleased: false,
  skillPressed: false,
  burstPressed: false,
  targetPressed: false,
  interactPressed: false,
  questAbilityPressed: false
};

describe("PlayerStateMachine", () => {
  it("accelerates into a run and returns to idle", () => {
    const state = new PlayerStateMachine();
    state.update({ ...idle, forward: 1 }, true, 0.25);
    expect(state.speed).toBeGreaterThan(0);
    expect(state.animation).toBe("run");

    for (let index = 0; index < 8; index += 1) state.update(idle, false, 0.1);
    expect(state.speed).toBe(0);
    expect(state.animation).toBe("idle");
  });

  it("drains and regenerates stamina around sprint cooldown", () => {
    const state = new PlayerStateMachine();
    const sprint: MovementIntent = { ...idle, forward: 1, sprint: true };
    state.update(sprint, true, 1);
    expect(state.stamina).toBeLessThan(state.tuning.maxStamina);
    const drained = state.stamina;

    state.update(idle, false, 0.5);
    expect(state.stamina).toBe(drained);
    state.update(idle, false, 1);
    expect(state.stamina).toBeGreaterThan(drained);
  });

  it("jumps, falls and lands", () => {
    const state = new PlayerStateMachine();
    state.update({ ...idle, jumpPressed: true }, false, 0.016);
    expect(state.grounded).toBe(false);
    expect(state.animation).toBe("jump");

    for (let index = 0; index < 40; index += 1) state.update(idle, false, 0.05);
    expect(state.animation).toBe("fall");
    state.land();
    state.update(idle, false, 0.016);
    expect(state.animation).toBe("idle");
  });

  it("never underflows stamina", () => {
    const state = new PlayerStateMachine();
    const sprint: MovementIntent = { ...idle, forward: 1, sprint: true };
    for (let index = 0; index < 30; index += 1) state.update(sprint, true, 0.25);
    expect(state.stamina).toBeGreaterThanOrEqual(0);
  });

  it("enters climbing, drains stamina and detaches into a fall", () => {
    const state = new PlayerStateMachine();
    state.startClimbing();
    expect(state.mode).toBe("climbing");
    expect(state.animation).toBe("climb-idle");
    expect(state.drainStamina(18)).toBe(true);
    state.leaveClimbing(-0.6);
    expect(state.mode).toBe("airborne");
    expect(state.animation).toBe("fall");
  });

  it("enters a disabled KO mode and revives with full resources", () => {
    const state = new PlayerStateMachine();
    expect(state.applyDamage(state.maxHealth)).toBe(true);
    expect(state.snapshot().ko).toBe(true);
    state.revive();
    expect(state.snapshot().ko).toBe(false);
    expect(state.health).toBe(state.maxHealth);
    expect(state.stamina).toBe(state.tuning.maxStamina);
  });

  it("locks locomotion while launched and during the cinematic", () => {
    const state = new PlayerStateMachine();
    state.startLaunch(58);
    expect(state.mode).toBe("launched");
    expect(state.grounded).toBe(false);
    expect(state.verticalSpeed).toBe(58);
    expect(state.animation).toBe("jump");

    state.startCinematic();
    expect(state.mode).toBe("cinematic");
    expect(state.verticalSpeed).toBe(0);
    expect(state.animation).toBe("fall");

    state.land();
    expect(state.mode).toBe("grounded");
    expect(state.grounded).toBe(true);
  });
});
