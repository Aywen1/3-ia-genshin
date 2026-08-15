import {
  Animation,
  AnimationGroup,
  ArcRotateCamera,
  Color3,
  MeshBuilder,
  Quaternion,
  Scalar,
  StandardMaterial,
  TransformNode,
  Vector3
} from "@babylonjs/core";
import type { AbstractMesh, Bone, Node, Scene } from "@babylonjs/core";
import type {
  AbilitySnapshot,
  AnimationState,
  PlayerSnapshot,
  RuntimeAssets
} from "../core/contracts";
import type { AudioSystem } from "../core/audio";
import type { AudioCueId } from "../core/audioCatalog";
import type { InputController, MovementIntent } from "./input";
import { PlayerStateMachine } from "./playerState";
import {
  SPRING_LAUNCH_VELOCITY,
  SPRING_TOP_HEIGHT
} from "./spring";
import type { ClimbSurface, WorldCollision } from "./worldCollision";

const CHARACTER_HEIGHT = 1.65;
const CHARACTER_GROUND_CLEARANCE = 0.04;
const CLIP_BLEND_SPEED = 0.08;
const GROUNDED_HIPS_DEVIATION = 4;
const AIRBORNE_HIPS_DEVIATION = 6;
const MAX_GROUNDING_LIFT = 0.22;
const AETHER_SKIN_GROUND_OFFSET = 0.4;
const MAX_STEP_UP = 0.7;
const MAX_STEP_DOWN = 0.72;
const CLIMB_OFFSET = 0.62;
const CLIMB_SPEED = 2;
const CLIMB_SIDE_SPEED = 1.7;
const CLIMB_IDLE_DRAIN = 6;
const CLIMB_MOVE_DRAIN = 12;
const CLIMB_LEAP_COST = 18;

interface GroundProbeTarget {
  name: string;
  computeWorldMatrix: (force?: boolean) => unknown;
  getAbsolutePosition: () => Vector3;
}

interface PlayerOptions {
  scene: Scene;
  camera: ArcRotateCamera;
  input: InputController;
  assets: RuntimeAssets;
  sampleHeight: (x: number, z: number) => number;
  collision: WorldCollision;
  onSpringLaunch: () => void;
  audio: AudioSystem;
}

export class PlayerController {
  public readonly root: TransformNode;
  public readonly cameraTarget: TransformNode;

  private readonly state = new PlayerStateMachine();
  private readonly animation: CharacterAnimationController;
  private readonly input: InputController;
  private readonly camera: ArcRotateCamera;
  private readonly sampleHeight: (x: number, z: number) => number;
  private readonly collision: WorldCollision;
  private readonly canvas: HTMLCanvasElement | null;
  private facing = 0;
  private airborneHeight = 0;
  private fallStartY = 0;
  private climbSurface?: ClimbSurface;
  private actionAnimation?: AnimationState;
  private actionTime = 0;
  private koTime = 0;
  private invulnerabilityTime = 0;
  private readonly onSpringLaunch: () => void;
  private readonly launchVelocity = Vector3.Zero();
  private readonly skateVelocity = Vector3.Zero();
  private launchElapsed = 0;
  private respawnAnchor = new Vector3(0, 0, 0);
  private transportAnchor?: TransformNode;
  private readonly audio: AudioSystem;
  private previousAudioSnapshot?: PlayerSnapshot;
  private readonly previousAudioPosition = Vector3.Zero();
  private audioTravel = 0;
  private footstepCount = 0;
  private launchWhooshPlayed = false;

  public constructor(options: PlayerOptions) {
    this.input = options.input;
    this.camera = options.camera;
    this.sampleHeight = options.sampleHeight;
    this.collision = options.collision;
    this.audio = options.audio;
    this.onSpringLaunch = options.onSpringLaunch;
    this.canvas = options.scene.getEngine().getRenderingCanvas();
    this.root = new TransformNode("player-root", options.scene);
    this.root.position.set(0, this.sampleHeight(0, 0), 0);
    this.respawnAnchor.copyFrom(this.root.position);
    this.previousAudioPosition.copyFrom(this.root.position);
    this.airborneHeight = this.root.position.y;
    this.root.rotationQuaternion = Quaternion.Identity();

    this.cameraTarget = new TransformNode("camera-target", options.scene);
    this.cameraTarget.parent = this.root;
    this.cameraTarget.position.y = 1.45;
    this.camera.lockedTarget = this.cameraTarget;

    this.animation = new CharacterAnimationController(
      options.scene,
      this.root,
      options.assets,
      this.sampleHeight
    );
    if (this.canvas) {
      this.canvas.dataset.characterAsset = this.animation.usesGeneratedCharacter
        ? "generated"
        : "fallback";
      this.canvas.dataset.animationClips = String(this.animation.loadedClipCount);
      this.canvas.dataset.animationBlending = String(this.animation.usesClipBlending);
      this.canvas.dataset.animationGroundTracks = String(
        this.animation.normalizedRootTrackCount
      );
      this.canvas.dataset.footProbes = String(this.animation.footProbeCount);
      this.canvas.dataset.characterGroundOffset =
        this.animation.calibratedGroundOffset.toFixed(4);
      this.canvas.dataset.climbAnimationClips = String(
        this.animation.climbClipCount
      );
      this.canvas.dataset.climbWallOffset = CLIMB_OFFSET.toFixed(2);
    }
  }

  public get renderMeshes(): AbstractMesh[] {
    return this.root.getChildMeshes(false);
  }

