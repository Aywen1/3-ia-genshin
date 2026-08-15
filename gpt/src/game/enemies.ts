import {
  AnimationGroup,
  Color3,
  Mesh,
  MeshBuilder,
  Quaternion,
  StandardMaterial,
  TransformNode,
  Vector3
} from "@babylonjs/core";
import type { AbstractMesh, Bone, Node, Scene } from "@babylonjs/core";
import type { AudioSystem } from "../core/audio";
import type { AudioCueId } from "../core/audioCatalog";
import type { RuntimeAssets } from "../core/contracts";
import { stabilizeAnimationRootMotion } from "./modelNormalization";

export type EnemySpecies = "hilichurl" | "pyro-slime" | "mitachurl";
export type EnemyState =
  | "idle"
  | "patrol"
  | "alert"
  | "chase"
  | "attack"
  | "stagger"
  | "frozen"
  | "return"
  | "dead";

export interface EnemyHit {
  damage: number;
  frost: number;
  heavy: boolean;
  source: Vector3;
}

export interface EnemyHitResult {
  hits: number;
  defeated: number;
  damage: number;
  energy: number;
}

export interface EnemySnapshot {
  alive: number;
  total: number;
  completeAnimationSets: number;
  playingSkeletalAnimations: number;
  proceduralAnimationAgents: number;
  targetedId?: string;
  targetedHealth?: number;
  targetedMaxHealth?: number;
}

interface EnemyAgent {
  id: string;
  species: EnemySpecies;
  camp: number;
  root: TransformNode;
  renderMeshes: AbstractMesh[];
  spawn: Vector3;
  health: number;
  maxHealth: number;
  state: EnemyState;
  stateTime: number;
  attackCooldown: number;
  attackPending: boolean;
  frost: number;
  frozenTime: number;
  respawnTime: number;
  phase: number;
  baseScale: number;
  animations: AnimationGroup[];
  activeAnimation?: string;
  audioTravel: number;
}

interface EnemySpec {
  health: number;
  speed: number;
  detection: number;
  attackRange: number;
  attackDamage: number;
  attackCooldown: number;
  scale: number;
  visualHeight: number;
}

const AIM_ASSIST_RANGE = 30;
const AIM_ASSIST_AUTO_ALIGNMENT = Math.cos((30 * Math.PI) / 180);
const AIM_ASSIST_STICKY_ALIGNMENT = Math.cos((55 * Math.PI) / 180);
const MANUAL_TARGET_ALIGNMENT = Math.cos((52 * Math.PI) / 180);

const SPECS: Record<EnemySpecies, EnemySpec> = {
  hilichurl: {
    health: 1400,
    speed: 2.6,
    detection: 18,
    attackRange: 1.85,
    attackDamage: 245,
    attackCooldown: 1.8,
    scale: 1,
    visualHeight: 1.75
  },
  "pyro-slime": {
    health: 900,
    speed: 2.2,
    detection: 16,
    attackRange: 2.25,
    attackDamage: 210,
    attackCooldown: 2.15,
    scale: 0.95,
    visualHeight: 1.2
  },
  mitachurl: {
    health: 3600,
    speed: 2.05,
    detection: 22,
    attackRange: 3.35,
    attackDamage: 520,
    attackCooldown: 2.9,
    scale: 1.12,
    visualHeight: 2.85
  }
};

const SPAWNS: ReadonlyArray<{
  species: EnemySpecies;
  camp: number;
  x: number;
  z: number;
}> = [
  { species: "hilichurl", camp: 0, x: 16, z: 15.5 },
  { species: "hilichurl", camp: 0, x: 22, z: 16.5 },
  { species: "pyro-slime", camp: 0, x: 19, z: 20 },
  { species: "pyro-slime", camp: 0, x: 27, z: 16 },
  { species: "hilichurl", camp: 1, x: -41, z: -13 },
  { species: "hilichurl", camp: 1, x: -32, z: -17 },
  { species: "pyro-slime", camp: 1, x: -36, z: -8 },
  { species: "mitachurl", camp: 1, x: -29, z: -11 }
];

