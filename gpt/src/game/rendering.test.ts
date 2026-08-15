import {
  Color3,
  MeshBuilder,
  NullEngine,
  PBRMaterial,
  Scene,
  TransformNode
} from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { QUALITY_PROFILES } from "../core/quality";
import {
  configureCharacterRendering,
  shouldReconfigureRenderTargets,
  shadowTechnique,
  shouldEnableSsao,
  shouldUseHdr
} from "./rendering";

describe("configureCharacterRendering", () => {
  it("removes Meshy self illumination and enables a scale-safe outline", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const root = new TransformNode("character-root", scene);
    root.scaling.setAll(100);
    const mesh = MeshBuilder.CreateBox("character", { size: 0.0165 }, scene);
    mesh.parent = root;
    const material = new PBRMaterial("meshy-material", scene);
    material.emissiveColor = Color3.White();
    material.emissiveIntensity = 1;
    material.metallic = 1;
    material.roughness = 0.1;
    mesh.material = material;

    const state = configureCharacterRendering([mesh]);

    expect(state.outline).toBe(true);
    expect(state.emissive).toBe(false);
    expect(material.emissiveIntensity).toBe(0);
    expect(material.emissiveColor).toEqual(Color3.Black());
    expect(material.metallic).toBe(0);
    expect(material.roughness).toBe(0.72);
    expect(material.specularIntensity).toBe(0.25);
    expect(mesh.receiveShadows).toBe(true);
    expect(mesh.renderOutline).toBe(false);
    expect(state.outlineMeshes).toHaveLength(1);
    expect(state.outlineMeshes[0]?.name).toBe("aether-outline-0");
    expect(state.outlineMeshes[0]?.receiveShadows).toBe(false);
    expect(state.outlineMeshes[0]?.scaling.x).toBeCloseTo(1.015);
    expect(state.outlineMaterial?.backFaceCulling).toBe(true);
    expect(state.outlineMaterial?.cullBackFaces).toBe(false);
    engine.dispose();
  });
});

describe("shouldEnableSsao", () => {
  it("keeps the unstable SSAO2 pass out of WebGPU", () => {
    expect(shouldEnableSsao("WebGPU", QUALITY_PROFILES.high, true)).toBe(false);
    expect(shouldEnableSsao("WebGPU", QUALITY_PROFILES.balanced, true)).toBe(false);
  });

  it("keeps the delayed SSAO2 combine path disabled on WebGL 2", () => {
    expect(shouldEnableSsao("WebGL 2", QUALITY_PROFILES.high, true)).toBe(false);
    expect(shouldEnableSsao("WebGL 2", QUALITY_PROFILES.balanced, true)).toBe(false);
    expect(shouldEnableSsao("WebGL 2", QUALITY_PROFILES.performance, true)).toBe(false);
    expect(shouldEnableSsao("WebGL 2", QUALITY_PROFILES.high, false)).toBe(false);
  });
});

describe("shouldUseHdr", () => {
  it("uses the stable LDR post-process path on WebGPU", () => {
    expect(shouldUseHdr("WebGPU")).toBe(false);
    expect(shouldUseHdr("WebGL 2")).toBe(true);
  });
});

describe("shouldReconfigureRenderTargets", () => {
  it("freezes WebGPU framebuffer topology after the initial setup", () => {
    expect(shouldReconfigureRenderTargets("WebGPU", false)).toBe(true);
    expect(shouldReconfigureRenderTargets("WebGPU", true)).toBe(false);
    expect(shouldReconfigureRenderTargets("WebGL 2", true)).toBe(true);
  });
});

describe("shadowTechnique", () => {
  it("reserves contact-hardening shadows for the high preset", () => {
    expect(shadowTechnique(QUALITY_PROFILES.high)).toBe("pcss");
    expect(shadowTechnique(QUALITY_PROFILES.balanced)).toBe("pcf");
    expect(shadowTechnique(QUALITY_PROFILES.performance)).toBe("pcf");
  });
});