  public update(
    deltaSeconds: number,
    sampledIntent?: MovementIntent
  ): PlayerSnapshot {
    const intent = sampledIntent ?? this.input.sample();
    this.invulnerabilityTime = Math.max(0, this.invulnerabilityTime - deltaSeconds);
    this.actionTime = Math.max(0, this.actionTime - deltaSeconds);
    if (this.actionTime === 0) this.actionAnimation = undefined;
    const finishingClimb =
      this.actionAnimation === "climb-top" && this.actionTime > 0;
    const movementIntent: MovementIntent = finishingClimb
      ? {
          ...intent,
          forward: 0,
          right: 0,
          sprint: false,
          walk: false,
          jumpPressed: false,
          dropPressed: false
        }
      : intent;

    if (this.state.mode === "disabled") {
      this.koTime = Math.max(0, this.koTime - deltaSeconds);
      if (this.koTime === 0) this.respawn();
      this.animation.setState("ko");
      this.animation.update(deltaSeconds, 0, false);
      return this.publishSnapshot(this.state.snapshot(), this.sampleHeight(
        this.root.position.x,
        this.root.position.z
      ));
    }

    if (this.state.mode === "cinematic") {
      this.animation.setState("fall");
      this.animation.update(deltaSeconds, 0, false);
      return this.publishSnapshot(this.state.snapshot(), this.root.position.y);
    }

    if (this.state.mode === "launched") {
      this.updateSpringLaunch(deltaSeconds);
      this.animation.setState("jump");
      this.animation.update(deltaSeconds, 0, false);
      return this.publishSnapshot(this.state.snapshot(), this.sampleHeight(
        this.root.position.x,
        this.root.position.z
      ));
    }

    if (this.state.mode === "transport" && this.transportAnchor) {
      this.transportAnchor.computeWorldMatrix(true);
      const seatPosition = Vector3.Zero();
      const seatRotation = Quaternion.Identity();
      this.transportAnchor
        .getWorldMatrix()
        .decompose(undefined, seatRotation, seatPosition);
      this.root.position.copyFrom(seatPosition);
      this.root.rotationQuaternion = seatRotation;
      this.airborneHeight = seatPosition.y;
      this.animation.setState("idle");
      this.animation.update(deltaSeconds, 0, false);
      return this.publishSnapshot(this.state.snapshot(), seatPosition.y);
    }

    const rawDirection = this.resolveWorldDirection(movementIntent);
    const hasDirection = rawDirection.lengthSquared() > 0.001;
    if (hasDirection) rawDirection.normalize();

    if (this.state.mode === "climbing" && this.climbSurface) {
      this.updateClimbing(deltaSeconds, intent);
      const animationState = this.actionAnimation ?? this.state.animation;
      this.animation.setState(animationState);
      this.animation.update(deltaSeconds, 0, false);
      return this.publishSnapshot(this.state.snapshot(), this.root.position.y);
    }

    if (this.state.mode === "skating") this.state.land();
    this.state.update(movementIntent, hasDirection, deltaSeconds);
    const skating =
      this.state.grounded &&
      this.collision.isIce(this.root.position.x, this.root.position.z);
    let travel: Vector3;
    let facingDirection = rawDirection;
    if (skating) {
      const targetSpeed = movementIntent.sprint ? 11.4 : 7.6;
      if (hasDirection) {
        const desired = rawDirection.scale(targetSpeed);
        Vector3.LerpToRef(
          this.skateVelocity,
          desired,
          1 - Math.exp(-3.2 * deltaSeconds),
          this.skateVelocity
        );
      } else {
        this.skateVelocity.scaleInPlace(Math.exp(-0.7 * deltaSeconds));
      }
      if (this.skateVelocity.length() > 11.4) {
        this.skateVelocity.normalize().scaleInPlace(11.4);
      }
      this.state.speed = this.skateVelocity.length();
      this.state.startSkating();
      travel = this.skateVelocity.scale(deltaSeconds);
      if (this.skateVelocity.lengthSquared() > 0.04) {
        facingDirection = this.skateVelocity.normalizeToNew();
      }
    } else {
      this.skateVelocity.scaleInPlace(Math.exp(-8 * deltaSeconds));
      travel = rawDirection.scale(this.state.speed * deltaSeconds);
    }
    const candidateX = this.root.position.x + travel.x;
    const candidateZ = this.root.position.z + travel.z;
    const currentGround = this.sampleHeight(this.root.position.x, this.root.position.z);
    const candidateGround = this.sampleHeight(candidateX, candidateZ);
    const climb = candidateGround - currentGround;

    if (this.state.grounded && climb < -MAX_STEP_DOWN) {
      this.state.startFall(0);
      this.airborneHeight = this.root.position.y;
      this.fallStartY = this.root.position.y;
    }

    if (!this.state.grounded || climb < MAX_STEP_UP) {
      this.root.position.x = Scalar.Clamp(
        candidateX,
        -this.collision.boundaryHalfExtent,
        this.collision.boundaryHalfExtent
      );
      this.root.position.z = Scalar.Clamp(
        candidateZ,
        -this.collision.boundaryHalfExtent,
        this.collision.boundaryHalfExtent
      );
    }

    const groundHeight = this.sampleHeight(this.root.position.x, this.root.position.z);
    if (this.state.grounded) {
      this.airborneHeight = groundHeight;
      this.root.position.y = groundHeight;
    } else {
      const previousHeight = this.airborneHeight;
      const nextHeight = this.airborneHeight + this.state.verticalSpeed * deltaSeconds;
      if (
        this.collision.probeSpringPad(
          this.root.position.x,
          this.root.position.z,
          previousHeight,
          nextHeight,
          this.state.verticalSpeed
        )
      ) {
        this.beginSpringLaunch();
        this.root.position.y = this.airborneHeight;
        this.animation.setState("jump");
        this.animation.update(deltaSeconds, 0, false);
        return this.publishSnapshot(this.state.snapshot(), SPRING_TOP_HEIGHT);
      }
      this.airborneHeight = nextHeight;
      if (this.airborneHeight <= groundHeight && this.state.verticalSpeed <= 0) {
        const fallDistance = Math.max(0, this.fallStartY - groundHeight);
        this.airborneHeight = groundHeight;
        this.state.land();
        this.applyFallDamage(fallDistance);
      }
      this.root.position.y = this.airborneHeight;
    }

    if (movementIntent.jumpPressed && !this.state.grounded) {
      this.fallStartY = Math.max(this.fallStartY, this.root.position.y);
    }

    if (hasDirection) {
      const surface = this.collision.probeClimbSurface(
        this.root.position,
        rawDirection,
        0.78
      );
      if (surface && Vector3.Dot(rawDirection, surface.normal.scale(-1)) > 0.15) {
        this.enterClimbing(surface);
      }
    }

    if (hasDirection || (skating && facingDirection.lengthSquared() > 0.04)) {
      this.facing = Math.atan2(facingDirection.x, facingDirection.z);
      const targetRotation = Quaternion.FromEulerAngles(0, this.facing, 0);
      this.root.rotationQuaternion = Quaternion.Slerp(
        this.root.rotationQuaternion ?? Quaternion.Identity(),
        targetRotation,
        1 - Math.exp(-13 * deltaSeconds)
      );
    }

    const animationState = this.actionAnimation ?? this.state.animation;
    this.animation.setState(animationState);
    this.animation.update(deltaSeconds, this.state.speed, this.state.grounded);
    return this.publishSnapshot(this.state.snapshot(), groundHeight);
  }

