import type {
  PlayerSnapshot,
  QuestGuidanceScreen,
  QuestSnapshot,
  WorldRegion
} from "../core/contracts";

const icon = (name: string): string => {
  const icons: Record<string, string> = {
    paimon: `
      <path d="M18 9.5l2-5 4 2.4 4-2.4 2 5-4.3-.8L24 12l-1.7-3.3z"/>
      <path d="M14.5 15.5c4-7.4 15-7.4 19 0l-2.2 13.3H16.7z"/>
      <circle cx="24" cy="20.5" r="7.2"/>
      <path d="M16.5 19l-7 4.5 5.2 2.2-7.2 7.8 10.8-2.7L24 39l5.7-8.2 10.8 2.7-7.2-7.8 5.2-2.2-7-4.5c-1.1 7.4-3.5 11.1-7.5 11.1S17.6 26.4 16.5 19z"/>
      <path d="M18.2 39.2c1.7-4 9.9-4 11.6 0"/>
    `,
    eye: `
      <path d="M5 24s7-11.5 19-11.5S43 24 43 24s-7 11.5-19 11.5S5 24 5 24z"/>
      <circle cx="24" cy="24" r="6.3"/><circle cx="24" cy="24" r="2.1"/>
      <path d="M24 5v5M24 38v5M4.5 13l4.3 2.5M39.2 32.5l4.3 2.5M4.5 35l4.3-2.5M39.2 15.5l4.3-2.5"/>
    `,
    waypoint: `
      <circle cx="24" cy="24" r="18.5"/><path d="M24 10l5.2 9 8.8 5-8.8 5L24 38l-5.2-9-8.8-5 8.8-5z"/>
      <circle cx="24" cy="24" r="3.2"/>
    `,
    compass: `
      <circle cx="24" cy="24" r="16.8"/><path d="M24 4.5v7M24 36.5v7M4.5 24h7M36.5 24h7"/>
      <path d="M30.5 13.5L27 27l-9.5 7.5L21 21z"/><path d="M15.5 8.5l3 3M32.5 36.5l3 3"/>
    `,
    event: `
      <path d="M13 39c8.5-5.4 13-14.8 12.7-28.4 7.5 6.5 10.5 13.7 9 21.7"/>
      <path d="M10.7 17.8c4.7 1.1 8.2 4.3 10.5 9.5M7.5 30.7c8.6-.2 14.8 3.7 18.8 11.8"/>
      <path d="M29.5 35c4.7 1 8.3-1 10.8-6"/>
    `,
    wish: `
      <path d="M24 3.5c1.5 10.7 4.8 17.4 17 20.5-12.2 3.1-15.5 9.8-17 20.5C22.5 33.8 19.2 27.1 7 24c12.2-3.1 15.5-9.8 17-20.5z"/>
    `,
    book: `
      <path d="M6.5 10.5c7-2.2 12.8-.5 17.5 4.2v27c-4.7-4.7-10.5-6.4-17.5-4.2z"/>
      <path d="M41.5 10.5c-7-2.2-12.8-.5-17.5 4.2v27c4.7-4.7 10.5-6.4 17.5-4.2z"/>
      <path d="M11 17h8M29 17h8M11 22h8M29 22h8"/>
    `,
    bag: `
      <path d="M9 17.5h30l2 24H7z"/><path d="M16 18v-4.3a8 8 0 0116 0V18"/>
      <path d="M17.5 26.5h13v9h-13zM24 26.5v9"/>
    `,
    profile: `
      <path d="M13 39c1.4-8 6.2-11.8 11-11.8S33.6 31 35 39"/>
      <circle cx="24" cy="17" r="8.2"/><path d="M13 13c3.7-8.3 18.2-8.2 21.7 0-5.7-2-11.4-3.4-21.7 0z"/>
      <path d="M9 39h30"/>
    `,
    quest: `
      <path d="M10 5h28v38l-14-7-14 7z"/><path d="M24 13v12"/><circle cx="24" cy="31" r="1.8"/>
    `,
    food: `
      <path d="M9 31h30M12 31c.8-8.4 5-12.5 12-12.5S35.2 22.6 36 31"/>
      <path d="M24 13v5M20.5 13h7"/><path d="M7 36h34"/>
    `,
    attack: `
      <path d="M32.5 6l9.5-.5-3.4 8.8-19.8 19.8-5.7-5.7z"/>
      <path d="M11 29.5l7.5 7.5M8 35l5 5M14 33l-5.5 5.5"/>
    `,
    skill: `
      <path d="M24 5.5l4.8 11 11.7-2.4-7.2 9.5 7.2 9.5-11.7-2.4L24 41.5l-4.8-10.8-11.7 2.4 7.2-9.5-7.2-9.5 11.7 2.4z"/>
      <path d="M24 14l3.2 6.4 7.3 1.1-5.3 5.1 1.3 7.2L24 30.4l-6.5 3.4 1.3-7.2-5.3-5.1 7.3-1.1z"/>
    `,
    burst: `
      <circle cx="24" cy="24" r="16.5"/><path d="M24 9v8M24 31v8M9 24h8M31 24h8"/>
      <path d="M14 14l5.5 5.5M28.5 28.5L34 34M34 14l-5.5 5.5M19.5 28.5L14 34"/>
    `,
    chat: `
      <path d="M7 10h34v24H19l-8 6v-6H7z"/><circle cx="16" cy="22" r="1.7"/>
      <circle cx="24" cy="22" r="1.7"/><circle cx="32" cy="22" r="1.7"/>
    `
  };
  const atlasCells: Record<string, readonly [number, number]> = {
    paimon: [0, 0],
    eye: [1, 0],
    waypoint: [2, 0],
    compass: [3, 0],
    event: [0, 1],
    wish: [1, 1],
    book: [2, 1],
    bag: [3, 1],
    profile: [0, 2],
    quest: [1, 2],
    food: [2, 2],
    attack: [3, 2],
    skill: [0, 3],
    burst: [1, 3],
    chat: [2, 3]
  };
  const [column, row] = atlasCells[name] ?? atlasCells.wish ?? [1, 1];
  const x = `${(column / 3) * 100}%`;
  const y = `${(row / 3) * 100}%`;
  return `
    <span class="hud-glyph hud-glyph--${name}" style="--icon-x:${x};--icon-y:${y}" aria-hidden="true">
      <svg viewBox="0 0 48 48">${icons[name] ?? icons.wish}</svg>
    </span>
  `;
};

