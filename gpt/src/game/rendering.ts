import {
  BackgroundMaterial,
  CascadedShadowGenerator,
  Color3,
  Color4,
  ColorCurves,
  DefaultRenderingPipeline,
  DirectionalLight,
  DynamicTexture,
  EquiRectangularCubeTexture,
  HemisphericLight,
  ImageProcessingConfiguration,
  Material,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Scene,
  SSAO2RenderingPipeline,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3
} from "@babylonjs/core";
import type { AbstractMesh, ArcRotateCamera } from "@babylonjs/core";
import type { RuntimeAssets, WorldRegion } from "../core/contracts";
import type {
  AdaptiveQuality,
  RenderQualityProfile,
  ShadowFilteringQuality
} from "../core/quality";
import type { WorldBuild } from "./world";

interface RenderingOptions {
  scene: Scene;
  camera: ArcRotateCamera;
  canvas: HTMLCanvasElement;
  backend: "WebGPU" | "WebGL 2";
  assets: RuntimeAssets;
  quality: AdaptiveQuality;
  world: WorldBuild;
  characterMeshes: AbstractMesh[];
}

export interface RenderingDiagnostics {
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
}

export class RenderingSystem {
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private readonly canvas: HTMLCanvasElement;
  private readonly backend: "WebGPU" | "WebGL 2";
  private readonly pipeline: DefaultRenderingPipeline;
  private readonly shadowGenerator: CascadedShadowGenerator;
  private readonly environment?: EquiRectangularCubeTexture;
  private frozenEnvironment?: EquiRectangularCubeTexture;
  private readonly meadowPanorama?: Texture;
  private frozenPanorama?: Texture;
  private readonly assets: RuntimeAssets;
  private readonly sky: Mesh;
  private readonly sun: DirectionalLight;
  private readonly skyFill: HemisphericLight;
  private readonly groundBounce: HemisphericLight;
  private readonly characterRim: DirectionalLight;
  private readonly characterState: CharacterRenderState;
  private readonly skyMode: "generated" | "fallback";
  private readonly unsubscribeQuality: () => void;
  private readonly launchCloudRoot: TransformNode;
  private readonly launchCloudMaterial: StandardMaterial;
  private region: WorldRegion = "meadow";
  private ssao?: SSAO2RenderingPipeline;
  private ssaoRatio = 0;
  private shadowTechnique: "pcf" | "pcss" = "pcf";
  private environmentReady = false;
  private renderTopologyInitialized = false;
  private polarElapsed = 250;
  private polarWeather = "calm-snow";
  private readonly transientLights: Array<{
    light: PointLight;
    remaining: number;
    duration: number;
    intensity: number;
  }> = [];
  private readonly regionLights: PointLight[] = [];