  public snapshot(abilities?: AbilitySnapshot): PlayerSnapshot {
    return this.state.snapshot(abilities);
  }

  public setActionAnimation(state: AnimationState, duration: number): void {
    if (this.state.mode === "disabled" || this.state.mode === "climbing") return;
    this.actionAnimation = state;
    this.actionTime = Math.max(this.actionTime, duration);
  }

  public spendStamina(amount: number): boolean {
    if (this.state.stamina < amount) return false;
    this.state.drainStamina(amount);
    return true;
  }

  public applyDamage(amount: number): boolean {
    if (
      this.invulnerabilityTime > 0 ||
      this.state.mode === "disabled" ||
      this.state.mode === "launched" ||
      this.state.mode === "cinematic" ||
      this.state.mode === "transport"
    ) {
      return false;
    }
    const ko = this.state.applyDamage(amount);
    this.invulnerabilityTime = ko ? 0 : 0.62;
    if (ko) {
      this.koTime = 2.5;
      this.climbSurface = undefined;
      this.actionAnimation = "ko";
      this.actionTime = 2.5;
    } else {
      this.setActionAnimation("hit", 0.42);
    }
    return true;
  }

  public grantInvulnerability(seconds: number): void {
    this.invulnerabilityTime = Math.max(this.invulnerabilityTime, seconds);
  }

  public tryFrostStep(direction: Vector3, distance: number): {
    start: Vector3;
    end: Vector3;
  } {
    const start = this.root.position.clone();
    const flat = new Vector3(direction.x, 0, direction.z);
    if (flat.lengthSquared() < 0.001) flat.set(0, 0, 1);
    flat.normalize();
    let accepted = start.clone();
    for (let step = 0.5; step <= distance + 0.001; step += 0.5) {
      const candidate = start.add(flat.scale(step));
      const height = this.sampleHeight(candidate.x, candidate.z);
      if (Math.abs(height - start.y) > 2.2) break;
      accepted.set(candidate.x, height, candidate.z);
    }
    this.root.position.copyFrom(accepted);
    this.airborneHeight = accepted.y;
    this.state.land();
    return { start, end: accepted.clone() };
  }

  public get canCombat(): boolean {
    return (
      this.state.mode !== "disabled" &&
      this.state.mode !== "climbing" &&
      this.state.mode !== "launched" &&
      this.state.mode !== "cinematic" &&
      this.state.mode !== "transport" &&
      this.actionAnimation !== "climb-top"
    );
  }

  public get isKo(): boolean {
    return this.state.mode === "disabled";
  }

  public get whiteoutOpacity(): number {
    if (this.state.mode !== "launched") return 0;
    return Scalar.Clamp((this.root.position.y - 24) / 34, 0, 1);
  }

  public get launchPhase(): "idle" | "compressing" | "launching" | "whiteout" {
    if (this.state.mode !== "launched") return "idle";
    if (this.launchElapsed < 0.22) return "compressing";
    return this.whiteoutOpacity > 0 ? "whiteout" : "launching";
  }

  public beginCinematic(): void {
    if (this.state.mode !== "launched") return;
    this.state.startCinematic();
    this.launchVelocity.setAll(0);
    this.actionAnimation = undefined;
    this.actionTime = 0;
  }

  public completeSnezhnayaArrival(position: Vector3): void {
    const landing = position.clone();
    landing.y = this.sampleHeight(landing.x, landing.z);
    this.root.position.copyFrom(landing);
    this.airborneHeight = landing.y;
    this.fallStartY = landing.y;
    this.respawnAnchor.copyFrom(landing);
    this.state.land();
    this.state.setAnimation("idle");
    this.invulnerabilityTime = Math.max(this.invulnerabilityTime, 1.2);
    this.facing = 0;
    this.root.rotationQuaternion = Quaternion.Identity();
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = 1.42;
    this.camera.radius = 8.8;
    this.audio.play("spring.arrival");
    this.canvas?.setAttribute("data-snezhnaya-arrival-complete", "true");
  }

  public beginTransport(anchor: TransformNode): void {
    if (
      this.state.mode === "disabled" ||
      this.state.mode === "launched" ||
      this.state.mode === "cinematic"
    ) {
      return;
    }
    this.transportAnchor = anchor;
    this.state.startTransport();
    this.actionAnimation = undefined;
    this.actionTime = 0;
    this.camera.radius = 6.8;
    this.camera.beta = 1.18;
    this.canvas?.setAttribute("data-train-passenger", "true");
  }

  public endTransport(position: Vector3): void {
    if (this.state.mode !== "transport") return;
    this.transportAnchor = undefined;
    this.root.position.copyFrom(position);
    this.airborneHeight = position.y;
    this.fallStartY = position.y;
    this.state.land();
    this.camera.radius = 6.2;
    this.canvas?.setAttribute("data-train-passenger", "false");
  }

  public get isTransporting(): boolean {
    return this.state.mode === "transport";
  }

  private publishSnapshot(snapshot: PlayerSnapshot, groundHeight: number): PlayerSnapshot {
    const published = this.actionAnimation
      ? { ...snapshot, animation: this.actionAnimation }
      : snapshot;
    this.publishAudio(published);
    if (this.canvas) {
      this.canvas.dataset.animationState = published.animation;
      this.canvas.dataset.animationPlaying = String(this.animation.isPlaying);
      this.canvas.dataset.playerMode = published.mode;
      this.canvas.dataset.playerKo = String(published.ko);
      this.canvas.dataset.cameraAlpha = this.camera.alpha.toFixed(4);
      this.canvas.dataset.cameraBeta = this.camera.beta.toFixed(4);
      this.canvas.dataset.playerX = this.root.position.x.toFixed(4);
      this.canvas.dataset.playerY = this.root.position.y.toFixed(4);
      this.canvas.dataset.playerZ = this.root.position.z.toFixed(4);
      this.canvas.dataset.groundHeight = groundHeight.toFixed(4);
      this.canvas.dataset.footGroundingOffset =
        this.animation.groundingOffset.toFixed(4);
      this.canvas.dataset.footPenetration =
        this.animation.footPenetration.toFixed(4);
    }
    return published;
  }

