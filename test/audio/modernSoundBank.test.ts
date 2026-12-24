import { describe, expect, it, vi } from "vitest";

import { DEFAULT_AUDIO_SETTINGS, WebAudioSink } from "../../src/audio/index.js";
import type { AudioSyncState } from "../../src/audio/audioSink.js";
import { panFromArenaX, type PlannedSfxCue } from "../../src/audio/cues.js";
import {
  planModernCueRecipe,
  planModernMusicStep,
  planModernStingerNotes,
} from "../../src/audio/modernAudioPlanner.js";
import { ModernSoundBank } from "../../src/audio/modernSoundBank.js";
import {
  PENTATONIC_BOUNCE_FREQS_HZ,
  PENTATONIC_CRUSH_FREQS_HZ,
} from "../../src/audio/motifs.js";
import { MUSIC_CROSSFADE_DURATION_SEC } from "../../src/audio/musicPlanner.js";
import { buildUnderwaterReverbImpulse } from "../../src/audio/underwaterReverb.js";
import { ARENA_WIDTH } from "../../src/index.js";

function createFullFakeAudioContext(
  initialState: AudioContextState = "running",
) {
  let state: AudioContextState = initialState;
  let currentTime = 1;
  const panValues: number[] = [];
  const panners: { disconnected: boolean }[] = [];
  const convolverBuffers: AudioBuffer[] = [];
  const gainTracks: {
    setValues: { value: number; time: number }[];
    linearRamps: { value: number; time: number }[];
    events: (
      | { kind: "cancel"; time: number }
      | { kind: "set"; value: number; time: number }
      | { kind: "linear"; value: number; time: number }
    )[];
    disconnected: boolean;
  }[] = [];
  const filterTracks: {
    type: BiquadFilterType;
    setValues: { value: number; time: number }[];
    linearRamps: { value: number; time: number }[];
    disconnected: boolean;
  }[] = [];
  const oscillators: {
    type: OscillatorType;
    startHz: number[];
    onended: (() => void) | null;
    stopCalls: number;
    disconnected: boolean;
  }[] = [];
  const bufferSources: {
    onended: (() => void) | null;
    disconnected: boolean;
  }[] = [];
  let closed = false;

  const makeParam = (
    setSink?: { value: number; time: number }[],
    rampSink?: { value: number; time: number }[],
    eventSink?: (
      | { kind: "cancel"; time: number }
      | { kind: "set"; value: number; time: number }
      | { kind: "linear"; value: number; time: number }
    )[],
  ) => ({
    value: 0,
    cancelScheduledValues: vi.fn((time: number) => {
      eventSink?.push({ kind: "cancel", time });
    }),
    setValueAtTime: vi.fn((value: number, time: number) => {
      setSink?.push({ value, time });
      eventSink?.push({ kind: "set", value, time });
    }),
    linearRampToValueAtTime: vi.fn((value: number, time: number) => {
      rampSink?.push({ value, time });
      eventSink?.push({ kind: "linear", value, time });
    }),
    exponentialRampToValueAtTime: vi.fn(),
  });

  const ctx = {
    get currentTime() {
      return currentTime;
    },
    get state() {
      return state;
    },
    sampleRate: 44_100,
    destination: {},
    resume: vi.fn(async () => {
      state = "running";
      await Promise.resolve();
    }),
    suspend: vi.fn(async () => {
      state = "suspended";
      await Promise.resolve();
    }),
    close: vi.fn(async () => {
      closed = true;
      state = "closed";
      await Promise.resolve();
    }),
    createGain: vi.fn(() => {
      const record = {
        setValues: [] as { value: number; time: number }[],
        linearRamps: [] as { value: number; time: number }[],
        events: [] as (
          | { kind: "cancel"; time: number }
          | { kind: "set"; value: number; time: number }
          | { kind: "linear"; value: number; time: number }
        )[],
        disconnected: false,
      };
      gainTracks.push(record);
      return {
        gain: makeParam(record.setValues, record.linearRamps, record.events),
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          record.disconnected = true;
        }),
      };
    }),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: makeParam(),
      knee: makeParam(),
      ratio: makeParam(),
      attack: makeParam(),
      release: makeParam(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => {
      const record = {
        type: "lowpass" as BiquadFilterType,
        setValues: [] as { value: number; time: number }[],
        linearRamps: [] as { value: number; time: number }[],
        disconnected: false,
      };
      filterTracks.push(record);
      return {
        get type() {
          return record.type;
        },
        set type(next: BiquadFilterType) {
          record.type = next;
        },
        frequency: makeParam(record.setValues, record.linearRamps),
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          record.disconnected = true;
        }),
      };
    }),
    createStereoPanner: vi.fn(() => {
      const panRecord = { disconnected: false };
      panners.push(panRecord);
      const panParam = {
        value: 0,
        setValueAtTime: vi.fn((v: number) => {
          panValues.push(v);
        }),
      };
      return {
        pan: panParam,
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          panRecord.disconnected = true;
        }),
      };
    }),
    createConvolver: vi.fn(() => {
      let buf: AudioBuffer | null = null;
      return {
        get buffer() {
          return buf;
        },
        set buffer(next: AudioBuffer | null) {
          buf = next;
          if (next !== null) {
            convolverBuffers.push(next);
          }
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }),
    createOscillator: vi.fn(() => {
      const record = {
        type: "sine" as OscillatorType,
        startHz: [] as number[],
        onended: null as (() => void) | null,
        stopCalls: 0,
        disconnected: false,
      };
      oscillators.push(record);
      return {
        get type() {
          return record.type;
        },
        set type(next: OscillatorType) {
          record.type = next;
        },
        get onended() {
          return record.onended;
        },
        set onended(fn: (() => void) | null) {
          record.onended = fn;
        },
        frequency: {
          value: 0,
          setValueAtTime: vi.fn((hz: number) => {
            record.startHz.push(hz);
          }),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          record.disconnected = true;
        }),
        start: vi.fn(),
        stop: vi.fn(() => {
          record.stopCalls += 1;
        }),
      };
    }),
    createBuffer: vi.fn((channels: number, length: number) => {
      const channelArrays = Array.from(
        { length: channels },
        () => new Float32Array(length),
      );
      return {
        numberOfChannels: channels,
        length,
        getChannelData: (ch: number) =>
          channelArrays[ch] ?? new Float32Array(length),
      };
    }),
    createBufferSource: vi.fn(() => {
      const record = {
        onended: null as (() => void) | null,
        disconnected: false,
      };
      bufferSources.push(record);
      return {
        buffer: null,
        get onended() {
          return record.onended;
        },
        set onended(fn: (() => void) | null) {
          record.onended = fn;
        },
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          record.disconnected = true;
        }),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    advanceTime(sec: number) {
      currentTime += sec;
    },
    getStats: () => ({
      closed,
      panValues,
      panners,
      convolverBuffers,
      gainTracks,
      filterTracks,
      oscillators,
      bufferSources,
      bufferSourceCount: bufferSources.length,
    }),
  };
}