export class Hud {
  private readonly root: HTMLElement;
  private readonly hpFill: HTMLElement;
  private readonly hpText: HTMLElement;
  private readonly stamina: HTMLElement;
  private readonly staminaArc: SVGCircleElement;
  private readonly movementHint: HTMLElement;
  private readonly skillButton: HTMLElement;
  private readonly burstButton: HTMLElement;
  private readonly skillCooldown: HTMLElement;
  private readonly burstCooldown: HTMLElement;
  private readonly burstEnergy: HTMLElement;
  private readonly targetFrame: HTMLElement;
  private readonly targetFill: HTMLElement;
  private readonly targetText: HTMLElement;
  private readonly interactionPrompt: HTMLElement;
  private readonly questTracker: HTMLElement;
  private readonly questObjective: HTMLElement;
  private readonly questProgress: HTMLElement;
  private readonly questGuidance: HTMLElement;
  private readonly questGuidanceLabel: HTMLElement;
  private readonly questGuidanceDistance: HTMLElement;
  private readonly questGuidanceHint: HTMLElement;
  private readonly questWeather: HTMLElement;
  private readonly dialogue: HTMLElement;
  private readonly dialogueSpeaker: HTMLElement;
  private readonly dialogueText: HTMLElement;
  private readonly questBoss: HTMLElement;
  private readonly questBossFill: HTMLElement;
  private readonly questBossPhase: HTMLElement;

