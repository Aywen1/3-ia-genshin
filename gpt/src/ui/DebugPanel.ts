import type { DiagnosticsSnapshot } from "../core/contracts";

export class DebugPanel {
  private readonly root: HTMLElement;
  private readonly enabled: boolean;

  public constructor() {
    this.root = document.getElementById("debug-panel") ?? document.createElement("div");
    this.enabled = import.meta.env.DEV && new URLSearchParams(location.search).has("debug");
    this.root.hidden = !this.enabled;
  }

  public update(snapshot: DiagnosticsSnapshot): void {
    if (!this.enabled) return;
    this.root.innerHTML = `
      <b>${snapshot.engine}</b>
      <span>${snapshot.fps.toFixed(0)} FPS · ${snapshot.frameMs.toFixed(1)} ms</span>
      <span>${snapshot.drawCalls} draws · ${snapshot.activeMeshes} meshes</span>
      <span>${Math.round(snapshot.totalVertices / 1000)}k vertices</span>
      <span>${snapshot.quality} · scale ${snapshot.hardwareScale.toFixed(2)}</span>
      <span>${snapshot.lightRig} · ${snapshot.environmentLighting} ${snapshot.environmentReady ? "ready" : "loading"}</span>
      <span>sky ${snapshot.sky} · SSAO ${snapshot.ssao ? "on" : "off"}</span>
      <span>${snapshot.shadowTechnique.toUpperCase()} ${snapshot.shadowDistance}m</span>
      <span>${snapshot.shadowCasters} shadow casters</span>
      <span>outline ${snapshot.characterOutline ? "on" : "off"} · runtime GLB only</span>
      <span>${snapshot.activeWorldSectors} sectors · ${snapshot.activeDecor} decor</span>
      <span>${snapshot.activeFauna} fauna · ${snapshot.birds} birds · ${snapshot.particles} particles</span>
      <span>audio ${snapshot.audioState} · ${snapshot.audioVoices} voices · ${snapshot.audioLoops} loops</span>
      <span>${(snapshot.audioDecodedBytes / 1048576).toFixed(1)} MB decoded · ${snapshot.audioRejectedEvents} rejected</span>
    `;
  }
}
