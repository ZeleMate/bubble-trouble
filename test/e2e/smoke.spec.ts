import { readFile } from "node:fs/promises";
import { test as base, expect, type Page } from "@playwright/test";

import { createDailyReef, reefDateOf } from "../../src/app/dailyLevels.js";
import {
  CLASSIC_CAMPAIGN_LEVELS,
  DEFAULT_AGENT_MODEL,
  PINNED_AGENT_MODELS,
  createInitialRunState,
  deserializeReplay,
  stepSimulation,
  type AgentPlan,
  type CardinalDir,
  type ReplayArtifact,
  type SimEvent,
} from "../../src/index.js";
import { decodeIntentRuns } from "../../src/controllers/replay/artifact.js";
import { verifyReplay } from "../../src/controllers/replay/verify.js";

/** `main.ts` seeds each Run from `Date.now()`, so a fixed clock gives a fixed seed. */
const FIXED_SEED = 1;

/**
 * Every test gets a page with a fixed seed, no WebGPU, and no network beyond the
 * preview server. The test fails on any uncaught exception, console error, or
 * request it did not mock.
 */
const test = base.extend<{ browserGuards: undefined }>({
  browserGuards: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => {
        problems.push(`pageerror: ${error.message}`);
      });
      page.on("console", (message) => {
        if (message.type() === "error") {
          problems.push(`console.error: ${message.text()}`);
        }
      });
      await page.route(
        (url) =>
          url.origin !== baseURL || url.pathname.startsWith("/api/agent/"),
        async (route) => {
          problems.push(`unmocked request: ${route.request().url()}`);
          await route.abort();
        },
      );
      await page.addInitScript((seed) => {
        Date.now = () => seed;
        // Without navigator.gpu, Three.js takes its WebGL2 fallback.
        Object.defineProperty(Navigator.prototype, "gpu", {
          configurable: true,
          get: () => undefined,
        });
      }, FIXED_SEED);

      await use(undefined);

      // Let the frame in progress finish so a late error is still counted.
      await waitForFrames(page, 2);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

async function waitForFrames(page: Page, count: number): Promise<void> {
  await page.evaluate(async (frames) => {
    for (let i = 0; i < frames; i += 1) {
      await new Promise(requestAnimationFrame);
    }
  }, count);
}

async function readScore(page: Page): Promise<number> {
  const text = await page.getByTestId("hud-score").innerText();
  return Number(text.replaceAll(",", ""));
}

/** Boot the app through the 1996 Title Screen and start classic-01. */
async function bootClassic01(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByTestId("title-screen")).toBeVisible();
  await expect(page.getByTestId("title-btn-classic")).toBeVisible();
  await page.getByTestId("title-btn-classic").click();
  await expect(page.getByTestId("title-screen")).toBeHidden();
  await expect(page.locator('[data-shell="retro"]')).toBeVisible();
  await expect(page.getByTestId("arena-stage")).toHaveAttribute(
    "data-renderer",
    "retro",
  );
  await expect(page.getByTestId("hud-level")).toHaveText("LV 1/12");
  await expect(page.getByTestId("hud-level-name")).toHaveText(
    "Tidepool Warmup",
  );
  await expect(page.locator('[data-banner-kind="none"]')).toBeAttached();
}

/** Hold a direction and tap push until the score rises, as a player would. */
async function moveAndPushUntilScore(
  page: Page,
  key: "ArrowLeft" | "ArrowRight",
  timeout = 30_000,
): Promise<void> {
  const before = await readScore(page);
  await page.keyboard.down(key);
  await expect
    .poll(
      async () => {
        await page.keyboard.press("Space");
        return readScore(page);
      },
      // Software rendering on a CI runner can drop the simulation well below real time.
      { intervals: [100], timeout },
    )
    .toBeGreaterThan(before);
  await page.keyboard.up(key);
}