  public constructor() {
    this.root = required("hud-root");
    this.root.innerHTML = `
      <div class="hud-vignette"></div>

      <section class="hud-map-zone" aria-label="Carte et menu">
        <button id="paimon-audio-button" class="paimon-button hud-icon-button" aria-label="Réglages audio">${icon("paimon")}</button>
        <div class="minimap" aria-label="Mini-carte de Mondstadt">
          ${minimap()}
          <span class="minimap-north">N</span>
          <i class="minimap-player"></i>
          <i class="minimap-waypoint">◆</i>
        </div>
        <button class="map-pin" aria-label="Point de téléportation">${icon("waypoint")}</button>
        <nav class="map-shortcuts" aria-label="Raccourcis de carte">
          <button class="hud-icon-button" aria-label="Vue élémentaire">${icon("eye")}</button>
          <button class="hud-icon-button" aria-label="Exploration">${icon("waypoint")}</button>
        </nav>
        <div class="quest-marker" aria-label="Quêtes">${icon("quest")}</div>
      </section>

      <nav class="hud-top-actions" aria-label="Actions principales">
        ${topAction("compass", "Expéditions")}
        ${topAction("event", "Événements")}
        ${topAction("wish", "Vœux")}
        ${topAction("book", "Guide de l’aventurier")}
        ${topAction("bag", "Inventaire")}
        ${topAction("profile", "Personnage")}
        <div class="hud-ping" aria-label="Latence réseau"><i></i><b>24 ms</b></div>
      </nav>

      <section class="party-list" aria-label="Groupe">
        ${partyMember("1", "Aether", "71", "anemo", true)}
        ${partyMember("2", "Amber", "20", "pyro", false)}
        ${partyMember("3", "Kaeya", "20", "cryo", false)}
        ${partyMember("4", "Lisa", "20", "electro", false)}
      </section>

      <section class="action-wheel" aria-label="Compétences">
        <button class="ability ability--food is-disabled" aria-label="Gadget indisponible">
          ${icon("food")}<kbd>Z</kbd>
        </button>
        <button class="ability ability--attack" aria-label="Salves de givre">
          ${icon("attack")}<kbd>🖱</kbd>
        </button>
        <button id="skill-button" class="ability ability--skill" aria-label="Pas du Zéro">
          ${icon("skill")}<span id="skill-cooldown" class="ability-cooldown"></span><kbd>E</kbd>
        </button>
        <button id="burst-button" class="ability ability--burst" aria-label="Trône du Blizzard">
          ${icon("burst")}<span id="burst-cooldown" class="ability-cooldown"></span><i id="burst-energy" class="burst-energy"></i><kbd>R</kbd>
        </button>
      </section>

      <section id="quest-tracker" class="quest-tracker" hidden aria-live="polite">
        <span>Quête principale</span>
        <strong>Le Chant de l’Aurore Muette</strong>
        <p id="quest-objective"></p>
        <small id="quest-progress"></small>
      </section>

      <div id="quest-guidance" class="quest-guidance" hidden>
        <i class="quest-guidance__arrow" aria-hidden="true"></i>
        <span class="quest-guidance__copy">
          <strong id="quest-guidance-label"></strong>
          <span id="quest-guidance-distance"></span>
          <small id="quest-guidance-hint"></small>
        </span>
      </div>

      <div id="quest-weather" class="quest-weather" hidden>
        <kbd>C</kbd>
        <span>Prisme · <b>Ciel clair</b></span>
      </div>

      <section id="quest-dialogue" class="quest-dialogue" hidden aria-live="assertive">
        <strong id="quest-dialogue-speaker"></strong>
        <p id="quest-dialogue-text"></p>
        <small><kbd>F</kbd> Continuer</small>
      </section>

      <section id="quest-boss" class="quest-boss" hidden>
        <span id="quest-boss-phase">Phase I</span>
        <strong>La Cantatrice de Verre</strong>
        <div><i id="quest-boss-fill"></i></div>
      </section>

      <section id="enemy-target" class="enemy-target" aria-label="Cible ennemie" hidden>
        <strong id="enemy-target-name">Ennemi</strong>
        <div class="enemy-health"><i id="enemy-health-fill"></i></div>
        <span id="enemy-health-text"></span>
      </section>

      <section class="player-status" aria-label="État du personnage">
        <div class="level-label">Nv. 20</div>
        <div class="hp-track"><i id="hp-fill"></i></div>
        <div id="hp-text" class="hp-text">2 864 / 2 864</div>
      </section>

      <section id="stamina-widget" class="stamina-widget" aria-label="Endurance">
        <svg viewBox="0 0 64 64">
          <circle class="stamina-bg" cx="32" cy="32" r="24"></circle>
          <circle id="stamina-arc" class="stamina-arc" cx="32" cy="32" r="24"></circle>
        </svg>
      </section>

      <div class="chat-prompt" aria-label="Ouvrir la discussion">
        ${icon("chat")}<kbd>Entrée</kbd>
      </div>
      <div id="movement-hint" class="movement-hint">
        <span><kbd>Z</kbd><kbd>Q</kbd><kbd>S</kbd><kbd>D</kbd> Se déplacer</span>
        <span><kbd>⇧</kbd> Sprinter</span>
        <span><kbd>Espace</kbd> Sauter</span>
        <span><kbd>🖱</kbd> Givre · <kbd>E</kbd> Pas du Zéro · <kbd>R</kbd> Blizzard</span>
        <span><kbd>Tab</kbd> Cibler · <kbd>X</kbd> Lâcher la paroi</span>
      </div>
      <div id="interaction-prompt" class="interaction-prompt" hidden></div>
      <div class="uid">UID: 700028472</div>
    `;
    this.hpFill = required("hp-fill");
    this.hpText = required("hp-text");
    this.stamina = required("stamina-widget");
    const staminaArc = document.getElementById("stamina-arc");
    if (!(staminaArc instanceof SVGCircleElement)) throw new Error("Arc d’endurance manquant");
    this.staminaArc = staminaArc;
    this.movementHint = required("movement-hint");
    this.skillButton = required("skill-button");
    this.burstButton = required("burst-button");
    this.skillCooldown = required("skill-cooldown");
    this.burstCooldown = required("burst-cooldown");
    this.burstEnergy = required("burst-energy");
    this.targetFrame = required("enemy-target");
    this.targetFill = required("enemy-health-fill");
    this.targetText = required("enemy-health-text");
    this.interactionPrompt = required("interaction-prompt");
    this.questTracker = required("quest-tracker");
    this.questObjective = required("quest-objective");
    this.questProgress = required("quest-progress");
    this.questGuidance = required("quest-guidance");
    this.questGuidanceLabel = required("quest-guidance-label");
    this.questGuidanceDistance = required("quest-guidance-distance");
    this.questGuidanceHint = required("quest-guidance-hint");
    this.questWeather = required("quest-weather");
    this.dialogue = required("quest-dialogue");
    this.dialogueSpeaker = required("quest-dialogue-speaker");
    this.dialogueText = required("quest-dialogue-text");
    this.questBoss = required("quest-boss");
    this.questBossFill = required("quest-boss-fill");
    this.questBossPhase = required("quest-boss-phase");
    this.enableGeneratedUiAsset(
      "/assets/runtime/ui/hud-icon-atlas.webp",
      "hud-root--generated-icons"
    );
    this.enableGeneratedUiAsset(
      "/assets/runtime/ui/party-avatar-atlas.webp",
      "hud-root--generated-avatars"
    );
  }

