import {
  Color3,
  Color4,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  Quaternion,
  StandardMaterial,
  Vector3
} from "@babylonjs/core";
import type { ArcRotateCamera, Scene } from "@babylonjs/core";
import type { AudioSystem } from "../core/audio";
import type { AbilitySnapshot, RuntimeAssets } from "../core/contracts";
import type { MovementIntent } from "./input";
import type { EnemyHitResult, EnemySnapshot, EnemySystem } from "./enemies";
import type { PlayerController } from "./player";

interface Projectile {
  mesh: Mesh;
  aura?: Mesh;
  velocity: Vector3;
  previous: Vector3;
  remaining: number;
  damage: number;
  frost: number;
  heavy: boolean;
}

interface CombatEffect {
  mesh: Mesh;
  remaining: number;
  duration: number;
  startScale: number;
  endScale: number;
  velocity?: Vector3;
  spin?: number;
}

interface BurstState {
  center: Vector3;
  remaining: number;
  tick: number;
  meteorIndex: number;
  domain: Mesh;
}

export interface CombatDiagnostics {
  projectiles: number;
  effects: number;
  burstActive: boolean;
}

const SKILL_COOLDOWN = 8;
const BURST_COOLDOWN = 18;
const MAX_ENERGY = 60;
const CHARGE_TIME = 0.55;
const CRYO = new Color3(0.22, 0.76, 1);
const CRYO_WHITE = new Color3(0.74, 0.94, 1);

export class CryoCombatSystem {
  private readonly projectiles: Projectile[] = [];
  private readonly effects: CombatEffect[] = [];
  private readonly projectileMaterial: StandardMaterial;
  private readonly iceMaterial: StandardMaterial;
  private readonly runeMaterial: StandardMaterial;
  private readonly spriteMaterial?: StandardMaterial;
  private readonly projectileSpriteMaterial?: StandardMaterial;
  private readonly particleBursts: ParticleSystem[] = [];
  private particleBurstCursor = 0;
  private skillCooldown = 0;
  private burstCooldown = 0;
  private energy = 0;
  private combo = 0;
  private comboWindow = 0;
  private charging = false;
  private chargeTime = 0;
  private burst?: BurstState;
  private totalCasts = 0;
  private totalDamage = 0;

