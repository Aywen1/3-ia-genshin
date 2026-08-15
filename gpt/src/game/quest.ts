import type {
  QuestCheckpoint,
  QuestPhase,
  QuestSnapshot,
  QuestWeatherMode
} from "../core/contracts";

export const QUEST_TITLE = "Le Chant de l’Aurore Muette";
export const QUEST_SAVE_KEY = "teyvat.snezhnaya.quest.v1";

export interface QuestState {
  phase: QuestPhase;
  checkpoint: QuestCheckpoint;
  weather: QuestWeatherMode;
  dialogueIndex: number;
  pylons: number[];
  memories: number[];
  mirrors: number[];
  bossHealth: number;
}

export class QuestCompletionGate {
  private acknowledged = false;

  public sync(snapshot?: QuestSnapshot): void {
    this.acknowledged = Boolean(snapshot?.completed);
  }

  public consume(snapshot?: QuestSnapshot): boolean {
    if (!snapshot?.completed || this.acknowledged) return false;
    this.acknowledged = true;
    return true;
  }
}

export type QuestEvent =
  | { type: "start_briefing" }
  | { type: "advance_dialogue" }
  | { type: "cycle_weather" }
  | { type: "activate_pylon"; index: number }
  | { type: "collect_memory"; index: number }
  | { type: "reach_observatory" }
  | { type: "align_mirror"; index: number }
  | { type: "damage_boss"; damage: number }
  | { type: "finish_finale" }
  | { type: "reset" };

const BRIEFING_LINES = [
  {
    speaker: "Ilyana",
    text: "Voyageur… la neige tombe encore, mais le ciel a oublié pourquoi."
  },
  {
    speaker: "Ilyana",
    text: "Le Phare Boréal étouffe. Sans lui, le prochain blizzard ensevelira la ville."
  },
  {
    speaker: "Ilyana",
    text: "Ce prisme commande trois souffles : le ciel clair, le voile blanc et l’aurore."
  },
  {
    speaker: "Ilyana",
    text: "Réveillons les pylônes. Ensuite, je vous dirai ce que le phare m’a pris."
  }
] as const;

export function createInitialQuestState(
  checkpoint: QuestCheckpoint = "arrival"
): QuestState {
  switch (checkpoint) {
    case "briefing_complete":
      return stateAt("city_pylons", checkpoint);
    case "lake_complete":
      return stateAt("train_escape", checkpoint);
    case "train_complete":
      return stateAt("observatory", checkpoint);
    case "observatory_complete":
    case "boss_start":
      return stateAt("boss", "boss_start");
    case "complete":
      return stateAt("complete", checkpoint);
    default:
      return stateAt("not_started", "arrival");
  }
}

export function reduceQuest(state: QuestState, event: QuestEvent): QuestState {
  if (event.type === "reset") return createInitialQuestState();
  if (event.type === "cycle_weather" && state.phase !== "not_started") {
    return {
      ...state,
      weather: nextWeather(state.weather)
    };
  }
  if (state.phase === "not_started" && event.type === "start_briefing") {
    return { ...state, phase: "briefing", dialogueIndex: 0 };
  }
  if (state.phase === "briefing" && event.type === "advance_dialogue") {
    if (state.dialogueIndex < BRIEFING_LINES.length - 1) {
      return { ...state, dialogueIndex: state.dialogueIndex + 1 };
    }
    return stateAt("city_pylons", "briefing_complete");
  }
  if (state.phase === "city_pylons" && event.type === "activate_pylon") {
    if (event.index < 0 || event.index > 2) return state;
    const requirements: QuestWeatherMode[] = ["clear", "whiteout", "aurora"];
    if (requirements[event.index] !== state.weather) return state;
    const pylons = uniqueSorted(state.pylons, event.index);
    if (pylons.length === 3) {
      return {
        ...stateAt("lake_memories", "briefing_complete"),
        pylons
      };
    }
    return { ...state, pylons };
  }
  if (state.phase === "lake_memories" && event.type === "collect_memory") {
    if (event.index < 0 || event.index > 2) return state;
    const requirements: QuestWeatherMode[] = ["aurora", "whiteout", "clear"];
    if (requirements[event.index] !== state.weather) return state;
    const memories = uniqueSorted(state.memories, event.index);
    if (memories.length === 3) {
      return {
        ...stateAt("train_escape", "lake_complete"),
        memories
      };
    }
    return { ...state, memories };
  }
  if (state.phase === "train_escape" && event.type === "reach_observatory") {
    return stateAt("observatory", "train_complete");
  }
  if (state.phase === "observatory" && event.type === "align_mirror") {
    if (event.index < 0 || event.index > 2) return state;
    const requirements: QuestWeatherMode[] = ["whiteout", "clear", "aurora"];
    if (requirements[event.index] !== state.weather) return state;
    const mirrors = uniqueSorted(state.mirrors, event.index);
    if (mirrors.length === 3) {
      return {
        ...stateAt("boss", "boss_start"),
        mirrors
      };
    }
    return { ...state, mirrors };
  }
  if (state.phase === "boss" && event.type === "damage_boss") {
    const bossHealth = Math.max(0, state.bossHealth - Math.max(0, event.damage));
    return bossHealth === 0
      ? { ...state, phase: "finale", bossHealth: 0 }
      : { ...state, bossHealth };
  }
  if (state.phase === "finale" && event.type === "finish_finale") {
    return stateAt("complete", "complete");
  }
  return state;
}