  public show(): void {
    this.root.hidden = false;
    requestAnimationFrame(() => this.root.classList.add("hud-root--visible"));
    window.setTimeout(() => this.movementHint.classList.add("movement-hint--quiet"), 7000);
  }

  public update(player: PlayerSnapshot): void {
    const hpRatio = player.health / player.maxHealth;
    this.hpFill.style.transform = `scaleX(${hpRatio})`;
    this.hpText.textContent = `${format(player.health)} / ${format(player.maxHealth)}`;

    const staminaRatio = player.stamina / player.maxStamina;
    const circumference = 2 * Math.PI * 24;
    this.staminaArc.style.strokeDasharray = `${circumference}`;
    this.staminaArc.style.strokeDashoffset = `${circumference * (1 - staminaRatio)}`;
    this.stamina.classList.toggle("stamina-widget--active", staminaRatio < 0.995);
    this.stamina.classList.toggle("stamina-widget--low", staminaRatio < 0.2);

    const abilities = player.abilities;
    this.skillCooldown.textContent =
      abilities.skillCooldown > 0 ? abilities.skillCooldown.toFixed(1) : "";
    this.burstCooldown.textContent =
      abilities.burstCooldown > 0 ? abilities.burstCooldown.toFixed(1) : "";
    this.skillButton.classList.toggle("ability--cooling", abilities.skillCooldown > 0);
    const energyRatio = abilities.energy / abilities.maxEnergy;
    this.burstEnergy.style.setProperty("--energy", `${energyRatio * 100}%`);
    this.burstButton.classList.toggle(
      "ability--ready",
      energyRatio >= 1 && abilities.burstCooldown === 0
    );

    const canvas = document.getElementById("game-canvas");
    const targetMax = Number(canvas?.dataset.enemyTargetHealth ?? 0);
    const targetId = canvas?.dataset.enemyTargeted ?? "";
    this.targetFrame.hidden = targetId.length === 0;
    if (targetId) {
      const max = targetId.includes("mitachurl")
        ? 3600
        : targetId.includes("pyro-slime")
          ? 900
          : 1400;
      this.targetFill.style.transform = `scaleX(${Math.max(0, targetMax / max)})`;
      this.targetText.textContent = `${format(targetMax)} / ${format(max)}`;
    }
  }

