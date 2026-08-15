export class PlayGate {
  private readonly root: HTMLButtonElement;
  private readonly title: HTMLElement;
  private readonly copy: HTMLElement;
  private readonly audioGate: HTMLButtonElement | null;
  private hasJoined = false;
  private requesting = false;

  public constructor(
    private readonly fullscreenTarget: HTMLElement,
    private readonly canvas: HTMLCanvasElement
  ) {
    this.root = requiredButton("play-gate");
    this.title = required("play-gate-title");
    this.copy = required("play-gate-copy");
    const audioGate = document.getElementById("audio-gate");
    this.audioGate =
      audioGate instanceof HTMLButtonElement ? audioGate : null;
    this.root.addEventListener("click", this.onActivate);
    document.addEventListener("fullscreenchange", this.onFullscreenChange);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
    document.addEventListener("pointerlockerror", this.onPointerLockError);
  }

  public show(): void {
    this.canvas.dataset.fullscreenEnabled = String(document.fullscreenEnabled);
    this.showPrompt(false);
  }

  public dispose(): void {
    this.root.removeEventListener("click", this.onActivate);
    document.removeEventListener("fullscreenchange", this.onFullscreenChange);
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
    document.removeEventListener("pointerlockerror", this.onPointerLockError);
  }

  private readonly onActivate = (): void => {
    if (this.requesting) return;
    this.requesting = true;
    this.root.classList.add("play-gate--requesting");
    this.canvas.focus();

    if (document.fullscreenElement === this.fullscreenTarget) {
      this.requestPointerLock();
      return;
    }

    try {
      const fullscreenRequest = this.fullscreenTarget.requestFullscreen({
        navigationUI: "hide"
      });
      void fullscreenRequest.catch((error: unknown) => {
        this.canvas.dataset.fullscreenError = message(error);
        this.requestPointerLock();
      });
    } catch (error) {
      this.canvas.dataset.fullscreenError = message(error);
      this.requestPointerLock();
    }
  };

  private readonly onFullscreenChange = (): void => {
    if (this.requesting && document.fullscreenElement === this.fullscreenTarget) {
      this.requestPointerLock();
    }
  };

  private readonly onPointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.canvas;
    this.canvas.dataset.pointerLocked = String(locked);

    if (locked) {
      this.hasJoined = true;
      this.requesting = false;
      this.root.classList.remove("play-gate--requesting");
      this.root.hidden = true;
      if (this.audioGate) this.audioGate.hidden = true;
      return;
    }

    if (this.hasJoined && !this.requesting) this.showPrompt(true);
  };

  private readonly onPointerLockError = (): void => {
    this.canvas.dataset.pointerLockError = "pointerlockerror event";
    this.showPrompt(this.hasJoined);
  };

  private requestPointerLock(): void {
    try {
      const pointerLockRequest = this.canvas.requestPointerLock();
      if (pointerLockRequest) {
        void pointerLockRequest.catch((error: unknown) => {
          this.canvas.dataset.pointerLockError = message(error);
          this.showPrompt(this.hasJoined);
        });
      }
    } catch (error) {
      this.canvas.dataset.pointerLockError = message(error);
      this.showPrompt(this.hasJoined);
    }
  }

  private showPrompt(resume: boolean): void {
    this.requesting = false;
    this.root.classList.remove("play-gate--requesting");
    this.title.textContent = resume ? "Cliquer pour reprendre" : "Cliquer pour rejoindre";
    this.copy.textContent = resume
      ? "La souris contrôlera de nouveau la caméra"
      : "Plein écran · souris pour orienter la caméra";
    this.root.hidden = false;
    if (this.audioGate) this.audioGate.hidden = false;
    this.root.focus();
  }
}

function required(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément UI manquant: #${id}`);
  return element;
}

function requiredButton(id: string): HTMLButtonElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLButtonElement)) {
    throw new Error(`Bouton UI manquant: #${id}`);
  }
  return element;
}

function message(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