  public dispose(): void {
    this.animation.dispose();
    this.root.dispose();
  }

  private resolveWorldDirection(intent: MovementIntent): Vector3 {
    return resolveCameraRelativeDirection(this.camera.getForwardRay().direction, intent);
  }

  private beginSpringLaunch(): void {
    this.climbSurface = undefined;
    this.actionAnimation = undefined;
    this.actionTime = 0;
    this.launchElapsed = 0;
    this.launchWhooshPlayed = false;
    this.launchVelocity.copyFrom(SPRING_LAUNCH_VELOCITY);
    this.state.startLaunch(0);
    this.airborneHeight = SPRING_TOP_HEIGHT + 0.04;
    this.root.position.y = this.airborneHeight;
    this.fallStartY = this.airborneHeight;
    this.invulnerabilityTime = Math.max(this.invulnerabilityTime, 12);
    this.facing = Math.atan2(
      SPRING_LAUNCH_VELOCITY.x,
      SPRING_LAUNCH_VELOCITY.z
    );
    this.root.rotationQuaternion = Quaternion.FromEulerAngles(0, this.facing, 0);
    this.audio.play("spring.compress");
    this.onSpringLaunch();
  }

  private updateSpringLaunch(deltaSeconds: number): void {
    this.launchElapsed += deltaSeconds;
    if (this.launchElapsed < 0.22) {
      this.root.position.y = SPRING_TOP_HEIGHT + 0.04;
      this.airborneHeight = this.root.position.y;
      return;
    }
    if (!this.launchWhooshPlayed) {
      this.launchWhooshPlayed = true;
      this.audio.play("spring.launch");
    }
    if (this.launchVelocity.y === 0) {
      this.launchVelocity.copyFrom(SPRING_LAUNCH_VELOCITY);
      this.state.verticalSpeed = this.launchVelocity.y;
    }
    this.launchVelocity.y -= this.state.tuning.gravity * deltaSeconds;
    this.root.position.addInPlace(this.launchVelocity.scale(deltaSeconds));
    this.airborneHeight = this.root.position.y;
    this.state.verticalSpeed = this.launchVelocity.y;
    const targetRotation = Quaternion.FromEulerAngles(0, this.facing, 0);
    this.root.rotationQuaternion = Quaternion.Slerp(
      this.root.rotationQuaternion ?? Quaternion.Identity(),
      targetRotation,
      1 - Math.exp(-8 * deltaSeconds)
    );
    const targetAlpha = Math.atan2(
      -SPRING_LAUNCH_VELOCITY.z,
      -SPRING_LAUNCH_VELOCITY.x
    );
    this.camera.alpha = Scalar.Lerp(
      this.camera.alpha,
      targetAlpha,
      1 - Math.exp(-2.6 * deltaSeconds)
    );
    this.camera.beta = Scalar.Lerp(
      this.camera.beta,
      1.24,
      1 - Math.exp(-2.4 * deltaSeconds)
    );
    this.camera.radius = Scalar.Lerp(
      this.camera.radius,
      7.8,
      1 - Math.exp(-2.8 * deltaSeconds)
    );
  }

  private enterClimbing(surface: ClimbSurface): void {
    this.climbSurface = surface;
    this.state.startClimbing();
    const anchor = resolveClimbAnchor(surface.point, surface.normal);
    this.root.position.x = anchor.x;
    this.root.position.z = anchor.z;
    this.root.position.y = Scalar.Clamp(
      this.root.position.y,
      surface.bottomY + 0.12,
      surface.topY - 0.25
    );
    this.airborneHeight = this.root.position.y;
    this.faceWall(surface);
  }

  private updateClimbing(deltaSeconds: number, intent: MovementIntent): void {
    const surface = this.climbSurface;
    if (!surface) return;
    if (intent.dropPressed) {
      this.root.position.addInPlace(surface.normal.scale(0.48));
      this.leaveClimbing(-0.8);
      return;
    }

    const moving = Math.abs(intent.forward) > 0.05 || Math.abs(intent.right) > 0.05;
    if (
      !this.state.drainStamina(
        (moving ? CLIMB_MOVE_DRAIN : CLIMB_IDLE_DRAIN) * deltaSeconds
      )
    ) {
      this.leaveClimbing(-0.6);
      return;
    }

    if (intent.jumpPressed && this.state.stamina >= CLIMB_LEAP_COST) {
      this.state.drainStamina(CLIMB_LEAP_COST);
      this.root.position.y += 1.2;
      this.state.setAnimation("climb-leap");
      this.actionAnimation = "climb-leap";
      this.actionTime = 0.34;
    } else {
      this.root.position.y += intent.forward * CLIMB_SPEED * deltaSeconds;
      const lateral = surface.tangent.scale(intent.right * CLIMB_SIDE_SPEED * deltaSeconds);
      const candidate = this.root.position.add(lateral);
      const nextSurface = this.collision.probeClimbSurface(candidate, undefined, 1.05);
      if (nextSurface?.id === surface.id) {
        this.climbSurface = nextSurface;
        const anchor = resolveClimbAnchor(nextSurface.point, nextSurface.normal);
        this.root.position.x = anchor.x;
        this.root.position.z = anchor.z;
      }
      this.state.setAnimation(
        Math.abs(intent.forward) > 0.05
          ? "climb-up"
          : Math.abs(intent.right) > 0.05
            ? intent.right > 0
              ? "climb-right"
              : "climb-left"
            : "climb-idle"
      );
    }

    const active = this.climbSurface ?? surface;
    if (this.root.position.y >= active.topY - 0.32) {
      this.state.setAnimation("climb-top");
      this.root.position.x = active.point.x - active.normal.x * 1.15;
      this.root.position.z = active.point.z - active.normal.z * 1.15;
      this.root.position.y = this.sampleHeight(this.root.position.x, this.root.position.z);
      this.airborneHeight = this.root.position.y;
      this.climbSurface = undefined;
      this.state.land();
      this.actionAnimation = "climb-top";
      this.actionTime = 1.65;
      return;
    }
    if (this.root.position.y <= active.bottomY + 0.08) {
      this.root.position.y = active.bottomY;
      this.airborneHeight = active.bottomY;
      this.climbSurface = undefined;
      this.state.land();
    }
    this.faceWall(active);
  }