  public setRegion(region: WorldRegion): void {
    this.root.classList.toggle("hud-root--frozen", region === "snezhnaya");
    this.root.classList.toggle("hud-root--snezhnaya", region === "snezhnaya");
    const minimap = this.root.querySelector(".minimap");
    minimap?.setAttribute(
      "aria-label",
      region === "snezhnaya" ? "Carte de Snezhnaya" : "Carte de Mondstadt"
    );
  }

  public setInteraction(label?: string): void {
    this.interactionPrompt.hidden = !label;
    this.interactionPrompt.textContent = label ?? "";
  }

  public setQuest(
    snapshot?: QuestSnapshot,
    guidanceScreen?: QuestGuidanceScreen
  ): void {
    this.questTracker.hidden =
      !snapshot ||
      snapshot.phase === "not_started" ||
      snapshot.phase === "briefing";
    const guidance = snapshot?.guidance;
    this.questGuidance.hidden = !guidance || !guidanceScreen;
    if (!snapshot) {
      this.questWeather.hidden = true;
      this.dialogue.hidden = true;
      this.questBoss.hidden = true;
      return;
    }
    if (guidance && guidanceScreen) {
      this.questGuidance.style.setProperty(
        "--quest-guidance-x",
        `${guidanceScreen.x * 100}%`
      );
      this.questGuidance.style.setProperty(
        "--quest-guidance-y",
        `${guidanceScreen.y * 100}%`
      );
      this.questGuidance.style.setProperty(
        "--quest-guidance-rotation",
        `${guidanceScreen.rotation}deg`
      );
      this.questGuidance.classList.toggle(
        "quest-guidance--onscreen",
        guidanceScreen.onScreen
      );
      this.questGuidanceLabel.textContent = guidance.label;
      this.questGuidanceDistance.textContent =
        `${Math.max(0, Math.round(guidance.distance))} m`;
      this.questGuidanceHint.textContent = guidance.hint ?? "";
      this.questGuidanceHint.hidden = !guidance.hint;
      this.questGuidance.setAttribute(
        "aria-label",
        `${guidance.label}, ${Math.max(0, Math.round(guidance.distance))} mètres${guidance.hint ? `, ${guidance.hint}` : ""}`
      );
    }
    this.questObjective.textContent = snapshot.objective ?? "";
    this.questProgress.textContent =
      snapshot.total > 0 ? `${snapshot.progress} / ${snapshot.total}` : "";
    this.questWeather.hidden = !snapshot.prismUnlocked;
    const weather = snapshot.weather === "whiteout"
      ? "Voile blanc"
      : snapshot.weather === "aurora"
        ? "Aurore"
        : "Ciel clair";
    const weatherLabel = this.questWeather.querySelector("b");
    if (weatherLabel) weatherLabel.textContent = weather;
    this.questWeather.dataset.weather = snapshot.weather;
    this.dialogue.hidden = !snapshot.dialogue;
    if (snapshot.dialogue) {
      this.dialogueSpeaker.textContent = snapshot.dialogue.speaker;
      this.dialogueText.textContent = snapshot.dialogue.text;
    }
    this.questBoss.hidden = !snapshot.boss || snapshot.phase === "finale";
    if (snapshot.boss) {
      this.questBossFill.style.transform =
        `scaleX(${snapshot.boss.health / snapshot.boss.maxHealth})`;
      this.questBossPhase.textContent = `Phase ${roman(snapshot.boss.phase)}`;
    }
  }