describe("pure Modern audio planners (reverb impulse, cues, stingers, and 5 motifs)", () => {
  it("synthesizes deterministic stereo underwater reverb impulse responses without Math.random()", () => {
    const a = buildUnderwaterReverbImpulse(44_100, 1.15, 2.8);
    const b = buildUnderwaterReverbImpulse(44_100, 1.15, 2.8);

    expect(a.left).toEqual(b.left);
    expect(a.right).toEqual(b.right);
    expect(a.left).not.toEqual(a.right);
    expect(a.left.length).toBe(Math.floor(44_100 * 1.15));

    let earlyEnergy = 0;
    let tailEnergy = 0;
    const len = a.left.length;
    for (let i = 0; i < len; i += 1) {
      const sample = a.left[i] ?? 0;
      expect(Number.isFinite(sample)).toBe(true);
      if (i < 2000) {
        earlyEnergy += sample * sample;
      } else if (i > len - 2000) {
        tailEnergy += sample * sample;
      }
    }
    expect(earlyEnergy).toBeGreaterThan(tailEnergy * 10);

    // Sanitizes invalid parameters cleanly
    const clamped = buildUnderwaterReverbImpulse(Number.NaN, -1, 0);
    expect(clamped.sampleRate).toBe(44_100);
    expect(clamped.left.length).toBeGreaterThan(256);
  });

  it("plans all 23 Modern SFX cues, pentatonic escalations, and stingers cleanly", () => {
    for (let step = 0; step < 4; step += 1) {
      const bouncePlan = planModernCueRecipe({
        kind: "bubble_bounce",
        priority: "normal",
        durationMs: 95,
        cooldownMs: 30,
        pan: panFromArenaX(step * 4, "modern"),
        step,
        variant: "bounce3",
      });
      expect(bouncePlan.tones[0]?.startHz).toBe(
        PENTATONIC_BOUNCE_FREQS_HZ[step],
      );
      expect(bouncePlan.pan).toBeGreaterThanOrEqual(-0.65);
      expect(bouncePlan.pan).toBeLessThanOrEqual(0.65);
    }

    for (let step = 0; step < 5; step += 1) {
      const crushPlan = planModernCueRecipe({
        kind: "enemy_crushed",
        priority: "high",
        durationMs: 220,
        cooldownMs: 30,
        pan: 0.4,
        step,
        variant: "crab",
      });
      expect(crushPlan.tones[0]?.startHz).toBe(PENTATONIC_CRUSH_FREQS_HZ[step]);
      expect(crushPlan.tones.length).toBe(step >= 2 ? 4 : 3);
    }

    const cueVariants: readonly Pick<
      PlannedSfxCue,
      "kind" | "variant" | "step" | "pan"
    >[] = [
      { kind: "bubble_push", variant: "clear", step: 0, pan: -0.65 },
      { kind: "bubble_blocked", variant: "jewel", step: 0, pan: 0 },
      { kind: "bubble_stop", variant: "bounce1", step: 0, pan: 0.2 },
      { kind: "bubble_pop", variant: "blocked_push", step: 0, pan: -0.2 },
      { kind: "bubble_pop", variant: "high_bonus", step: 0, pan: 0.3 },
      { kind: "dynamite_fuse", variant: "dynamite_std", step: 0, pan: 0 },
      { kind: "dynamite_blast", variant: "std", step: 0, pan: -0.5 },
      { kind: "dynamite_blast", variant: "super", step: 0, pan: 0.5 },
      { kind: "enemy_trapped", variant: "freeze", step: 0, pan: 0.1 },
      { kind: "enemy_freed", variant: "squid", step: 0, pan: -0.1 },
      { kind: "ink_trap_fired", variant: "ink", step: 0, pan: 0.65 },
      { kind: "jewel_fused", variant: "edge", step: 0, pan: 0 },
      { kind: "jewel_fused", variant: "interior_l", step: 1, pan: 0 },
      { kind: "jewel_fused", variant: "interior_line", step: 2, pan: 0 },
      { kind: "drifter_spawned", variant: "pearl", step: 0, pan: 0 },
      { kind: "drifter_collected", variant: "pearl", step: 0, pan: 0 },
      { kind: "drifter_collected", variant: "pearl_complete", step: 0, pan: 0 },
      { kind: "drifter_collected", variant: "freeze", step: 0, pan: 0 },
      { kind: "drifter_collected", variant: "invis", step: 0, pan: 0 },
      { kind: "extra_life", variant: "score_threshold", step: 0, pan: 0 },
      { kind: "pip_died", variant: "enemy", step: 0, pan: 0 },
      { kind: "close_call", variant: "", step: 0, pan: 0 },
      { kind: "friendly_fire", variant: "own_goal", step: 0, pan: 0 },
      { kind: "pip_respawned", variant: "respawn", step: 0, pan: 0 },
      { kind: "ammo_respawned", variant: "bounce1", step: 0, pan: -0.4 },
      { kind: "current_deflect", variant: "right", step: 2, pan: 0.3 },
      { kind: "boss_telegraph", variant: "telegraph", step: 0, pan: 0 },
      { kind: "boss_slam", variant: "slam", step: 0, pan: 0 },
      { kind: "boss_damaged", variant: "ricochet_bubble", step: 2, pan: 0.1 },
      { kind: "boss_defeated", variant: "defeated", step: 0, pan: 0 },
    ];

    for (const c of cueVariants) {
      const plan = planModernCueRecipe({
        ...c,
        priority: c.kind === "ammo_respawned" ? "low" : "normal",
        durationMs: 120,
        cooldownMs: 40,
      });
      expect(plan.tones.length + plan.noises.length).toBeGreaterThan(0);
    }

    expect(
      planModernCueRecipe({
        kind: "bubble_push",
        priority: "normal",
        durationMs: 100,
        cooldownMs: 40,
        pan: Number.NaN,
        step: 0,
        variant: "clear",
      }).pan,
    ).toBe(0);

    for (const stinger of [
      "ready",
      "level_clear",
      "run_won",
      "game_over",
    ] as const) {
      expect(planModernStingerNotes(stinger).length).toBeGreaterThanOrEqual(6);
    }
  });

  it("plans all 5 Modern motifs, freeze celesta shift, lowTime sonar, and 3-phase Kraken intensity escalation", () => {
    for (const track of ["act1", "act2", "act3", "act4", "kraken"] as const) {
      const downbeat = planModernMusicStep(0, 0.125, {
        active: true,
        track,
        tempoBpm: 120,
        freezeTimbre: false,
        lowTimePulse: false,
        ducked: false,
        bossPhase: track === "kraken" ? 1 : 0,
        bonusMultiplier: 1,
      });
      expect(downbeat.tones.length).toBeGreaterThanOrEqual(4);
    }

    const freezeStep = planModernMusicStep(0, 0.125, {
      active: true,
      track: "act3",
      tempoBpm: 112,
      freezeTimbre: true,
      lowTimePulse: true,
      ducked: false,
      bonusMultiplier: 1,
    });
    expect(freezeStep.tones.some((t) => t.wave === "sine")).toBe(true);

    const lowPulseOdd = planModernMusicStep(1, 0.125, {
      active: true,
      track: "act1",
      tempoBpm: 127.6,
      freezeTimbre: false,
      lowTimePulse: true,
      ducked: false,
      bonusMultiplier: 1,
    });
    expect(lowPulseOdd.tones.some((t) => t.freqHz === 1046.5)).toBe(true);

    // Kraken intensity grows monotonically across phases 1 -> 2 -> 3
    const p1 = planModernMusicStep(2, 0.11, {
      active: true,
      track: "kraken",
      tempoBpm: 126,
      freezeTimbre: false,
      lowTimePulse: false,
      ducked: false,
      bossPhase: 1,
      bonusMultiplier: 1,
    });
    const p2 = planModernMusicStep(2, 0.11, {
      active: true,
      track: "kraken",
      tempoBpm: 134,
      freezeTimbre: false,
      lowTimePulse: false,
      ducked: false,
      bossPhase: 2,
      bonusMultiplier: 1,
    });
    const p3 = planModernMusicStep(0, 0.1, {
      active: true,
      track: "kraken",
      tempoBpm: 142,
      freezeTimbre: false,
      lowTimePulse: false,
      ducked: false,
      bossPhase: 3,
      bonusMultiplier: 1,
    });
    expect(p2.tones.length).toBeGreaterThan(p1.tones.length);
    expect(p3.tones.some((t) => t.wave === "sawtooth")).toBe(true);
  });
});

