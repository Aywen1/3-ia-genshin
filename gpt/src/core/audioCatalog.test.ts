import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AUDIO_BANK_IDS,
  AUDIO_CUES,
  AUDIO_WINDOW_COUNT
} from "./audioCatalog";
import type { AssetManifest } from "./contracts";

describe("audio catalog", () => {
  it("exposes hundreds of deterministic Magnific cue windows", () => {
    expect(AUDIO_WINDOW_COUNT).toBe(228);
    expect(AUDIO_BANK_IDS).toHaveLength(38);
    expect(Object.keys(AUDIO_CUES).length).toBeGreaterThanOrEqual(100);
  });

  it("keeps every cue inside a generated thirty-second bank", () => {
    for (const definition of Object.values(AUDIO_CUES)) {
      expect(definition.variants.length).toBeGreaterThan(0);
      expect(definition.duration).toBeGreaterThan(0);
      expect(definition.gain).toBeGreaterThan(0);
      expect(definition.maxDistance).toBeGreaterThanOrEqual(0);
      for (const offset of definition.variants) {
        expect(offset).toBeGreaterThanOrEqual(0);
        expect(offset + definition.duration).toBeLessThan(30);
      }
    }
  });

  it("maps every bank to a ready runtime asset with Magnific provenance", () => {
    const manifest = JSON.parse(
      readFileSync(resolve("public/assets/manifest.json"), "utf8")
    ) as AssetManifest;
    for (const bankId of AUDIO_BANK_IDS) {
      const bank = manifest.assets.find((asset) => asset.id === bankId);
      expect(bank?.kind).toBe("audio");
      expect(bank?.status).toBe("ready");
      expect(bank?.generator).toBe("magnific");
      expect(bank?.runtimePath.endsWith(".m4a")).toBe(true);
      expect(bank?.checksum).toMatch(/^[a-f0-9]{64}$/);
    }
    const sources = manifest.assets.filter((asset) =>
      asset.id.startsWith("sfx-reel-")
    );
    expect(sources).toHaveLength(38);
    expect(sources.every((asset) => asset.loadPolicy === "archive")).toBe(true);
    expect(
      sources.every((asset) => asset.notes.includes("magnific.com/app/creation"))
    ).toBe(true);
  });
});