/**
 * Count the distinct colours on the Arena canvas. A blank or unpainted canvas has one.
 * The read happens in a frame callback queued behind the game's own, because a WebGL
 * drawing buffer is only readable until the frame is composited.
 */
async function countArenaColors(page: Page): Promise<number> {
  return page.getByTestId("arena-stage").evaluate(async (stage) => {
    const source = stage.querySelector("canvas");
    if (source === null) {
      throw new Error("The Arena stage has no canvas.");
    }
    const copy = document.createElement("canvas");
    copy.width = 160;
    copy.height = 120;
    const context = copy.getContext("2d");
    if (context === null) {
      throw new Error("2D canvas context is unavailable.");
    }
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        context.drawImage(source, 0, 0, copy.width, copy.height);
        resolve();
      });
    });
    const { data } = context.getImageData(0, 0, copy.width, copy.height);
    return new Set(new Uint32Array(data.buffer)).size;
  });
}

interface ExportedRun {
  readonly replay: ReplayArtifact;
  readonly events: readonly SimEvent[];
}

/** Choose something in the menu, which pauses the Run. */
async function chooseInMenu(page: Page, testId: string): Promise<void> {
  if (await page.getByTestId("game-menu").isHidden()) {
    await page.getByTestId("btn-menu").click();
  }
  await page.getByTestId(testId).click();
}

/** Go on with the Run after the menu or a drawer. */
async function resume(page: Page): Promise<void> {
  await page.keyboard.press("p");
  await expect(page.locator('[data-banner-kind="none"]')).toBeAttached();
}

/** Pause and export the Run through the UI. */
async function exportReplay(page: Page): Promise<ReplayArtifact> {
  await chooseInMenu(page, "btn-replay");
  const downloading = page.waitForEvent("download");
  await page.getByTestId("btn-export-replay").click();
  const download = await downloading;

  const parsed = deserializeReplay(
    await readFile(await download.path(), "utf8"),
  );
  if (!parsed.ok) {
    throw new Error(`Invalid Replay export: ${JSON.stringify(parsed.issues)}`);
  }
  return parsed.replay;
}

/**
 * Export the Run, then replay it in Node. Verification fails unless Node reproduces every
 * state hash the browser recorded.
 */
async function exportAndVerifyRun(page: Page): Promise<ExportedRun> {
  const replay = await exportReplay(page);
  expect(replay).toMatchObject({
    levelId: "classic-01",
    mode: "classic",
    seed: FIXED_SEED,
  });
  expect(verifyReplay(replay, CLASSIC_CAMPAIGN_LEVELS)).toMatchObject({
    ok: true,
    verifiedCheckpoints: replay.checkpoints.length,
  });
  expect(replay.expectedOutcome.score).toBe(await readScore(page));

  const events: SimEvent[] = [];
  let state = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
    mode: "classic",
    seed: replay.seed,
  });
  for (const intent of decodeIntentRuns(replay.inputs)) {
    const result = stepSimulation(state, intent);
    state = result.state;
    events.push(...result.events);
  }
  return { replay, events };
}

/** Directions of the successful bubble pushes in a Run, with consecutive repeats merged. */
function pushDirections(events: readonly SimEvent[]): CardinalDir[] {
  const dirs: CardinalDir[] = [];
  for (const event of events) {
    if (event.type === "bubblePushed" && event.dir !== dirs.at(-1)) {
      dirs.push(event.dir);
    }
  }
  return dirs;
}

