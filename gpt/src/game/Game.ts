import HavokPhysics from "@babylonjs/havok";
import {
  ArcRotateCamera,
  HavokPlugin,
  Matrix,
  Scene,
  SceneInstrumentation,
  Vector3
} from "@babylonjs/core";
import type { AbstractEngine } from "@babylonjs/core";
import type { AudioSystem } from "../core/audio";
import type {
  DiagnosticsSnapshot,
  PlayerSnapshot,
  QuestCheckpoint,
  QuestGuidanceScreen,
  QuestSnapshot,
  RuntimeAssets,
  WorldRegion
} from "../core/contracts";
import { AdaptiveQuality } from "../core/quality";
import { InputController } from "./input";
import { CryoCombatSystem } from "./combat";
import { EnemySystem } from "./enemies";
import { PlayerController } from "./player";
import { QuestCompletionGate } from "./quest";
import { RenderingSystem } from "./rendering";
import { buildWorld } from "./world";
import type { WorldBuild } from "./world";
import {
  SNEZHNAYA_LAKE_CENTER,
  SNEZHNAYA_LANDING,
  SNEZHNAYA_OBSERVATORY,
  SNEZHNAYA_QUEST_GIVER
} from "./snezhnayaLayout";

interface GameOptions {
  engine: AbstractEngine;
  scene: Scene;
  canvas: HTMLCanvasElement;
  assets: RuntimeAssets;
  audio: AudioSystem;
  backend: "WebGPU" | "WebGL 2";
  onPlayer: (snapshot: PlayerSnapshot) => void;
  onDiagnostics: (snapshot: DiagnosticsSnapshot) => void;
  onRegionChange: (region: WorldRegion) => void;
  onInteraction: (label?: string) => void;
  onQuest: (
    snapshot?: QuestSnapshot,
    guidance?: QuestGuidanceScreen
  ) => void;
  onQuestComplete: () => void;
  prepareSnezhnayaAssets: () => Promise<void>;
  playTransition: () => Promise<void>;
  finishTransition: () => Promise<void>;
  showWhiteout: (opacity: number) => void;
}

type LaunchState =
  | "idle"
  | "compressing"
  | "launching"
  | "whiteout"
  | "cinematic"
  | "snezhnaya";

export class Game {
  public readonly scene: Scene;

  private readonly input: InputController;
  private readonly quality: AdaptiveQuality;
  private readonly instrumentation: SceneInstrumentation;
  private player?: PlayerController;
  private enemies?: EnemySystem;
  private combat?: CryoCombatSystem;
  private rendering?: RenderingSystem;
  private world?: WorldBuild;
  private elapsedUi = 0;
  private launchState: LaunchState = "idle";
  private transitionRunning = false;
  private readonly questCompletion = new QuestCompletionGate();
  private whiteoutSoundPlayed = false;

  private constructor(private readonly options: GameOptions) {
    this.scene = options.scene;
    this.input = new InputController();
    this.quality = new AdaptiveQuality(
      options.engine,
      this.scene,
      options.backend === "WebGL 2"
    );
    this.instrumentation = new SceneInstrumentation(this.scene);
    this.instrumentation.captureFrameTime = true;
    this.instrumentation.captureRenderTime = true;
  }

  public static async create(options: GameOptions): Promise<Game> {
    const game = new Game(options);
    await game.initialize();
    return game;
  }

