import type { BootProgress } from "../core/contracts";

const ELEMENTS = [
  ["anemo", "◌"],
  ["geo", "◇"],
  ["electro", "ϟ"],
  ["dendro", "❧"],
  ["hydro", "◉"],
  ["pyro", "♢"],
  ["cryo", "❄"]
] as const;

export class LoadingScreen {
  private readonly root: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly value: HTMLElement;
  private readonly tip: HTMLElement;

  public constructor() {
    this.root = required("loading-screen");
    this.bar = required("loading-bar");
    this.value = required("loading-value");
    this.tip = required("loading-tip");
    const runes = required("loading-runes");
    runes.innerHTML = ELEMENTS.map(
      ([element, glyph]) => `<span class="loading-rune loading-rune--${element}">${glyph}</span>`
    ).join("");
  }

  public update(progress: BootProgress): void {
    const ratio = Math.max(0, Math.min(1, progress.ratio));
    this.bar.style.transform = `scaleX(${ratio})`;
    this.value.textContent = `${Math.round(ratio * 100)}%`;
    this.tip.textContent = progress.label;
    this.root.style.setProperty("--load-ratio", ratio.toString());
  }

  public async hide(): Promise<void> {
    this.root.classList.add("loading-screen--leaving");
    await new Promise((resolve) => window.setTimeout(resolve, 750));
    this.root.hidden = true;
  }
}

function required(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément UI manquant: #${id}`);
  return element;
}