  public constructor(options: RenderingOptions) {
    this.scene = options.scene;
    this.assets = options.assets;
    this.camera = options.camera;
    this.canvas = options.canvas;
    this.backend = options.backend;
    this.configureAtmosphere();

    const panorama = options.assets.textures.get("sky-panorama");
    const frozenPanorama = options.assets.textures.get("frozen-sky-panorama");
    this.meadowPanorama = panorama;
    this.frozenPanorama = frozenPanorama;
    this.skyMode = panorama ? "generated" : "fallback";
    this.sky = createSky(this.scene, panorama);
    this.environment = panorama
      ? createEnvironmentLighting(this.scene, panorama, () => {
          this.environmentReady = true;
          this.canvas.dataset.environmentReady = "true";
        })
      : undefined;
    this.frozenEnvironment = frozenPanorama
      ? createEnvironmentLighting(this.scene, frozenPanorama, () => undefined)
      : undefined;
    if (this.environment) {
      this.scene.environmentTexture = this.environment;
    }

    this.skyFill = new HemisphericLight(
      "sky-fill",
      new Vector3(0.15, 1, 0.1),
      this.scene
    );
    this.skyFill.intensity = 0.4;
    this.skyFill.diffuse = new Color3(0.65, 0.8, 1);
    this.skyFill.groundColor = new Color3(0.24, 0.28, 0.22);

    this.groundBounce = new HemisphericLight(
      "terrain-bounce",
      new Vector3(0, -1, 0),
      this.scene
    );
    this.groundBounce.intensity = 0.07;
    this.groundBounce.diffuse = new Color3(0.26, 0.34, 0.42);
    this.groundBounce.groundColor = new Color3(0.86, 0.65, 0.39);

    this.sun = new DirectionalLight(
      "sun",
      new Vector3(-0.46, -0.72, 0.52).normalize(),
      this.scene
    );
    this.sun.position = new Vector3(70, 105, -82);
    this.sun.intensity = 2.62;
    this.sun.diffuse = new Color3(1, 0.92, 0.78);
    this.sun.specular = new Color3(1, 0.94, 0.84);
    this.sun.autoUpdateExtends = true;
    this.sun.autoCalcShadowZBounds = false;

    this.characterRim = new DirectionalLight(
      "character-rim",
      new Vector3(0.58, -0.28, -0.76).normalize(),
      this.scene
    );
    this.characterRim.intensity = 0.14;
    this.characterRim.diffuse = new Color3(0.5, 0.68, 0.94);
    this.characterRim.specular = new Color3(0.1, 0.16, 0.24);
    this.characterRim.includedOnlyMeshes = [...options.characterMeshes];
    const clouds = createLaunchClouds(
      this.scene,
      options.assets.textures.get("frozen-cloud-snow-atlas")
    );
    this.launchCloudRoot = clouds.root;
    this.launchCloudMaterial = clouds.material;

    configureWorldMaterials(options.world.renderMeshes);
    this.characterState = configureCharacterRendering(options.characterMeshes);
    options.world.shadowReceivers.forEach((mesh) => {
      mesh.receiveShadows = true;
    });

    this.shadowGenerator = new CascadedShadowGenerator(
      options.quality.tuning.shadowSize,
      this.sun
    );
    this.configureShadows([
      ...options.world.shadowCasters,
      ...options.characterMeshes
    ]);

    this.pipeline = new DefaultRenderingPipeline(
      "teyvat-pipeline",
      shouldUseHdr(options.backend),
      this.scene,
      [this.camera],
      true
    );
    this.configurePostProcessing(options.backend);
    this.unsubscribeQuality = options.quality.onChanged((profile) => {
      this.applyQuality(profile);
    });
    this.publishDiagnostics();
  }

  public get diagnostics(): RenderingDiagnostics {
    return {
      sky: this.skyMode,
      ssao: Boolean(this.ssao),
      shadowCasters: this.shadowGenerator.getShadowMap()?.renderList?.length ?? 0,
      shadowTechnique: this.shadowTechnique,
      shadowDistance: this.shadowGenerator.shadowMaxZ,
      lightRig: "physical-daylight",
      environmentLighting: this.environment
        ? "image-based"
        : "hemispheric-fallback",
      environmentReady: this.environmentReady,
      characterOutline: this.characterState.outline,
      characterEmissive: this.characterState.emissive
    };
  }

  public registerWorldMeshes(
    meshes: AbstractMesh[],
    preserveEmissive = false
  ): void {
    configureWorldMaterials(meshes, preserveEmissive);
    meshes.forEach((mesh) => {
      mesh.receiveShadows = true;
      this.shadowGenerator.addShadowCaster(mesh);
    });
    this.publishDiagnostics();
  }