  public start(): void {
    this.options.engine.runRenderLoop(() => {
      const frameSeconds = this.options.engine.getDeltaTime() / 1000;
      const deltaSeconds = Math.min(0.05, frameSeconds);
      // Gameplay remains deterministic under a stalled frame, while adaptive
      // quality reacts to real wall time instead of requiring dozens of slow
      // frames before protecting the renderer.
      this.quality.update(Math.min(1, frameSeconds));
      const intent = this.input.sample();
      this.player?.update(deltaSeconds, intent);
      const activeCamera = this.scene.activeCamera;
      if (activeCamera) {
        const forward = activeCamera.getForwardRay().direction;
        this.options.audio.updateListener(activeCamera.globalPosition, forward);
      }
      if (this.player && this.rendering) {
        const whiteout = this.player.whiteoutOpacity;
        this.rendering.updateLaunchClouds(whiteout, this.player.root.position);
        if (this.player.launchPhase !== "idle" && !this.transitionRunning) {
          this.launchState = this.player.launchPhase;
        }
        if (whiteout > 0) {
          this.options.showWhiteout(whiteout);
          if (!this.whiteoutSoundPlayed) {
            this.whiteoutSoundPlayed = true;
            this.options.audio.play("spring.whiteout");
          }
        }
        if (whiteout >= 1 && !this.transitionRunning) {
          void this.beginSnezhnayaTransition();
        }
      }
      if (this.player) {
        this.enemies?.update(
          deltaSeconds,
          this.player.root.position,
          this.player.isKo,
          (damage) => this.player?.applyDamage(damage)
        );
      }
      this.combat?.update(deltaSeconds, intent);
      this.rendering?.update(deltaSeconds);
      if (this.player) this.world?.update(deltaSeconds, this.player.root.position);
      if (this.player && this.world) {
        this.world.updateQuest(
          deltaSeconds,
          this.player.root.position,
          intent,
          this.player.isKo,
          (damage) => this.player?.applyDamage(damage)
        );
      }
      if (this.world?.region === "snezhnaya") {
        this.rendering?.setSnezhnayaWeather(
          this.world.quest?.active
            ? this.world.questWeather ?? this.world.diagnostics.weather
            : this.world.diagnostics.weather
        );
      }
      if (this.player && this.world && intent.interactPressed) {
        const questHandled = this.world.interactQuest(this.player.root.position);
        if (questHandled) {
          this.options.onInteraction(undefined);
        } else {
        const interaction = this.world.interactTrain(
          this.player.root.position,
          this.player.isTransporting
        );
        if (interaction?.action === "board" && interaction.anchor) {
          this.player.beginTransport(interaction.anchor);
          this.world.setTrainPassenger(true);
          this.options.audio.play("train.board");
          this.options.audio.setTrainPassenger(true);
        } else if (interaction?.action === "exit" && interaction.position) {
          this.player.endTransport(interaction.position);
          this.world.setTrainPassenger(false);
          this.options.audio.play("train.exit");
          this.options.audio.setTrainPassenger(false);
        }
        }
      }
      if (this.player && this.world) {
        this.options.onInteraction(
          this.world.interactionLabel(
            this.player.root.position,
            this.player.isTransporting
          )
        );
      }
      const playerSnapshot = this.player?.snapshot(this.combat?.snapshot);
      this.scene.render();

      this.elapsedUi += deltaSeconds;
      if (this.elapsedUi >= 0.1 && playerSnapshot) {
        this.elapsedUi = 0;
        this.options.onPlayer(playerSnapshot);
        const quest = this.world?.quest;
        this.options.onQuest(quest, this.projectQuestGuidance(quest));
        this.options.audio.updateQuest(quest);
        this.options.audio.updateTrainState(this.world?.diagnostics.trainState ?? "inactive");
        this.options.onDiagnostics(this.diagnostics());
      }
      if (this.questCompletion.consume(this.world?.quest)) {
        this.options.onQuestComplete();
      }
    });
  }

  public dispose(): void {
    this.options.engine.stopRenderLoop();
    this.rendering?.dispose();
    this.combat?.dispose();
    this.enemies?.dispose();
    this.world?.dispose();
    this.player?.dispose();
    this.input.dispose();
    this.instrumentation.dispose();
    this.scene.dispose();
  }

