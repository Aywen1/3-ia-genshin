import type { AudioSettings, AudioSystem } from "../core/audio";

const CONTROLS = [
  ["master", "Général"],
  ["music", "Musique"],
  ["sfx", "Effets"],
  ["ambience", "Ambiances"],
  ["voice", "Voix"],
  ["ui", "Interface"]
] as const;

export class AudioMixer {
  private readonly root: HTMLElement;
  private readonly mute: HTMLButtonElement;
  private readonly unsubscribe: () => void;
  private open = false;

  public constructor(private readonly audio: AudioSystem) {
    this.root = document.createElement("section");
    this.root.className = "audio-mixer";
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-labelledby", "audio-mixer-title");
    this.root.innerHTML = `
      <div class="audio-mixer__panel">
        <span class="audio-mixer__eyebrow">Réglages</span>
        <h2 id="audio-mixer-title">Audio</h2>
        <div class="audio-mixer__controls">
          ${CONTROLS.map(
            ([id, label]) => `
              <label>
                <span>${label}</span>
                <input data-audio-setting="${id}" type="range" min="0" max="100" step="1" value="0">
                <output data-audio-output="${id}">0 %</output>
              </label>
            `
          ).join("")}
        </div>
        <div class="audio-mixer__actions">
          <button data-audio-action="mute" type="button">Couper le son</button>
          <button data-audio-action="reset" type="button">Réinitialiser</button>
          <button data-audio-action="close" type="button">Fermer</button>
        </div>
        <small>F10 · ouvrir ou fermer</small>
      </div>
    `;
    document.getElementById("app")?.append(this.root);
    const mute = this.root.querySelector('[data-audio-action="mute"]');
    if (!(mute instanceof HTMLButtonElement)) {
      throw new Error("Contrôle de mute audio introuvable.");
    }
    this.mute = mute;
    this.root.querySelectorAll<HTMLInputElement>("[data-audio-setting]").forEach(
      (input) => input.addEventListener("input", this.onInput)
    );
    this.root.querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
      button.addEventListener("pointerenter", this.onHover);
      button.addEventListener("click", this.onAction);
    });
    document
      .getElementById("paimon-audio-button")
      ?.addEventListener("click", this.onOpen);
    document.getElementById("audio-gate")?.addEventListener("click", this.onOpen);
    window.addEventListener("keydown", this.onKeyDown);
    this.unsubscribe = audio.subscribe((settings) => this.render(settings));
  }

  public dispose(): void {
    this.unsubscribe();
    this.root.querySelectorAll<HTMLInputElement>("[data-audio-setting]").forEach(
      (input) => input.removeEventListener("input", this.onInput)
    );
    this.root.querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
      button.removeEventListener("pointerenter", this.onHover);
      button.removeEventListener("click", this.onAction);
    });
    document
      .getElementById("paimon-audio-button")
      ?.removeEventListener("click", this.onOpen);
    document.getElementById("audio-gate")?.removeEventListener("click", this.onOpen);
    window.removeEventListener("keydown", this.onKeyDown);
    this.root.remove();
  }

  private readonly onOpen = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    this.setOpen(true);
  };

  private readonly onInput = (event: Event): void => {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) return;
    const setting = input.dataset.audioSetting as
      | Exclude<keyof AudioSettings, "muted">
      | undefined;
    if (!setting) return;
    this.audio.setSetting(setting, Number(input.value) / 100);
    this.audio.play("ui.hover", { entityId: `slider-${setting}` });
  };

  private readonly onHover = (): void => {
    this.audio.play("ui.hover", { entityId: "audio-mixer" });
  };

  private readonly onAction = (event: Event): void => {
    const button = event.currentTarget;
    if (!(button instanceof HTMLButtonElement)) return;
    const action = button.dataset.audioAction;
    if (action === "mute") this.audio.toggleMuted();
    if (action === "reset") this.audio.resetSettings();
    if (action === "close") this.setOpen(false);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === "F10") {
      event.preventDefault();
      this.setOpen(!this.open);
    } else if (event.code === "Escape" && this.open) {
      event.preventDefault();
      this.setOpen(false);
    } else if (event.code === "KeyM" && event.altKey) {
      event.preventDefault();
      this.audio.toggleMuted();
    }
  };

  private setOpen(open: boolean): void {
    if (open === this.open) return;
    this.open = open;
    if (open && document.pointerLockElement) document.exitPointerLock();
    this.root.hidden = !open;
    this.root.classList.toggle("audio-mixer--open", open);
    document.body.classList.toggle("audio-settings-open", open);
    this.audio.play(open ? "ui.menu" : "ui.confirm");
    if (open) {
      requestAnimationFrame(() => {
        this.root.querySelector<HTMLInputElement>("input")?.focus();
      });
    }
  }

  private render(settings: AudioSettings): void {
    for (const [id] of CONTROLS) {
      const input = this.root.querySelector<HTMLInputElement>(
        `[data-audio-setting="${id}"]`
      );
      const output = this.root.querySelector<HTMLOutputElement>(
        `[data-audio-output="${id}"]`
      );
      const percentage = Math.round(settings[id] * 100);
      if (input) input.value = String(percentage);
      if (output) output.value = `${percentage} %`;
    }
    this.mute.textContent = settings.muted ? "Rétablir le son" : "Couper le son";
    this.mute.classList.toggle("is-muted", settings.muted);
  }
}