test("Retro boots and plays classic-01 from the keyboard", async ({ page }) => {
  await bootClassic01(page);
  const retroCanvasDims = await page
    .getByTestId("arena-stage")
    .locator("canvas")
    .evaluate((canvas: HTMLCanvasElement) => ({
      width: canvas.width,
      height: canvas.height,
    }));
  expect(retroCanvasDims).toEqual({ width: 640, height: 480 });
  expect(await countArenaColors(page)).toBeGreaterThan(8);
  // The readouts lie on the strip that the canvas keeps for them.
  const canvasBox = await page.locator("canvas").first().boundingBox();
  const scoreBox = await page.getByTestId("hud-score").boundingBox();
  expect(scoreBox?.y).toBeGreaterThan(
    (canvasBox?.y ?? 0) + ((canvasBox?.height ?? 0) * 440) / 480,
  );
  expect(await readScore(page)).toBe(0);

  // Pip starts at (7, 10); the nearest bubble to the left is at (4, 10).
  await moveAndPushUntilScore(page, "ArrowLeft");

  const { events } = await exportAndVerifyRun(page);
  expect(events).toContainEqual(
    expect.objectContaining({ type: "pipMoved", dir: "left" }),
  );
  expect(pushDirections(events)).toEqual(["left"]);
});

test("Retro and Modern renderers swap live without resetting the Run", async ({
  page,
}) => {
  // A CI runner draws Modern in software, where a frame costs time per pixel and the
  // first one also waits for every shader to compile. Keep the canvas small and allow
  // for the compile; the assertions are the same as on a fast machine.
  test.slow();
  await page.setViewportSize({ width: 640, height: 480 });

  await bootClassic01(page);
  await moveAndPushUntilScore(page, "ArrowLeft");
  const retroScore = await readScore(page);

  await chooseInMenu(page, "setting-renderer");
  await expect(page.locator('[data-shell="modern"]')).toBeVisible();
  // Set once the renderer has mounted; a failed mount falls back to "retro" instead.
  await expect(page.getByTestId("arena-stage")).toHaveAttribute(
    "data-renderer",
    "modern",
  );
  await expect(page.locator('[data-shell="retro"]')).toHaveCount(0);
  await expect(page.getByTestId("hud-level-name")).toHaveText(
    "Tidepool Warmup",
  );
  expect(await readScore(page)).toBeGreaterThanOrEqual(retroScore);

  // getContext returns the existing context only when its type matches.
  const isWebGl2 = await page
    .getByTestId("arena-stage")
    .locator("canvas")
    .evaluate(
      (canvas: HTMLCanvasElement) => canvas.getContext("webgl2") !== null,
    );
  expect(isWebGl2).toBe(true);
  // The menu paused the Run, and only a running one draws the frames that are read here.
  await resume(page);
  await expect
    .poll(() => countArenaColors(page), { timeout: 60_000 })
    .toBeGreaterThan(8);

  // Verify V camera cycling (Raised -> Overhead -> 3rd-Person -> Raised), Q/E orbit, and Reef Radar toggle.
  await chooseInMenu(page, "btn-settings");
  await expect(page.getByTestId("setting-camera")).toHaveValue("diorama");
  await page.keyboard.press("v");
  await expect(page.getByTestId("setting-camera")).toHaveValue("overhead");
  await page.keyboard.press("v");
  await expect(page.getByTestId("setting-camera")).toHaveValue("third_person");
  await page.keyboard.press("q");
  await page.keyboard.press("e");
  await page.keyboard.press("v");
  await expect(page.getByTestId("setting-camera")).toHaveValue("diorama");
  await expect(page.getByTestId("modern-reef-radar")).toBeVisible();
  await page.getByTestId("setting-radar").uncheck();
  await expect(page.getByTestId("modern-reef-radar")).toBeHidden();
  await page.getByTestId("setting-radar").check();
  await expect(page.getByTestId("modern-reef-radar")).toBeVisible();
  await page.getByTestId("settings-close").click();
  await resume(page);

  // The Run is still playable in the Modern shell. The push takes about 20 frames,
  // and a slow runner needs well over a second to draw each one in software.
  await moveAndPushUntilScore(page, "ArrowRight", 120_000);
  const modernScore = await readScore(page);

  await chooseInMenu(page, "setting-renderer");
  await expect(page.locator('[data-shell="retro"]')).toBeVisible();
  await expect(page.getByTestId("arena-stage")).toHaveAttribute(
    "data-renderer",
    "retro",
  );
  await expect(page.locator('[data-shell="modern"]')).toHaveCount(0);
  expect(await countArenaColors(page)).toBeGreaterThan(8);
  expect(await readScore(page)).toBeGreaterThanOrEqual(modernScore);

  // One recording holds both pushes, so neither swap restarted the Run.
  const { events } = await exportAndVerifyRun(page);
  expect(pushDirections(events)).toEqual(["left", "right"]);
});