  private async initialize(): Promise<void> {
    try {
      const havok = await HavokPhysics();
      this.scene.enablePhysics(new Vector3(0, -9.81, 0), new HavokPlugin(true, havok));
    } catch (error) {
      console.warn("Havok n'a pas pu démarrer; la scène conserve ses collisions déterministes.", error);
    }

    const camera = new ArcRotateCamera(
      "exploration-camera",
      -Math.PI / 2,
      1.34,
      6.2,
      new Vector3(0, 1.4, 0),
      this.scene
    );
    camera.lowerRadiusLimit = 3.2;
    camera.upperRadiusLimit = 12;
    camera.lowerBetaLimit = 0.55;
    camera.upperBetaLimit = 1.48;
    camera.wheelDeltaPercentage = 0.012;
    camera.panningSensibility = 0;
    camera.angularSensibilityX = 2200;
    camera.angularSensibilityY = 2200;
    camera.inertia = 0.72;
    camera.attachControl(this.options.canvas, true);
    camera.inputs.removeByType("ArcRotateCameraKeyboardMoveInput");
    this.scene.activeCamera = camera;

    const world = await buildWorld(
      this.scene,
      this.options.assets,
      this.quality,
      this.options.prepareSnezhnayaAssets
    );
    this.world = world;

    this.player = new PlayerController({
      scene: this.scene,
      camera,
      input: this.input,
      assets: this.options.assets,
      sampleHeight: world.sampleHeight,
      collision: world.collision,
      onSpringLaunch: world.triggerSpring,
      audio: this.options.audio
    });
    this.enemies = new EnemySystem(
      this.scene,
      this.options.assets,
      world.sampleHeight,
      this.options.audio
    );
    this.rendering = new RenderingSystem({
      scene: this.scene,
      camera,
      canvas: this.options.canvas,
      backend: this.options.backend,
      assets: this.options.assets,
      quality: this.quality,
      world,
      characterMeshes: this.player.renderMeshes
    });
    this.rendering.registerWorldMeshes(this.enemies.renderMeshes, true);
    this.options.onRegionChange("meadow");
    this.combat = new CryoCombatSystem(
      this.scene,
      camera,
      this.player,
      this.enemies,
      this.options.assets,
      this.options.audio,
      (position, color, intensity, duration, range) => {
        this.rendering?.flash(position, color, intensity, duration, range);
      }
    );
    this.options.audio.setRegion("meadow");
  }