  private leaveClimbing(verticalSpeed: number): void {
    this.climbSurface = undefined;
    this.state.leaveClimbing(verticalSpeed);
    this.airborneHeight = this.root.position.y;
    this.fallStartY = this.root.position.y;
  }

  private faceWall(surface: ClimbSurface): void {
    this.facing = Math.atan2(-surface.normal.x, -surface.normal.z);
    this.root.rotationQuaternion = Quaternion.FromEulerAngles(0, this.facing, 0);
  }

  private applyFallDamage(distance: number): void {
    if (distance <= 8) return;
    const ratio = Scalar.Clamp((distance - 8) / 17, 0, 1);
    const damage = ratio >= 1 ? this.state.maxHealth : Math.round(220 + ratio * 2050);
    this.applyDamage(damage);
  }

  private respawn(): void {
    this.state.revive();
    this.root.position.copyFrom(this.respawnAnchor);
    this.root.position.y = this.sampleHeight(
      this.respawnAnchor.x,
      this.respawnAnchor.z
    );
    this.airborneHeight = this.root.position.y;
    this.fallStartY = this.root.position.y;
    this.actionAnimation = undefined;
    this.actionTime = 0;
    this.canvas?.setAttribute("data-player-respawned", "true");
  }

  private publishAudio(snapshot: PlayerSnapshot): void {
    const previous = this.previousAudioSnapshot;
    if (!previous) {
      this.previousAudioSnapshot = snapshot;
      this.previousAudioPosition.copyFrom(this.root.position);
      return;
    }

    const movement = this.root.position.subtract(this.previousAudioPosition);
    const travel =
      snapshot.mode === "climbing"
        ? movement.length()
        : Math.hypot(movement.x, movement.z);
    this.previousAudioPosition.copyFrom(this.root.position);

    if (
      (snapshot.mode === "grounded" || snapshot.mode === "skating") &&
      snapshot.speed > 0.35
    ) {
      this.audioTravel += travel;
      const stride =
        snapshot.mode === "skating"
          ? 1.8
          : snapshot.animation === "sprint"
            ? 0.78
            : snapshot.animation === "walk"
              ? 1.05
              : 0.9;
      if (this.audioTravel >= stride) {
        this.audioTravel %= stride;
        this.footstepCount += 1;
        this.audio.play(this.footstepCue(snapshot), {
          position: this.root.position,
          entityId: "player"
        });
        if (snapshot.animation === "sprint" && this.footstepCount % 3 === 0) {
          this.audio.play("player.cloth", { entityId: "player" });
        }
      }
    } else if (snapshot.mode === "climbing" && travel > 0.01) {
      this.audioTravel += travel;
      if (this.audioTravel >= 0.48) {
        this.audioTravel %= 0.48;
        this.audio.play(
          snapshot.animation === "climb-left" ||
            snapshot.animation === "climb-right"
            ? "climb.boot"
            : "climb.grip",
          { entityId: "player" }
        );
      }
    } else {
      this.audioTravel = Math.min(this.audioTravel, 0.3);
    }

    if (snapshot.animation !== previous.animation) {
      if (snapshot.animation === "jump") {
        this.audio.play("player.jump");
        if (this.footstepCount % 3 === 0) this.audio.play("effort.move");
      } else if (snapshot.animation === "climb-leap") {
        this.audio.play("climb.leap");
        this.audio.play("effort.move");
      } else if (snapshot.animation === "climb-top") {
        this.audio.play("climb.top");
      } else if (
        snapshot.animation === "fall" &&
        previous.mode === "climbing"
      ) {
        this.audio.play("climb.drop");
      }
    }

    if (!previous.grounded && snapshot.grounded) {
      const fallDistance = Math.max(0, this.fallStartY - this.root.position.y);
      this.audio.play(
        fallDistance > 8
          ? "player.land.heavy"
          : fallDistance > 3
            ? "player.land.medium"
            : "player.land.light"
      );
    }
    if (snapshot.health < previous.health) {
      this.audio.play(snapshot.ko ? "effort.ko" : "effort.hurt");
    } else if (previous.ko && !snapshot.ko) {
      this.audio.play("effort.revive");
    }
    if (snapshot.stamina < 8 && previous.stamina >= 8) {
      this.audio.play("effort.exhausted");
    }
    this.previousAudioSnapshot = snapshot;
  }

  private footstepCue(snapshot: PlayerSnapshot): AudioCueId {
    const surface = this.collision.surfaceAt(
      this.root.position.x,
      this.root.position.z
    );
    if (snapshot.mode === "skating" || surface === "ice") return "skate.glide";
    if (surface === "wood") return "footstep.wood";
    if (surface === "stone" || surface === "rock") return "footstep.stone";
    if (surface === "snow") {
      return snapshot.animation === "walk"
        ? "footstep.snow.walk"
        : "footstep.snow.run";
    }
    if (surface === "dirt") {
      return snapshot.animation === "walk"
        ? "footstep.dirt.walk"
        : "footstep.dirt.run";
    }
    if (snapshot.animation === "sprint") return "footstep.grass.sprint";
    return snapshot.animation === "walk"
      ? "footstep.grass.walk"
      : "footstep.grass.run";
  }
}

export function resolveCameraRelativeDirection(
  cameraForward: Vector3,
  intent: Pick<MovementIntent, "forward" | "right">
): Vector3 {
  const forward = new Vector3(cameraForward.x, 0, cameraForward.z);
  if (forward.lengthSquared() < 0.0001) return Vector3.Zero();
  forward.normalize();
  const right = Vector3.Cross(Vector3.Up(), forward).normalize();
  return forward.scale(intent.forward).addInPlace(right.scale(intent.right));
}

export function resolveClimbAnchor(
  contactPoint: Vector3,
  outwardNormal: Vector3,
  offset = CLIMB_OFFSET
): Vector3 {
  return contactPoint.add(outwardNormal.normalizeToNew().scale(offset));
}