test("a mocked Agent Run executes its Plan and hands over to a human mid-Plan", async ({
  page,
}) => {
  const scoringPlan: AgentPlan = {
    thought: "Push the left bubble into the wall and pop it.",
    actions: [
      { action: "move", dir: "left", amount: 2 },
      { action: "push", dir: "left", amount: 12 },
      { action: "move", dir: "left", amount: 2 },
      { action: "push", dir: "left", amount: 12 },
    ],
  };
  // 480 ticks (8 s), long enough that Take Over always lands inside this Plan.
  const longWaitPlan: AgentPlan = {
    thought: "Hold position.",
    actions: Array.from({ length: 16 }, () => ({
      action: "wait" as const,
      dir: "none" as const,
      amount: 30,
    })),
  };
  const actRequests: unknown[] = [];
  // Holds the second Plan back so the first stays on screen while it is checked.
  const secondPlan = Promise.withResolvers<undefined>();

  await page.route("**/api/agent/health", (route) =>
    route.fulfill({
      json: {
        configured: true,
        allowlistedModels: PINNED_AGENT_MODELS,
        sessionSpendUsd: 0,
        sessionCapUsd: 1,
      },
    }),
  );
  await page.route("**/api/agent/act", async (route) => {
    actRequests.push(route.request().postDataJSON());
    const isFirst = actRequests.length === 1;
    if (!isFirst) {
      await secondPlan.promise;
    }
    await route.fulfill({
      json: {
        ok: true,
        plan: isFirst ? scoringPlan : longWaitPlan,
        costUsd: 0.00003,
        latencyMs: 12,
      },
    });
  });

  await bootClassic01(page);
  await chooseInMenu(page, "btn-agent");
  await expect(page.getByTestId("agent-health-status")).toContainText(
    "Key: Ready",
  );
  await expect(page.getByTestId("agent-takeover")).toBeDisabled();

  await page.getByTestId("agent-start").click();
  await expect(page.getByTestId("agent-thought")).toHaveText(
    scoringPlan.thought,
  );
  await expect(page.getByTestId("agent-plan-list").locator("li")).toHaveCount(
    scoringPlan.actions.length,
  );

  // The second Plan is only requested once the first has been played out.
  await expect.poll(() => actRequests.length).toBe(2);
  await expect(page.getByTestId("agent-status")).toHaveText("Thinking…");
  secondPlan.resolve(undefined);
  await expect(page.getByTestId("agent-thought")).toHaveText(
    longWaitPlan.thought,
  );
  await expect(page.getByTestId("agent-status")).toHaveText("Executing");
  await expect(page.getByTestId("agent-decisions")).toHaveText("2");
  const agentScore = await readScore(page);
  expect(agentScore).toBeGreaterThan(0);

  await page.getByTestId("agent-takeover").click();
  await expect(page.getByTestId("agent-status")).toHaveText("Human Control");
  await expect(page.getByTestId("agent-takeover")).toBeDisabled();
  await moveAndPushUntilScore(page, "ArrowRight");

  expect(actRequests).toHaveLength(2);
  expect(actRequests[0]).toMatchObject({
    model: DEFAULT_AGENT_MODEL,
    snapshot: { mode: "classic", levelIndex: 0 },
  });

  // One recording holds the agent's push and the human's, so Take Over kept the Run.
  const { events } = await exportAndVerifyRun(page);
  expect(pushDirections(events)).toEqual(["left", "right"]);
});