  public registerSnezhnayaRegion(
    meshes: AbstractMesh[],
    shadowCasters: AbstractMesh[],
    shadowReceivers: AbstractMesh[],
    lightAnchors: TransformNode[]
  ): void {
    configureWorldMaterials(meshes, true);
    shadowReceivers.forEach((mesh) => {
      mesh.receiveShadows = true;
    });
    shadowCasters.forEach((mesh) => {
      this.shadowGenerator.addShadowCaster(mesh);
    });
    const generatedPanorama = this.assets.textures.get("snezhnaya-sky-panorama");
    if (generatedPanorama && generatedPanorama !== this.frozenPanorama) {
      this.frozenPanorama = generatedPanorama;
      this.frozenEnvironment?.dispose();
      this.frozenEnvironment = createEnvironmentLighting(
        this.scene,
        generatedPanorama,
        () => undefined
      );
    }
    this.regionLights.forEach((light) => light.dispose());
    this.regionLights.length = 0;
    lightAnchors.slice(0, 8).forEach((anchor, index) => {
      anchor.computeWorldMatrix(true);
      const position = anchor.getAbsolutePosition().add(new Vector3(0, 3.2, 0));
      const light = new PointLight(`snezhnaya-warm-light-${index}`, position, this.scene);
      light.diffuse = new Color3(1, 0.55, 0.2);
      light.specular = new Color3(0.5, 0.22, 0.06);
      light.intensity = 1.25;
      light.range = 12;
      light.setEnabled(this.region === "snezhnaya");
      this.regionLights.push(light);
    });
    this.publishDiagnostics();
  }

  public flash(
    position: Vector3,
    color: Color3,
    intensity: number,
    duration: number,
    range: number
  ): void {
    let entry = this.transientLights.find((candidate) => candidate.remaining <= 0);
    if (!entry && this.transientLights.length < 6) {
      const light = new PointLight(
        `combat-flash-${this.transientLights.length}`,
        position,
        this.scene
      );
      entry = { light, remaining: 0, duration: 0, intensity: 0 };
      this.transientLights.push(entry);
    }
    if (!entry) return;
    entry.light.position.copyFrom(position);
    entry.light.diffuse = color;
    entry.light.specular = color.scale(0.5);
    entry.light.range = range;
    entry.light.intensity = intensity;
    entry.remaining = Math.max(0.01, duration);
    entry.duration = entry.remaining;
    entry.intensity = intensity;
    entry.light.setEnabled(true);
  }

  public setRegion(region: WorldRegion): void {
    if (this.region === region) return;
    this.region = region;
    const frozen = region === "snezhnaya";
    const panorama = frozen ? this.frozenPanorama : this.meadowPanorama;
    const skyMaterial = this.sky.material;
    if (skyMaterial instanceof BackgroundMaterial) {
      skyMaterial.diffuseTexture = panorama ?? null;
      skyMaterial.primaryColor = panorama
        ? Color3.White()
        : frozen
          ? new Color3(0.68, 0.8, 0.9)
          : new Color3(0.48, 0.78, 0.96);
    }
    this.scene.environmentTexture = frozen
      ? this.frozenEnvironment ?? this.environment ?? null
      : this.environment ?? null;
    this.scene.clearColor = frozen
      ? new Color4(0.68, 0.79, 0.87, 1)
      : new Color4(0.47, 0.76, 0.95, 1);
    this.scene.fogColor = frozen
      ? new Color3(0.72, 0.82, 0.89)
      : new Color3(0.67, 0.82, 0.91);
    this.scene.fogDensity = frozen ? 0.00315 : 0.00162;
    this.skyFill.diffuse = frozen
      ? new Color3(0.54, 0.7, 0.88)
      : new Color3(0.65, 0.8, 1);
    this.skyFill.groundColor = frozen
      ? new Color3(0.32, 0.42, 0.5)
      : new Color3(0.24, 0.28, 0.22);
    this.sun.diffuse = frozen
      ? new Color3(0.78, 0.86, 1)
      : new Color3(1, 0.92, 0.78);
    this.sun.intensity = frozen ? 2.08 : 2.62;
    this.regionLights.forEach((light) => light.setEnabled(frozen));
    this.canvas.dataset.worldRegion = region;
  }

  public setSnezhnayaWeather(weather: string): void {
    this.polarWeather = weather;
  }

  public updateLaunchClouds(opacity: number, position: Vector3): void {
    const visible = opacity > 0.001;
    this.launchCloudRoot.setEnabled(visible);
    if (!visible) return;
    this.launchCloudRoot.position.copyFrom(position);
    this.launchCloudMaterial.alpha = Math.min(0.94, 0.12 + opacity * 0.88);
    this.launchCloudRoot.scaling.setAll(0.72 + opacity * 0.72);
  }

