import type { AbstractEngine, AssetContainer, Texture } from "@babylonjs/core";

export type AssetKind = "model" | "animation" | "texture" | "ui" | "video" | "audio";
export type AssetPhase =
  | "critical"
  | "world"
  | "snezhnaya"
  | "quest-core"
  | "quest-finale";
export type AssetStatus = "planned" | "ready";
export type AssetGenerator = "meshy" | "magnific";

export interface AssetManifestEntry {
  id: string;
  kind: AssetKind;
  phase: AssetPhase;
  generator: AssetGenerator;
  status: AssetStatus;
  loadPolicy?: "runtime" | "archive";
  sourcePath: string;
  runtimePath: string;
  targetBytes: number;
  targetTriangles?: number;
  checksum?: string;
  notes: string;
}

export interface AssetManifest {
  version: number;
  generatedAt: string;
  budgets: {
    criticalTransferBytes: number;
    totalTransferBytes: number;
    gpuTextureBytes: number;
    characterTriangles: number;
    environmentTriangles: number;
    phaseTransferBytes?: Partial<Record<AssetPhase, number>>;
    phaseEnvironmentTriangles?: Partial<Record<AssetPhase, number>>;
  };
  assets: AssetManifestEntry[];
}

export interface RuntimeAssets {
  containers: Map<string, AssetContainer>;
  textures: Map<string, Texture>;
  videos: Map<string, HTMLVideoElement>;
  audio: Map<string, HTMLAudioElement>;
  audioData: Map<string, ArrayBuffer>;
  failed: string[];
}

export type QuestPhase =
  | "not_started"
  | "briefing"
  | "city_pylons"
  | "lake_memories"
  | "train_escape"
  | "observatory"
  | "boss"
  | "finale"
  | "complete";

export type QuestCheckpoint =
  | "arrival"
  | "briefing_complete"
  | "lake_complete"
  | "train_complete"
  | "observatory_complete"
  | "boss_start"
  | "complete";

export type QuestWeatherMode = "clear" | "whiteout" | "aurora";

export interface DialogueSnapshot {
  speaker: string;
  text: string;
  line: number;
  total: number;
}

export interface BossSnapshot {
  name: string;
  health: number;
  maxHealth: number;
  phase: 1 | 2 | 3;
}

export interface QuestGuidanceTarget {
  label: string;
  hint?: string;
  distance: number;
  position: {
    x: number;
    y: number;
    z: number;
  };
  requiredWeather?: QuestWeatherMode;
}

export interface QuestGuidanceScreen {
  x: number;
  y: number;
  rotation: number;
  onScreen: boolean;
}

export interface QuestSnapshot {
  id: "silent-aurora";
  title: string;
  phase: QuestPhase;
  checkpoint: QuestCheckpoint;
  active: boolean;
  objective?: string;
  progress: number;
  total: number;
  weather: QuestWeatherMode;
  prismUnlocked: boolean;
  guidance?: QuestGuidanceTarget;
  dialogue?: DialogueSnapshot;
  boss?: BossSnapshot;
  completed: boolean;
}

export interface BootProgress {
  ratio: number;
  label: string;
  loadedBytes: number;
  totalBytes: number;
}

export type QualityPreset = "high" | "balanced" | "performance";
export type WorldRegion = "meadow" | "snezhnaya";
export type SurfaceMaterial =
  | "grass"
  | "dirt"
  | "wood"
  | "stone"
  | "rock"
  | "snow"
  | "ice";
export type PlayerMode =
  | "grounded"
  | "skating"
  | "airborne"
  | "climbing"
  | "launched"
  | "cinematic"
  | "transport"
  | "disabled";
export type AnimationState =
  | "idle"
  | "walk"
  | "run"
  | "sprint"
  | "jump"
  | "fall"
  | "climb-idle"
  | "climb-up"
  | "climb-left"
  | "climb-right"
  | "climb-leap"
  | "climb-top"
  | "cast"
  | "cast-charge"
  | "cast-skill"
  | "cast-burst"
  | "hit"
  | "ko";

export interface AbilitySnapshot {
  skillCooldown: number;
  skillCooldownMax: number;
  burstCooldown: number;
  burstCooldownMax: number;
  energy: number;
  maxEnergy: number;
  combo: number;
  targeting: boolean;
}

export interface PlayerSnapshot {
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  grounded: boolean;
  speed: number;
  animation: AnimationState;
  mode: PlayerMode;
  ko: boolean;
  abilities: AbilitySnapshot;
}

export interface DiagnosticsSnapshot {
  engine: string;
  fps: number;
  frameMs: number;
  drawCalls: number;
  activeMeshes: number;
  totalVertices: number;
  quality: QualityPreset;
  hardwareScale: number;
  sky: "generated" | "fallback";
  ssao: boolean;
  shadowCasters: number;
  shadowTechnique: "pcf" | "pcss";
  shadowDistance: number;
  lightRig: "physical-daylight";
  environmentLighting: "image-based" | "hemispheric-fallback";
  environmentReady: boolean;
  characterOutline: boolean;
  characterEmissive: boolean;
  activeWorldSectors: number;
  activeDecor: number;
  activeFauna: number;
  birds: number;
  particles: number;
  worldRegion: WorldRegion;
  launchState: string;
  audioState: "unavailable" | AudioContextState;
  audioVoices: number;
  audioLoops: number;
  audioDecodedBytes: number;
  audioRejectedEvents: number;
}

export interface EngineSelection {
  engine: AbstractEngine;
  backend: "WebGPU" | "WebGL 2";
}
