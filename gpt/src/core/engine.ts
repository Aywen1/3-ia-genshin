import { Engine, MeshoptCompression, WebGPUEngine } from "@babylonjs/core";
import type { EngineSelection } from "./contracts";

export async function createBestEngine(canvas: HTMLCanvasElement): Promise<EngineSelection> {
  MeshoptCompression.Configuration = {
    decoder: { url: "/decoders/meshopt_decoder.js" }
  };

  if ("gpu" in navigator) {
    try {
      const webgpu = new WebGPUEngine(canvas, {
        adaptToDeviceRatio: true,
        antialias: true,
        powerPreference: "high-performance"
      });
      await webgpu.initAsync();
      // This world changes visibility, thin-instance counts and post-process
      // state at runtime. Non-compatibility mode requires stricter render
      // bundle invariants and can leave the swap chain black on some adapters.
      webgpu.compatibilityMode = true;
      return { engine: webgpu, backend: "WebGPU" };
    } catch (error) {
      console.warn("WebGPU indisponible, repli WebGL 2.", error);
    }
  }

  const webgl = new Engine(
    canvas,
    true,
    {
      adaptToDeviceRatio: true,
      antialias: true,
      preserveDrawingBuffer: false,
      stencil: true,
      powerPreference: "high-performance",
      disableWebGL2Support: false
    },
    true
  );
  return { engine: webgl, backend: "WebGL 2" };
}
