const CINEMATIC_DURATION_MS = 3000;
const VIDEO_READY_TIMEOUT_MS = 5000;

export class CinematicOverlay {
  private readonly root: HTMLElement;
  private readonly video: HTMLVideoElement;
  private readonly white: HTMLElement;
  private source?: HTMLVideoElement;
  private running?: Promise<void>;

  public constructor() {
    this.root = required("world-transition");
    this.video = requiredVideo("world-transition-video");
    this.white = required("world-transition").querySelector(
      ".world-transition__white"
    ) as HTMLElement;
    if (!this.white) throw new Error("Voile de transition introuvable.");
  }

  public attach(source?: HTMLVideoElement): void {
    this.source = source;
    if (source?.currentSrc || source?.src) {
      this.video.src = source.currentSrc || source.src;
      this.video.muted = true;
      this.video.playsInline = true;
      this.video.preload = "auto";
      this.video.load();
    }
  }

  public showWhiteout(opacity: number): void {
    this.root.hidden = false;
    this.root.setAttribute("aria-hidden", "false");
    this.root.classList.add("world-transition--visible");
    this.root.style.setProperty(
      "--transition-white",
      String(Math.max(0, Math.min(1, opacity)))
    );
  }

  public play(): Promise<void> {
    if (this.running) return this.running;
    this.running = this.playOnce().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  public async finish(): Promise<void> {
    if (this.running) await this.running;
    this.root.classList.add("world-transition--leaving");
    await wait(180);
    this.root.hidden = true;
    this.root.setAttribute("aria-hidden", "true");
    this.root.classList.remove(
      "world-transition--visible",
      "world-transition--playing",
      "world-transition--video",
      "world-transition--fallback",
      "world-transition--leaving"
    );
    this.root.style.setProperty("--transition-white", "1");
  }

  public dispose(): void {
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
  }

  private async playOnce(): Promise<void> {
    this.showWhiteout(1);
    this.root.classList.add("world-transition--playing");
    this.root.dataset.playback = "pending";
    let played = false;
    if (this.source || this.video.src) {
      try {
        await waitForVideoReady(this.video);
        this.video.currentTime = 0;
        const sourceDuration =
          Number.isFinite(this.video.duration) && this.video.duration > 0
            ? this.video.duration
            : this.source?.duration;
        const playbackRate =
          sourceDuration && Number.isFinite(sourceDuration)
            ? Math.max(0.5, Math.min(4, sourceDuration / (CINEMATIC_DURATION_MS / 1000)))
            : 1;
        this.video.defaultPlaybackRate = playbackRate;
        this.video.playbackRate = playbackRate;
        await this.video.play();
        played = true;
        this.root.dataset.playback = "video";
        this.root.classList.add("world-transition--video");
        requestAnimationFrame(() => {
          this.root.style.setProperty("--transition-white", "0");
        });
      } catch (error) {
        console.warn("Vidéo indisponible; cinématique temps réel de secours.", error);
      }
    }
    if (!played) {
      this.root.dataset.playback = "fallback";
      this.root.classList.add("world-transition--fallback");
      requestAnimationFrame(() => {
        this.root.style.setProperty("--transition-white", "0");
      });
    }
    await wait(CINEMATIC_DURATION_MS);
    if (played) this.video.pause();
    this.root.style.setProperty("--transition-white", "1");
    await wait(180);
    this.root.classList.remove(
      "world-transition--playing",
      "world-transition--video",
      "world-transition--fallback"
    );
  }
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function waitForVideoReady(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return;
  await new Promise<void>((resolve, reject) => {
    let timeout = window.setTimeout(() => {
      timeout = 0;
      cleanup();
      reject(new Error("La vidéo de transition n'est pas devenue lisible à temps."));
    }, VIDEO_READY_TIMEOUT_MS);
    const cleanup = (): void => {
      video.removeEventListener("loadeddata", onReady);
      video.removeEventListener("canplay", onReady);
      video.removeEventListener("error", onError);
      if (timeout) window.clearTimeout(timeout);
    };
    const onReady = (): void => {
      cleanup();
      resolve();
    };
    const onError = (): void => {
      cleanup();
      reject(new Error("La vidéo de transition est invalide."));
    };
    video.addEventListener("loadeddata", onReady, { once: true });
    video.addEventListener("canplay", onReady, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.load();
  });
}

function required(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLElement)) {
    throw new Error(`Élément #${id} introuvable.`);
  }
  return element;
}

function requiredVideo(id: string): HTMLVideoElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLVideoElement)) {
    throw new Error(`Vidéo #${id} introuvable.`);
  }
  return element;
}