  public constructor(
    private readonly scene: Scene,
    private readonly camera: ArcRotateCamera,
    private readonly player: PlayerController,
    private readonly enemies: EnemySystem,
    assets: RuntimeAssets,
    private readonly audio: AudioSystem,
    private readonly flash: (
      position: Vector3,
      color: Color3,
      intensity: number,
      duration: number,
      range: number
    ) => void
  ) {
    this.projectileMaterial = glowMaterial(
      scene,
      "cryo-projectile",
      new Color3(0.18, 0.72, 1),
      new Color3(0.16, 0.62, 1)
    );
    this.iceMaterial = glowMaterial(
      scene,
      "cryo-ice",
      new Color3(0.34, 0.75, 0.94),
      new Color3(0.06, 0.35, 0.76)
    );
    this.iceMaterial.alpha = 0.88;
    this.runeMaterial = glowMaterial(
      scene,
      "cryo-rune",
      new Color3(0.27, 0.82, 1),
      new Color3(0.1, 0.65, 1)
    );
    this.runeMaterial.alpha = 0.52;
    this.runeMaterial.backFaceCulling = false;
    const atlas = assets.textures.get("cryo-vfx-atlas");
    if (atlas) {
      atlas.hasAlpha = true;
      atlas.uScale = 0.25;
      atlas.vScale = 0.25;
      atlas.uOffset = 0.5;
      atlas.vOffset = 0.75;
      const sprite = new StandardMaterial("cryo-vfx-sprite", scene);
      sprite.diffuseTexture = atlas;
      sprite.emissiveTexture = atlas;
      sprite.emissiveColor = Color3.White();
      sprite.useAlphaFromDiffuseTexture = true;
      sprite.disableLighting = true;
      sprite.backFaceCulling = false;
      this.spriteMaterial = sprite;
    }
    const particleAtlas = assets.textures.get("cryo-particles-atlas");
    if (particleAtlas) {
      particleAtlas.hasAlpha = true;
      const projectileTexture = particleAtlas.clone();
      projectileTexture.name = "cryo-projectile-texture";
      projectileTexture.hasAlpha = true;
      projectileTexture.uScale = 0.25;
      projectileTexture.vScale = 0.25;
      projectileTexture.uOffset = 0.75;
      projectileTexture.vOffset = 0.75;
      const projectileSprite = new StandardMaterial(
        "cryo-projectile-textured-aura",
        scene
      );
      projectileSprite.diffuseTexture = projectileTexture;
      projectileSprite.emissiveTexture = projectileTexture;
      projectileSprite.emissiveColor = CRYO_WHITE;
      projectileSprite.useAlphaFromDiffuseTexture = true;
      projectileSprite.disableLighting = true;
      projectileSprite.backFaceCulling = false;
      this.projectileSpriteMaterial = projectileSprite;
      const atlasSize = particleAtlas.getSize();
      for (let index = 0; index < 8; index += 1) {
        const particles = new ParticleSystem(
          `cryo-particle-burst-${index}`,
          96,
          scene,
          undefined,
          true
        );
        particles.particleTexture = particleAtlas;
        particles.spriteCellWidth = Math.max(1, Math.floor(atlasSize.width / 4));
        particles.spriteCellHeight = Math.max(1, Math.floor(atlasSize.height / 4));
        particles.startSpriteCellID = 0;
        particles.endSpriteCellID = 15;
        particles.spriteRandomStartCell = true;
        particles.spriteCellLoop = false;
        particles.emitRate = 0;
        particles.minLifeTime = 0.22;
        particles.maxLifeTime = 0.58;
        particles.minAngularSpeed = -4;
        particles.maxAngularSpeed = 4;
        particles.color1 = new Color4(0.55, 0.9, 1, 0.95);
        particles.color2 = new Color4(0.85, 0.98, 1, 0.82);
        particles.colorDead = new Color4(0.2, 0.58, 1, 0);
        particles.blendMode = ParticleSystem.BLENDMODE_ONEONE;
        particles.gravity = new Vector3(0, -0.8, 0);
        particles.updateSpeed = 0.012;
        particles.disposeOnStop = false;
        this.particleBursts.push(particles);
      }
    }
  }

  public get snapshot(): AbilitySnapshot {
    return {
      skillCooldown: this.skillCooldown,
      skillCooldownMax: SKILL_COOLDOWN,
      burstCooldown: this.burstCooldown,
      burstCooldownMax: BURST_COOLDOWN,
      energy: this.energy,
      maxEnergy: MAX_ENERGY,
      combo: this.combo,
      targeting: Boolean(this.enemies.snapshot.targetedId)
    };
  }

  public get enemySnapshot(): EnemySnapshot {
    return this.enemies.snapshot;
  }

  public get diagnostics(): CombatDiagnostics {
    return {
      projectiles: this.projectiles.length,
      effects: this.effects.length,
      burstActive: Boolean(this.burst)
    };
  }

  public update(deltaSeconds: number, intent: MovementIntent): void {
    this.skillCooldown = Math.max(0, this.skillCooldown - deltaSeconds);
    this.burstCooldown = Math.max(0, this.burstCooldown - deltaSeconds);
    this.comboWindow = Math.max(0, this.comboWindow - deltaSeconds);
    if (this.comboWindow === 0) this.combo = 0;

    const ray = this.camera.getForwardRay(32);
    if (intent.targetPressed) {
      const target = this.enemies.selectTarget(ray.origin, ray.direction, true);
      this.audio.play(target ? "ui.target" : "ui.targetLost");
    }

    if (!this.player.canCombat) {
      this.charging = false;
      this.chargeTime = 0;
    } else {
      this.handleAttacks(deltaSeconds, intent, ray.direction);
      if (intent.skillPressed && this.skillCooldown === 0) {
        this.castSkill(ray.direction);
      } else if (intent.skillPressed) {
        this.audio.play("ui.cooldown");
      }
      if (
        intent.burstPressed &&
        this.burstCooldown === 0 &&
        this.energy >= MAX_ENERGY &&
        !this.burst
      ) {
        this.castBurst();
      } else if (intent.burstPressed) {
        this.audio.play("ui.cooldown");
      }
    }

    this.updateProjectiles(deltaSeconds);
    this.updateEffects(deltaSeconds);
    this.updateBurst(deltaSeconds);
    this.publishDiagnostics();
  }