class CharacterAnimationController {
  private readonly visualRoot: TransformNode;
  private readonly footProbes: GroundProbeTarget[] = [];
  private readonly clips = new Map<AnimationState, AnimationGroup>();
  private current?: AnimationGroup;
  private state: AnimationState = "idle";
  private fallbackPhase = 0;
  private hasGeneratedCharacter = false;
  private normalizedTrackCount = 0;
  private visualBaseY = 0;
  private footReferenceHeight = 0;
  private footOffset = 0;
  private measuredPenetration = 0;

  public constructor(
    scene: Scene,
    private readonly playerRoot: TransformNode,
    assets: RuntimeAssets,
    private readonly sampleHeight: (x: number, z: number) => number
  ) {
    this.visualRoot = new TransformNode("character-visual", scene);
    this.visualRoot.parent = playerRoot;

    const rigContainer = assets.containers.get("aether-rig");
    if (rigContainer) {
      const entries = rigContainer.instantiateModelsToScene((sourceName) => sourceName, false);
      entries.rootNodes.forEach((node) => {
        node.parent = this.visualRoot;
      });
      this.hasGeneratedCharacter = entries.rootNodes.length > 0;
      this.normalizeCharacterScale(entries.rootNodes, CHARACTER_HEIGHT);
      const targets = new Map<string, Node | Bone>();
      entries.rootNodes.forEach((node) => {
        targets.set(node.name, node);
        node.getDescendants(false).forEach((descendant) => targets.set(descendant.name, descendant));
      });
      entries.skeletons.forEach((skeleton) => {
        skeleton.bones.forEach((bone) => {
          if (!targets.has(bone.name)) targets.set(bone.name, bone);
        });
      });
      this.configureFootProbes(targets);
      const hipsReference = targetPosition(targets.get("Hips"));
      this.cloneClip(assets, "aether-idle", "idle", targets, hipsReference);
      this.cloneClip(assets, "aether-walk", "walk", targets, hipsReference);
      this.cloneClip(assets, "aether-run", "run", targets, hipsReference);
      this.cloneClip(assets, "aether-run", "sprint", targets, hipsReference);
      this.cloneClip(assets, "aether-jump", "jump", targets, hipsReference);
      this.cloneClip(assets, "aether-jump", "fall", targets, hipsReference);
      this.cloneClip(
        assets,
        assets.containers.has("aether-climb-idle")
          ? "aether-climb-idle"
          : "aether-idle",
        "climb-idle",
        targets,
        hipsReference
      );
      this.cloneClip(
        assets,
        assets.containers.has("aether-climb") ? "aether-climb" : "aether-walk",
        "climb-up",
        targets,
        hipsReference
      );
      this.cloneClip(
        assets,
        assets.containers.has("aether-climb-left")
          ? "aether-climb-left"
          : "aether-walk",
        "climb-left",
        targets,
        hipsReference
      );
      this.cloneClip(
        assets,
        assets.containers.has("aether-climb-right")
          ? "aether-climb-right"
          : "aether-walk",
        "climb-right",
        targets,
        hipsReference
      );
      this.cloneClip(
        assets,
        assets.containers.has("aether-climb-leap")
          ? "aether-climb-leap"
          : "aether-jump",
        "climb-leap",
        targets,
        hipsReference
      );
      this.cloneClip(
        assets,
        assets.containers.has("aether-climb-top")
          ? "aether-climb-top"
          : "aether-jump",
        "climb-top",
        targets,
        hipsReference
      );
      this.cloneClip(assets, "aether-cast", "cast", targets, hipsReference);
      this.cloneClip(assets, "aether-cast-charge", "cast-charge", targets, hipsReference);
      this.cloneClip(assets, "aether-cast-skill", "cast-skill", targets, hipsReference);
      this.cloneClip(assets, "aether-cast-burst", "cast-burst", targets, hipsReference);
      this.cloneClip(assets, "aether-hit", "hit", targets, hipsReference);
      this.cloneClip(assets, "aether-ko", "ko", targets, hipsReference);
    }

    if (!this.hasGeneratedCharacter) this.createFallbackAether(scene);
  }

  public get usesGeneratedCharacter(): boolean {
    return this.hasGeneratedCharacter;
  }

  public get loadedClipCount(): number {
    return this.clips.size;
  }

  public get isPlaying(): boolean {
    return this.current?.isPlaying ?? false;
  }

  public get usesClipBlending(): boolean {
    return (
      this.clips.size > 0 &&
      [...this.clips.values()].every(
        (clip) =>
          clip.enableBlending === true && clip.blendingSpeed === CLIP_BLEND_SPEED
      )
    );
  }

  public get normalizedRootTrackCount(): number {
    return this.normalizedTrackCount;
  }

  public get climbClipCount(): number {
    return [
      "climb-idle",
      "climb-up",
      "climb-left",
      "climb-right",
      "climb-leap",
      "climb-top"
    ].filter((state) => this.clips.has(state as AnimationState)).length;
  }

  public get footProbeCount(): number {
    return this.footProbes.length;
  }

  public get groundingOffset(): number {
    return this.footOffset;
  }

  public get footPenetration(): number {
    return this.measuredPenetration;
  }

  public get calibratedGroundOffset(): number {
    return this.hasGeneratedCharacter ? AETHER_SKIN_GROUND_OFFSET : 0;
  }

  public setState(state: AnimationState): void {
    if (state === this.state && this.current) return;
    this.state = state;
    const next = this.clips.get(state);
    if (next === this.current) return;
    if (!next) {
      this.current?.stop(true);
      this.current = undefined;
      return;
    }
    this.current?.stop(true);
    this.current = next;
    const loop = [
      "idle",
      "walk",
      "run",
      "sprint",
      "fall",
      "climb-idle",
      "climb-up",
      "climb-left",
      "climb-right"
    ].includes(state);
    const speedRatio =
      state === "sprint"
        ? 1.24
        : state === "climb-idle"
          ? 0.7
          : state === "climb-up"
            ? 1.15
            : state === "climb-left" || state === "climb-right"
              ? 0.9
              : state === "climb-top"
                ? 2.4
                : state === "climb-leap"
                  ? 1.3
                  : 1;
    next.start(loop, speedRatio);
  }