  private diagnostics(): DiagnosticsSnapshot {
    const fps = this.options.engine.getFps();
    const rendering = this.rendering?.diagnostics ?? {
      sky: "fallback" as const,
      ssao: false,
      shadowCasters: 0,
      shadowTechnique: "pcf" as const,
      shadowDistance: 0,
      lightRig: "physical-daylight" as const,
      environmentLighting: "hemispheric-fallback" as const,
      environmentReady: false,
      characterOutline: false,
      characterEmissive: false
    };
    const world = this.world?.diagnostics ?? {
      activeSectors: 0,
      activeDecor: 0,
      activeFauna: 0,
      birds: 0,
      particles: 0,
      activeCitizens: 0,
      activeCitizenAnimations: 0,
      citizenRetargetedClips: 0,
      trainState: "inactive",
      trainPassengers: 0,
      trainRouteSamples: 0,
      trainIndependentCarriages: false,
      weather: "clear"
    };
    const snapshot: DiagnosticsSnapshot = {
      engine: this.options.backend,
      fps,
      frameMs: fps > 0 ? 1000 / fps : 0,
      drawCalls: this.instrumentation.drawCallsCounter.current,
      activeMeshes: this.scene.getActiveMeshes().length,
      totalVertices: this.scene.getTotalVertices(),
      quality: this.quality.preset,
      hardwareScale: this.options.engine.getHardwareScalingLevel(),
      ...rendering,
      activeWorldSectors: world.activeSectors,
      activeDecor: world.activeDecor,
      activeFauna: world.activeFauna,
      birds: world.birds,
      particles: world.particles,
      worldRegion: this.world?.region ?? "meadow",
      launchState: this.launchState,
      audioState: this.options.audio.diagnostics.state,
      audioVoices: this.options.audio.diagnostics.activeVoices,
      audioLoops: this.options.audio.diagnostics.activeLoops,
      audioDecodedBytes: this.options.audio.diagnostics.decodedBytes,
      audioRejectedEvents: this.options.audio.diagnostics.rejectedEvents
    };
    this.options.canvas.dataset.worldSectors = String(snapshot.activeWorldSectors);
    this.options.canvas.dataset.worldDecor = String(snapshot.activeDecor);
    this.options.canvas.dataset.worldFauna = String(snapshot.activeFauna);
    this.options.canvas.dataset.worldBirds = String(snapshot.birds);
    this.options.canvas.dataset.worldParticles = String(snapshot.particles);
    this.options.canvas.dataset.snezhnayaCitizens = String(world.activeCitizens);
    this.options.canvas.dataset.snezhnayaCitizenAnimations = String(
      world.activeCitizenAnimations
    );
    this.options.canvas.dataset.snezhnayaCitizenClips = String(
      world.citizenRetargetedClips
    );
    this.options.canvas.dataset.trainState = world.trainState;
    this.options.canvas.dataset.trainPassengers = String(world.trainPassengers);
    this.options.canvas.dataset.trainRouteSamples = String(world.trainRouteSamples);
    this.options.canvas.dataset.trainIndependentCarriages = String(
      world.trainIndependentCarriages
    );
    this.options.canvas.dataset.snezhnayaWeather = world.weather;
    this.options.canvas.dataset.questPhase = this.world?.quest?.phase ?? "inactive";
    this.options.canvas.dataset.questWeather =
      this.world?.questWeather ?? "inactive";
    this.options.canvas.dataset.questCheckpoint =
      this.world?.quest?.checkpoint ?? "none";
    this.options.canvas.dataset.qualityPreset = snapshot.quality;
    this.options.canvas.dataset.hardwareScale = snapshot.hardwareScale.toFixed(2);
    this.options.canvas.dataset.worldStream = "active";
    this.options.canvas.dataset.worldRavines = "2";
    this.options.canvas.dataset.climbPolicy = "stamina-wall-probes";
    this.options.canvas.dataset.enemyPopulation = String(
      this.combat?.enemySnapshot.total ?? 0
    );
    this.options.canvas.dataset.decorLodPolicy = "runtime-models-only";
    this.options.canvas.dataset.worldRegion = snapshot.worldRegion;
    this.options.canvas.dataset.launchState = snapshot.launchState;
    const audio = this.options.audio.diagnostics;
    this.options.canvas.dataset.audioState = audio.state;
    this.options.canvas.dataset.audioVoices = String(audio.activeVoices);
    this.options.canvas.dataset.audioLoops = String(audio.activeLoops);
    this.options.canvas.dataset.audioDecodedBytes = String(audio.decodedBytes);
    this.options.canvas.dataset.audioRejected = String(audio.rejectedEvents);
    return snapshot;
  }

