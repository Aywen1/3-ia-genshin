import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import sharp from "sharp";

test.setTimeout(240_000);

test("opens the complete audio mixer and persists its settings", async ({ page }) => {
  await emulateGrantedPlayMode(page);
  await page.goto("/");
  await expect(page.locator("#loading-screen")).toBeHidden({ timeout: 30_000 });
  await page.locator("#audio-gate").click();
  await expect(page.locator(".audio-mixer")).toBeVisible();
  const master = page.locator('[data-audio-setting="master"]');
  await master.fill("35");
  await expect(page.locator('[data-audio-output="master"]')).toHaveText("35 %");
  await page.locator('[data-audio-action="mute"]').click();
  await expect(page.locator('[data-audio-action="mute"]')).toContainText(
    "Rétablir"
  );
  await page.locator('[data-audio-action="close"]').click();
  await expect(page.locator(".audio-mixer")).toBeHidden();
  await page.reload();
  await expect(page.locator("#loading-screen")).toBeHidden({ timeout: 90_000 });
  await page.locator("#audio-gate").click();
  await expect(page.locator('[data-audio-setting="master"]')).toHaveValue("35");
  await expect(page.locator('[data-audio-action="mute"]')).toContainText(
    "Rétablir"
  );
});

test("boots into the meadow with the complete exploration HUD", async ({ page }, testInfo) => {
  await emulateGrantedPlayMode(page);
  const assetIssues: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (text.includes("fatal error occurred during WebGPU")) return;
    if (
      message.type() === "error" ||
      text.includes("Fallback utilisé") ||
      text.includes("Texture invalide") ||
      text.includes("Animation mapping")
    ) {
      assetIssues.push(text);
    }
  });
  await page.goto("/");
  await expect(page.locator("#loading-screen")).toBeHidden({ timeout: 30_000 });
  await expect(page.locator("#play-gate")).toBeVisible();
  await page.locator("#play-gate").click();
  await expect(page.locator("#play-gate")).toBeHidden();
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-pointer-locked", "true");
  await expect
    .poll(() =>
      page.evaluate(() => ({
        fullscreen: document.fullscreenElement?.id,
        pointerLock: document.pointerLockElement?.id
      }))
    )
    .toEqual({ fullscreen: "app", pointerLock: "game-canvas" });
  await expect(page.locator("#game-canvas")).toBeVisible();
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-character-asset", "generated");
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-animation-clips", "18");
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-animation-state", "idle");
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-animation-playing", "true");
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-animation-blending",
    "true"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-animation-ground-tracks",
    "18"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-foot-probes",
    "4"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-character-ground-offset",
    "0.4000"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-sky-asset", "generated");
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-sky-material", "background");
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-character-outline", "true");
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-character-emissive", "false");
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-shadow-casters", /[1-9]\d*/);
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-light-rig",
    "physical-daylight"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-environment-lighting",
    "image-based"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-environment-ready",
    "true"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-shadow-technique",
    /pcf|pcss/
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-decor-lod-policy",
    "runtime-models-only"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-world-stream", "active");
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-world-ravines", "2");
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-climb-policy",
    "stamina-wall-probes"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-enemy-population", "8");
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-enemy-animation-sets",
    "5"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-enemy-animations-playing",
    "5"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-enemy-procedural-animations",
    "3"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-climb-animation-clips",
    "6"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-climb-wall-offset",
    "0.62"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-combat-aim-assist",
    "auto-30-sticky-55"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-combat-projectile-texture",
    "true"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-world-sectors", /[1-9]\d*/);
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-world-decor", /[1-9]\d*/);
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-world-fauna", /[1-9]\d*/);
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-world-birds", "18");
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-world-particles", /\d+/);
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-ssao", /true|false/);
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-render-target-policy",
    /stable-after-init|adaptive/
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-quality-preset",
    /high|balanced|performance/
  );
  await expect(page.locator(".minimap")).toBeVisible();
  await expect(page.locator(".party-list")).toContainText("Aether");
  await expect(page.locator(".player-status")).toContainText("2 864");
  await expect(page.locator(".movement-hint")).toContainText("ZQSD");
  await expect(page.locator("#skill-button")).toBeVisible();
  await expect(page.locator("#burst-button")).toBeVisible();
  await expect(page.locator(".uid")).toContainText("UID:");
  await page.mouse.move(960, 100);

  // Render-target or device-loss failures can appear only after the first
  // post-process/cascade updates. Keep the scene alive beyond that window and
  // assert against the canvas itself, since the DOM HUD remains visible.
  await page.waitForTimeout(8_000);
  const sky = await skyColorStats(page);
  await testInfo.attach("rendering-frame", {
    body: sky.screenshot,
    contentType: "image/png"
  });
  expect(sky.blue).toBeGreaterThan(35);
  expect(sky.green).toBeGreaterThan(35);
  expect(sky.variation).toBeGreaterThan(5);
  expect(sky.nearBlackCoverage).toBeLessThan(0.04);
  expect(assetIssues).toEqual([]);
});