  public update(deltaSeconds: number): void {
    this.transientLights.forEach((entry) => {
      if (entry.remaining <= 0) return;
      entry.remaining = Math.max(0, entry.remaining - deltaSeconds);
      const ratio = entry.duration > 0 ? entry.remaining / entry.duration : 0;
      entry.light.intensity = entry.intensity * ratio * ratio;
      if (entry.remaining === 0) entry.light.setEnabled(false);
    });
    if (this.region === "snezhnaya") {
      this.polarElapsed = (this.polarElapsed + deltaSeconds) % 720;
      const cycle = this.polarElapsed / 720;
      const polarDay = 0.5 + Math.sin(cycle * Math.PI * 2 - Math.PI * 0.5) * 0.5;
      const twilight = 1 - Math.abs(polarDay * 2 - 1);
      this.sun.intensity = 1.08 + polarDay * 1.05;
      this.sun.diffuse = Color3.Lerp(
        new Color3(0.5, 0.62, 0.92),
        new Color3(0.94, 0.82, 0.7),
        polarDay * 0.72
      );
      this.skyFill.intensity = 0.28 + polarDay * 0.2 + twilight * 0.08;
      this.groundBounce.intensity = 0.055 + twilight * 0.035;
      this.scene.environmentIntensity = 0.34 + polarDay * 0.16;
      this.scene.fogDensity =
        this.polarWeather === "tundra-blizzard" ||
        this.polarWeather === "whiteout"
          ? 0.009
          : this.polarWeather === "clear"
            ? 0.0019
            : this.polarWeather === "aurora"
              ? 0.00265
              : 0.00315;
      if (this.polarWeather === "aurora") {
        this.scene.fogColor = new Color3(0.48, 0.72, 0.76);
        this.skyFill.diffuse = new Color3(0.42, 0.82, 0.78);
      } else if (this.polarWeather === "whiteout") {
        this.scene.fogColor = new Color3(0.8, 0.87, 0.91);
        this.skyFill.diffuse = new Color3(0.66, 0.75, 0.84);
      } else {
        this.scene.fogColor = new Color3(0.72, 0.82, 0.89);
        this.skyFill.diffuse = new Color3(0.54, 0.7, 0.88);
      }
      this.canvas.dataset.polarCycle = cycle.toFixed(4);
      const time = performance.now() * 0.001;
      this.regionLights.forEach((light, index) => {
        light.intensity = 1.2 + Math.sin(time * 2.1 + index * 1.7) * 0.08;
      });
    }
  }

  public dispose(): void {
    this.unsubscribeQuality();
    this.ssao?.dispose();
    this.characterState.outlineMeshes.forEach((mesh) => mesh.dispose(false, false));
    this.characterState.outlineMaterial?.dispose();
    this.pipeline.dispose();
    this.shadowGenerator.dispose();
    if (this.scene.environmentTexture === this.environment) {
      this.scene.environmentTexture = null;
    }
    this.environment?.dispose();
    this.frozenEnvironment?.dispose();
    this.launchCloudRoot.dispose(false, false);
    this.launchCloudMaterial.diffuseTexture?.dispose();
    this.launchCloudMaterial.dispose();
    this.characterRim.dispose();
    this.transientLights.forEach((entry) => entry.light.dispose());
    this.regionLights.forEach((light) => light.dispose());
    this.sun.dispose();
    this.groundBounce.dispose();
    this.skyFill.dispose();
    this.sky.material?.dispose();
    this.sky.dispose();
  }

  private configureAtmosphere(): void {
    this.scene.clearColor = new Color4(0.47, 0.76, 0.95, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.67, 0.82, 0.91);
    this.scene.fogDensity = 0.00162;
    this.scene.ambientColor = new Color3(0.04, 0.045, 0.055);
    this.scene.environmentIntensity = 0.44;
  }