export class EnemySystem {
  private readonly agents: EnemyAgent[] = [];
  private readonly audio: Pick<AudioSystem, "play">;
  private targeted?: EnemyAgent;
  private elapsed = 0;
  private active = true;

  public constructor(
    private readonly scene: Scene,
    assets: RuntimeAssets,
    private readonly sampleHeight: (x: number, z: number) => number,
    audio?: AudioSystem
  ) {
    this.audio = audio ?? { play: () => undefined };
    SPAWNS.forEach((spawn, index) => {
      this.agents.push(this.createAgent(assets, spawn, index));
    });
  }

  public get renderMeshes(): AbstractMesh[] {
    return this.agents.flatMap((agent) => agent.renderMeshes);
  }

  public get snapshot(): EnemySnapshot {
    if (!this.active) {
      return {
        alive: 0,
        total: 0,
        completeAnimationSets: 0,
        playingSkeletalAnimations: 0,
        proceduralAnimationAgents: 0
      };
    }
    return {
      alive: this.agents.filter((agent) => agent.state !== "dead").length,
      total: this.agents.length,
      completeAnimationSets: this.agents.filter((agent) =>
        ["idle", "walk", "attack", "death"].every((name) =>
          agent.animations.some((animation) =>
            animation.name.toLowerCase().includes(name) &&
            animation.targetedAnimations.length > 0
          )
        )
      ).length,
      playingSkeletalAnimations: this.agents.filter((agent) =>
        agent.animations.some((animation) => animation.isPlaying)
      ).length,
      proceduralAnimationAgents: this.agents.filter(
        (agent) => agent.species === "pyro-slime"
      ).length,
      targetedId: this.targeted?.id,
      targetedHealth: this.targeted?.health,
      targetedMaxHealth: this.targeted?.maxHealth
    };
  }

  public update(
    deltaSeconds: number,
    playerPosition: Vector3,
    playerKo: boolean,
    onPlayerDamage: (damage: number) => void
  ): void {
    if (!this.active) return;
    this.elapsed += deltaSeconds;
    this.agents.forEach((agent) => {
      const previousState = agent.state;
      const previousPosition = agent.root.position.clone();
      this.updateAgent(agent, deltaSeconds, playerPosition, playerKo, onPlayerDamage);
      if (agent.state !== previousState) {
        if (agent.state === "alert" || agent.state === "chase") {
          this.audio.play(this.enemyCue(agent.species, "alert"), {
            position: agent.root.position,
            entityId: agent.id
          });
        } else if (agent.state === "attack") {
          this.audio.play(this.enemyCue(agent.species, "attack"), {
            position: agent.root.position,
            entityId: agent.id
          });
        }
      }
      const travel = Vector3.Distance(previousPosition, agent.root.position);
      if (
        travel > 0 &&
        (agent.state === "patrol" ||
          agent.state === "chase" ||
          agent.state === "return")
      ) {
        agent.audioTravel += travel;
        const stride = agent.species === "mitachurl" ? 1.55 : 0.92;
        if (agent.audioTravel >= stride) {
          agent.audioTravel %= stride;
          this.audio.play(this.enemyCue(agent.species, "step"), {
            position: agent.root.position,
            entityId: agent.id
          });
        }
      }
    });
    if (this.targeted?.state === "dead") this.targeted = undefined;
  }

  public selectTarget(
    origin: Vector3,
    direction: Vector3,
    cycle: boolean
  ): EnemyAgent | undefined {
    if (!this.active) return undefined;
    const candidates = this.targetCandidates(origin, direction);
    if (candidates.length === 0) {
      this.targeted = undefined;
      return undefined;
    }
    if (cycle && this.targeted) {
      const current = candidates.findIndex((candidate) => candidate.agent === this.targeted);
      this.targeted = candidates[(current + 1) % candidates.length]?.agent ?? candidates[0]!.agent;
    } else {
      this.targeted = candidates[0]!.agent;
    }
    return this.targeted;
  }