test("responds to movement and jump controls without runtime errors", async ({ page }) => {
  await emulateGrantedPlayMode(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.locator("#loading-screen")).toBeHidden({ timeout: 30_000 });
  await page.locator("#play-gate").click();
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-pointer-locked", "true");
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-animation-blending",
    "true"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-animation-ground-tracks",
    "18"
  );
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-foot-probes",
    "4"
  );
  const origin = await playerPosition(page);
  await holdKey(page, "KeyZ");
  const afterZ = await playerPosition(page);
  expect(afterZ.z).toBeGreaterThan(origin.z);
  await holdKey(page, "KeyS");
  const afterS = await playerPosition(page);
  expect(afterS.z).toBeLessThan(afterZ.z);
  await holdKey(page, "KeyD");
  const afterD = await playerPosition(page);
  expect(afterD.x).toBeGreaterThan(afterS.x);
  await holdKey(page, "KeyQ");
  const afterQ = await playerPosition(page);
  expect(afterQ.x).toBeLessThan(afterD.x);

  const cameraBefore = await page.locator("#game-canvas").getAttribute("data-camera-alpha");
  await page.mouse.move(1300, 540);
  await page.waitForTimeout(250);
  const cameraAfter = await page.locator("#game-canvas").getAttribute("data-camera-alpha");
  expect(cameraAfter).not.toBe(cameraBefore);
  await page.keyboard.down("KeyZ");
  await page.waitForTimeout(500);
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-animation-state", "run");
  const groundContact = await page.locator("#game-canvas").evaluate((canvas) => ({
    playerY: Number((canvas as HTMLCanvasElement).dataset.playerY),
    groundY: Number((canvas as HTMLCanvasElement).dataset.groundHeight)
  }));
  expect(Math.abs(groundContact.playerY - groundContact.groundY)).toBeLessThan(0.001);
  const footOffset = Number(
    await page.locator("#game-canvas").getAttribute("data-foot-grounding-offset")
  );
  expect(footOffset).toBeGreaterThanOrEqual(0);
  expect(footOffset).toBeLessThanOrEqual(0.22);
  await expect(page.locator("#game-canvas")).toHaveAttribute(
    "data-character-ground-offset",
    "0.4000"
  );
  await page.keyboard.up("KeyZ");
  const castsBefore = Number(
    await page.locator("#game-canvas").getAttribute("data-combat-casts")
  );
  expect(castsBefore).toBe(0);
  await page.locator("#game-canvas").dispatchEvent("mousedown", { button: 0 });
  await page.waitForTimeout(250);
  await page.locator("#game-canvas").dispatchEvent("mouseup", { button: 0 });
  await expect
    .poll(async () =>
      Number(await page.locator("#game-canvas").getAttribute("data-combat-casts"))
    )
    .toBeGreaterThan(castsBefore);
  await page.keyboard.press("KeyE");
  await expect(page.locator("#game-canvas")).not.toHaveAttribute(
    "data-combat-skill-cooldown",
    "0.00"
  );
  await page.keyboard.down("KeyZ");
  await page.keyboard.down("ShiftLeft");
  await page.waitForTimeout(500);
  await expect(page.locator("#game-canvas")).toHaveAttribute("data-animation-state", "sprint");
  await page.keyboard.press("Space");
  await page.keyboard.up("ShiftLeft");
  await page.keyboard.up("KeyZ");
  expect(errors).toEqual([]);
});

