import { describe, expect, it } from "vitest";
import {
  createInitialQuestState,
  loadQuestCheckpoint,
  QuestCompletionGate,
  questSnapshot,
  reduceQuest,
  saveQuestCheckpoint
} from "./quest";
import { questGuidanceTarget } from "./snezhnayaQuest";

describe("silent aurora quest", () => {
  it("starts only after speaking to Ilyana and completes the briefing", () => {
    let state = createInitialQuestState();
    expect(state.phase).toBe("not_started");
    expect(questSnapshot(state).active).toBe(false);
    expect(questGuidanceTarget(state, { x: 0, y: 0, z: -46 })).toBeUndefined();

    state = reduceQuest(state, { type: "start_briefing" });
    expect(state.phase).toBe("briefing");
    expect(questSnapshot(state).active).toBe(false);
    expect(questSnapshot(state).dialogue?.line).toBe(1);
    expect(questGuidanceTarget(state, { x: 0, y: 0, z: -46 })).toBeUndefined();

    for (let index = 0; index < 3; index += 1) {
      state = reduceQuest(state, { type: "advance_dialogue" });
    }
    expect(state.phase).toBe("briefing");
    expect(questSnapshot(state).active).toBe(false);
    expect(questSnapshot(state).dialogue?.line).toBe(4);

    state = reduceQuest(state, { type: "advance_dialogue" });
    expect(state.phase).toBe("city_pylons");
    expect(state.checkpoint).toBe("briefing_complete");
    expect(questSnapshot(state).active).toBe(true);
  });

  it("requires the matching weather and ignores duplicate objectives", () => {
    let state = createInitialQuestState("briefing_complete");
    state = reduceQuest(state, { type: "activate_pylon", index: 1 });
    expect(state.pylons).toEqual([]);
    state = reduceQuest(state, { type: "activate_pylon", index: 0 });
    state = reduceQuest(state, { type: "activate_pylon", index: 0 });
    expect(state.pylons).toEqual([0]);
    state = reduceQuest(state, { type: "cycle_weather" });
    state = reduceQuest(state, { type: "activate_pylon", index: 1 });
    state = reduceQuest(state, { type: "cycle_weather" });
    state = reduceQuest(state, { type: "activate_pylon", index: 2 });
    expect(state.phase).toBe("lake_memories");
  });

  it("moves through resumed acts and exposes three accessible boss phases", () => {
    let state = createInitialQuestState("boss_start");
    expect(questSnapshot(state).boss?.phase).toBe(1);
    state = reduceQuest(state, { type: "damage_boss", damage: 4_000 });
    expect(questSnapshot(state).boss?.phase).toBe(2);
    state = reduceQuest(state, { type: "damage_boss", damage: 4_000 });
    expect(questSnapshot(state).boss?.phase).toBe(3);
    state = reduceQuest(state, { type: "damage_boss", damage: 4_000 });
    expect(state.phase).toBe("finale");
    state = reduceQuest(state, { type: "finish_finale" });
    expect(state.phase).toBe("complete");
  });

  it("persists only a versioned checkpoint and rejects corrupt saves", () => {
    let saved = "";
    const storage = {
      setItem: (_key: string, value: string) => {
        saved = value;
      },
      getItem: () => saved
    };
    saveQuestCheckpoint(createInitialQuestState("lake_complete"), storage);
    expect(loadQuestCheckpoint(storage)).toBe("lake_complete");
    saved = "{invalid";
    expect(loadQuestCheckpoint(storage)).toBe("arrival");
  });

  it("does not reinterpret a restored complete checkpoint as a new ending", () => {
    const restored = questSnapshot(createInitialQuestState("complete"));
    const restoredGate = new QuestCompletionGate();
    restoredGate.sync(restored);
    expect(restoredGate.consume(restored)).toBe(false);

    const liveGate = new QuestCompletionGate();
    expect(
      liveGate.consume(questSnapshot(createInitialQuestState("boss_start")))
    ).toBe(false);
    expect(liveGate.consume(restored)).toBe(true);
    expect(liveGate.consume(restored)).toBe(false);
  });

  it("guides toward the nearest unfinished activation", () => {
    let state = createInitialQuestState("briefing_complete");
    const nearSecondPylon = { x: 18, y: 0, z: 15 };
    let guidance = questGuidanceTarget(state, nearSecondPylon);
    expect(guidance?.label).toBe("Pylône météorologique 2");
    expect(guidance?.requiredWeather).toBe("whiteout");
    expect(guidance?.hint).toContain("Voile blanc");

    state = { ...state, pylons: [1] };
    guidance = questGuidanceTarget(state, nearSecondPylon);
    expect(guidance?.label).toBe("Pylône météorologique 3");
  });

  it("switches the train guidance from boarding to the destination", () => {
    const state = createInitialQuestState("lake_complete");
    const station = { x: 24, y: 0, z: 2 };
    expect(questGuidanceTarget(state, station, false)?.label).toBe(
      "Gare centrale"
    );
    expect(questGuidanceTarget(state, station, true)?.label).toBe(
      "Station de l’observatoire"
    );
  });
});
