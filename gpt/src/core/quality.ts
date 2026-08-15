import type { AbstractEngine, Scene } from "@babylonjs/core";
import type { QualityPreset } from "./contracts";

export type ShadowFilteringQuality = "low" | "medium" | "high";

export interface RenderQualityProfile {
  hardwareScale: number;
  shadowSize: number;
  shadowCascades: number;
  shadowMaxDistance: number;
  shadowCascadeBlend: number;
  shadowDarkness: number;
  contactHardeningShadows: boolean;
  environmentIntensity: number;
  foliageDistance: number;
  grassDensity: number;
  particleDensity: number;
  faunaDistance: number;
  farDecorDistance: number;
  msaaSamples: number;
  fxaaEnabled: boolean;
  ssaoEnabled: boolean;
  ssaoRatio: number;
  ssaoSamples: number;
  shadowFiltering: ShadowFilteringQuality;
}

export const QUALITY_PROFILES: Record<QualityPreset, RenderQualityProfile> = {
  high: {
    hardwareScale: 1,
    shadowSize: 2048,
    shadowCascades: 4,
    shadowMaxDistance: 160,
    shadowCascadeBlend: 0.16,
    shadowDarkness: 0.08,
    contactHardeningShadows: true,
    environmentIntensity: 0.52,
    foliageDistance: 125,
    grassDensity: 1,
    particleDensity: 1,
    faunaDistance: 96,
    farDecorDistance: 132,
    msaaSamples: 4,
    fxaaEnabled: false,
    ssaoEnabled: false,
    ssaoRatio: 0.75,
    ssaoSamples: 16,
    shadowFiltering: "high"
  },
  balanced: {
    hardwareScale: 1,
    shadowSize: 1536,
    shadowCascades: 3,
    shadowMaxDistance: 120,
    shadowCascadeBlend: 0.12,
    shadowDarkness: 0.13,
    contactHardeningShadows: false,
    environmentIntensity: 0.44,
    foliageDistance: 82,
    grassDensity: 0.52,
    particleDensity: 0.68,
    faunaDistance: 72,
    farDecorDistance: 108,
    msaaSamples: 2,
    fxaaEnabled: false,
    ssaoEnabled: false,
    ssaoRatio: 0.5,
    ssaoSamples: 8,
    shadowFiltering: "medium"
  },
  performance: {
    hardwareScale: 1.25,
    shadowSize: 1024,
    shadowCascades: 2,
    shadowMaxDistance: 82,
    shadowCascadeBlend: 0.08,
    shadowDarkness: 0.22,
    contactHardeningShadows: false,
    environmentIntensity: 0.34,
    foliageDistance: 65,
    grassDensity: 0.3,
    particleDensity: 0.36,
    faunaDistance: 48,
    farDecorDistance: 76,
    msaaSamples: 1,
    fxaaEnabled: true,
    ssaoEnabled: false,
    ssaoRatio: 0.5,
    ssaoSamples: 4,
    shadowFiltering: "low"
  }
};

export class AdaptiveQuality {
  private lowFrameSeconds = 0;
  private highFrameSeconds = 0;
  private elapsed = 0;
  private renderScaleInitialized = false;
  private readonly listeners = new Set<(profile: RenderQualityProfile) => void>();

  public preset: QualityPreset = "balanced";

  public constructor(
    private readonly engine: AbstractEngine,
    private readonly scene: Scene,
    private readonly allowRuntimeRenderScale = true
  ) {
    this.apply(this.preset);
  }

  public get tuning(): RenderQualityProfile {
    return QUALITY_PROFILES[this.preset];
  }

  public onChanged(listener: (profile: RenderQualityProfile) => void): () => void {
    this.listeners.add(listener);
    listener(this.tuning);
    return () => this.listeners.delete(listener);
  }

  public update(deltaSeconds: number): void {
    this.elapsed += deltaSeconds;
    if (this.elapsed < 1) return;

    const fps = this.engine.getFps();
    const interval = this.elapsed;
    this.elapsed = 0;

    if (fps < 52) {
      this.lowFrameSeconds += interval;
      this.highFrameSeconds = 0;
    } else if (fps > 58) {
      this.highFrameSeconds += interval;
      this.lowFrameSeconds = 0;
    } else {
      this.lowFrameSeconds = Math.max(0, this.lowFrameSeconds - interval);
      this.highFrameSeconds = Math.max(0, this.highFrameSeconds - interval);
    }

    if (this.lowFrameSeconds >= 4) {
      this.apply(this.preset === "high" ? "balanced" : "performance");
      this.lowFrameSeconds = 0;
    } else if (this.highFrameSeconds >= 15) {
      this.apply(this.preset === "performance" ? "balanced" : "high");
      this.highFrameSeconds = 0;
    }
  }

  public apply(preset: QualityPreset): void {
    this.preset = preset;
    const profile = QUALITY_PROFILES[preset];
    if (this.allowRuntimeRenderScale || !this.renderScaleInitialized) {
      this.engine.setHardwareScalingLevel(profile.hardwareScale);
      this.renderScaleInitialized = true;
    }
    this.scene.metadata = {
      ...(this.scene.metadata as Record<string, unknown> | null),
      qualityPreset: preset,
      qualityTuning: profile
    };
    this.listeners.forEach((listener) => listener(profile));
  }
}