  private enableGeneratedUiAsset(path: string, className: string): void {
    const image = new Image();
    image.decoding = "async";
    image.addEventListener(
      "load",
      () => this.root.classList.add(className),
      { once: true }
    );
    image.src = path;
  }
}

function roman(value: number): string {
  return value === 3 ? "III" : value === 2 ? "II" : "I";
}

function topAction(iconName: string, label: string): string {
  return `<button class="top-action is-disabled" aria-label="${label}">${icon(iconName)}</button>`;
}

function partyMember(
  key: string,
  name: string,
  level: string,
  element: string,
  active: boolean
): string {
  return `
    <button class="party-member ${active ? "party-member--active" : "is-disabled"}">
      <span class="party-copy">
        <b>${name}</b>
        <i class="party-health"><i></i></i>
        <small>Nv. ${level}</small>
      </span>
      <i class="element-gem element-gem--${element}">✦</i>
      <span class="party-avatar party-avatar--${name.toLowerCase()}">${portrait(name)}</span>
      <kbd>${key}</kbd>
    </button>
  `;
}

function portrait(name: string): string {
  const palettes: Record<string, { hair: string; shadow: string; coat: string; accent: string }> = {
    Aether: { hair: "#f4d58b", shadow: "#b98b47", coat: "#30363a", accent: "#e5c36b" },
    Amber: { hair: "#4a2621", shadow: "#271517", coat: "#8f302b", accent: "#e7ad67" },
    Kaeya: { hair: "#253d59", shadow: "#172738", coat: "#315d87", accent: "#c5dcea" },
    Lisa: { hair: "#9a7a55", shadow: "#523b36", coat: "#613d76", accent: "#d0a5dc" }
  };
  const palette = palettes[name] ?? {
    hair: "#f4d58b",
    shadow: "#b98b47",
    coat: "#30363a",
    accent: "#e5c36b"
  };
  const accessory =
    name === "Amber"
      ? '<path fill="#8f302b" d="M19 17L14 2l10 10M46 12L57 4l-5 16z"/><path fill="#e7ad67" d="M15 3l6 14M56 5L49 18"/>'
      : name === "Kaeya"
        ? '<path fill="#172738" d="M34 29l15-5-1 7-14 3z"/><path fill="#c5dcea" d="M45 7l12 8-9 2z"/>'
        : name === "Lisa"
          ? '<path fill="#613d76" d="M11 13L35 0l25 14-13 4H18z"/><path fill="#d0a5dc" d="M19 12h34v4H19z"/>'
          : '<path fill="#f4d58b" d="M17 18L8 26l12-3M49 14l13 9-12-2z"/>';
  const atlasCells: Record<string, readonly [number, number]> = {
    Aether: [0, 0],
    Amber: [1, 0],
    Kaeya: [0, 1],
    Lisa: [1, 1]
  };
  const [column, row] = atlasCells[name] ?? atlasCells.Aether ?? [0, 0];
  return `
    <span
      class="party-portrait party-portrait--${name.toLowerCase()}"
      style="--avatar-x:${column * 100}%;--avatar-y:${row * 100}%"
      aria-hidden="true"
    >
      <svg viewBox="0 0 72 72">
        <path fill="${palette.coat}" d="M8 72c1-20 12-28 28-28s27 8 28 28z"/>
        <path fill="#efc8a6" d="M25 38h22v15c-5 7-17 7-22 0z"/>
        <ellipse cx="36" cy="29" rx="16" ry="19" fill="#f2c9a6"/>
        <path fill="${palette.shadow}" d="M19 30C18 10 29 3 43 7c12 3 14 16 10 27-2-9-6-17-13-21-6 7-13 11-21 12z"/>
        <path fill="${palette.hair}" d="M18 25C20 6 35 0 47 8c8 5 10 15 6 25-3-10-7-16-14-20-5 7-12 11-21 12z"/>
        <path fill="${palette.hair}" d="M21 19l-8 12 10-4M45 10l13 10-8-2"/>
        ${accessory}
        <path fill="#45362f" d="M26 31h5v2h-5zM41 31h5v2h-5z"/>
        <path fill="${palette.accent}" d="M18 58l10-7 8 9 8-9 10 7-5 14H23z"/>
      </svg>
    </span>
  `;
}