  private configureShadows(casters: AbstractMesh[]): void {
    this.shadowGenerator.numCascades = 4;
    this.shadowGenerator.lambda = 0.82;
    this.shadowGenerator.stabilizeCascades = true;
    this.shadowGenerator.autoCalcDepthBounds = false;
    this.shadowGenerator.depthClamp = true;
    this.shadowGenerator.cascadeBlendPercentage = 0.12;
    this.shadowGenerator.shadowMaxZ = 145;
    this.shadowGenerator.usePercentageCloserFiltering = true;
    this.shadowGenerator.filteringQuality = CascadedShadowGenerator.QUALITY_MEDIUM;
    this.shadowGenerator.bias = 0.00032;
    this.shadowGenerator.normalBias = 0.014;
    this.shadowGenerator.darkness = 0.13;
    this.shadowGenerator.penumbraDarkness = 0.52;
    this.shadowGenerator.contactHardeningLightSizeUVRatio = 0.026;
    this.shadowGenerator.frustumEdgeFalloff = 0.1;
    this.shadowGenerator.transparencyShadow = true;
    this.shadowGenerator.enableSoftTransparentShadow = true;
    casters.forEach((mesh) => this.shadowGenerator.addShadowCaster(mesh));
  }

  private configurePostProcessing(backend: "WebGPU" | "WebGL 2"): void {
    this.pipeline.samples = backend === "WebGPU" ? 2 : 1;
    this.pipeline.fxaaEnabled = false;
    this.pipeline.bloomEnabled = true;
    this.pipeline.bloomThreshold = 1.28;
    this.pipeline.bloomWeight = 0.038;
    this.pipeline.bloomKernel = 36;
    this.pipeline.sharpenEnabled = true;
    this.pipeline.sharpen.edgeAmount = 0.2;
    this.pipeline.sharpen.colorAmount = 0.75;

    const image = this.scene.imageProcessingConfiguration;
    image.toneMappingEnabled = true;
    image.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    image.exposure = 1.08;
    image.contrast = 1.045;
    const curves = new ColorCurves();
    curves.globalSaturation = 4;
    curves.highlightsHue = 38;
    curves.highlightsDensity = 2;
    curves.shadowsHue = 218;
    curves.shadowsDensity = 1;
    curves.shadowsExposure = -1;
    image.colorCurves = curves;
    image.colorCurvesEnabled = true;
    image.ditheringEnabled = true;
    image.ditheringIntensity = 0.04;
    image.vignetteEnabled = true;
    image.vignetteWeight = 0.22;
    image.vignetteStretch = 0.05;
    image.vignetteColor = new Color3(0.035, 0.055, 0.08).toColor4(0.07);
  }

  private applyQuality(profile: RenderQualityProfile): void {
    const reconfigureTargets = shouldReconfigureRenderTargets(
      this.backend,
      this.renderTopologyInitialized
    );
    if (reconfigureTargets) {
      this.pipeline.samples = profile.msaaSamples;
      this.pipeline.fxaaEnabled = profile.fxaaEnabled;
      this.shadowGenerator.mapSize = profile.shadowSize;
      this.shadowGenerator.numCascades = profile.shadowCascades;
      this.shadowTechnique = shadowTechnique(profile);
      this.shadowGenerator.depthClamp = !profile.contactHardeningShadows;
      this.shadowGenerator.useContactHardeningShadow =
        profile.contactHardeningShadows;
      this.shadowGenerator.usePercentageCloserFiltering =
        !profile.contactHardeningShadows;
      this.shadowGenerator.filteringQuality = shadowFiltering(
        profile.shadowFiltering
      );
    }
    this.renderTopologyInitialized = true;
    this.shadowGenerator.shadowMaxZ = profile.shadowMaxDistance;
    this.shadowGenerator.cascadeBlendPercentage = profile.shadowCascadeBlend;
    this.shadowGenerator.darkness = profile.shadowDarkness;
    this.scene.environmentIntensity = profile.environmentIntensity;
    this.applySsao(profile);
    this.publishDiagnostics();
  }