test("launches from the spawn spring and lands in Snezhnaya", async ({
  page
}, testInfo) => {
  await emulateGrantedPlayMode(page);
  const runtimeErrors: string[] = [];
  const assetIssues: string[] = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  page.on("console", (message) => {
    const text = message.text();
    if (
      text.includes("Fallback utilisé") ||
      text.includes("Animation mapping")
    ) {
      assetIssues.push(text);
    }
  });
  await page.goto("/");
  await expect(page.locator("#loading-screen")).toBeHidden({ timeout: 30_000 });
  await page.locator("#play-gate").click();
  const canvas = page.locator("#game-canvas");

  await expect(canvas).toHaveAttribute("data-world-region", "meadow");
  await expect(canvas).toHaveAttribute("data-transition-asset", "generated");
  await page.keyboard.down("KeyZ");
  await page.keyboard.down("ShiftLeft");
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-player-z")), {
      timeout: 20_000
    })
    .toBeGreaterThan(5.5);
  await page.keyboard.up("ShiftLeft");
  await page.keyboard.press("Space");
  await expect(canvas).not.toHaveAttribute("data-launch-state", "idle", {
    timeout: 12_000
  });
  await page.keyboard.up("KeyZ");
  await expect(canvas).toHaveAttribute("data-launch-state", "cinematic", {
    timeout: 20_000
  });
  const transitionVideo = page.locator("#world-transition-video");
  await expect
    .poll(() => transitionVideo.evaluate((video) => (video as HTMLVideoElement).currentTime), {
      timeout: 5_000
    })
    .toBeGreaterThan(0.05);
  await expect(page.locator("#world-transition")).toHaveAttribute(
    "data-playback",
    "video"
  );
  expect(
    await transitionVideo.evaluate((video) => (video as HTMLVideoElement).playbackRate)
  ).toBeGreaterThan(1.3);

  await expect(canvas).toHaveAttribute("data-world-region", "snezhnaya", {
    timeout: 35_000
  });
  await expect(canvas).toHaveAttribute("data-launch-state", "snezhnaya", {
    timeout: 10_000
  });
  await expect(page.locator("#quest-ending")).toBeHidden();
  await expect(canvas).toHaveAttribute("data-player-mode", "grounded");
  await expect(canvas).toHaveAttribute("data-enemy-population", "0");
  await expect(canvas).toHaveAttribute("data-snezhnaya-model-assets", "49");
  await expect(canvas).toHaveAttribute("data-snezhnaya-asset-failures", "");
  await expect(canvas).toHaveAttribute("data-snezhnaya-citizen-clips", "7");
  await expect(canvas).toHaveAttribute(
    "data-train-independent-carriages",
    "true"
  );
  expect(
    Number(await canvas.getAttribute("data-train-route-samples"))
  ).toBeGreaterThan(400);
  await expect(page.locator("#hud-root")).toHaveClass(/hud-root--frozen/);
  await expect(page.locator("#world-transition")).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator("#quest-guidance")).toBeHidden();
  await expect(page.locator("#quest-tracker")).toBeHidden();
  await expect(page.locator("#interaction-prompt")).toHaveText(
    "F · Parler à Ilyana"
  );
  await page.keyboard.press("KeyF");
  await expect(canvas).toHaveAttribute("data-quest-phase", "briefing");
  await expect(page.locator("#quest-dialogue")).toBeVisible();
  await expect(page.locator("#quest-tracker")).toBeHidden();
  await expect(page.locator("#quest-guidance")).toBeHidden();
  for (let line = 1; line < 4; line += 1) {
    await page.keyboard.press("KeyF");
  }
  await expect(page.locator("#interaction-prompt")).toHaveText(
    "F · Accepter la quête"
  );
  await expect(canvas).toHaveAttribute("data-quest-phase", "briefing");
  await page.keyboard.press("KeyF");
  await expect(canvas).toHaveAttribute("data-quest-phase", "city_pylons");
  await expect(page.locator("#quest-dialogue")).toBeHidden();
  await expect(page.locator("#quest-tracker")).toBeVisible();
  await expect(page.locator("#quest-guidance")).toBeVisible();
  await expect(page.locator("#quest-guidance-label")).toContainText(
    "Pylône météorologique"
  );
  expect(Number(await canvas.getAttribute("data-player-y"))).toBeGreaterThan(-1);
  expect(runtimeErrors).toEqual([]);
  expect(assetIssues).toEqual([]);

  await page.keyboard.down("KeyZ");
  await page.keyboard.down("ShiftLeft");
  await expect
    .poll(
      async () =>
        Number(
          await canvas.getAttribute("data-snezhnaya-citizen-animations")
        ),
      { timeout: 65_000 }
    )
    .toBeGreaterThan(0);
  await page.keyboard.up("ShiftLeft");
  await page.keyboard.up("KeyZ");

  await testInfo.attach("snezhnaya-arrival", {
    body: await canvas.screenshot(),
    contentType: "image/png"
  });
});