  public dispose(): void {
    this.projectiles.forEach((projectile) => projectile.mesh.dispose());
    this.effects.forEach((effect) => effect.mesh.dispose());
    this.burst?.domain.dispose();
    this.projectileMaterial.dispose();
    this.iceMaterial.dispose();
    this.runeMaterial.dispose();
    this.spriteMaterial?.dispose(false, false);
    this.projectileSpriteMaterial?.dispose(false, true);
    this.particleBursts.forEach((particles) => particles.dispose());
  }

  private handleAttacks(
    deltaSeconds: number,
    intent: MovementIntent,
    direction: Vector3
  ): void {
    if (intent.attackPressed) {
      this.charging = true;
      this.chargeTime = 0;
      this.audio.play("combat.charge.start");
    }
    if (this.charging && intent.attackHeld) {
      this.chargeTime += deltaSeconds;
      if (this.chargeTime >= CHARGE_TIME) {
        this.charging = false;
        this.chargeTime = 0;
        this.castCharged(direction);
      }
    }
    if (this.charging && intent.attackReleased) {
      this.charging = false;
      this.chargeTime = 0;
      this.castBasic(direction);
    }
  }

  private castBasic(cameraDirection: Vector3): void {
    this.totalCasts += 1;
    this.combo = this.comboWindow > 0 ? (this.combo % 4) + 1 : 1;
    this.comboWindow = 0.92;
    const damage = [160, 180, 220, 320][this.combo - 1] ?? 160;
    const frost = [24, 26, 30, 42][this.combo - 1] ?? 24;
    const count = this.combo === 4 ? 3 : 1;
    const castOrigin = this.player.root.position.add(new Vector3(0, 1.15, 0));
    const aim = this.resolveAim(castOrigin, cameraDirection);
    for (let index = 0; index < count; index += 1) {
      const spread = count === 1 ? 0 : (index - 1) * 0.055;
      const direction = rotateDirectionY(aim, spread);
      this.spawnProjectile(
        castOrigin,
        direction,
        18.5,
        damage / count,
        frost / count,
        this.combo === 4
      );
    }
    this.player.setActionAnimation("cast", 0.28);
    this.audio.play(
      `combat.basic.${this.combo}` as
        | "combat.basic.1"
        | "combat.basic.2"
        | "combat.basic.3"
        | "combat.basic.4"
    );
    this.flash(this.player.root.position.add(new Vector3(0, 1.25, 0)), CRYO, 1.6, 0.14, 5);
    this.emitParticles(castOrigin, this.combo === 4 ? 34 : 14, this.combo === 4 ? 0.34 : 0.2);
  }

  private castCharged(cameraDirection: Vector3): void {
    if (!this.player.spendStamina(25)) return;
    this.totalCasts += 1;
    const castOrigin = this.player.root.position.add(new Vector3(0, 1.2, 0));
    const aim = this.resolveAim(castOrigin, cameraDirection);
    for (let index = -1; index <= 1; index += 1) {
      this.spawnProjectile(
        castOrigin.add(new Vector3(index * 0.16, 0, 0)),
        rotateDirectionY(aim, index * 0.085),
        21,
        160,
        20,
        true
      );
    }
    this.player.setActionAnimation("cast-charge", 0.58);
    this.audio.play("combat.charge.release");
    this.createRune(this.player.root.position, 1.9, 0.62);
    this.flash(this.player.root.position.add(new Vector3(0, 1, 0)), CRYO_WHITE, 2.8, 0.24, 7);
    this.emitParticles(castOrigin, 42, 0.38);
  }

