/**
 * Modern frame benchmark. Run `pnpm run dev`, then open
 * `/scripts/bench/modernFrame.html` in a browser with a real GPU.
 *
 * Plays the same recorded `classic-01` Run through the real ModernRenderer for every
 * variant, in alternating rounds, and reports the median and 95th percentile.
 *
 * Each frame starts when the GPU has finished the one before, so the display's refresh
 * rate does not cap the result. `pace=display` waits for the display instead, as the
 * game does, and needs a visible window.
 *
 * Other query parameters: `variants=high,no-ao`, `rounds=3`, `frames=120`, and
 * `still=600` to draw every chosen variant up to the same frame and keep the pictures in
 * `window.benchStills`. `level=showcase-01` shows or times another Level, in which Pip
 * stands still from the start. `camera=diorama` picks the camera. Third person and the
 * recorded Run are the defaults, so results stay comparable.
 */
import {
  CLASSIC_CAMPAIGN_LEVELS,
  SHOWCASE_LEVELS,
  createInitialRunState,
  deserializeReplay,
  stepSimulation,
  type Intent,
  type RunState,
} from "../../src/index.js";
import { decodeIntentRuns } from "../../src/controllers/replay/artifact.js";
import type { CameraMode, RenderFrame } from "../../src/render/index.js";
import { ModernRenderer } from "../../src/render/modern/modernRenderer.js";
import { createWebGpuRenderBackend } from "../../src/render/modern/webgpuPipeline.js";
import {
  gpuBusyMs,
  interleave,
  summarize,
  type FrameSample,
  type Summary,
} from "./frameStats.js";
import { installFrameClock } from "./frameClock.js";
import { installGpuTimer } from "./gpuTimer.js";
import { VARIANTS, type VariantId } from "./variants.js";

/** Covers shader compilation and the 1.5 s camera fly-in. */
const WARM_UP_FRAMES = 210;
/** Recorded frames advance as on a 120 Hz display: two per simulation tick. */
const FRAMES_PER_TICK = 2;
const FRAME_MS = 1000 / 120;

export interface VariantReport {
  readonly variant: string;
  readonly canvas: string;
  readonly gpu: Summary | null;
  readonly cpu: Summary;
  readonly frame: Summary;
}

declare global {
  interface Window {
    benchReport?: {
      readonly pace: "uncapped" | "display";
      /** Level that was timed standing still, or null for the recorded Run. */
      readonly level: string | null;
      readonly camera: CameraMode;
      readonly rounds: number;
      readonly framesPerRound: number;
      readonly devicePixelRatio: number;
      readonly variants: readonly VariantReport[];
    };
    /** PNG data URL per variant of the frame asked for with `still`. */
    benchStills?: Readonly<Record<string, string>>;
  }
}

function requireElement(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error(`Missing #${id}`);
  }
  return element;
}

