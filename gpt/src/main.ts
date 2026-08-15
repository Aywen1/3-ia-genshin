import { Scene } from "@babylonjs/core";
import "./style.css";
import {
  loadManifest,
  loadRuntimeAssetPhase,
  loadRuntimeAssets
} from "./core/assets";
import { AudioSystem } from "./core/audio";
import { createBestEngine } from "./core/engine";
import type { BootProgress } from "./core/contracts";
import { Game } from "./game/Game";
import { DebugPanel } from "./ui/DebugPanel";
import { CinematicOverlay } from "./ui/CinematicOverlay";
import { AudioMixer } from "./ui/AudioMixer";
import { Hud } from "./ui/Hud";
import { LoadingScreen } from "./ui/LoadingScreen";
import { PlayGate } from "./ui/PlayGate";
import { QuestEnding } from "./ui/QuestEnding";

async function bootstrap(): Promise<void> {
  const app = document.getElementById("app");
  if (!(app instanceof HTMLElement)) throw new Error("Conteneur de jeu introuvable.");
  const canvas = document.getElementById("game-canvas");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Canvas de jeu introuvable.");

  const loading = new LoadingScreen();
  const hud = new Hud();
  const debug = new DebugPanel();
  const cinematic = new CinematicOverlay();
  const playGate = new PlayGate(app, canvas);
  const questEnding = new QuestEnding();
  loading.update(progress(0.02, "Initialisation du moteur graphique"));

  const selection = await createBestEngine(canvas);
  const scene = new Scene(selection.engine);
  loading.update(progress(0.07, `${selection.backend} prêt`));

  const manifest = await loadManifest();
  const assets = await loadRuntimeAssets(scene, manifest, (assetProgress) => {
    loading.update({
      ...assetProgress,
      ratio: 0.08 + assetProgress.ratio * 0.78
    });
  });

  if (assets.failed.length > 0) {
    console.info(`Assets en fallback: ${assets.failed.join(", ")}`);
  }
  const audio = new AudioSystem(assets);
  const audioMixer = new AudioMixer(audio);
  const endingVideo = document.getElementById("quest-ending-video");
  if (endingVideo instanceof HTMLVideoElement) {
    audio.routeMediaElement(endingVideo, "sfx");
  }
  loading.update(progress(0.89, "Façonnage des collines de Mondstadt"));
  let snezhnayaAssetsPromise: Promise<void> | undefined;
  let questCoreAssetsPromise: Promise<void> | undefined;
  let questFinaleAssetsPromise: Promise<void> | undefined;
  const prepareQuestCore = (): Promise<void> => {
    questCoreAssetsPromise ??= loadRuntimeAssetPhase(
      scene,
      manifest,
      assets,
      "quest-core"
    );
    return questCoreAssetsPromise;
  };
  const prepareQuestFinale = (): Promise<void> => {
    questFinaleAssetsPromise ??= loadRuntimeAssetPhase(
      scene,
      manifest,
      assets,
      "quest-finale"
    );
    return questFinaleAssetsPromise;
  };
  const prepareSnezhnayaAssets = (): Promise<void> => {
    snezhnayaAssetsPromise ??= Promise.all([
      loadRuntimeAssetPhase(
        scene,
        manifest,
        assets,
        "snezhnaya",
        (phaseProgress) => {
          canvas.dataset.snezhnayaAssetProgress = phaseProgress.ratio.toFixed(3);
          canvas.dataset.snezhnayaAssetLabel = phaseProgress.label;
        }
      ),
      prepareQuestCore(),
      prepareQuestFinale()
    ]).then(() => undefined);
    return snezhnayaAssetsPromise;
  };

  const game = await Game.create({
    engine: selection.engine,
    scene,
    canvas,
    assets,
    audio,
    backend: selection.backend,
    onPlayer: (snapshot) => hud.update(snapshot),
    onDiagnostics: (snapshot) => debug.update(snapshot),
    onRegionChange: (region) => hud.setRegion(region),
    onInteraction: (label) => hud.setInteraction(label),
    onQuest: (snapshot, guidance) => {
      hud.setQuest(snapshot, guidance);
      if (snapshot?.active) void prepareQuestCore();
      if (
        snapshot &&
        ["train_escape", "observatory", "boss", "finale"].includes(snapshot.phase)
      ) {
        void prepareQuestFinale();
      }
    },
    onQuestComplete: () => {
      questEnding.attach(assets.videos.get("quest-finale-cinematic"));
      void questEnding.show();
    },
    prepareSnezhnayaAssets,
    playTransition: () => cinematic.play(),
    finishTransition: () => cinematic.finish(),
    showWhiteout: (opacity) => cinematic.showWhiteout(opacity)
  });
  const transitionVideo = assets.videos.get("frozen-arrival-cinematic");
  cinematic.attach(transitionVideo);
  canvas.dataset.transitionAsset = transitionVideo ? "generated" : "procedural-fallback";

  loading.update(progress(1, "Que le vent vous guide."));
  game.start();
  await loading.hide();
  hud.show();
  playGate.show();

  const resize = (): void => selection.engine.resize();
  window.addEventListener("resize", resize);
  window.addEventListener("beforeunload", () => {
    window.removeEventListener("resize", resize);
    playGate.dispose();
    audioMixer.dispose();
    questEnding.dispose();
    audio.dispose();
    cinematic.dispose();
    game.dispose();
    selection.engine.dispose();
  });
}

function progress(ratio: number, label: string): BootProgress {
  return { ratio, label, loadedBytes: ratio, totalBytes: 1 };
}

void bootstrap().catch((error: unknown) => {
  console.error(error);
  const loading = document.getElementById("loading-screen");
  if (loading) loading.hidden = true;
  const fatal = document.getElementById("fatal-error");
  if (fatal) {
    fatal.hidden = false;
    fatal.innerHTML = `
      <strong>Le monde n’a pas pu être chargé.</strong>
      <span>${error instanceof Error ? error.message : "Erreur inconnue"}</span>
      <button onclick="location.reload()">Réessayer</button>
    `;
  }
});