  private castSkill(cameraDirection: Vector3): void {
    this.totalCasts += 1;
    const movement = this.player.tryFrostStep(cameraDirection, 7);
    this.audio.play("combat.skill.vanish");
    this.audio.play("combat.skill.dash");
    this.player.grantInvulnerability(0.24);
    this.player.setActionAnimation("cast-skill", 0.52);
    this.skillCooldown = SKILL_COOLDOWN;
    const result = this.enemies.hitSegment(movement.start, movement.end, 1.45, {
      damage: 700,
      frost: 55,
      heavy: true,
      source: movement.start
    });
    this.consumeHitResult(result);
    const path = movement.end.subtract(movement.start);
    for (let index = 0; index < 5; index += 1) {
      const position = movement.start.add(path.scale((index + 1) / 5));
      position.y = this.player.root.position.y;
      this.createIceSpike(position, 0.14 + index * 0.035);
    }
    this.createRune(movement.start, 1.4, 0.48);
    this.createRune(movement.end, 2.2, 0.75);
    this.flash(movement.end.add(new Vector3(0, 1, 0)), CRYO_WHITE, 4.1, 0.34, 11);
    this.emitParticles(movement.end.add(new Vector3(0, 0.8, 0)), 72, 0.48);
    this.audio.play("combat.skill.arrive");
  }

  private castBurst(): void {
    this.totalCasts += 1;
    const center = this.player.root.position.clone();
    const domain = MeshBuilder.CreateCylinder(
      "absolute-zero-domain",
      { height: 0.035, diameter: 18, tessellation: 64 },
      this.scene
    );
    domain.position.copyFrom(center);
    domain.position.y += 0.06;
    domain.material = this.runeMaterial;
    domain.isPickable = false;
    this.burst = {
      center,
      remaining: 6,
      tick: 0.12,
      meteorIndex: 0,
      domain
    };
    this.energy = 0;
    this.burstCooldown = BURST_COOLDOWN;
    this.player.setActionAnimation("cast-burst", 1.15);
    this.audio.play("combat.burst.cast");
    this.audio.play("combat.burst.open");
    this.player.grantInvulnerability(0.9);
    this.createRune(center, 4.2, 1.3);
    this.flash(center.add(new Vector3(0, 3, 0)), CRYO_WHITE, 6.2, 0.55, 18);
    this.emitParticles(center.add(new Vector3(0, 1.2, 0)), 88, 0.65);
  }

  private updateBurst(deltaSeconds: number): void {
    const burst = this.burst;
    if (!burst) return;
    burst.remaining = Math.max(0, burst.remaining - deltaSeconds);
    burst.tick -= deltaSeconds;
    burst.domain.rotation.y += deltaSeconds * 0.75;
    const pulse = 1 + Math.sin((6 - burst.remaining) * 3.8) * 0.025;
    burst.domain.scaling.set(pulse, 1, pulse);

    if (burst.tick <= 0 && burst.remaining > 0) {
      burst.tick += 0.6;
      const angle = burst.meteorIndex * 2.399;
      const radius = 2.4 + (burst.meteorIndex % 4) * 1.25;
      const impact = burst.center.add(
        new Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius)
      );
      const result = this.enemies.hitSphere(impact, 2.25, {
        damage: 120,
        frost: 24,
        heavy: false,
        source: burst.center
      });
      this.consumeHitResult(result);
      this.createMeteor(impact, burst.meteorIndex);
      this.audio.play("combat.burst.meteor", { position: impact });
      burst.meteorIndex += 1;
    }

