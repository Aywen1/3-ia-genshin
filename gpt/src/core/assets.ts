import { SceneLoader, Texture } from "@babylonjs/core";
import type { Scene } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type {
  AssetPhase,
  AssetManifest,
  AssetManifestEntry,
  BootProgress,
  RuntimeAssets
} from "./contracts";

export async function loadManifest(): Promise<AssetManifest> {
  const response = await fetch("/assets/manifest.json", { cache: "no-cache" });
  if (!response.ok) {
    throw new Error(`Manifest introuvable (${response.status})`);
  }
  return (await response.json()) as AssetManifest;
}

function splitAssetPath(path: string): { rootUrl: string; fileName: string } {
  const index = path.lastIndexOf("/");
  return {
    rootUrl: path.slice(0, index + 1),
    fileName: path.slice(index + 1)
  };
}

async function loadTexture(scene: Scene, entry: AssetManifestEntry): Promise<Texture> {
  return await new Promise<Texture>((resolve, reject) => {
    const texture = new Texture(
      entry.runtimePath,
      scene,
      false,
      true,
      Texture.TRILINEAR_SAMPLINGMODE,
      () => resolve(texture),
      (_message, error) => reject(error ?? new Error(`Texture invalide: ${entry.id}`))
    );
  });
}

async function preloadUiImage(entry: AssetManifestEntry): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(`Image UI invalide: ${entry.id}`));
    image.src = entry.runtimePath;
  });
}

async function preloadVideo(entry: AssetManifestEntry): Promise<HTMLVideoElement> {
  return await new Promise<HTMLVideoElement>((resolve, reject) => {
    const video = document.createElement("video");
    let timeout = window.setTimeout(() => {
      timeout = 0;
      cleanup();
      reject(new Error(`Vidéo indisponible: ${entry.id}`));
    }, 20_000);
    const cleanup = (): void => {
      video.removeEventListener("canplaythrough", onReady);
      video.removeEventListener("error", onError);
      if (timeout) window.clearTimeout(timeout);
    };
    const onReady = (): void => {
      cleanup();
      resolve(video);
    };
    const onError = (): void => {
      cleanup();
      reject(new Error(`Vidéo invalide: ${entry.id}`));
    };
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = entry.runtimePath;
    video.addEventListener("canplaythrough", onReady, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.load();
  });
}

async function preloadAudio(entry: AssetManifestEntry): Promise<{
  element: HTMLAudioElement;
  data: ArrayBuffer;
}> {
  const response = await fetch(entry.runtimePath);
  if (!response.ok) {
    throw new Error(`Audio indisponible: ${entry.id} (${response.status})`);
  }
  const element = document.createElement("audio");
  element.preload = "none";
  element.src = entry.runtimePath;
  return { element, data: await response.arrayBuffer() };
}

export async function loadRuntimeAssets(
  scene: Scene,
  manifest: AssetManifest,
  onProgress: (progress: BootProgress) => void
): Promise<RuntimeAssets> {
  const assets: RuntimeAssets = {
    containers: new Map(),
    textures: new Map(),
    videos: new Map(),
    audio: new Map(),
    audioData: new Map(),
    failed: []
  };
  await loadEntries(
    scene,
    manifest,
    assets,
    new Set<AssetPhase>(["critical", "world"]),
    onProgress,
    "Finalisation de la scène"
  );
  return assets;
}

export async function loadRuntimeAssetPhase(
  scene: Scene,
  manifest: AssetManifest,
  assets: RuntimeAssets,
  phase: AssetPhase,
  onProgress: (progress: BootProgress) => void = () => undefined
): Promise<void> {
  await loadEntries(
    scene,
    manifest,
    assets,
    new Set<AssetPhase>([phase]),
    onProgress,
    phase === "snezhnaya"
      ? "La frontière de Snezhnaya est prête"
      : "Phase d’assets prête"
  );
}

async function loadEntries(
  scene: Scene,
  manifest: AssetManifest,
  assets: RuntimeAssets,
  phases: ReadonlySet<AssetPhase>,
  onProgress: (progress: BootProgress) => void,
  completionLabel: string
): Promise<void> {
  const ready = manifest.assets.filter(
    (entry) =>
      entry.status === "ready" &&
      entry.loadPolicy !== "archive" &&
      phases.has(entry.phase) &&
      !hasAsset(assets, entry)
  );
  const totalBytes = Math.max(
    1,
    ready.reduce((sum, entry) => sum + entry.targetBytes, 0)
  );
  let loadedBytes = 0;

  if (ready.length === 0) {
    onProgress({
      ratio: 1,
      label: "Préparation du monde procédural",
      loadedBytes: 1,
      totalBytes: 1
    });
    return;
  }

  const loadEntry = async (entry: AssetManifestEntry): Promise<void> => {
    onProgress({
      ratio: loadedBytes / totalBytes,
      label: `Chargement : ${entry.id}`,
      loadedBytes,
      totalBytes
    });

    try {
      if (entry.kind === "texture") {
        assets.textures.set(entry.id, await loadTexture(scene, entry));
      } else if (entry.kind === "ui") {
        await preloadUiImage(entry);
      } else if (entry.kind === "video") {
        assets.videos.set(entry.id, await preloadVideo(entry));
      } else if (entry.kind === "audio") {
        const loaded = await preloadAudio(entry);
        assets.audio.set(entry.id, loaded.element);
        assets.audioData.set(entry.id, loaded.data);
      } else {
        const { rootUrl, fileName } = splitAssetPath(entry.runtimePath);
        const container = await SceneLoader.LoadAssetContainerAsync(rootUrl, fileName, scene);
        assets.containers.set(entry.id, container);
      }
    } catch (error) {
      assets.failed.push(entry.id);
      console.warn(`Fallback utilisé pour ${entry.id}.`, error);
    } finally {
      loadedBytes += entry.targetBytes;
    }
  };

  if (phases.has("snezhnaya")) {
    const workerCount = Math.min(6, ready.length);
    await Promise.all(
      Array.from({ length: workerCount }, async (_, workerIndex) => {
        for (
          let index = workerIndex;
          index < ready.length;
          index += workerCount
        ) {
          const entry = ready[index];
          if (entry) await loadEntry(entry);
        }
      })
    );
  } else {
    const audioEntries = ready.filter((entry) => entry.kind === "audio");
    const otherEntries = ready.filter((entry) => entry.kind !== "audio");
    await Promise.all([
      (async () => {
        for (const entry of otherEntries) await loadEntry(entry);
      })(),
      Promise.all(
        Array.from(
          { length: Math.min(6, audioEntries.length) },
          async (_, workerIndex) => {
            for (
              let index = workerIndex;
              index < audioEntries.length;
              index += 6
            ) {
              const entry = audioEntries[index];
              if (entry) await loadEntry(entry);
            }
          }
        )
      )
    ]);
  }

  onProgress({
    ratio: 1,
    label: completionLabel,
    loadedBytes: totalBytes,
    totalBytes
  });
}

function hasAsset(assets: RuntimeAssets, entry: AssetManifestEntry): boolean {
  if (entry.kind === "texture") return assets.textures.has(entry.id);
  if (entry.kind === "video") return assets.videos.has(entry.id);
  if (entry.kind === "audio") return assets.audio.has(entry.id);
  if (entry.kind === "ui") return false;
  return assets.containers.has(entry.id);
}