test("uses dedicated directional clips while climbing a ravine wall", async ({ page }) => {
  await emulateGrantedPlayMode(page);
  const animationIssues: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Animation mapping")) {
      animationIssues.push(message.text());
    }
  });
  await page.goto("/");
  await expect(page.locator("#loading-screen")).toBeHidden({ timeout: 30_000 });
  await page.locator("#play-gate").click();
  const canvas = page.locator("#game-canvas");
  await expect(canvas).toHaveAttribute("data-climb-animation-clips", "6");

  // Cross the near end of the eastern rift, stop on its floor, then face the
  // wall from inside. Camera-relative D/Q are world +X/-X at the initial view.
  await page.keyboard.down("KeyD");
  await page.keyboard.down("ShiftLeft");
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-player-x")), {
      timeout: 20_000
    })
    .toBeGreaterThan(9.3);
  await page.keyboard.up("ShiftLeft");
  await page.keyboard.up("KeyD");
  await expect(canvas).toHaveAttribute("data-player-mode", "grounded", {
    timeout: 12_000
  });
  expect(Number(await canvas.getAttribute("data-player-y"))).toBeLessThan(-7);

  await page.keyboard.down("KeyQ");
  await expect(canvas).toHaveAttribute("data-player-mode", "climbing", {
    timeout: 12_000
  });
  await page.keyboard.up("KeyQ");
  await expect(canvas).toHaveAttribute("data-animation-state", "climb-idle");

  const startY = Number(await canvas.getAttribute("data-player-y"));
  await page.keyboard.down("KeyZ");
  await expect(canvas).toHaveAttribute("data-animation-state", "climb-up");
  await page.waitForTimeout(350);
  await page.keyboard.up("KeyZ");
  expect(Number(await canvas.getAttribute("data-player-y"))).toBeGreaterThan(startY);

  await page.keyboard.down("KeyD");
  await expect(canvas).toHaveAttribute("data-animation-state", "climb-right");
  await page.keyboard.up("KeyD");
  await page.keyboard.down("KeyQ");
  await expect(canvas).toHaveAttribute("data-animation-state", "climb-left");
  await page.keyboard.up("KeyQ");

  await page.keyboard.press("Space");
  await expect(canvas).toHaveAttribute("data-animation-state", "climb-leap");
  await expect(canvas).toHaveAttribute("data-animation-playing", "true");
  expect(animationIssues).toEqual([]);
});

async function holdKey(page: Page, code: "KeyZ" | "KeyQ" | "KeyS" | "KeyD"): Promise<void> {
  await page.keyboard.down(code);
  await page.waitForTimeout(350);
  await page.keyboard.up(code);
  await page.waitForTimeout(100);
}

async function playerPosition(page: Page): Promise<{ x: number; z: number }> {
  return await page.locator("#game-canvas").evaluate((canvas) => ({
    x: Number((canvas as HTMLCanvasElement).dataset.playerX),
    z: Number((canvas as HTMLCanvasElement).dataset.playerZ)
  }));
}

async function skyColorStats(
  page: Page
): Promise<{
  red: number;
  green: number;
  blue: number;
  variation: number;
  nearBlackCoverage: number;
  screenshot: Buffer;
}> {
  const screenshot = await page.locator("#game-canvas").screenshot();
  const metadata = await sharp(screenshot).metadata();
  const width = metadata.width ?? 1920;
  const height = metadata.height ?? 1080;
  const stats = await sharp(screenshot)
    .extract({
      left: Math.round(width * 0.25),
      top: 0,
      width: Math.round(width * 0.5),
      height: Math.max(1, Math.round(height * 0.2))
    })
    .stats();
  const central = await sharp(screenshot)
    .extract({
      left: Math.round(width * 0.25),
      top: Math.round(height * 0.2),
      width: Math.round(width * 0.5),
      height: Math.round(height * 0.7)
    })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let nearBlackPixels = 0;
  for (let offset = 0; offset < central.data.length; offset += central.info.channels) {
    if (
      central.data[offset] < 18 &&
      central.data[offset + 1] < 18 &&
      central.data[offset + 2] < 18
    ) {
      nearBlackPixels += 1;
    }
  }
  return {
    red: stats.channels[0]?.mean ?? 0,
    green: stats.channels[1]?.mean ?? 0,
    blue: stats.channels[2]?.mean ?? 0,
    variation: Math.max(...stats.channels.slice(0, 3).map((channel) => channel.stdev)),
    nearBlackCoverage:
      nearBlackPixels / (central.data.length / central.info.channels),
    screenshot
  };
}

async function emulateGrantedPlayMode(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let fullscreenElement: Element | null = null;
    let pointerLockElement: Element | null = null;

    Object.defineProperty(document, "fullscreenEnabled", {
      configurable: true,
      get: () => true
    });
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => fullscreenElement
    });
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => pointerLockElement
    });

    Element.prototype.requestFullscreen = async function requestFullscreen(): Promise<void> {
      fullscreenElement = this;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    HTMLCanvasElement.prototype.requestPointerLock =
      async function requestPointerLock(): Promise<void> {
        pointerLockElement = this;
        document.dispatchEvent(new Event("pointerlockchange"));
      };
  });
}