const stage = requireElement("stage");
const report = requireElement("report");
const params = new URLSearchParams(window.location.search);
const readCount = (name: string, fallback: number): number => {
  const value = Number(params.get(name) ?? fallback);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

function fail(message: string): never {
  report.textContent = message;
  throw new Error(message);
}

const CAMERA_MODES: readonly CameraMode[] = [
  "third_person",
  "diorama",
  "overhead",
];

/** Step the Run through `intents` and keep the first `count` frames. */
function recordFrames(
  start: RunState,
  intents: Iterable<Intent>,
  count: number,
): RenderFrame[] {
  const frames: RenderFrame[] = [];
  let prevState = start;
  for (const intent of intents) {
    const { state: currState, events } = stepSimulation(prevState, intent);
    for (let step = 0; step < FRAMES_PER_TICK; step += 1) {
      frames.push({
        prevState,
        currState,
        alpha: step / FRAMES_PER_TICK,
        events: step === 0 ? events : [],
      });
    }
    prevState = currState;
    if (frames.length >= count) {
      return frames.slice(0, count);
    }
  }
  throw new Error("The recorded Run is too short.");
}

/** Frames of one Level in which Pip never moves. */
function idleFrames(levelId: string, count: number): RenderFrame[] {
  const levels = [CLASSIC_CAMPAIGN_LEVELS, SHOWCASE_LEVELS].find((campaign) =>
    campaign.some(({ id }) => id === levelId),
  );
  const startLevelIndex = levels?.findIndex(({ id }) => id === levelId) ?? -1;
  const level = levels?.[startLevelIndex];
  if (levels === undefined || level === undefined) {
    return fail(`Unknown level: ${levelId}.`);
  }
  const start = createInitialRunState(levels, {
    mode: level.mode,
    seed: 1,
    startLevelIndex,
  });
  const idle: Intent = { move: null, push: false };
  const ticks = Math.ceil(count / FRAMES_PER_TICK);
  return recordFrames(start, Array<Intent>(ticks).fill(idle), count);
}

async function loadFrames(count: number): Promise<RenderFrame[]> {
  const response = await fetch(
    "/test/fixtures/replays/02-classic-01-blocked-push.replay.json",
  );
  const parsed = deserializeReplay(await response.text());
  if (!parsed.ok) {
    throw new Error("The recorded Run could not be read.");
  }
  const { replay } = parsed;
  const start = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
    mode: replay.mode,
    seed: replay.seed,
  });
  return recordFrames(start, decodeIntentRuns(replay.inputs), count);
}

async function mountVariant(
  id: VariantId,
  cameraMode: CameraMode,
): Promise<{ renderer: ModernRenderer; clock: { now: number } }> {
  const variant = VARIANTS[id];
  const clock = { now: 0 };
  const renderer = new ModernRenderer({
    nowMs: () => clock.now,
    options: { quality: variant.quality, cameraMode },
    createBackend: (container, scene, camera, options) =>
      createWebGpuRenderBackend(
        container,
        scene,
        camera,
        options,
        variant.preset,
      ),
    // The stage never resizes, and a resize would undo a variant's pixel density.
    observeResize: () => () => undefined,
  });
  await renderer.mount(stage);
  return { renderer, clock };
}

interface Run {
  readonly canvas: string;
  readonly samples: readonly FrameSample[];
}

async function runVariant(
  id: VariantId,
  frames: readonly RenderFrame[],
): Promise<Run> {
  const { renderer, clock } = await mountVariant(id, cameraMode);
  const pending: Promise<FrameSample>[] = [];
  let lastTimestamp = 0;
  for (const [index, frame] of frames.entries()) {
    const timestamp = await frameClock.advance();
    const sinceLastFrame = timestamp - lastTimestamp;
    lastTimestamp = timestamp;
    clock.now = index * FRAME_MS;
    timer.beginFrame();
    const start = performance.now();
    renderer.render(frame);
    const cpuMs = performance.now() - start;
    const finished = timer.endFrame().then((passes) => ({
      passes,
      frameMs: pace === "uncapped" ? performance.now() - start : sinceLastFrame,
    }));
    if (pace === "uncapped" && (await finished).passes === null) {
      // Nothing would mark the end of the GPU work, leaving only the CPU's share.
      return fail("No WebGPU timestamps here. Use pace=display instead.");
    }
    if (index < WARM_UP_FRAMES) {
      continue;
    }
    pending.push(
      finished.then(({ passes, frameMs }) => ({
        gpuMs: passes === null ? null : gpuBusyMs(passes),
        cpuMs,
        frameMs,
      })),
    );
  }
  const samples = await Promise.all(pending);
  const canvas = stage.querySelector("canvas");
  const size = `${String(canvas?.width)}x${String(canvas?.height)}`;
  renderer.dispose();
  return { canvas: size, samples };
}

