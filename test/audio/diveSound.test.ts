import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_AUDIO_SETTINGS,
  WebAudioSink,
  type AudioSettings,
} from "../../src/audio/index.js";
import type { AudioSyncState } from "../../src/audio/audioSink.js";
import {
  INITIAL_AUDIO_PLANNER_STATE,
  planAudioStep,
} from "../../src/audio/cuePlanner.js";
import {
  planDiveRecipe,
  type DiveSoundAction,
} from "../../src/audio/diveSound.js";
import { ModernSoundBank } from "../../src/audio/modernSoundBank.js";
import { RetroSoundBank } from "../../src/audio/retroSoundBank.js";
import { LIVE, runIn } from "../support/audio.js";

const MODERN: AudioSettings = { ...DEFAULT_AUDIO_SETTINGS, profile: "modern" };
const CLEARED: AudioSyncState = {
  phase: "level_clear",
  musicTrack: "act1",
  bossPhase: 0,
  bonusMultiplier: 1,
  freezeActive: false,
  lowTime: false,
  paused: false,
  simSpeedMultiplier: 1,
};

interface Step extends Partial<AudioSyncState> {
  readonly at: number;
}

const START = (swellSec: number): DiveSoundAction => ({
  type: "start",
  swellSec,
});
const STOP: DiveSoundAction = { type: "stop" };

/** What one picture after another does to the whoosh. */
function hear(
  steps: readonly Step[],
  settings = MODERN,
): (DiveSoundAction | null)[] {
  let state = INITIAL_AUDIO_PLANNER_STATE;
  return steps.map(({ at, ...context }) => {
    const plan = planAudioStep(
      state,
      { ...CLEARED, ...context },
      [],
      at,
      settings,
    );
    state = plan.nextState;
    return plan.dive;
  });
}

