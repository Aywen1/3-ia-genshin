import { QUEST_SAVE_KEY } from "../game/quest";

export class QuestEnding {
  private readonly root: HTMLElement;
  private readonly replay: HTMLButtonElement;
  private readonly video: HTMLVideoElement;

  public constructor() {
    this.root = required("quest-ending");
    const replay = document.getElementById("quest-replay");
    if (!(replay instanceof HTMLButtonElement)) {
      throw new Error("Bouton de replay de quête manquant");
    }
    this.replay = replay;
    const video = document.getElementById("quest-ending-video");
    if (!(video instanceof HTMLVideoElement)) {
      throw new Error("Lecteur de cinématique de quête manquant");
    }
    this.video = video;
    this.video.addEventListener("ended", this.onVideoEnded);
    this.replay.addEventListener("click", this.onReplay);
  }

  public attach(source?: HTMLVideoElement): void {
    this.video.src = source?.currentSrc || source?.src || "";
    this.root.classList.toggle("quest-ending--generated", Boolean(this.video.src));
  }

  public async show(): Promise<void> {
    if (document.pointerLockElement) document.exitPointerLock();
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
    this.root.hidden = false;
    if (this.video.src) {
      this.root.classList.add("quest-ending--playing");
      this.video.currentTime = 0;
      this.video.muted = false;
      await this.video.play().catch(() => {
        this.root.classList.remove("quest-ending--playing");
      });
    }
    requestAnimationFrame(() => this.root.classList.add("quest-ending--visible"));
    this.replay.focus();
  }

  public dispose(): void {
    this.video.removeEventListener("ended", this.onVideoEnded);
    this.replay.removeEventListener("click", this.onReplay);
  }

  private readonly onVideoEnded = (): void => {
    this.root.classList.remove("quest-ending--playing");
  };

  private readonly onReplay = (): void => {
    try {
      localStorage.removeItem(QUEST_SAVE_KEY);
    } catch {
      // Reloading still restarts the in-memory experience when storage is unavailable.
    }
    location.reload();
  };
}

function required(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLElement)) throw new Error(`Élément #${id} manquant`);
  return element;
}