  private applySsao(profile: RenderQualityProfile): void {
    if (!shouldEnableSsao(this.backend, profile, SSAO2RenderingPipeline.IsSupported)) {
      this.ssao?.dispose();
      this.ssao = undefined;
      this.ssaoRatio = 0;
      return;
    }
    if (this.ssao && this.ssaoRatio === profile.ssaoRatio) {
      this.ssao.samples = profile.ssaoSamples;
      return;
    }

    this.ssao?.dispose();
    this.ssao = new SSAO2RenderingPipeline(
      "teyvat-ssao",
      this.scene,
      { ssaoRatio: profile.ssaoRatio, blurRatio: 0.5 },
      [this.camera]
    );
    this.ssaoRatio = profile.ssaoRatio;
    this.ssao.totalStrength = 0.38;
    this.ssao.radius = 0.26;
    this.ssao.maxZ = 64;
    this.ssao.minZAspect = 0.05;
    this.ssao.base = 0.45;
    this.ssao.samples = profile.ssaoSamples;
    this.ssao.expensiveBlur = false;
    this.ssao.bilateralSamples = 8;
    this.ssao.bilateralSoften = 0.6;
    this.ssao.bilateralTolerance = 0.4;
  }

  private publishDiagnostics(): void {
    const diagnostics = this.diagnostics;
    this.canvas.dataset.skyAsset = diagnostics.sky;
    this.canvas.dataset.skyMaterial = "background";
    this.canvas.dataset.characterOutline = String(diagnostics.characterOutline);
    this.canvas.dataset.characterEmissive = String(diagnostics.characterEmissive);
    this.canvas.dataset.shadowCasters = String(diagnostics.shadowCasters);
    this.canvas.dataset.shadowTechnique = diagnostics.shadowTechnique;
    this.canvas.dataset.shadowDistance = String(diagnostics.shadowDistance);
    this.canvas.dataset.lightRig = diagnostics.lightRig;
    this.canvas.dataset.environmentLighting = diagnostics.environmentLighting;
    this.canvas.dataset.environmentReady = String(diagnostics.environmentReady);
    this.canvas.dataset.ssao = String(diagnostics.ssao);
    this.canvas.dataset.renderBackend = this.backend;
    this.canvas.dataset.renderTargetPolicy =
      this.backend === "WebGPU" ? "stable-after-init" : "adaptive";
    this.canvas.dataset.ssaoPolicy = diagnostics.ssao
      ? "enabled"
      : "disabled-render-stability";
    this.canvas.dataset.worldRegion = this.region;
  }
}

export function shouldEnableSsao(
  backend: "WebGPU" | "WebGL 2",
  profile: RenderQualityProfile,
  supported: boolean
): boolean {
  return backend === "WebGL 2" && profile.ssaoEnabled && supported;
}

export function shouldUseHdr(backend: "WebGPU" | "WebGL 2"): boolean {
  // WebGPU keeps the stable LDR post-process path. HDR render targets combined
  // with dynamic cascades caused a delayed black swap chain on affected GPUs.
  return backend === "WebGL 2";
}

export function shouldReconfigureRenderTargets(
  backend: "WebGPU" | "WebGL 2",
  initialized: boolean
): boolean {
  return backend === "WebGL 2" || !initialized;
}

export function shadowTechnique(
  profile: RenderQualityProfile
): "pcf" | "pcss" {
  return profile.contactHardeningShadows ? "pcss" : "pcf";
}