export function questSnapshot(state: QuestState): QuestSnapshot {
  const objective = objectiveFor(state);
  const progress = progressFor(state);
  const total = totalFor(state);
  const line = state.phase === "briefing"
    ? BRIEFING_LINES[state.dialogueIndex]
    : undefined;
  return {
    id: "silent-aurora",
    title: QUEST_TITLE,
    phase: state.phase,
    checkpoint: state.checkpoint,
    active:
      state.phase !== "not_started" &&
      state.phase !== "briefing" &&
      state.phase !== "complete",
    objective,
    progress,
    total,
    weather: state.weather,
    prismUnlocked: state.phase !== "not_started" && state.phase !== "briefing",
    dialogue: line
      ? {
          speaker: line.speaker,
          text: line.text,
          line: state.dialogueIndex + 1,
          total: BRIEFING_LINES.length
        }
      : undefined,
    boss: state.phase === "boss" || state.phase === "finale"
      ? {
          name: "La Cantatrice de Verre",
          health: state.bossHealth,
          maxHealth: 12_000,
          phase: state.bossHealth > 8_400 ? 1 : state.bossHealth > 4_200 ? 2 : 3
        }
      : undefined,
    completed: state.phase === "complete"
  };
}

export function saveQuestCheckpoint(
  state: QuestState,
  storage: Pick<Storage, "setItem"> = localStorage
): void {
  storage.setItem(
    QUEST_SAVE_KEY,
    JSON.stringify({ version: 1, checkpoint: state.checkpoint })
  );
}

export function loadQuestCheckpoint(
  storage: Pick<Storage, "getItem"> = localStorage
): QuestCheckpoint {
  try {
    const raw = storage.getItem(QUEST_SAVE_KEY);
    if (!raw) return "arrival";
    const value = JSON.parse(raw) as { version?: number; checkpoint?: string };
    if (value.version !== 1 || !isCheckpoint(value.checkpoint)) return "arrival";
    return value.checkpoint;
  } catch {
    return "arrival";
  }
}

function stateAt(phase: QuestPhase, checkpoint: QuestCheckpoint): QuestState {
  return {
    phase,
    checkpoint,
    weather: "clear",
    dialogueIndex: 0,
    pylons: phase === "city_pylons" || phase === "not_started" ? [] : [0, 1, 2],
    memories: ["train_escape", "observatory", "boss", "finale", "complete"].includes(phase)
      ? [0, 1, 2]
      : [],
    mirrors: ["boss", "finale", "complete"].includes(phase) ? [0, 1, 2] : [],
    bossHealth: phase === "complete" ? 0 : 12_000
  };
}

function nextWeather(weather: QuestWeatherMode): QuestWeatherMode {
  if (weather === "clear") return "whiteout";
  if (weather === "whiteout") return "aurora";
  return "clear";
}

function uniqueSorted(values: number[], value: number): number[] {
  return [...new Set([...values, value])].sort((a, b) => a - b);
}

function objectiveFor(state: QuestState): string | undefined {
  switch (state.phase) {
    case "not_started":
      return "Parler à Ilyana sur la plateforme d’arrivée";
    case "briefing":
      return "Écouter Ilyana";
    case "city_pylons":
      return "Réveiller les trois pylônes météorologiques";
    case "lake_memories":
      return "Retrouver les souvenirs prisonniers du lac";
    case "train_escape":
      return "Prendre le train jusqu’à l’observatoire";
    case "observatory":
      return "Aligner les miroirs de l’horizon renversé";
    case "boss":
      return "Libérer le cœur de la Cantatrice de Verre";
    case "finale":
      return "Regarder le retour de l’aurore";
    case "complete":
      return "Quête terminée";
  }
}

function progressFor(state: QuestState): number {
  if (state.phase === "city_pylons") return state.pylons.length;
  if (state.phase === "lake_memories") return state.memories.length;
  if (state.phase === "observatory") return state.mirrors.length;
  return 0;
}

function totalFor(state: QuestState): number {
  return ["city_pylons", "lake_memories", "observatory"].includes(state.phase)
    ? 3
    : 0;
}

function isCheckpoint(value: string | undefined): value is QuestCheckpoint {
  return [
    "arrival",
    "briefing_complete",
    "lake_complete",
    "train_complete",
    "observatory_complete",
    "boss_start",
    "complete"
  ].includes(value ?? "");
}