  public aimPoint(origin: Vector3, direction: Vector3): Vector3 | undefined {
    if (!this.active) return undefined;
    const forward = direction.normalizeToNew();
    if (this.targeted && this.targeted.state !== "dead") {
      const point = this.agentAimPoint(this.targeted);
      const offset = point.subtract(origin);
      if (
        offset.length() <= AIM_ASSIST_RANGE &&
        isWithinAimAssistCone(forward, offset, AIM_ASSIST_STICKY_ALIGNMENT)
      ) {
        return point;
      }
    }

    const candidate = this.targetCandidates(
      origin,
      forward,
      AIM_ASSIST_AUTO_ALIGNMENT
    )[0];
    this.targeted = candidate?.agent;
    return candidate?.point;
  }

  public hitSphere(center: Vector3, radius: number, hit: EnemyHit): EnemyHitResult {
    const result: EnemyHitResult = { hits: 0, defeated: 0, damage: 0, energy: 0 };
    if (!this.active) return result;
    this.agents.forEach((agent) => {
      if (agent.state === "dead") return;
      const hitHeight = agent.species === "mitachurl" ? 1.7 : 0.8;
      const distance = Vector3.Distance(
        center,
        agent.root.position.add(new Vector3(0, hitHeight, 0))
      );
      if (distance > radius + (agent.species === "mitachurl" ? 1.05 : 0.62)) return;
      const applied = this.damageAgent(agent, hit);
      result.hits += 1;
      result.defeated += Number(agent.health === 0);
      result.damage += applied;
      result.energy += agent.species === "mitachurl" ? 5 : 3;
    });
    return result;
  }

  public hitSegment(
    start: Vector3,
    end: Vector3,
    radius: number,
    hit: EnemyHit
  ): EnemyHitResult {
    const result: EnemyHitResult = { hits: 0, defeated: 0, damage: 0, energy: 0 };
    if (!this.active) return result;
    this.agents.forEach((agent) => {
      if (agent.state === "dead") return;
      const center = agent.root.position.add(
        new Vector3(0, agent.species === "mitachurl" ? 1.6 : 0.8, 0)
      );
      if (pointSegmentDistance(center, start, end) > radius + 0.75) return;
      const applied = this.damageAgent(agent, hit);
      result.hits += 1;
      result.defeated += Number(agent.health === 0);
      result.damage += applied;
      result.energy += agent.species === "mitachurl" ? 5 : 3;
    });
    return result;
  }