test("1996 Title Screen renders foamy 3D logo across Retro & Modern and launches Showcase via keyboard", async ({
  page,
}) => {
  test.slow();
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto("/");

  const titleScreen = page.getByTestId("title-screen");
  await expect(titleScreen).toBeVisible();
  await expect(titleScreen).toHaveAttribute("data-title-variant", "retro");
  await expect(page.getByTestId("title-plaque")).toBeVisible();

  const countCanvasColors = async (testId: string): Promise<number> =>
    page.getByTestId(testId).evaluate((canvas: HTMLCanvasElement) => {
      const copy = document.createElement("canvas");
      copy.width = 160;
      copy.height = 120;
      const ctx = copy.getContext("2d");
      if (ctx === null) {
        return 0;
      }
      ctx.drawImage(canvas, 0, 0, copy.width, copy.height);
      const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
      return new Set(new Uint32Array(data.buffer)).size;
    });

  expect(await countCanvasColors("title-canvas")).toBeGreaterThan(16);
  expect(await countCanvasColors("title-emblem")).toBeGreaterThan(16);

  // Move pointer across Title Screen to trigger star cursor trail
  await page.mouse.move(180, 220);
  await page.mouse.move(320, 260);
  await waitForFrames(page, 3);

  // Controls modal opens and dismisses via Escape
  await page.getByTestId("title-btn-controls").click();
  await expect(page.getByTestId("title-controls-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("title-controls-panel")).toBeHidden();
  await expect(page.getByTestId("game-menu")).toBeHidden();

  // The next Escape opens the menu, and one more leads back to the title menu.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("btn-mute")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("game-menu")).toBeHidden();
  await expect(page.getByTestId("title-btn-classic")).toBeFocused();

  // Swap Retro -> Modern while staying on Title Screen
  await chooseInMenu(page, "setting-renderer");
  await expect(titleScreen).toBeVisible();
  await expect(titleScreen).toHaveAttribute("data-title-variant", "modern");
  expect(await countCanvasColors("title-emblem")).toBeGreaterThan(16);

  // The menu stays open over the new look, and gives the keyboard back when it closes.
  await expect(page.getByTestId("setting-renderer")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("title-btn-classic")).toBeFocused();

  // Keyboard navigation to SHOWCASE + Enter starts Showcase Run immediately
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("title-btn-showcase")).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(titleScreen).toBeHidden();
  await expect(page.getByTestId("hud-level")).toHaveText("LV 1/3");

  // Mid-Run swap back to Retro never re-opens Title Screen
  await chooseInMenu(page, "setting-renderer");
  await expect(page.getByTestId("arena-stage")).toHaveAttribute(
    "data-renderer",
    "retro",
  );
  await expect(titleScreen).toBeHidden();
});

test("starts a Run at a Level picked on the Level Board", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "tide_poppers_levels_v1",
      JSON.stringify(["classic-05"]),
    );
  });
  await page.goto("/");
  await page.getByTestId("title-btn-levels").click();
  await expect(page.getByTestId("level-tile-classic-4")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("level-board")).toBeHidden();

  await page.getByTestId("title-btn-levels").click();
  await page.getByTestId("level-tile-classic-5").click();
  await expect(page.getByTestId("title-screen")).toBeHidden();
  await expect(page.getByTestId("hud-level")).toHaveText("LV 5/12");
  await expect(page.locator('[data-banner-kind="none"]')).toBeAttached();

  const replay = await exportReplay(page);
  expect(replay.levelId).toBe("classic-05");
  expect(verifyReplay(replay, CLASSIC_CAMPAIGN_LEVELS).ok).toBe(true);
});