  private projectQuestGuidance(
    snapshot?: QuestSnapshot
  ): QuestGuidanceScreen | undefined {
    const guidance = snapshot?.guidance;
    const camera = this.scene.activeCamera;
    if (!guidance || !camera || snapshot?.completed) return undefined;

    const width = this.options.engine.getRenderWidth();
    const height = this.options.engine.getRenderHeight();
    if (width <= 0 || height <= 0) return undefined;

    const target = new Vector3(
      guidance.position.x,
      guidance.position.y + 3.6,
      guidance.position.z
    );
    const viewport = camera.viewport.toGlobal(width, height);
    const projected = Vector3.Project(
      target,
      Matrix.Identity(),
      this.scene.getTransformMatrix(),
      viewport
    );
    const viewPosition = Vector3.TransformCoordinates(target, camera.getViewMatrix());
    const projectedX = projected.x / width;
    const projectedY = projected.y / height;
    const inFront = viewPosition.z > camera.minZ;
    const onScreen =
      inFront &&
      projected.z >= 0 &&
      projected.z <= 1 &&
      projectedX >= 0.08 &&
      projectedX <= 0.92 &&
      projectedY >= 0.12 &&
      projectedY <= 0.86;

    if (onScreen) {
      return {
        x: projectedX,
        y: projectedY,
        rotation: 180,
        onScreen: true
      };
    }

    let directionX =
      inFront && Number.isFinite(projectedX)
        ? projectedX - 0.5
        : viewPosition.x;
    let directionY =
      inFront && Number.isFinite(projectedY)
        ? projectedY - 0.5
        : -viewPosition.y;
    if (
      !Number.isFinite(directionX) ||
      !Number.isFinite(directionY) ||
      Math.hypot(directionX, directionY) < 0.001
    ) {
      directionX = 0;
      directionY = 1;
    }
    const edgeScale = Math.min(
      0.42 / Math.max(0.0001, Math.abs(directionX)),
      0.36 / Math.max(0.0001, Math.abs(directionY))
    );
    const x = 0.5 + directionX * edgeScale;
    const y = 0.5 + directionY * edgeScale;
    return {
      x,
      y,
      rotation: Math.atan2(directionY, directionX) * (180 / Math.PI) + 90,
      onScreen: false
    };
  }

  private async beginSnezhnayaTransition(): Promise<void> {
    if (
      this.transitionRunning ||
      !this.player ||
      !this.world ||
      !this.rendering ||
      !this.enemies
    ) {
      return;
    }
    this.transitionRunning = true;
    this.launchState = "cinematic";
    this.player.beginCinematic();
    this.options.canvas.dataset.launchState = "cinematic";
    const transition = this.options.playTransition().catch((error) => {
      console.warn("La transition vidéo a échoué; voile de chargement conservé.", error);
    });
    const activationPromise = this.world.activateSnezhnaya().then((activation) => {
      // A completed checkpoint loaded from localStorage is prior history, not a
      // completion event from this session. Prime both consumers as soon as the
      // region exposes its quest, without waiting for the transition video.
      this.questCompletion.sync(this.world?.quest);
      this.options.audio.syncQuest(this.world?.quest);
      return activation;
    });
    const [activation] = await Promise.all([activationPromise, transition]);
    this.rendering.registerSnezhnayaRegion(
      activation.renderMeshes,
      activation.shadowCasters,
      activation.shadowReceivers,
      activation.lightAnchors
    );
    this.enemies.setActive(false);
    this.rendering.updateLaunchClouds(0, this.player.root.position);
    this.rendering.setRegion("snezhnaya");
    this.options.audio.setRegion("snezhnaya");
    this.options.onRegionChange("snezhnaya");
    this.options.canvas.dataset.worldRegion = "snezhnaya";
    this.options.canvas.dataset.snezhnayaModelAssets = String(
      [...this.options.assets.containers.keys()].filter((id) => id.startsWith("snez-"))
        .length
    );
    this.options.canvas.dataset.snezhnayaAssetFailures = this.options.assets.failed
      .filter((id) => id.startsWith("snez"))
      .join(",");
    this.player.completeSnezhnayaArrival(
      questResumePosition(this.world.quest?.checkpoint ?? "arrival")
    );
    this.launchState = "snezhnaya";
    this.options.canvas.dataset.launchState = "snezhnaya";
    await this.options.finishTransition();
    this.transitionRunning = false;
  }
}

function questResumePosition(checkpoint: QuestCheckpoint): Vector3 {
  if (checkpoint === "briefing_complete") return SNEZHNAYA_QUEST_GIVER;
  if (checkpoint === "lake_complete") return new Vector3(24, 0, 2);
  if (checkpoint === "train_complete") return SNEZHNAYA_OBSERVATORY;
  if (checkpoint === "observatory_complete" || checkpoint === "boss_start") {
    return SNEZHNAYA_LAKE_CENTER.add(new Vector3(18, 0, 0));
  }
  return SNEZHNAYA_LANDING;
}