    if (burst.remaining === 0) {
      const result = this.enemies.hitSphere(burst.center, 9.2, {
        damage: 900,
        frost: 100,
        heavy: true,
        source: burst.center
      });
      this.consumeHitResult(result);
      this.createFinalSpear(burst.center);
      this.audio.play("combat.burst.final", { position: burst.center });
      this.flash(burst.center.add(new Vector3(0, 2, 0)), CRYO_WHITE, 8, 0.62, 22);
      burst.domain.dispose();
      this.burst = undefined;
    }
  }

  private spawnProjectile(
    position: Vector3,
    direction: Vector3,
    speed: number,
    damage: number,
    frost: number,
    heavy: boolean
  ): void {
    const mesh = MeshBuilder.CreateIcoSphere(
      `cryo-bolt-${this.projectiles.length}`,
      {
        radius: heavy ? 0.24 : 0.16,
        subdivisions: heavy ? 2 : 1,
        flat: true
      },
      this.scene
    );
    mesh.position.copyFrom(position);
    mesh.scaling.z = heavy ? 2.35 : 1.75;
    mesh.material = this.projectileMaterial;
    mesh.isPickable = false;
    let aura: Mesh | undefined;
    if (this.projectileSpriteMaterial) {
      aura = MeshBuilder.CreatePlane(
        `cryo-bolt-aura-${this.projectiles.length}`,
        {
          size: heavy ? 0.92 : 0.62,
          sideOrientation: Mesh.DOUBLESIDE
        },
        this.scene
      );
      aura.parent = mesh;
      aura.billboardMode = Mesh.BILLBOARDMODE_ALL;
      aura.material = this.projectileSpriteMaterial;
      aura.isPickable = false;
    }
    const velocity = direction.normalizeToNew().scale(speed);
    mesh.rotationQuaternion = Quaternion.FromLookDirectionLH(
      velocity.normalizeToNew(),
      Vector3.Up()
    );
    this.projectiles.push({
      mesh,
      aura,
      velocity,
      previous: position.clone(),
      remaining: 1.45,
      damage,
      frost,
      heavy
    });
    this.audio.play("combat.projectile.fly", {
      position,
      gain: heavy ? 1 : 0.72,
      entityId: "cryo-projectile"
    });
  }

  private updateProjectiles(deltaSeconds: number): void {
    for (let index = this.projectiles.length - 1; index >= 0; index -= 1) {
      const projectile = this.projectiles[index]!;
      projectile.remaining -= deltaSeconds;
      const next = projectile.mesh.position.add(projectile.velocity.scale(deltaSeconds));
      const result = this.enemies.hitSegment(
        projectile.previous,
        next,
        projectile.heavy ? 0.34 : 0.22,
        {
          damage: projectile.damage,
          frost: projectile.frost,
          heavy: projectile.heavy,
          source: this.player.root.position
        }
      );
      projectile.mesh.position.copyFrom(next);
      projectile.previous.copyFrom(next);
      projectile.mesh.rotation.z += deltaSeconds * 8;
      if (projectile.aura) {
        projectile.aura.rotation.z -= deltaSeconds * 5.5;
        const pulse = 1 + Math.sin(projectile.remaining * 23) * 0.08;
        projectile.aura.scaling.setAll(pulse);
      }
      if (result.hits > 0 || projectile.remaining <= 0) {
        if (result.hits > 0) {
          this.consumeHitResult(result);
          this.createImpact(next, projectile.heavy ? 1.1 : 0.65);
          this.audio.play("combat.projectile.hit", {
            position: next,
            gain: projectile.heavy ? 1.15 : 1
          });
        }
        projectile.mesh.dispose();
        this.projectiles.splice(index, 1);
      }
    }
  }

  private updateEffects(deltaSeconds: number): void {
    for (let index = this.effects.length - 1; index >= 0; index -= 1) {
      const effect = this.effects[index]!;
      effect.remaining = Math.max(0, effect.remaining - deltaSeconds);
      if (effect.velocity) {
        effect.mesh.position.addInPlace(effect.velocity.scale(deltaSeconds));
      }
      if (effect.spin) effect.mesh.rotation.y += effect.spin * deltaSeconds;
      const progress = 1 - effect.remaining / effect.duration;
      const scale = effect.startScale + (effect.endScale - effect.startScale) * progress;
      effect.mesh.scaling.setAll(Math.max(0.001, scale));
      effect.mesh.visibility = Math.min(1, effect.remaining / Math.min(0.25, effect.duration));
      if (effect.remaining === 0) {
        effect.mesh.dispose();
        this.effects.splice(index, 1);
      }
    }
  }

  private createIceSpike(position: Vector3, delay: number): void {
    const spike = MeshBuilder.CreateCylinder(
      `frost-step-spike-${this.effects.length}`,
      { height: 2.7, diameterTop: 0, diameterBottom: 0.88, tessellation: 6 },
      this.scene
    );
    spike.position.copyFrom(position);
    spike.position.y += 1.1;
    spike.rotation.z = (this.effects.length % 2 === 0 ? 1 : -1) * 0.14;
    spike.material = this.iceMaterial;
    spike.scaling.setAll(0.02);
    this.effects.push({
      mesh: spike,
      remaining: 0.7 + delay,
      duration: 0.7 + delay,
      startScale: 0.02,
      endScale: 1
    });
    this.emitParticles(position.add(new Vector3(0, 0.75, 0)), 14, 0.22);
  }

  private createRune(position: Vector3, diameter: number, duration: number): void {
    const rune = MeshBuilder.CreateTorus(
      `cryo-rune-${this.effects.length}`,
      { diameter, thickness: 0.055, tessellation: 48 },
      this.scene
    );
    rune.position.copyFrom(position);
    rune.position.y += 0.08;
    rune.rotation.x = Math.PI / 2;
    rune.material = this.runeMaterial;
    rune.scaling.setAll(0.15);
    this.effects.push({
      mesh: rune,
      remaining: duration,
      duration,
      startScale: 0.15,
      endScale: 1.35,
      spin: 2.4
    });
  }

  private createImpact(position: Vector3, size: number): void {
    const impact = this.spriteMaterial
      ? MeshBuilder.CreatePlane(
          `cryo-impact-${this.effects.length}`,
          { size: size * 2.2, sideOrientation: Mesh.DOUBLESIDE },
          this.scene
        )
      : MeshBuilder.CreateIcoSphere(
          `cryo-impact-${this.effects.length}`,
          { radius: size, subdivisions: 2 },
          this.scene
        );
    impact.position.copyFrom(position);
    impact.material = this.spriteMaterial ?? this.runeMaterial;
    if (this.spriteMaterial) impact.billboardMode = Mesh.BILLBOARDMODE_ALL;
    impact.scaling.setAll(0.12);
    this.effects.push({
      mesh: impact,
      remaining: 0.28,
      duration: 0.28,
      startScale: 0.12,
      endScale: 1.25
    });
    this.flash(position, CRYO, 2.4, 0.16, 5);
    this.emitParticles(position, size > 0.8 ? 64 : 34, size > 0.8 ? 0.46 : 0.3);
  }

  private createMeteor(position: Vector3, index: number): void {
    const meteor = MeshBuilder.CreateCylinder(
      `blizzard-meteor-${index}`,
      { height: 3.8, diameterTop: 0.1, diameterBottom: 0.7, tessellation: 7 },
      this.scene
    );
    meteor.position.copyFrom(position);
    meteor.position.y += 7;
    meteor.rotation.z = 0.3;
    meteor.material = this.iceMaterial;
    this.effects.push({
      mesh: meteor,
      remaining: 0.42,
      duration: 0.42,
      startScale: 0.35,
      endScale: 1.15,
      velocity: new Vector3(0, -16, 0),
      spin: 5
    });
    this.createRune(position, 1.4, 0.48);
    this.flash(position.add(new Vector3(0, 1, 0)), CRYO, 2.6, 0.2, 7);
    this.emitParticles(position.add(new Vector3(0, 0.7, 0)), 48, 0.42);
  }

  private createFinalSpear(position: Vector3): void {
    const spear = MeshBuilder.CreateCylinder(
      "absolute-zero-spear",
      { height: 9, diameterTop: 0, diameterBottom: 1.8, tessellation: 8 },
      this.scene
    );
    spear.position.copyFrom(position);
    spear.position.y += 3.4;
    spear.rotation.z = 0.12;
    spear.material = this.iceMaterial;
    spear.scaling.setAll(0.08);
    this.effects.push({
      mesh: spear,
      remaining: 1.15,
      duration: 1.15,
      startScale: 0.08,
      endScale: 1.35
    });
    for (let index = 0; index < 12; index += 1) {
      const angle = (index / 12) * Math.PI * 2;
      const shardPosition = position.add(
        new Vector3(Math.cos(angle) * 2.2, 0, Math.sin(angle) * 2.2)
      );
      this.createIceSpike(shardPosition, index * 0.01);
    }
    this.emitParticles(position.add(new Vector3(0, 2, 0)), 96, 0.78);
  }

  private emitParticles(position: Vector3, count: number, size: number): void {
    if (this.particleBursts.length === 0) return;
    const particles =
      this.particleBursts[this.particleBurstCursor % this.particleBursts.length]!;
    this.particleBurstCursor += 1;
    particles.stop();
    particles.reset();
    particles.emitter = position.clone();
    particles.createSphereEmitter(Math.max(0.08, size * 0.35), 1);
    particles.minEmitPower = 0.8 + size;
    particles.maxEmitPower = 2.4 + size * 2.5;
    particles.minSize = size * 0.32;
    particles.maxSize = size;
    particles.manualEmitCount = Math.min(96, count);
    particles.targetStopDuration = 0.08;
    particles.start();
  }

  private resolveAim(origin: Vector3, cameraDirection: Vector3): Vector3 {
    const lookDirection = resolveProjectileDirection(cameraDirection, origin);
    const point = this.enemies.aimPoint(origin, lookDirection);
    return resolveProjectileDirection(cameraDirection, origin, point);
  }

  private consumeHitResult(result: EnemyHitResult): void {
    if (result.hits === 0) return;
    const wasReady = this.energy >= MAX_ENERGY;
    this.energy = Math.min(MAX_ENERGY, this.energy + result.energy);
    if (!wasReady && this.energy >= MAX_ENERGY) this.audio.play("ui.energyReady");
    this.totalDamage += result.damage;
  }

  private publishDiagnostics(): void {
    const canvas = this.scene.getEngine().getRenderingCanvas();
    if (!canvas) return;
    const enemy = this.enemies.snapshot;
    canvas.dataset.combatProjectiles = String(this.projectiles.length);
    canvas.dataset.combatEffects = String(this.effects.length);
    canvas.dataset.combatBurst = String(Boolean(this.burst));
    canvas.dataset.combatEnergy = this.energy.toFixed(1);
    canvas.dataset.combatSkillCooldown = this.skillCooldown.toFixed(2);
    canvas.dataset.combatBurstCooldown = this.burstCooldown.toFixed(2);
    canvas.dataset.combatCombo = String(this.combo);
    canvas.dataset.combatCasts = String(this.totalCasts);
    canvas.dataset.combatTotalDamage = String(this.totalDamage);
    canvas.dataset.combatAimAssist = "auto-30-sticky-55";
    canvas.dataset.combatProjectileTexture = String(
      Boolean(this.projectileSpriteMaterial)
    );
    canvas.dataset.enemyAlive = String(enemy.alive);
    canvas.dataset.enemyTotal = String(enemy.total);
    canvas.dataset.enemyAnimationSets = String(enemy.completeAnimationSets);
    canvas.dataset.enemyAnimationsPlaying = String(
      enemy.playingSkeletalAnimations
    );
    canvas.dataset.enemyProceduralAnimations = String(
      enemy.proceduralAnimationAgents
    );
    canvas.dataset.enemyTargeted = enemy.targetedId ?? "";
    canvas.dataset.enemyTargetHealth = String(enemy.targetedHealth ?? 0);
  }
}

function glowMaterial(
  scene: Scene,
  name: string,
  diffuse: Color3,
  emissive: Color3
): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = diffuse;
  material.emissiveColor = emissive;
  material.specularColor = CRYO_WHITE;
  material.roughness = 0.28;
  return material;
}

function rotateDirectionY(direction: Vector3, angle: number): Vector3 {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return new Vector3(
    direction.x * cosine + direction.z * sine,
    direction.y,
    -direction.x * sine + direction.z * cosine
  ).normalize();
}

export function resolveProjectileDirection(
  cameraDirection: Vector3,
  projectileOrigin: Vector3,
  target?: Vector3
): Vector3 {
  if (target) {
    const aimed = target.subtract(projectileOrigin);
    if (aimed.lengthSquared() > 0.0001) return aimed.normalize();
  }
  const horizontal = new Vector3(cameraDirection.x, 0, cameraDirection.z);
  if (horizontal.lengthSquared() <= 0.0001) return Vector3.Forward();
  return horizontal.normalize();
}