test("opens the menu with Escape, walks it with the keyboard, and plays on", async ({
  page,
}) => {
  await bootClassic01(page);
  const menu = page.getByRole("dialog", { name: "Menu" });
  await page.keyboard.press("Escape");
  await expect(menu).toBeVisible();
  await expect(page.getByTestId("btn-resume")).toBeFocused();
  await expect(menu).toContainText("Tidepool Warmup");

  // Sound switches in place.
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press("ArrowDown");
  }
  const sound = page.getByTestId("btn-mute");
  await expect(sound).toBeFocused();
  await expect(sound).toContainText("On");
  await page.keyboard.press("Enter");
  await expect(sound).toContainText("Off");

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await moveAndPushUntilScore(page, "ArrowLeft");
});

test("keeps the Retro HUD on its strip at a whole zoom", async ({ page }) => {
  await bootClassic01(page);
  await chooseInMenu(page, "btn-settings");
  await page.getByTestId("setting-scaling").selectOption("integer");
  const canvas = page.getByTestId("arena-stage").locator("canvas");
  await expect(canvas).toHaveJSProperty("clientWidth", 640);
  const picture = await canvas.boundingBox();
  const hud = await page.getByTestId("hud-bar").boundingBox();
  expect(hud?.x).toBeCloseTo(picture?.x ?? -1, 0);
  expect(hud?.width).toBeCloseTo(640, 0);
  expect((hud?.y ?? 0) + (hud?.height ?? 0)).toBeCloseTo(
    (picture?.y ?? -1) + 480,
    0,
  );

  // On a telephone the buttons are icons, but a screen reader still has their names.
  await page.setViewportSize({ width: 420, height: 800 });
  await expect(
    page.getByRole("button", { name: "Menu", exact: true }),
  ).toBeVisible();
  await expect(canvas).toHaveJSProperty("clientWidth", 388);
});

test("goes back to the title screen from a paused Run", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("title-btn-classic").click();
  await expect(page.locator('[data-banner-kind="none"]')).toBeAttached();

  await page.keyboard.press("p");
  await page.getByTestId("banner-menu").click();
  await expect(page.getByTestId("title-screen")).toBeVisible();
  const classic = page.getByTestId("title-btn-classic");
  await expect(classic).toBeFocused();
  // The pointer that opened the menu now rests on another item, but has not moved.
  await waitForFrames(page, 10);
  await expect(classic).toHaveClass(/title-menu-btn--active/);

  // The keyboard works at once, and the next Run starts from the beginning.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("title-screen")).toBeHidden();
  await expect(page.getByTestId("hud-level")).toHaveText("LV 1/3");
});

test("plays the Daily Reef and exports a Replay of it", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("title-btn-daily").click();
  await expect(page.getByTestId("title-screen")).toBeHidden();
  await expect(page.getByTestId("hud-act")).toHaveText("DAILY REEF");
  await expect(page.getByTestId("hud-level")).toHaveText("LV 1/3");
  await expect(page.locator('[data-banner-kind="none"]')).toBeAttached();

  const replay = await exportReplay(page);
  // The browser and Node build the same reef from the date alone.
  const { levels, seed } = createDailyReef(reefDateOf(replay.levelId) ?? "");
  expect(replay.seed).toBe(seed);
  expect(verifyReplay(replay, levels).ok).toBe(true);
});

test("starts a Trick Shot from the Level Board and lets it be tried again", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("title-btn-levels").click();
  await page.getByTestId("trick-tile-3").click();
  const pushes = page.getByTestId("hud-pushes");
  await expect(pushes).toHaveAttribute("aria-label", "2 of 2 pushes left");
  await expect(page.locator("[data-banner-kind=ready]")).toContainText(
    "TRICK SHOT 3 · ROUND THE CORNER",
  );
  await expect(page.locator("[data-banner-kind=none]")).toBeAttached();

  // Pip starts next to a Bubble.
  await page.keyboard.down("ArrowRight");
  await page.keyboard.down("Space");
  await expect(pushes).toHaveAttribute("aria-label", "1 of 2 pushes left");
  await page.keyboard.up("Space");
  await page.keyboard.up("ArrowRight");
  await page.keyboard.press("r");
  await expect(pushes).toHaveAttribute("aria-label", "2 of 2 pushes left");
});