  public setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    this.targeted = undefined;
    this.agents.forEach((agent) => {
      agent.root.setEnabled(active && agent.state !== "dead");
      if (!active) {
        agent.animations.forEach((animation) => animation.stop());
      } else {
        this.playAnimation(agent, "idle", true);
      }
    });
  }

  public dispose(): void {
    this.agents.forEach((agent) => {
      agent.animations.forEach((animation) => animation.dispose());
      agent.root.dispose();
    });
  }

  private createAgent(
    assets: RuntimeAssets,
    spawn: (typeof SPAWNS)[number],
    index: number
  ): EnemyAgent {
    const spec = SPECS[spawn.species];
    const root = new TransformNode(`enemy-${spawn.species}-${index}`, this.scene);
    root.position.set(spawn.x, this.sampleHeight(spawn.x, spawn.z), spawn.z);
    root.rotationQuaternion = Quaternion.Identity();
    const assetId = `enemy-${spawn.species}`;
    const container = assets.containers.get(assetId);
    let renderMeshes: AbstractMesh[] = [];
    let animations: AnimationGroup[] = [];
    if (container) {
      const entries = container.instantiateModelsToScene(
        (name) => `${root.name}-${name}`,
        false
      );
      entries.rootNodes.forEach((node) => {
        node.parent = root;
      });
      renderMeshes = root.getChildMeshes(false);
      animations = entries.animationGroups;
      animations.forEach((animation) => {
        stabilizeAnimationRootMotion(animation, { maxVerticalDelta: 4 });
        animation.stop();
      });
      const targets = new Map<string, Node | Bone>();
      entries.rootNodes.forEach((node) => {
        targets.set(node.name.replace(`${root.name}-`, ""), node);
        targets.set(node.name, node);
        node.getDescendants(false).forEach((descendant) => {
          targets.set(descendant.name.replace(`${root.name}-`, ""), descendant);
          targets.set(descendant.name, descendant);
        });
      });
      entries.skeletons.forEach((skeleton) => {
        skeleton.bones.forEach((bone) => {
          if (!targets.has(bone.name)) targets.set(bone.name, bone);
        });
      });
      if (spawn.species !== "pyro-slime") {
        ["idle", "walk", "run", "attack", "hit", "death"].forEach((action) => {
          const source =
            assets.containers.get(`enemy-${spawn.species}-${action}`)
              ?.animationGroups[0] ??
            (action === "idle"
              ? assets.containers.get("aether-idle")?.animationGroups[0]
              : undefined);
          if (!source) return;
          const unresolved = new Set<string>();
          const clone = source.clone(
            `${root.name}-${action}`,
            (target) => {
              const mapped = targets.get(target.name) ?? null;
              if (!mapped) unresolved.add(target.name);
              return mapped;
            },
            true,
            true
          );
          if (
            unresolved.size > 0 ||
            clone.targetedAnimations.length !== source.targetedAnimations.length
          ) {
            console.warn(
              `Animation mapping enemy ${spawn.species}/${action}: ` +
                `${clone.targetedAnimations.length}/${source.targetedAnimations.length} tracks`,
              [...unresolved]
            );
          }
          clone.enableBlending = true;
          clone.blendingSpeed = 0.08;
          stabilizeAnimationRootMotion(clone, { maxVerticalDelta: 4 });
          clone.stop();
          animations.push(clone);
        });
      }
    }
    if (renderMeshes.length === 0) {
      renderMeshes = createFallbackEnemy(this.scene, root, spawn.species);
    }
    let baseScale = spec.scale;
    if (container && renderMeshes.length > 0) {
      root.computeWorldMatrix(true);
      renderMeshes.forEach((mesh) => mesh.computeWorldMatrix(true));
      const bounds = root.getHierarchyBoundingVectors(true);
      const height = bounds.max.y - bounds.min.y;
      if (Number.isFinite(height) && height > 0.001) {
        baseScale = (spec.visualHeight / height) * spec.scale;
      }
    }
    root.scaling.setAll(baseScale);
    return {
      id: root.name,
      species: spawn.species,
      camp: spawn.camp,
      root,
      renderMeshes,
      spawn: root.position.clone(),
      health: spec.health,
      maxHealth: spec.health,
      state: "idle",
      stateTime: 1 + index * 0.13,
      attackCooldown: index * 0.18,
      attackPending: false,
      frost: 0,
      frozenTime: 0,
      respawnTime: 0,
      phase: index * 0.93,
      baseScale,
      animations,
      audioTravel: 0
    };
  }

  private updateAgent(
    agent: EnemyAgent,
    deltaSeconds: number,
    playerPosition: Vector3,
    playerKo: boolean,
    onPlayerDamage: (damage: number) => void
  ): void {
    if (agent.state === "dead") {
      agent.stateTime = Math.max(0, agent.stateTime - deltaSeconds);
      if (agent.species === "pyro-slime" && agent.root.isEnabled()) {
        this.animateSlime(agent, 0);
      }
      if (agent.stateTime === 0 && agent.root.isEnabled()) {
        agent.root.setEnabled(false);
      }
      agent.respawnTime = Math.max(0, agent.respawnTime - deltaSeconds);
      if (
        agent.respawnTime === 0 &&
        Vector3.DistanceSquared(playerPosition, agent.spawn) > 12 * 12
      ) {
        this.respawn(agent);
      }
      return;
    }

    agent.attackCooldown = Math.max(0, agent.attackCooldown - deltaSeconds);
    agent.frost = Math.max(0, agent.frost - deltaSeconds * 4);
    if (agent.frozenTime > 0) {
      agent.frozenTime = Math.max(0, agent.frozenTime - deltaSeconds);
      agent.state = "frozen";
      this.animateAgent(agent, 0);
      if (agent.frozenTime === 0) agent.state = "alert";
      return;
    }

    const toPlayer = playerPosition.subtract(agent.root.position);
    const distance = toPlayer.length();
    const homeDistance = Vector3.Distance(agent.root.position, agent.spawn);
    const spec = SPECS[agent.species];
    agent.stateTime = Math.max(0, agent.stateTime - deltaSeconds);

    if (agent.state === "stagger") {
      if (agent.species === "pyro-slime") this.animateAgent(agent, 0);
      if (agent.stateTime === 0) agent.state = "alert";
      return;
    }

    if (agent.state === "attack") {
      const impactTime = agent.species === "mitachurl" ? 0.42 : 0.35;
      if (agent.attackPending && agent.stateTime <= impactTime) {
        agent.attackPending = false;
        if (!playerKo && distance <= spec.attackRange + 0.8) {
          onPlayerDamage(spec.attackDamage);
        }
      }
      if (agent.species === "pyro-slime") this.animateAgent(agent, 0);
      if (agent.stateTime === 0) {
        agent.state = "chase";
        agent.attackCooldown = spec.attackCooldown;
      }
      return;
    }

    if (playerKo || homeDistance > 31 || distance > 30) {
      agent.state = "return";
    } else if (distance <= spec.attackRange && agent.attackCooldown === 0) {
      agent.state = "attack";
      agent.stateTime = agent.species === "mitachurl" ? 1.55 : 1.25;
      agent.attackPending = true;
      this.playAnimation(
        agent,
        "attack",
        false,
        agent.species === "mitachurl" ? 2.25 : 2.5
      );
      return;
    } else if (distance <= spec.detection) {
      agent.state = distance < spec.attackRange ? "alert" : "chase";
    } else if (agent.state === "idle" && agent.stateTime === 0) {
      agent.state = "patrol";
      agent.stateTime = 2.4 + (agent.phase % 1.4);
    } else if (agent.state === "patrol" && agent.stateTime === 0) {
      agent.state = "idle";
      agent.stateTime = 1.7 + (agent.phase % 1.8);
    }

    let direction = Vector3.Zero();
    let speed = 0;
    if (agent.state === "chase") {
      direction = toPlayer;
      speed = spec.speed;
    } else if (agent.state === "return") {
      direction = agent.spawn.subtract(agent.root.position);
      speed = spec.speed * 0.82;
      if (direction.lengthSquared() < 0.35) {
        agent.root.position.copyFrom(agent.spawn);
        agent.state = "idle";
        agent.stateTime = 1.5;
      }
    } else if (agent.state === "patrol") {
      direction = new Vector3(
        Math.sin(this.elapsed * 0.38 + agent.phase),
        0,
        Math.cos(this.elapsed * 0.31 + agent.phase)
      );
      speed = spec.speed * 0.28;
    }

    if (direction.lengthSquared() > 0.001 && speed > 0) {
      direction.y = 0;
      direction.normalize();
      const candidate = agent.root.position.add(direction.scale(speed * deltaSeconds));
      const candidateY = this.sampleHeight(candidate.x, candidate.z);
      if (Math.abs(candidateY - agent.root.position.y) < 1.15) {
        agent.root.position.set(candidate.x, candidateY, candidate.z);
      } else {
        agent.state = "return";
      }
      agent.root.rotationQuaternion = Quaternion.Slerp(
        agent.root.rotationQuaternion ?? Quaternion.Identity(),
        Quaternion.FromEulerAngles(0, Math.atan2(direction.x, direction.z), 0),
        1 - Math.exp(-9 * deltaSeconds)
      );
    }
    this.animateAgent(agent, speed);
  }

  private damageAgent(agent: EnemyAgent, hit: EnemyHit): number {
    const frozenShatter = agent.frozenTime > 0 && hit.heavy;
    const melt = agent.species === "pyro-slime";
    const multiplier = (melt ? 1.5 : 1) * (frozenShatter ? 1.35 : 1);
    const damage = Math.round(hit.damage * multiplier);
    agent.health = Math.max(0, agent.health - damage);
    agent.frost = Math.min(100, agent.frost + hit.frost);
    if (frozenShatter) {
      agent.frozenTime = 0;
      agent.frost = 30;
      this.audio.play("combat.shatter", {
        position: agent.root.position,
        entityId: agent.id
      });
    } else if (agent.frost >= 100) {
      agent.frozenTime = 1.4;
      agent.frost = 0;
      agent.state = "frozen";
      this.audio.play(this.enemyCue(agent.species, "frozen"), {
        position: agent.root.position,
        entityId: agent.id
      });
    } else {
      agent.state = "stagger";
      agent.stateTime = hit.heavy ? 0.65 : 0.45;
      this.playAnimation(agent, "hit", false, 3.6);
      this.audio.play(this.enemyCue(agent.species, "hit"), {
        position: agent.root.position,
        entityId: agent.id
      });
    }
    const knock = agent.root.position.subtract(hit.source);
    knock.y = 0;
    if (knock.lengthSquared() > 0.001) {
      knock.normalize().scaleInPlace(hit.heavy ? 0.55 : 0.18);
      const candidate = agent.root.position.add(knock);
      const height = this.sampleHeight(candidate.x, candidate.z);
      if (Math.abs(height - agent.root.position.y) < 0.8) {
        agent.root.position.set(candidate.x, height, candidate.z);
      }
    }
    if (agent.health === 0) {
      agent.state = "dead";
      agent.stateTime = agent.species === "mitachurl" ? 1.65 : 1.5;
      agent.respawnTime = 30;
      this.playAnimation(agent, "death", false, 2);
      this.audio.play(this.enemyCue(agent.species, "death"), {
        position: agent.root.position,
        entityId: agent.id
      });
      if (this.targeted === agent) this.targeted = undefined;
    }
    return damage;
  }

  private respawn(agent: EnemyAgent): void {
    agent.health = agent.maxHealth;
    agent.frost = 0;
    agent.frozenTime = 0;
    agent.root.position.copyFrom(agent.spawn);
    agent.root.setEnabled(true);
    agent.state = "idle";
    agent.stateTime = 1.5;
    agent.attackCooldown = 0.5;
    agent.root.scaling.setAll(agent.baseScale);
    agent.animations.forEach((animation) => animation.stop());
    agent.activeAnimation = undefined;
    agent.audioTravel = 0;
    this.audio.play(this.enemyCue(agent.species, "idle"), {
      position: agent.root.position,
      entityId: agent.id
    });
  }

  private enemyCue(
    species: EnemySpecies,
    action: "idle" | "alert" | "step" | "attack" | "hit" | "frozen" | "death"
  ): AudioCueId {
    if (species === "pyro-slime") {
      if (action === "alert") return "enemy.slime.idle";
      if (action === "step") return "enemy.slime.step";
      if (action === "attack") return "enemy.slime.attack";
      if (action === "hit") return "enemy.slime.hit";
      if (action === "frozen") return "enemy.slime.frozen";
      if (action === "death") return "enemy.slime.death";
      return "enemy.slime.idle";
    }
    if (species === "mitachurl") {
      return `enemy.mitachurl.${action}` as AudioCueId;
    }
    return `enemy.hilichurl.${action}` as AudioCueId;
  }

  private targetCandidates(origin: Vector3, direction: Vector3): Array<{
    agent: EnemyAgent;
    point: Vector3;
    score: number;
  }>;
  private targetCandidates(
    origin: Vector3,
    direction: Vector3,
    minimumAlignment: number
  ): Array<{
    agent: EnemyAgent;
    point: Vector3;
    score: number;
  }>;
  private targetCandidates(
    origin: Vector3,
    direction: Vector3,
    minimumAlignment = MANUAL_TARGET_ALIGNMENT
  ): Array<{
    agent: EnemyAgent;
    point: Vector3;
    score: number;
  }> {
    const forward = direction.normalizeToNew();
    return this.agents
      .filter((agent) => agent.state !== "dead")
      .map((agent) => {
        const point = this.agentAimPoint(agent);
        const offset = point.subtract(origin);
        const distance = offset.length();
        const alignment = Vector3.Dot(forward, offset.normalizeToNew());
        return {
          agent,
          point,
          alignment,
          distance,
          score: distance * 0.18 + (1 - alignment) * 52
        };
      })
      .filter(
        ({ alignment, distance }) =>
          distance <= AIM_ASSIST_RANGE && alignment >= minimumAlignment
      )
      .sort((first, second) => first.score - second.score);
  }

  private animateAgent(agent: EnemyAgent, speed: number): void {
    if (agent.animations.length > 0) {
      const desired = speed > 1.25 ? "run" : speed > 0.3 ? "walk" : "idle";
      if (this.playAnimation(agent, desired, true)) {
        return;
      }
      if (desired === "idle" && agent.activeAnimation) {
        agent.animations.forEach((animation) => animation.stop());
        agent.activeAnimation = undefined;
      }
    }
    if (agent.species === "pyro-slime") {
      this.animateSlime(agent, speed);
    } else {
      agent.root.position.y =
        this.sampleHeight(agent.root.position.x, agent.root.position.z) +
        (Math.sin(this.elapsed * 3.2 + agent.phase) + 1) * 0.009;
    }
  }

  private animateSlime(agent: EnemyAgent, speed: number): void {
    if (agent.state === "dead") {
      const progress = 1 - agent.stateTime / 1.5;
      agent.root.scaling.y = agent.baseScale * Math.max(0.06, 1 - progress * 0.94);
      agent.root.scaling.x = agent.baseScale * (1 + progress * 0.42);
      agent.root.scaling.z = agent.root.scaling.x;
      return;
    }
    if (agent.state === "attack") {
      const windup = Math.sin(Math.max(0, Math.min(1, 1 - agent.stateTime / 1.25)) * Math.PI);
      agent.root.scaling.y = agent.baseScale * (0.78 + windup * 0.52);
      agent.root.scaling.x = agent.baseScale * (1.18 - windup * 0.2);
      agent.root.scaling.z = agent.root.scaling.x;
      return;
    }
    if (agent.state === "stagger") {
      const wobble = Math.sin(agent.stateTime * 42) * 0.12;
      agent.root.scaling.y = agent.baseScale * (0.88 - wobble);
      agent.root.scaling.x = agent.baseScale * (1.1 + wobble * 0.5);
      agent.root.scaling.z = agent.root.scaling.x;
      return;
    }
    const moving = speed > 0.3;
    const bounce = Math.abs(
      Math.sin(this.elapsed * (moving ? 7 : 2.6) + agent.phase)
    );
    agent.root.scaling.y =
      agent.baseScale * (moving ? 0.88 + bounce * 0.22 : 0.94 + bounce * 0.08);
    agent.root.scaling.x =
      agent.baseScale * (moving ? 1.08 - bounce * 0.1 : 1.03 - bounce * 0.035);
    agent.root.scaling.z = agent.root.scaling.x;
  }

  private agentAimPoint(agent: EnemyAgent): Vector3 {
    return agent.root.position.add(
      new Vector3(0, agent.species === "mitachurl" ? 1.7 : 0.9, 0)
    );
  }

  private playAnimation(
    agent: EnemyAgent,
    pattern: string,
    loop: boolean,
    speedRatio = 1
  ): boolean {
    const expression = new RegExp(pattern, "i");
    const group = agent.animations.find((candidate) => expression.test(candidate.name));
    if (!group) return false;
    if (agent.activeAnimation === group.name && group.isPlaying) return true;
    agent.animations.forEach((animation) => animation.stop());
    group.start(loop, speedRatio);
    agent.activeAnimation = group.name;
    return true;
  }
}