/** Just enough of an AudioContext to count the voices that play. */
function createFakeContext(state: AudioContextState = "running") {
  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const noises: { loop: boolean; stop: ReturnType<typeof vi.fn> }[] = [];
  const swells: ReturnType<typeof param>[] = [];
  const ctx = {
    state,
    currentTime: 0,
    sampleRate: 8000,
    destination: {},
    resume: () => new Promise<void>(() => undefined),
    suspend: () => Promise.resolve(),
    close: () => Promise.resolve(),
    createGain: () => {
      const gain = param();
      swells.push(gain);
      return { ...node(), gain };
    },
    createBiquadFilter: () => ({ ...node(), type: "", frequency: param() }),
    createDynamicsCompressor: () => ({
      ...node(),
      threshold: param(),
      knee: param(),
      ratio: param(),
      attack: param(),
      release: param(),
    }),
    createOscillator: () => ({
      ...node(),
      type: "",
      frequency: param(),
      start: vi.fn(),
      stop: vi.fn(),
    }),
    createBuffer: (_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: () => {
      const source = { ...node(), loop: false, start: vi.fn(), stop: vi.fn() };
      noises.push(source);
      return source;
    },
  };
  return { ctx: ctx as unknown as AudioContext, raw: ctx, noises, swells };
}

describe("the whoosh of a dive to the next Level", () => {
  it("plays once, timed to the picture", () => {
    expect(
      hear([
        { at: 0 },
        { at: 100, diveInSec: 0.44 },
        { at: 200, diveInSec: 0.34 },
        // A slow picture: the Level comes later than it seemed.
        { at: 700, diveInSec: 0.1 },
        { at: 800, diveInSec: 0 },
        { at: 900, phase: "ready" },
      ]),
    ).toEqual([null, START(0.44), null, null, null, null]);
    // The first picture of the dive came late.
    expect(hear([{ at: 0, diveInSec: 0.22 }])).toEqual([START(0.22)]);
  });

  it("jumps to its peak when the shot is skipped", () => {
    expect(hear([{ at: 0, diveInSec: 0 }])).toEqual([START(0.04)]);
    expect(
      hear([
        { at: 0, diveInSec: 0.44 },
        { at: 17, diveInSec: 0.42 },
        { at: 34, diveInSec: 0 },
        { at: 50, phase: "ready" },
      ]),
    ).toEqual([START(0.44), null, START(0.04), null]);
  });

  it("stops when the dive is called off, and only then", () => {
    expect(
      hear([{ at: 0, diveInSec: 0.4 }, { at: 17, phase: "ready" }, { at: 34 }]),
    ).toEqual([START(0.4), STOP, null]);
  });

  it("stands still in a pause", () => {
    expect(
      hear([
        { at: 0, diveInSec: 0.4 },
        { at: 100, diveInSec: 0.3, paused: true },
        { at: 5000, diveInSec: 0.3 },
        { at: 5300, diveInSec: 0 },
      ]),
    ).toEqual([START(0.4), null, null, null]);
  });

  it("is silent when muted and in fast-forward", () => {
    const dive = [{ at: 0, diveInSec: 0.4 }];
    expect(hear(dive, { ...MODERN, muted: true })).toEqual([null]);
    expect(hear([{ at: 0, diveInSec: 0.4, simSpeedMultiplier: 4 }])).toEqual([
      null,
    ]);
  });

  it("is loudest when the bubbles fill the picture", () => {
    for (const swellSec of [0.04, 0.22, 0.45]) {
      const { noises, tones } = planDiveRecipe(swellSec);
      for (const { delaySec, attackSec = 0 } of noises) {
        expect(delaySec + attackSec).toBeCloseTo(swellSec);
      }
      expect(tones[0]?.delaySec).toBe(swellSec);
    }
  });

  it("swells in the Modern bank and can be stopped, and Retro has none", () => {
    const { ctx, noises, swells } = createFakeContext();
    const bank = new ModernSoundBank(ctx, ctx.createGain(), ctx.createGain());
    bank.playDive(0.45, 2);
    // The buffer holds half a second. A longer noise repeats it.
    expect(noises.map(({ loop }) => loop)).toEqual([true, true]);
    const peaks = swells.flatMap((gain) =>
      gain.linearRampToValueAtTime.mock.calls.filter(
        ([level, time]) => level > 0.2 && Math.abs(time - 2.45) < 1e-6,
      ),
    );
    expect(peaks).toHaveLength(2);
    // Each noise has one planned end. A stop comes on top of it.
    bank.stopDive();
    expect(noises.map(({ stop }) => stop.mock.calls.length)).toEqual([2, 2]);
    bank.dispose();
    bank.playDive(0.45, 3);
    expect(noises).toHaveLength(2);

    const retro = createFakeContext();
    const old = new RetroSoundBank(
      retro.ctx,
      retro.ctx.createGain(),
      retro.ctx.createGain(),
    );
    old.playDive();
    old.stopDive();
    expect(retro.noises).toHaveLength(0);
  });

  it("starts late rather than never when audio is still resuming", async () => {
    const { ctx, raw, noises } = createFakeContext();
    let nowMs = 0;
    const sink = new WebAudioSink({
      settings: MODERN,
      createAudioContext: () => ctx,
      nowMs: () => nowMs,
      setIntervalFn: () => 1,
      clearIntervalFn: vi.fn(),
      visibilityTarget: null,
    });
    await sink.unlock();
    raw.state = "suspended";
    sink.sync(runIn("level_clear"), { ...LIVE, diveInSec: 0.44 }, []);
    expect(noises).toHaveLength(0);
    raw.state = "running";
    nowMs = 100;
    sink.sync(runIn("level_clear"), { ...LIVE, diveInSec: 0.34 }, []);
    expect(noises).toHaveLength(2);
    sink.sync(runIn("level_clear"), { ...LIVE, diveInSec: 0.32 }, []);
    expect(noises).toHaveLength(2);

    // Another Run starts: the whoosh ends with the dive.
    sink.sync(runIn("ready"), LIVE, []);
    expect(noises.map(({ stop }) => stop.mock.calls.length)).toEqual([2, 2]);

    // Retro cuts it off too.
    sink.sync(runIn("level_clear"), { ...LIVE, diveInSec: 0.4 }, []);
    sink.setSettings({ ...MODERN, profile: "retro" });
    expect(noises.at(-1)?.stop).toHaveBeenCalledTimes(2);
    sink.dispose();
  });
});
