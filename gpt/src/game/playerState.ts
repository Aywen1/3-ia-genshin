import type {
  AbilitySnapshot,
  AnimationState,
  PlayerMode,
  PlayerSnapshot
} from "../core/contracts";
import type { MovementIntent } from "./input";

export interface PlayerTuning {
  walkSpeed: number;
  runSpeed: number;
  sprintSpeed: number;
  acceleration: number;
  deceleration: number;
  jumpSpeed: number;
  gravity: number;
  maxStamina: number;
  sprintDrainPerSecond: number;
  staminaRecoveryPerSecond: number;
  staminaRecoveryDelay: number;
}

export const DEFAULT_PLAYER_TUNING: PlayerTuning = {
  walkSpeed: 2.25,
  runSpeed: 4.75,
  sprintSpeed: 8.2,
  acceleration: 14,
  deceleration: 20,
  jumpSpeed: 7.4,
  gravity: 20.5,
  maxStamina: 100,
  sprintDrainPerSecond: 24,
  staminaRecoveryPerSecond: 19,
  staminaRecoveryDelay: 0.7
};

export class PlayerStateMachine {
  public speed = 0;
  public verticalSpeed = 0;
  public stamina: number;
  public health = 2864;
  public readonly maxHealth = 2864;
  public grounded = true;
  public mode: PlayerMode = "grounded";
  public animation: AnimationState = "idle";

  private recoveryCooldown = 0;

  public constructor(public readonly tuning: PlayerTuning = DEFAULT_PLAYER_TUNING) {
    this.stamina = tuning.maxStamina;
  }

  public update(intent: MovementIntent, hasDirection: boolean, deltaSeconds: number): void {
    const canSprint = intent.sprint && hasDirection && this.stamina > 0.1;
    const targetSpeed = !hasDirection
      ? 0
      : intent.walk
        ? this.tuning.walkSpeed
        : canSprint
          ? this.tuning.sprintSpeed
          : this.tuning.runSpeed;
    const rate = targetSpeed > this.speed ? this.tuning.acceleration : this.tuning.deceleration;
    this.speed = moveTowards(this.speed, targetSpeed, rate * deltaSeconds);

    if (canSprint) {
      this.stamina = Math.max(0, this.stamina - this.tuning.sprintDrainPerSecond * deltaSeconds);
      this.recoveryCooldown = this.tuning.staminaRecoveryDelay;
    } else {
      this.recoveryCooldown = Math.max(0, this.recoveryCooldown - deltaSeconds);
      if (this.recoveryCooldown === 0) {
        this.stamina = Math.min(
          this.tuning.maxStamina,
          this.stamina + this.tuning.staminaRecoveryPerSecond * deltaSeconds
        );
      }
    }

    if (intent.jumpPressed && this.grounded && this.mode === "grounded") {
      this.grounded = false;
      this.mode = "airborne";
      this.verticalSpeed = this.tuning.jumpSpeed;
    }

    if (!this.grounded) {
      this.verticalSpeed -= this.tuning.gravity * deltaSeconds;
    }

    this.animation = this.resolveAnimation(hasDirection, canSprint);
  }

  public land(): void {
    this.grounded = true;
    this.mode = "grounded";
    this.verticalSpeed = 0;
  }

  public startFall(verticalSpeed = 0): void {
    this.grounded = false;
    this.mode = "airborne";
    this.verticalSpeed = verticalSpeed;
  }

  public startClimbing(): void {
    this.grounded = false;
    this.mode = "climbing";
    this.verticalSpeed = 0;
    this.speed = 0;
    this.animation = "climb-idle";
  }

  public startLaunch(verticalSpeed: number): void {
    this.grounded = false;
    this.mode = "launched";
    this.verticalSpeed = verticalSpeed;
    this.speed = 0;
    this.animation = "jump";
  }

  public startCinematic(): void {
    this.grounded = false;
    this.mode = "cinematic";
    this.verticalSpeed = 0;
    this.speed = 0;
    this.animation = "fall";
  }

  public startTransport(): void {
    this.grounded = false;
    this.mode = "transport";
    this.verticalSpeed = 0;
    this.speed = 0;
    this.animation = "idle";
  }

  public startSkating(): void {
    this.grounded = true;
    this.mode = "skating";
    this.verticalSpeed = 0;
    this.animation = this.speed > this.tuning.runSpeed ? "sprint" : "run";
  }

  public leaveClimbing(verticalSpeed = 0): void {
    this.mode = "airborne";
    this.grounded = false;
    this.verticalSpeed = verticalSpeed;
    this.animation = verticalSpeed > 0 ? "jump" : "fall";
  }

  public drainStamina(amount: number): boolean {
    this.stamina = Math.max(0, this.stamina - Math.max(0, amount));
    this.recoveryCooldown = this.tuning.staminaRecoveryDelay;
    return this.stamina > 0;
  }

  public applyDamage(amount: number): boolean {
    if (this.mode === "disabled") return false;
    this.health = Math.max(0, this.health - Math.max(0, amount));
    if (this.health === 0) {
      this.mode = "disabled";
      this.grounded = false;
      this.speed = 0;
      this.verticalSpeed = 0;
      this.animation = "ko";
      return true;
    }
    this.animation = "hit";
    return false;
  }

  public revive(): void {
    this.health = this.maxHealth;
    this.stamina = this.tuning.maxStamina;
    this.land();
    this.animation = "idle";
  }

  public setAnimation(animation: AnimationState): void {
    this.animation = animation;
  }

  public snapshot(
    abilities: AbilitySnapshot = {
      skillCooldown: 0,
      skillCooldownMax: 8,
      burstCooldown: 0,
      burstCooldownMax: 18,
      energy: 0,
      maxEnergy: 60,
      combo: 0,
      targeting: false
    }
  ): PlayerSnapshot {
    return {
      health: this.health,
      maxHealth: this.maxHealth,
      stamina: this.stamina,
      maxStamina: this.tuning.maxStamina,
      grounded: this.grounded,
      speed: this.speed,
      animation: this.animation,
      mode: this.mode,
      ko: this.mode === "disabled",
      abilities
    };
  }

  private resolveAnimation(hasDirection: boolean, sprinting: boolean): AnimationState {
    if (this.mode === "disabled") return "ko";
    if (this.mode === "climbing") return this.animation;
    if (
      this.mode === "launched" ||
      this.mode === "cinematic" ||
      this.mode === "transport"
    ) {
      return this.animation;
    }
    if (this.mode === "skating") return this.speed > this.tuning.runSpeed ? "sprint" : "run";
    if (!this.grounded) return this.verticalSpeed >= 0 ? "jump" : "fall";
    if (!hasDirection || this.speed < 0.15) return "idle";
    if (sprinting) return "sprint";
    if (this.speed <= this.tuning.walkSpeed + 0.3) return "walk";
    return "run";
  }
}

function moveTowards(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}