  public update(deltaSeconds: number, speed: number, grounded: boolean): void {
    const targetLean = this.state.startsWith("climb") ? -0.16 : 0;
    this.visualRoot.rotation.x = Scalar.Lerp(
      this.visualRoot.rotation.x,
      targetLean,
      1 - Math.exp(-12 * deltaSeconds)
    );
    if (this.current) {
      if (this.state === "walk") this.current.speedRatio = Scalar.Clamp(speed / 2.25, 0.7, 1.2);
      if (this.state === "run") this.current.speedRatio = Scalar.Clamp(speed / 4.75, 0.8, 1.25);
    } else {
      this.fallbackPhase += deltaSeconds * Math.max(1, speed * 1.7);
      const moving = this.state === "walk" || this.state === "run" || this.state === "sprint";
      this.visualRoot.position.y =
        this.visualBaseY +
        (moving ? Math.abs(Math.sin(this.fallbackPhase)) * 0.055 : 0);
      this.visualRoot.rotation.z = moving ? Math.sin(this.fallbackPhase * 0.5) * 0.018 : 0;
      if (this.state === "jump") this.visualRoot.rotation.x = -0.08;
      else if (this.state === "fall") this.visualRoot.rotation.x = 0.06;
      else if (this.state.startsWith("climb")) {
        this.visualRoot.rotation.x = -0.12;
        this.visualRoot.rotation.z = Math.sin(this.fallbackPhase * 1.8) * 0.055;
        this.visualRoot.position.y =
          this.visualBaseY + Math.sin(this.fallbackPhase * 2.4) * 0.04;
      } else if (this.state.startsWith("cast")) {
        this.visualRoot.rotation.x = -0.04;
        this.visualRoot.rotation.z = Math.sin(this.fallbackPhase * 2.8) * 0.035;
      } else if (this.state === "hit") {
        this.visualRoot.rotation.x = 0.16;
      } else if (this.state === "ko") {
        this.visualRoot.rotation.x = Math.PI * 0.42;
        this.visualRoot.position.y = this.visualBaseY - 0.28;
      }
      else this.visualRoot.rotation.x *= 0.88;
    }
    this.updateFootGrounding(deltaSeconds, grounded);
  }

  public dispose(): void {
    this.clips.forEach((clip) => clip.dispose());
    this.visualRoot.dispose();
  }

  private cloneClip(
    assets: RuntimeAssets,
    assetId: string,
    state: AnimationState,
    targets: Map<string, Node | Bone>,
    hipsReference: Vector3 | undefined
  ): void {
    const source = assets.containers.get(assetId)?.animationGroups[0];
    if (!source) return;
    const unresolved = new Set<string>();
    const clone = source.clone(
      `aether-${state}`,
      (target) => {
        const match = targets.get(target.name) ?? null;
        if (!match) unresolved.add(target.name);
        return match;
      },
      true,
      true
    );
    if (unresolved.size > 0) {
      console.warn(
        `Animation mapping ${assetId}: ${unresolved.size} unresolved target(s).`,
        [...unresolved]
      );
    }
    clone.enableBlending = true;
    clone.blendingSpeed = CLIP_BLEND_SPEED;
    if (hipsReference) {
      const maxDeviation =
        state === "jump" || state === "fall"
          ? AIRBORNE_HIPS_DEVIATION
          : GROUNDED_HIPS_DEVIATION;
      clone.targetedAnimations.forEach((targeted) => {
        if (
          targeted.target.name === "Hips" &&
          targeted.animation.targetPropertyPath.at(-1) === "position"
        ) {
          if (
            normalizeRootHeightTrack(
              targeted.animation,
              hipsReference.y,
              maxDeviation,
              state.startsWith("climb") ? hipsReference : undefined
            )
          ) {
            this.normalizedTrackCount += 1;
          }
        }
      });
    }
    clone.stop();
    this.clips.set(state, clone);
  }

  private normalizeCharacterScale(rootNodes: Node[], targetHeight: number): void {
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    rootNodes.forEach((node) => {
      node.computeWorldMatrix(true);
      node.getChildMeshes(false).forEach((mesh) => {
        mesh.computeWorldMatrix(true);
        const bounds = mesh.getBoundingInfo().boundingBox;
        minY = Math.min(minY, bounds.minimumWorld.y);
        maxY = Math.max(maxY, bounds.maximumWorld.y);
      });
    });

    const sourceHeight = maxY - minY;
    if (!Number.isFinite(sourceHeight) || sourceHeight <= 0.0001) return;
    const scale = targetHeight / sourceHeight;
    this.visualRoot.scaling.setAll(scale);
    this.visualRoot.position.y =
      -minY * scale + CHARACTER_GROUND_CLEARANCE + AETHER_SKIN_GROUND_OFFSET;
    this.visualBaseY = this.visualRoot.position.y;
  }

  private configureFootProbes(targets: Map<string, Node | Bone>): void {
    ["LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"].forEach((name) => {
      const target = targets.get(name);
      if (isGroundProbeTarget(target)) this.footProbes.push(target);
    });
    if (this.footProbes.length === 0) return;

    this.playerRoot.computeWorldMatrix(true);
    this.visualRoot.computeWorldMatrix(true);
    const clearances = this.footProbes.map((probe) => {
      probe.computeWorldMatrix(true);
      const position = probe.getAbsolutePosition();
      return position.y - this.sampleHeight(position.x, position.z);
    });
    this.footReferenceHeight = Math.min(...clearances);
  }

  private updateFootGrounding(deltaSeconds: number, grounded: boolean): void {
    if (this.footProbes.length === 0) return;
    this.playerRoot.computeWorldMatrix(true);
    this.visualRoot.computeWorldMatrix(true);

    const corrections = this.footProbes.map((probe) => {
      probe.computeWorldMatrix(true);
      const position = probe.getAbsolutePosition();
      const expectedY =
        this.sampleHeight(position.x, position.z) + this.footReferenceHeight;
      return expectedY - position.y;
    });
    const correction = Math.max(...corrections);
    this.measuredPenetration = grounded ? Math.max(0, correction) : 0;
    this.footOffset = resolveFootGroundingOffset(
      this.footOffset,
      correction,
      deltaSeconds,
      grounded
    );
    this.applyGroundingOffset();
  }

  private applyGroundingOffset(): void {
    this.visualRoot.position.y = this.visualBaseY + this.footOffset;
  }