export function configureCharacterRendering(meshes: AbstractMesh[]): CharacterRenderState {
  const materials = new Set(meshes.map((mesh) => mesh.material).filter(Boolean));
  let emissive = false;

  materials.forEach((material) => {
    if (material instanceof StandardMaterial) {
      material.maxSimultaneousLights = 4;
      return;
    }
    if (!(material instanceof PBRMaterial)) return;
    material.emissiveTexture = null;
    material.emissiveColor = Color3.Black();
    material.emissiveIntensity = 0;
    material.metallic = 0;
    material.roughness = 0.72;
    material.directIntensity = 1;
    material.environmentIntensity = 0.85;
    material.specularIntensity = 0.25;
    material.maxSimultaneousLights = 4;
    material.enableSpecularAntiAliasing = true;
    material.useHorizonOcclusion = true;
    material.useRadianceOcclusion = true;
    if (material.albedoTexture instanceof Texture) {
      material.albedoTexture.gammaSpace = true;
      material.albedoTexture.anisotropicFilteringLevel = 8;
      material.albedoTexture.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
    }
    emissive ||=
      Boolean(material.emissiveTexture) ||
      material.emissiveColor.r > 0 ||
      material.emissiveColor.g > 0 ||
      material.emissiveColor.b > 0;
  });

  const meshSources = meshes.filter((mesh): mesh is Mesh => mesh instanceof Mesh);
  const scene = meshSources[0]?.getScene();
  const outlineMaterial = scene
    ? createCharacterOutlineMaterial(scene)
    : undefined;
  const outlineMeshes: Mesh[] = [];

  meshSources.forEach((mesh, index) => {
    mesh.receiveShadows = true;
    mesh.renderOutline = false;
    if (!outlineMaterial) return;
    const outline = mesh.clone(`aether-outline-${index}`, mesh.parent, true);
    outline.material = outlineMaterial;
    outline.skeleton = mesh.skeleton;
    outline.scaling.copyFrom(mesh.scaling).scaleInPlace(1.015);
    outline.isPickable = false;
    outline.receiveShadows = false;
    outline.renderOutline = false;
    outlineMeshes.push(outline);
  });

  return {
    outline: outlineMeshes.length > 0,
    emissive,
    outlineMeshes,
    outlineMaterial
  };
}

interface CharacterRenderState {
  outline: boolean;
  emissive: boolean;
  outlineMeshes: Mesh[];
  outlineMaterial?: StandardMaterial;
}

function createCharacterOutlineMaterial(scene: Scene): StandardMaterial {
  const material = new StandardMaterial("aether-outline-material", scene);
  const outlineColor = new Color3(0.012, 0.015, 0.022);
  material.diffuseColor = outlineColor;
  material.emissiveColor = outlineColor;
  material.specularColor = Color3.Black();
  material.disableLighting = true;
  material.backFaceCulling = true;
  // Draw only the back faces of the slightly enlarged clone. Relying on the
  // winding order alone made some glTF primitives render their whole front
  // surface black instead of producing a silhouette.
  material.cullBackFaces = false;
  material.sideOrientation = Material.CounterClockWiseSideOrientation;
  return material;
}

function configureWorldMaterials(
  meshes: AbstractMesh[],
  preserveEmissive = false
): void {
  const materials = new Set(meshes.map((mesh) => mesh.material).filter(Boolean));
  materials.forEach((material) => {
    if (material instanceof StandardMaterial) {
      material.maxSimultaneousLights = 4;
      return;
    }
    if (!(material instanceof PBRMaterial)) return;
    if (preserveEmissive && material.emissiveTexture) {
      material.emissiveIntensity = 0.32;
    } else {
      material.emissiveTexture = null;
      material.emissiveColor = Color3.Black();
      material.emissiveIntensity = 0;
    }
    material.directIntensity = 1;
    material.environmentIntensity = 0.82;
    material.specularIntensity = 0.35;
    material.maxSimultaneousLights = 4;
    material.enableSpecularAntiAliasing = true;
    material.useHorizonOcclusion = true;
    material.useRadianceOcclusion = true;
    if (material.albedoTexture instanceof Texture) {
      material.albedoTexture.gammaSpace = true;
      material.albedoTexture.anisotropicFilteringLevel = 4;
      material.albedoTexture.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
    }
  });
}

