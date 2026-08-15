import { NullEngine, Scene } from "@babylonjs/core";
import { describe, expect, it, vi } from "vitest";
import { AdaptiveQuality, QUALITY_PROFILES } from "./quality";

describe("AdaptiveQuality", () => {
  it("starts with the crisp balanced rendering profile", () => {
    const engine = new NullEngine();
    const quality = new AdaptiveQuality(engine, new Scene(engine));

    expect(quality.tuning).toEqual(QUALITY_PROFILES.balanced);
    expect(engine.getHardwareScalingLevel()).toBe(1);
    engine.dispose();
  });

  it("notifies rendering systems when the preset changes", () => {
    const engine = new NullEngine();
    const quality = new AdaptiveQuality(engine, new Scene(engine));
    const listener = vi.fn();
    const unsubscribe = quality.onChanged(listener);

    quality.apply("performance");
    expect(listener).toHaveBeenNthCalledWith(1, QUALITY_PROFILES.balanced);
    expect(listener).toHaveBeenNthCalledWith(2, QUALITY_PROFILES.performance);

    unsubscribe();
    quality.apply("high");
    expect(listener).toHaveBeenCalledTimes(2);
    engine.dispose();
  });

  it("keeps the initialized framebuffer scale stable for WebGPU-style sessions", () => {
    const engine = new NullEngine();
    const quality = new AdaptiveQuality(engine, new Scene(engine), false);

    quality.apply("performance");

    expect(quality.preset).toBe("performance");
    expect(engine.getHardwareScalingLevel()).toBe(
      QUALITY_PROFILES.balanced.hardwareScale
    );
    engine.dispose();
  });

  it("scales image-based lighting with the visual quality budget", () => {
    expect(QUALITY_PROFILES.high.environmentIntensity).toBeGreaterThan(
      QUALITY_PROFILES.balanced.environmentIntensity
    );
    expect(QUALITY_PROFILES.balanced.environmentIntensity).toBeGreaterThan(
      QUALITY_PROFILES.performance.environmentIntensity
    );
  });
});