describe("ModernSoundBank and WebAudioSink Retro <-> Modern runtime switching", () => {
  it("drives StereoPannerNode and ConvolverNode in ModernSoundBank and degrades cleanly on minimal contexts", () => {
    const fake = createFullFakeAudioContext("running");
    const sfxBus = fake.ctx.createGain();
    const musicBus = fake.ctx.createGain();
    const bank = new ModernSoundBank(fake.ctx, sfxBus, musicBus);

    expect(bank.profile).toBe("modern");
    expect(bank.getStepCount("kraken")).toBe(64);
    expect(fake.getStats().convolverBuffers).toHaveLength(2);

    // Left/center/right spatial panning mapped from arena x [0..15] -> [-0.65..+0.65]
    bank.playCue(
      {
        kind: "bubble_push",
        priority: "normal",
        durationMs: 100,
        cooldownMs: 40,
        pan: panFromArenaX(0, "modern"),
        step: 0,
        variant: "clear",
      },
      1,
    );
    bank.playCue(
      {
        kind: "dynamite_blast",
        priority: "high",
        durationMs: 420,
        cooldownMs: 40,
        pan: panFromArenaX(ARENA_WIDTH - 1, "modern"),
        step: 0,
        variant: "super",
      },
      2,
    );
    expect(fake.getStats().panValues).toContain(-0.65);
    expect(fake.getStats().panValues).toContain(0.65);

    // Firing onended on SFX oscillator and noise buffer source disconnects osc/src, filter, gain, panNode, and wetSend
    const cueOscs = fake.getStats().oscillators;
    expect(cueOscs.length).toBeGreaterThan(0);
    for (const oscRec of cueOscs) {
      oscRec.onended?.();
      expect(oscRec.disconnected).toBe(true);
    }
    for (const srcRec of fake.getStats().bufferSources) {
      srcRec.onended?.();
      expect(srcRec.disconnected).toBe(true);
    }
    expect(fake.getStats().panners.every((p) => p.disconnected)).toBe(true);
    expect(fake.getStats().filterTracks.every((f) => f.disconnected)).toBe(
      true,
    );

    // Stinger cleanup on quick stop & natural end disconnects all stinger nodes (osc, gain, panNode, wetSend)
    const pannersBeforeStinger = fake.getStats().panners.length;
    const gainsBeforeStinger = fake.getStats().gainTracks.length;
    bank.playStinger("run_won", 3);
    const firstOsc = fake
      .getStats()
      .oscillators.find((o) => o.onended !== null);
    firstOsc?.onended?.();
    bank.stopStinger();
    expect(
      fake
        .getStats()
        .panners.slice(pannersBeforeStinger)
        .every((p) => p.disconnected),
    ).toBe(true);
    expect(
      fake
        .getStats()
        .gainTracks.slice(gainsBeforeStinger)
        .every((g) => g.disconnected),
    ).toBe(true);

    // Schedule music steps across Kraken phases (including step 2 hat & offbeat pulse) & setMusicReverbLevel
    bank.scheduleMusicStep(0, 4, 0.11, {
      active: true,
      track: "kraken",
      tempoBpm: 142,
      freezeTimbre: false,
      lowTimePulse: true,
      ducked: false,
      bossPhase: 3,
      bonusMultiplier: 1,
    });
    bank.scheduleMusicStep(2, 4.11, 0.11, {
      active: true,
      track: "kraken",
      tempoBpm: 142,
      freezeTimbre: false,
      lowTimePulse: false,
      ducked: false,
      bossPhase: 2,
      bonusMultiplier: 1,
    });

    // Anchored reverb fade-out: cancelScheduledValues(now) -> setValueAtTime(0.24, now) -> linearRampToValueAtTime(0, now + 0.3)
    const musicWetReturnGain = fake.getStats().gainTracks[5];
    if (musicWetReturnGain === undefined) {
      throw new Error("Expected musicReverbReturn gain track");
    }
    const eventsBeforeFadeOut = musicWetReturnGain.events.length;
    fake.advanceTime(2);
    bank.setMusicReverbLevel(false, 0.3);
    const fadeOutEvents = musicWetReturnGain.events.slice(eventsBeforeFadeOut);
    expect(fadeOutEvents).toEqual([
      { kind: "cancel", time: 3 },
      { kind: "set", value: 0.24, time: 3 },
      { kind: "linear", value: 0, time: 3.3 },
    ]);

    // Subsequent instant or ramped restoration anchors from tracked 0 level cleanly
    fake.advanceTime(1);
    bank.setMusicReverbLevel(true, 0.3);
    expect(musicWetReturnGain.events.slice(-3)).toEqual([
      { kind: "cancel", time: 4 },
      { kind: "set", value: 0, time: 4 },
      { kind: "linear", value: 0.24, time: 4.3 },
    ]);
    bank.setMusicReverbLevel(true, 0);

    // Minimal AudioContext fallback without createStereoPanner / createConvolver (and minimal GainParam without cancelScheduledValues)
    const createMinimalGain = () => {
      const g = fake.ctx.createGain();
      return {
        gain: {
          value: 0,
          setValueAtTime: (v: number, t: number) => g.gain.setValueAtTime(v, t),
          linearRampToValueAtTime: (v: number, t: number) =>
            g.gain.linearRampToValueAtTime(v, t),
          exponentialRampToValueAtTime: (v: number, t: number) =>
            g.gain.exponentialRampToValueAtTime(v, t),
        },
        connect: (dest: AudioNode) => g.connect(dest),
        disconnect: () => {
          g.disconnect();
        },
      };
    };
    const minimalCtx = {
      currentTime: 1,
      sampleRate: 44_100,
      destination: fake.ctx.destination,
      createGain: createMinimalGain,
      createOscillator: () => fake.ctx.createOscillator(),
      createBiquadFilter: () => fake.ctx.createBiquadFilter(),
      createBuffer: (ch: number, len: number, sr: number) =>
        fake.ctx.createBuffer(ch, len, sr),
      createBufferSource: () => fake.ctx.createBufferSource(),
    } as unknown as AudioContext;
    const minBank = new ModernSoundBank(minimalCtx, sfxBus, musicBus);
    minBank.setMusicReverbLevel(false, 0.3);
    // Also verify setMusicReverbLevel handles GainParam without cancelScheduledValues on a convolver-enabled minimal ctx
    const noCancelConvolverCtx = {
      currentTime: 1,
      sampleRate: 44_100,
      destination: fake.ctx.destination,
      createGain: createMinimalGain,
      createOscillator: () => fake.ctx.createOscillator(),
      createBiquadFilter: () => fake.ctx.createBiquadFilter(),
      createBuffer: (ch: number, len: number, sr: number) =>
        fake.ctx.createBuffer(ch, len, sr),
      createBufferSource: () => fake.ctx.createBufferSource(),
      createConvolver: () => fake.ctx.createConvolver(),
    } as unknown as AudioContext;
    const noCancelBank = new ModernSoundBank(
      noCancelConvolverCtx,
      sfxBus,
      musicBus,
    );
    noCancelBank.setMusicReverbLevel(false, 0.3);
    noCancelBank.dispose();
    minBank.playCue(
      {
        kind: "bubble_push",
        priority: "normal",
        durationMs: 100,
        cooldownMs: 40,
        pan: 0.2,
        step: 0,
        variant: "clear",
      },
      1,
    );
    minBank.playStinger("ready", 1);
    for (const res of (fake.ctx.createOscillator as ReturnType<typeof vi.fn>)
      .mock.results) {
      const oscObj = res.value as { stop: () => void };
      vi.spyOn(oscObj, "stop").mockImplementation(() => {
        throw new Error("already stopped");
      });
    }
    expect(() => {
      minBank.stopStinger();
    }).not.toThrow();
    minBank.dispose();

    bank.dispose();
    // Post-dispose calls are safe no-ops
    bank.playCue(
      {
        kind: "bubble_push",
        priority: "normal",
        durationMs: 100,
        cooldownMs: 40,
        pan: 0,
        step: 0,
        variant: "clear",
      },
      5,
    );
    bank.playStinger("ready", 5);
    bank.scheduleMusicStep(0, 5, 0.1, {
      active: true,
      track: "act1",
      tempoBpm: 116,
      freezeTimbre: false,
      lowTimePulse: false,
      ducked: false,
      bonusMultiplier: 1,
    });
    bank.dispose();
  });

  it("hot-swaps RetroSoundBank <-> ModernSoundBank with ~300ms crossfade and applies Agent waiting ducking in WebAudioSink", async () => {
    const fake = createFullFakeAudioContext("running");
    let nowMs = 1000;

    const sink = new WebAudioSink({
      settings: { ...DEFAULT_AUDIO_SETTINGS, profile: "retro" },
      createAudioContext: () => fake.ctx,
      nowMs: () => nowMs,
      visibilityTarget: null,
    });

    await sink.unlock();
    expect(sink.getActiveProfile()).toBe("retro");

    const baseCtx: AudioSyncState = {
      phase: "playing",
      musicTrack: "act1",
      bossPhase: 0,
      bonusMultiplier: 1,
      freezeActive: false,
      lowTime: false,
      paused: false,
      simSpeedMultiplier: 1,
    };

    sink.sync(baseCtx, []);
    sink.tickMusicScheduler();

    // Hot-swap Retro -> Modern mid-Run triggers ModernSoundBank creation and 300ms lane crossfade
    nowMs = 1500;
    fake.advanceTime(0.5);
    sink.setSettings({ ...DEFAULT_AUDIO_SETTINGS, profile: "modern" });
    expect(sink.getActiveProfile()).toBe("modern");
    expect(fake.getStats().convolverBuffers.length).toBeGreaterThanOrEqual(2);

    // Lane B ramped to 1 over 0.3s (300 ms)
    const laneRamps = fake
      .getStats()
      .gainTracks.flatMap((g) => g.linearRamps)
      .filter(
        (r) =>
          Math.abs(
            r.time - (fake.ctx.currentTime + MUSIC_CROSSFADE_DURATION_SEC),
          ) < 0.01,
      );
    expect(laneRamps.length).toBeGreaterThanOrEqual(2);

    // Agent waiting triggers -6dB + 1200Hz ducking sweep over 300ms, then recovers cleanly
    nowMs = 2000;
    fake.advanceTime(0.5);
    sink.sync({ ...baseCtx, agentWaiting: true }, []);
    const duckFilter = fake.getStats().filterTracks[1];
    expect(duckFilter?.linearRamps.some((r) => r.value === 1200)).toBe(true);

    nowMs = 2500;
    fake.advanceTime(0.5);
    sink.sync(
      { ...baseCtx, agentWaiting: false, musicTrack: "kraken", bossPhase: 2 },
      [],
    );
    expect(duckFilter?.linearRamps.some((r) => r.value === 20_000)).toBe(true);
    sink.tickMusicScheduler();

    // Spatial SFX panning fires in Modern mode
    nowMs = 2600;
    sink.sync({ ...baseCtx, musicTrack: "kraken", bossPhase: 2 }, [
      {
        type: "bubbleBounced",
        tick: 5,
        entityId: 1,
        kind: "bounce2",
        x: 0,
        y: 4,
        dir: "right",
        remainingBounces: 1,
      },
    ]);
    expect(fake.getStats().panValues).toContain(-0.65);

    // Hot-swap back Modern -> Retro anchors musicReverbReturn setValueAtTime before linearRampToValueAtTime(0, now + 0.3)
    fake.advanceTime(0.4);
    const reverbReturnTrack = fake
      .getStats()
      .gainTracks.find((g) =>
        g.setValues.some((s) => Math.abs(s.value - 0.24) < 0.001),
      );
    const revEventsBefore = reverbReturnTrack?.events.length ?? 0;
    sink.setSettings({ ...DEFAULT_AUDIO_SETTINGS, profile: "retro" });
    expect(sink.getActiveProfile()).toBe("retro");
    expect(reverbReturnTrack?.events.slice(revEventsBefore)).toEqual([
      { kind: "cancel", time: fake.ctx.currentTime },
      { kind: "set", value: 0.24, time: fake.ctx.currentTime },
      {
        kind: "linear",
        value: 0,
        time: fake.ctx.currentTime + MUSIC_CROSSFADE_DURATION_SEC,
      },
    ]);

    sink.dispose();
    expect(fake.getStats().closed).toBe(true);

    // Booting directly in Modern mode and tracking pre-unlock track change
    const directFake = createFullFakeAudioContext("running");
    const directModernSink = new WebAudioSink({
      settings: { ...DEFAULT_AUDIO_SETTINGS, profile: "modern" },
      createAudioContext: () => directFake.ctx,
      nowMs: () => nowMs,
      visibilityTarget: null,
    });
    directModernSink.sync({ ...baseCtx, musicTrack: "act3" }, []);
    await directModernSink.unlock();
    expect(directModernSink.getActiveProfile()).toBe("modern");
    directModernSink.dispose();
  });

  it("starts an interrupted crossfade, reverb ramp, or ducking sweep from the audible value", async () => {
    const fake = createFullFakeAudioContext("running");
    const sink = new WebAudioSink({
      settings: { ...DEFAULT_AUDIO_SETTINGS, profile: "retro" },
      createAudioContext: () => fake.ctx,
      nowMs: () => 1000,
      setIntervalFn: () => 1,
      clearIntervalFn: vi.fn(),
      visibilityTarget: null,
    });
    await sink.unlock();
    const playing: AudioSyncState = {
      phase: "playing",
      musicTrack: "act1",
      bossPhase: 0,
      bonusMultiplier: 1,
      freezeActive: false,
      lowTime: false,
      paused: false,
      simSpeedMultiplier: 1,
    };
    sink.sync(playing, []);

    // Anchors set at the current time on every gain that then ramps to a new target.
    const rampsFromNow = () => {
      const now = fake.ctx.currentTime;
      return fake.getStats().gainTracks.flatMap((track) => {
        const [anchor, ramp] = track.events.slice(-2);
        return anchor?.kind === "set" &&
          ramp?.kind === "linear" &&
          anchor.time === now
          ? [{ from: anchor.value, to: ramp.value }]
          : [];
      });
    };

    sink.setSettings({ ...DEFAULT_AUDIO_SETTINGS, profile: "modern" });
    expect(rampsFromNow()).toEqual(
      expect.arrayContaining([
        { from: 1, to: 0 },
        { from: 0, to: 1 },
      ]),
    );

    // Swap back after a third of the fade: lanes are at 2/3 and 1/3, not at their targets.
    fake.advanceTime(MUSIC_CROSSFADE_DURATION_SEC / 3);
    sink.setSettings({ ...DEFAULT_AUDIO_SETTINGS, profile: "retro" });
    const laneRamps = rampsFromNow().filter((r) => r.from !== 0.24);
    expect(laneRamps).toHaveLength(2);
    expect(laneRamps[0]?.from).toBeCloseTo(2 / 3);
    expect(laneRamps[0]?.to).toBe(1);
    expect(laneRamps[1]?.from).toBeCloseTo(1 / 3);
    expect(laneRamps[1]?.to).toBe(0);

    // The Modern reverb return is halfway down when the third swap turns it back up.
    fake.advanceTime(MUSIC_CROSSFADE_DURATION_SEC / 2);
    sink.setSettings({ ...DEFAULT_AUDIO_SETTINGS, profile: "modern" });
    const reverbRamp = rampsFromNow().find((r) => r.to === 0.24);
    expect(reverbRamp?.from).toBeCloseTo(0.12);

    // An Agent answer that arrives halfway through the ducking sweep.
    fake.advanceTime(1);
    sink.sync({ ...playing, agentWaiting: true }, []);
    const ducked = rampsFromNow()[0]?.to ?? 1;
    expect(ducked).toBeCloseTo(0.501, 2);
    fake.advanceTime(0.15);
    sink.sync({ ...playing, agentWaiting: false }, []);
    expect(rampsFromNow()).toHaveLength(1);
    expect(rampsFromNow()[0]?.from).toBeCloseTo((1 + ducked) / 2);
    sink.dispose();
  });
});