export function isWithinAimAssistCone(
  forward: Vector3,
  offset: Vector3,
  minimumAlignment: number
): boolean {
  if (forward.lengthSquared() <= 0.0001 || offset.lengthSquared() <= 0.0001) {
    return false;
  }
  return (
    Vector3.Dot(forward.normalizeToNew(), offset.normalizeToNew()) >=
    minimumAlignment
  );
}

function createFallbackEnemy(
  scene: Scene,
  root: TransformNode,
  species: EnemySpecies
): AbstractMesh[] {
  const skin = fallbackMaterial(scene, "enemy-skin", new Color3(0.36, 0.3, 0.23));
  const cloth = fallbackMaterial(scene, "enemy-cloth", new Color3(0.18, 0.14, 0.12));
  const bone = fallbackMaterial(scene, "enemy-bone", new Color3(0.88, 0.82, 0.66));
  const pyro = fallbackMaterial(scene, "enemy-pyro", new Color3(0.95, 0.17, 0.055));
  pyro.emissiveColor = new Color3(0.52, 0.045, 0.008);
  const meshes: Mesh[] = [];

  if (species === "pyro-slime") {
    const body = MeshBuilder.CreateSphere(
      `${root.name}-body`,
      { diameter: 1.25, segments: 16 },
      scene
    );
    body.parent = root;
    body.position.y = 0.62;
    body.scaling.y = 0.84;
    body.material = pyro;
    meshes.push(body);
    [-1, 1].forEach((side) => {
      const eye = MeshBuilder.CreateSphere(
        `${root.name}-eye-${side}`,
        { diameter: 0.13, segments: 8 },
        scene
      );
      eye.parent = root;
      eye.position.set(side * 0.22, 0.75, 0.5);
      eye.material = bone;
      meshes.push(eye);
    });
    return meshes;
  }

  const large = species === "mitachurl";
  const body = MeshBuilder.CreateCapsule(
    `${root.name}-body`,
    { height: large ? 2.65 : 1.6, radius: large ? 0.62 : 0.36, tessellation: 12 },
    scene
  );
  body.parent = root;
  body.position.y = large ? 1.45 : 0.88;
  body.material = cloth;
  meshes.push(body);

  const head = MeshBuilder.CreateSphere(
    `${root.name}-head`,
    { diameter: large ? 1.12 : 0.68, segments: 12 },
    scene
  );
  head.parent = root;
  head.position.set(0, large ? 2.62 : 1.67, 0.05);
  head.material = skin;
  meshes.push(head);

  const mask = MeshBuilder.CreateCylinder(
    `${root.name}-mask`,
    {
      height: 0.16,
      diameterTop: large ? 1.02 : 0.61,
      diameterBottom: large ? 0.9 : 0.56,
      tessellation: 6
    },
    scene
  );
  mask.parent = root;
  mask.position.set(0, large ? 2.64 : 1.69, 0.48);
  mask.rotation.x = Math.PI / 2;
  mask.material = bone;
  meshes.push(mask);

  [-1, 1].forEach((side) => {
    const arm = MeshBuilder.CreateCapsule(
      `${root.name}-arm-${side}`,
      { height: large ? 1.65 : 1.02, radius: large ? 0.22 : 0.12, tessellation: 8 },
      scene
    );
    arm.parent = root;
    arm.position.set(side * (large ? 0.76 : 0.44), large ? 1.48 : 0.9, 0);
    arm.rotation.z = side * 0.18;
    arm.material = skin;
    meshes.push(arm);
  });
  return meshes;
}

function fallbackMaterial(
  scene: Scene,
  name: string,
  color: Color3
): StandardMaterial {
  const material = new StandardMaterial(`${name}-${scene.materials.length}`, scene);
  material.diffuseColor = color;
  material.specularColor = new Color3(0.06, 0.06, 0.06);
  material.roughness = 0.78;
  return material;
}

function pointSegmentDistance(point: Vector3, start: Vector3, end: Vector3): number {
  const segment = end.subtract(start);
  const lengthSquared = segment.lengthSquared();
  if (lengthSquared <= 0.0001) return Vector3.Distance(point, start);
  const t = Math.min(
    1,
    Math.max(0, Vector3.Dot(point.subtract(start), segment) / lengthSquared)
  );
  return Vector3.Distance(point, start.add(segment.scale(t)));
}