function minimap(): string {
  return `
    <svg class="minimap-art" viewBox="0 0 220 220" aria-hidden="true">
      <defs>
        <clipPath id="minimap-clip"><circle cx="110" cy="110" r="106"/></clipPath>
        <linearGradient id="minimap-ground" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#58785d"/><stop offset=".52" stop-color="#78915d"/>
          <stop offset="1" stop-color="#455f50"/>
        </linearGradient>
        <filter id="minimap-soft"><feGaussianBlur stdDeviation="1.2"/></filter>
      </defs>
      <g clip-path="url(#minimap-clip)">
        <rect width="220" height="220" fill="url(#minimap-ground)"/>
        <path fill="#6e8955" d="M-8 11l62-23 55 20 12 44-35 25-49-3L6 49z"/>
        <path fill="#8b9d65" d="M113-7l69 6 45 42-9 54-58 8-37-29 14-39z"/>
        <path fill="#647c50" d="M-11 116l52-34 55 13 8 41-33 45-61-10z"/>
        <path fill="#77915d" d="M102 105l52-11 62 29 14 66-51 41-76-19-20-51z"/>
        <path fill="none" stroke="#9c8e65" stroke-width="16" d="M76-17c-3 39 10 51 3 85-5 24-29 36-23 63 6 28 38 36 46 76"/>
        <path fill="none" stroke="#d0c198" stroke-width="9" d="M76-17c-3 39 10 51 3 85-5 24-29 36-23 63 6 28 38 36 46 76"/>
        <path fill="none" stroke="#9c8e65" stroke-width="11" d="M75 69c31 2 37 20 62 25 29 6 51-7 85-2"/>
        <path fill="none" stroke="#d0c198" stroke-width="6" d="M75 69c31 2 37 20 62 25 29 6 51-7 85-2"/>
        <path fill="none" stroke="#5b7a53" stroke-width="2.5" opacity=".8" d="M8 49l35 4 22-25M118 51l36-23 36 11M116 119l26 35 43-12M5 151l40-11 22 32"/>
        <g fill="#304d3e" opacity=".82">
          <circle cx="30" cy="34" r="4"/><circle cx="43" cy="32" r="5"/><circle cx="53" cy="42" r="4"/>
          <circle cx="146" cy="40" r="5"/><circle cx="158" cy="51" r="4"/><circle cx="177" cy="45" r="5"/>
          <circle cx="27" cy="111" r="5"/><circle cx="34" cy="122" r="4"/><circle cx="149" cy="177" r="5"/>
          <circle cx="165" cy="181" r="4"/><circle cx="184" cy="166" r="5"/>
        </g>
        <path fill="none" stroke="#d8e2c7" stroke-width="2" opacity=".35" filter="url(#minimap-soft)" d="M8 91c47-12 55 19 92 9s55-21 112-10"/>
      </g>
      <circle cx="110" cy="110" r="106" fill="none" stroke="rgba(255,255,255,.56)" stroke-width="2"/>
    </svg>
  `;
}

function format(value: number): string {
  return Math.round(value).toLocaleString("fr-FR");
}

function required(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément UI manquant: #${id}`);
  return element;
}