function summarizeRuns(id: VariantId, runs: readonly Run[]): VariantReport {
  const gpuRounds = runs.map(({ samples }) =>
    samples.flatMap(({ gpuMs }) => (gpuMs === null ? [] : [gpuMs])),
  );
  return {
    variant: id,
    canvas: runs[0]?.canvas ?? "",
    gpu: gpuRounds.some((round) => round.length === 0)
      ? null
      : summarize(gpuRounds),
    cpu: summarize(runs.map((run) => run.samples.map((s) => s.cpuMs))),
    frame: summarize(runs.map((run) => run.samples.map((s) => s.frameMs))),
  };
}

function toMarkdown(reports: readonly VariantReport[]): string {
  const ms = (value: number): string => value.toFixed(2);
  const cell = (summary: Summary | null): string =>
    summary === null
      ? "not available |"
      : `${ms(summary.median)} (${ms(summary.lowestRound)}–${ms(summary.highestRound)}) | ${ms(summary.p95)}`;
  return [
    "| Variant | Canvas | GPU median (rounds) | GPU p95 | Frame median (rounds) | Frame p95 | CPU median |",
    "|---|---|---|---|---|---|---|",
    ...reports.map(
      (r) =>
        `| ${r.variant} | ${r.canvas} | ${cell(r.gpu)} | ${cell(r.frame)} | ${ms(r.cpu.median)} |`,
    ),
  ].join("\n");
}

const pace = params.get("pace") === "display" ? "display" : "uncapped";
const frameClock = installFrameClock(window, pace, () => performance.now());
const timer = installGpuTimer();
const known = Object.keys(VARIANTS) as VariantId[];
const requested = params.get("variants")?.split(",") ?? known;
const unknown = requested.filter((id) => !known.some((k) => k === id));
if (unknown.length > 0) {
  fail(
    `Unknown variants: ${unknown.join(", ")}. Choose from ${known.join(", ")}.`,
  );
}
const variants = known.filter((id) => requested.includes(id));
const still = readCount("still", 0);
const requestedCamera = params.get("camera") ?? "third_person";
const cameraMode =
  CAMERA_MODES.find((mode) => mode === requestedCamera) ??
  fail(`Unknown camera: ${requestedCamera}.`);

const level = params.get("level");
const chooseFrames = async (count: number): Promise<readonly RenderFrame[]> =>
  level === null ? loadFrames(count) : idleFrames(level, count);

if (still > 0) {
  const frames = await chooseFrames(still);
  const stills: Record<string, string> = {};
  for (const id of variants) {
    report.textContent = `Drawing ${id}`;
    const { renderer, clock } = await mountVariant(id, cameraMode);
    for (const [index, frame] of frames.entries()) {
      await frameClock.advance();
      clock.now = index * FRAME_MS;
      renderer.render(frame);
    }
    // Read in the same task as the last render, before the canvas is presented.
    stills[id] = stage.querySelector("canvas")?.toDataURL("image/png") ?? "";
    // Keep the last variant on screen.
    if (id !== variants.at(-1)) {
      renderer.dispose();
    }
  }
  window.benchStills = stills;
  report.textContent = `Frame ${String(still)}: ${variants.join(", ")}`;
} else {
  const rounds = readCount("rounds", 3);
  const framesPerRound = readCount("frames", 120);
  const total = WARM_UP_FRAMES + framesPerRound;
  const frames = await chooseFrames(total);
  const runs = new Map<VariantId, Run[]>(variants.map((id) => [id, []]));
  for (const [round, order] of interleave(variants, rounds).entries()) {
    for (const id of order) {
      report.textContent = `Round ${String(round + 1)} of ${String(rounds)}: ${id}`;
      runs.get(id)?.push(await runVariant(id, frames));
    }
  }
  const reports = variants.map((id) => summarizeRuns(id, runs.get(id) ?? []));
  window.benchReport = {
    pace,
    level,
    camera: cameraMode,
    rounds,
    framesPerRound,
    devicePixelRatio: window.devicePixelRatio,
    variants: reports,
  };
  report.textContent = `${level ?? "recorded classic-01 Run"}, ${cameraMode}\n${toMarkdown(reports)}`;
}