  private createFallbackAether(scene: Scene): void {
    const skin = material(scene, "skin", new Color3(0.96, 0.76, 0.59));
    const gold = material(scene, "gold", new Color3(1, 0.68, 0.1));
    const black = material(scene, "black", new Color3(0.07, 0.075, 0.08));
    const cream = material(scene, "cream", new Color3(0.94, 0.89, 0.72));
    const hair = material(scene, "hair", new Color3(0.95, 0.74, 0.22));
    const cape = material(scene, "cape", new Color3(0.3, 0.27, 0.2));

    const torso = MeshBuilder.CreateCapsule(
      "aether-body-fallback",
      { height: 1.05, radius: 0.3, tessellation: 16 },
      scene
    );
    torso.parent = this.visualRoot;
    torso.position.y = 1.18;
    torso.scaling.z = 0.72;
    torso.material = black;

    const tunic = MeshBuilder.CreateCylinder(
      "aether-tunic-fallback",
      { height: 0.7, diameterTop: 0.58, diameterBottom: 0.86, tessellation: 16 },
      scene
    );
    tunic.parent = this.visualRoot;
    tunic.position.y = 0.86;
    tunic.material = cream;

    const head = MeshBuilder.CreateSphere(
      "aether-head-fallback",
      { diameter: 0.47, segments: 16 },
      scene
    );
    head.parent = this.visualRoot;
    head.position.y = 1.93;
    head.scaling.z = 0.88;
    head.material = skin;

    const hairCap = MeshBuilder.CreateSphere(
      "aether-hair-fallback",
      { diameter: 0.5, segments: 12, slice: 0.64 },
      scene
    );
    hairCap.parent = this.visualRoot;
    hairCap.position.set(0, 2.02, -0.01);
    hairCap.material = hair;

    const braid = MeshBuilder.CreateCylinder(
      "aether-braid-fallback",
      { height: 0.78, diameter: 0.075, tessellation: 8 },
      scene
    );
    braid.parent = this.visualRoot;
    braid.position.set(0, 1.68, -0.25);
    braid.rotation.x = 0.18;
    braid.material = hair;

    [-1, 1].forEach((side) => {
      const arm = MeshBuilder.CreateCapsule(
        `aether-arm-${side}`,
        { height: 0.92, radius: 0.105, tessellation: 12 },
        scene
      );
      arm.parent = this.visualRoot;
      arm.position.set(side * 0.37, 1.25, 0);
      arm.rotation.z = side * -0.08;
      arm.material = side < 0 ? cream : black;

      const leg = MeshBuilder.CreateCapsule(
        `aether-leg-${side}`,
        { height: 0.94, radius: 0.13, tessellation: 12 },
        scene
      );
      leg.parent = this.visualRoot;
      leg.position.set(side * 0.17, 0.42, 0);
      leg.material = black;
    });

    const collar = MeshBuilder.CreateTorus(
      "aether-collar-fallback",
      { diameter: 0.64, thickness: 0.06, tessellation: 24 },
      scene
    );
    collar.parent = this.visualRoot;
    collar.position.y = 1.6;
    collar.rotation.x = Math.PI / 2;
    collar.material = gold;

    const cloak = MeshBuilder.CreatePlane(
      "aether-cloak-fallback",
      { width: 0.74, height: 1.12, sideOrientation: 2 },
      scene
    );
    cloak.parent = this.visualRoot;
    cloak.position.set(0, 1.16, -0.26);
    cloak.rotation.x = -0.08;
    cloak.material = cape;
  }
}

export function normalizeRootHeightTrack(
  animation: Animation,
  referenceY: number,
  maxDeviation: number,
  planarReference?: Pick<Vector3, "x" | "z">
): boolean {
  if (
    animation.dataType !== Animation.ANIMATIONTYPE_VECTOR3 ||
    animation.targetPropertyPath.at(-1) !== "position"
  ) {
    return false;
  }
  const keys = animation.getKeys();
  const positions = keys
    .map((key) => key.value)
    .filter((value): value is Vector3 => value instanceof Vector3);
  if (positions.length === 0) return false;

  const minY = Math.min(...positions.map((position) => position.y));
  const maxY = Math.max(...positions.map((position) => position.y));
  const centerY = (minY + maxY) * 0.5;
  animation.setKeys(
    keys.map((key) => {
      if (!(key.value instanceof Vector3)) return key;
      const value = key.value.clone();
      if (planarReference) {
        value.x = planarReference.x;
        value.z = planarReference.z;
      }
      value.y =
        referenceY + Scalar.Clamp(value.y - centerY, -maxDeviation, maxDeviation);
      return { ...key, value };
    })
  );
  return true;
}

export function resolveFootGroundingOffset(
  currentOffset: number,
  correction: number,
  deltaSeconds: number,
  grounded: boolean
): number {
  return resolveGroundingOffset(
    currentOffset,
    correction,
    deltaSeconds,
    grounded,
    MAX_GROUNDING_LIFT
  );
}

function isGroundProbeTarget(
  target: Node | Bone | undefined
): target is Node & GroundProbeTarget {
  if (!target) return false;
  const candidate = target as Node & Partial<GroundProbeTarget>;
  return (
    typeof candidate.computeWorldMatrix === "function" &&
    typeof candidate.getAbsolutePosition === "function"
  );
}

function targetPosition(target: Node | Bone | undefined): Vector3 | undefined {
  if (!target || !("position" in target)) return undefined;
  const position = target.position;
  return position instanceof Vector3 &&
    Number.isFinite(position.x) &&
    Number.isFinite(position.y) &&
    Number.isFinite(position.z)
    ? position.clone()
    : undefined;
}

function resolveGroundingOffset(
  currentOffset: number,
  correction: number,
  deltaSeconds: number,
  grounded: boolean,
  maximumLift: number
): number {
  const targetOffset = grounded
    ? Scalar.Clamp(currentOffset + correction, 0, maximumLift)
    : 0;
  const response = targetOffset > currentOffset ? 34 : 11;
  const blend = 1 - Math.exp(-response * Math.max(0, deltaSeconds));
  return Scalar.Lerp(currentOffset, targetOffset, blend);
}

function material(scene: Scene, name: string, color: Color3): StandardMaterial {
  const result = new StandardMaterial(`fallback-${name}`, scene);
  result.diffuseColor = color;
  result.specularColor = new Color3(0.05, 0.05, 0.04);
  result.roughness = 0.78;
  return result;
}