function createSky(scene: Scene, panorama?: Texture): Mesh {
  const sky = MeshBuilder.CreateSphere(
    "atmosphere",
    { diameter: 800, segments: panorama ? 48 : 24, sideOrientation: Mesh.BACKSIDE },
    scene
  );
  const material = new BackgroundMaterial("atmosphere-material", scene);
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.useRGBColor = true;
  material.primaryColor = panorama ? Color3.White() : new Color3(0.48, 0.78, 0.96);
  material.primaryColorShadowLevel = 1;
  material.primaryColorHighlightLevel = 1;
  material.reflectionTexture = null;
  material.reflectionAmount = 0;
  material.shadowLevel = 1;
  material.opacityFresnel = false;

  if (panorama) {
    panorama.coordinatesMode = Texture.EXPLICIT_MODE;
    panorama.wrapU = Texture.WRAP_ADDRESSMODE;
    panorama.wrapV = Texture.CLAMP_ADDRESSMODE;
    panorama.uScale = -1;
    panorama.uOffset = 1;
    panorama.gammaSpace = true;
    material.diffuseTexture = panorama;
  }

  sky.material = material;
  sky.position.y = -25;
  sky.isPickable = false;
  sky.infiniteDistance = true;
  sky.applyFog = false;
  sky.alwaysSelectAsActiveMesh = true;
  return sky;
}

function createEnvironmentLighting(
  scene: Scene,
  panorama: Texture,
  onReady: () => void
): EquiRectangularCubeTexture | undefined {
  if (!panorama.url) return undefined;
  const environment = new EquiRectangularCubeTexture(
    panorama.url,
    scene,
    256,
    false,
    false,
    onReady,
    (message, error) => {
      console.warn(
        "Éclairage d’environnement indisponible; le rig hémisphérique reste actif.",
        message,
        error
      );
    },
    true,
    32
  );
  environment.lodGenerationScale = 0.8;
  environment.lodGenerationOffset = 0;
  return environment;
}

function createLaunchClouds(
  scene: Scene,
  atlas?: Texture
): { root: TransformNode; material: StandardMaterial } {
  const root = new TransformNode("launch-cloud-root", scene);
  const material = new StandardMaterial("launch-cloud-material", scene);
  material.disableLighting = true;
  material.emissiveColor = Color3.White();
  material.diffuseColor = Color3.White();
  material.specularColor = Color3.Black();
  material.backFaceCulling = false;
  material.useAlphaFromDiffuseTexture = true;
  material.alpha = 0;
  if (atlas) {
    const texture = atlas.clone();
    texture.hasAlpha = true;
    texture.uScale = 0.5;
    texture.vScale = 0.5;
    material.diffuseTexture = texture;
    material.opacityTexture = texture;
  } else {
    const texture = new DynamicTexture("launch-cloud-fallback", 128, scene, false);
    const context = texture.getContext();
    const gradient = context.createRadialGradient(64, 64, 8, 64, 64, 62);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.45, "rgba(248,252,255,.92)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
    texture.hasAlpha = true;
    texture.update();
    material.diffuseTexture = texture;
    material.opacityTexture = texture;
  }
  for (let index = 0; index < 28; index += 1) {
    const cloud = MeshBuilder.CreatePlane(
      `launch-cloud-${index}`,
      { width: 16 + (index % 5) * 4, height: 8 + (index % 4) * 2.5 },
      scene
    );
    cloud.parent = root;
    const angle = index * 2.39996;
    const radius = 5 + (index % 7) * 2.4;
    cloud.position.set(
      Math.cos(angle) * radius,
      -6 + (index % 8) * 1.8,
      Math.sin(angle) * radius
    );
    cloud.rotation.z = angle * 0.37;
    cloud.billboardMode = Mesh.BILLBOARDMODE_ALL;
    cloud.material = material;
    cloud.isPickable = false;
    cloud.applyFog = false;
  }
  root.setEnabled(false);
  return { root, material };
}

function shadowFiltering(quality: ShadowFilteringQuality): number {
  if (quality === "high") return CascadedShadowGenerator.QUALITY_HIGH;
  if (quality === "low") return CascadedShadowGenerator.QUALITY_LOW;
  return CascadedShadowGenerator.QUALITY_MEDIUM;
}
