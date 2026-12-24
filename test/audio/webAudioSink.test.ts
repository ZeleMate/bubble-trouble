import { describe, expect, it, vi } from "vitest";

import { DEFAULT_AUDIO_SETTINGS, WebAudioSink } from "../../src/audio/index.js";
import type { AudioSyncState } from "../../src/audio/audioSink.js";
import {
  ACT1_C_MAJOR_MOTIF,
  ACT2_D_DORIAN_MOTIF,
  ACT3_A_MINOR_MOTIF,
  ACT4_E_PHRYGIAN_MOTIF,
  KRAKEN_G_MINOR_MOTIF,
  getMotifForTrack,
} from "../../src/audio/motifs.js";
import { RetroSoundBank } from "../../src/audio/retroSoundBank.js";
import type { VisibilityTarget } from "../../src/audio/webAudioSink.js";
import type { SimEvent } from "../../src/sim/index.js";

function createFakeAudioContext(initialState: AudioContextState = "suspended") {
  let state: AudioContextState = initialState;
  let currentTime = 1;
  const oscillators: {
    type: OscillatorType;
    startedAt: number[];
    stoppedAt: number[];
    stopCalls: number;
    disconnected: boolean;
    onended: (() => void) | null;
  }[] = [];
  const bufferSources: { startedAt: number[]; stoppedAt: number[] }[] = [];
  const gains: { values: number[]; disconnected: boolean }[] = [];
  const filters: { type: BiquadFilterType; freqValues: number[] }[] = [];
  let closed = false;
  let resumeCalls = 0;
  let suspendCalls = 0;

  const makeParam = (sink?: number[]) => ({
    value: 0,
    setValueAtTime: vi.fn((v: number) => {
      sink?.push(v);
    }),
    linearRampToValueAtTime: vi.fn((v: number) => {
      sink?.push(v);
    }),
    exponentialRampToValueAtTime: vi.fn((v: number) => {
      sink?.push(v);
    }),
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
      resumeCalls += 1;
      state = "running";
      await Promise.resolve();
    }),
    suspend: vi.fn(async () => {
      suspendCalls += 1;
      state = "suspended";
      await Promise.resolve();
    }),
    close: vi.fn(async () => {
      closed = true;
      state = "closed";
      await Promise.resolve();
    }),
    createGain: vi.fn(() => {
      const record = { values: [] as number[], disconnected: false };
      gains.push(record);
      return {
        gain: makeParam(record.values),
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
        freqValues: [] as number[],
      };
      filters.push(record);
      return {
        get type() {
          return record.type;
        },
        set type(next: BiquadFilterType) {
          record.type = next;
        },
        frequency: makeParam(record.freqValues),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }),
    createOscillator: vi.fn(() => {
      const record = {
        type: "sine" as OscillatorType,
        startedAt: [] as number[],
        stoppedAt: [] as number[],
        stopCalls: 0,
        disconnected: false,
        onended: null as (() => void) | null,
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
        frequency: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn(() => {
          record.disconnected = true;
        }),
        start: vi.fn((when?: number) => {
          record.startedAt.push(when ?? 0);
        }),
        stop: vi.fn((when?: number) => {
          record.stopCalls += 1;
          record.stoppedAt.push(when ?? 0);
        }),
      };
    }),
    createBuffer: vi.fn((_channels: number, length: number) => {
      const data = new Float32Array(length);
      return {
        getChannelData: () => data,
      };
    }),
    createBufferSource: vi.fn(() => {
      const record = {
        startedAt: [] as number[],
        stoppedAt: [] as number[],
      };
      bufferSources.push(record);
      return {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn((when?: number) => {
          record.startedAt.push(when ?? 0);
        }),
        stop: vi.fn((when?: number) => {
          record.stoppedAt.push(when ?? 0);
        }),
      };
    }),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    advanceTime(sec: number) {
      currentTime += sec;
    },
    getStats: () => ({
      state,
      closed,
      resumeCalls,
      suspendCalls,
      oscillatorCount: oscillators.length,
      oscillators,
      bufferSourceCount: bufferSources.length,
      gains,
      filters,
    }),
  };
}

describe("WebAudioSink and RetroSoundBank", () => {
  it("builds Web Audio graph, plays SFX/stingers, schedules 116 BPM Act 1 motif, and suspends on pause/visibility", async () => {
    const fake = createFakeAudioContext("suspended");
    let nowMs = 0;
    const timerRef: { cb: (() => void) | null } = { cb: null };
    const clearIntervalFn = vi.fn();

    let visibilityState = "visible";
    const visListeners = new Set<() => void>();
    const visibilityTarget: VisibilityTarget = {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener(_type, cb) {
        visListeners.add(cb);
      },
      removeEventListener(_type, cb) {
        visListeners.delete(cb);
      },
    };

    const sink = new WebAudioSink({
      createAudioContext: () => fake.ctx,
      nowMs: () => nowMs,
      setIntervalFn: (cb) => {
        timerRef.cb = cb;
        return 42;
      },
      clearIntervalFn,
      visibilityTarget,
    });

    await sink.unlock();
    expect(fake.getStats().resumeCalls).toBe(1);
    expect(fake.getStats().state).toBe("running");

    const baseCtx: AudioSyncState = {
      phase: "ready",
      musicTrack: "act1",
      bossPhase: 0,
      bonusMultiplier: 1,
      freezeActive: false,
      lowTime: false,
      paused: false,
      simSpeedMultiplier: 1,
    };

    // Ready stinger plays
    sink.sync(baseCtx, []);
    expect(fake.getStats().oscillatorCount).toBeGreaterThan(0);

    // Move to playing after 1.2s stinger finishes & schedule 116 BPM lookahead notes
    nowMs = 2000;
    fake.advanceTime(2);
    const oscBeforeMusic = fake.getStats().oscillatorCount;
    sink.sync({ ...baseCtx, phase: "playing" }, []);
    timerRef.cb?.();
    expect(fake.getStats().oscillatorCount).toBeGreaterThan(oscBeforeMusic);

    // Freeze timbre & lowTime pulse switch filter + schedule crystalline notes across multiple 16th steps
    nowMs = 2200;
    fake.advanceTime(0.35);
    sink.sync(
      { ...baseCtx, phase: "playing", freezeActive: true, lowTime: true },
      [
        {
          type: "bubbleBounced",
          tick: 10,
          entityId: 1,
          kind: "bounce2",
          x: 4,
          y: 4,
          dir: "right",
          remainingBounces: 1,
        },
        {
          type: "enemyCrushed",
          tick: 10,
          entityId: 2,
          archetype: "urchin",
          x: 5,
          y: 4,
          points: 100,
          comboCount: 1,
          bounces: 0,
          multiplier: 1,
        },
      ],
    );
    sink.tickMusicScheduler();
    const musicFilter = fake.getStats().filters[0];
    expect(musicFilter?.type).toBe("highpass");
    expect(fake.getStats().bufferSourceCount).toBeGreaterThan(0);

    // Pausing suspends context; resuming resumes it.
    sink.sync({ ...baseCtx, phase: "playing", paused: true }, []);
    expect(fake.getStats().suspendCalls).toBe(1);

    sink.sync({ ...baseCtx, phase: "playing", paused: false }, []);
    expect(fake.getStats().resumeCalls).toBe(2);

    // Hidden tab visibility suspends context cleanly.
    visibilityState = "hidden";
    for (const fn of visListeners) {
      fn();
    }
    expect(fake.getStats().suspendCalls).toBe(2);

    visibilityState = "visible";
    for (const fn of visListeners) {
      fn();
    }
    expect(fake.getStats().resumeCalls).toBe(3);

    // Muting sets master gain to 0 and suspends.
    sink.setSettings({ ...DEFAULT_AUDIO_SETTINGS, muted: true });
    expect(fake.getStats().suspendCalls).toBe(3);

    sink.dispose();
    expect(clearIntervalFn).toHaveBeenCalledWith(42);
    expect(visListeners.size).toBe(0);
    expect(fake.getStats().closed).toBe(true);

    // Post-dispose calls are safe no-ops.
    sink.sync(baseCtx, []);
    sink.setSettings(DEFAULT_AUDIO_SETTINGS);
    await sink.unlock();
    sink.dispose();
  });

  it("synthesizes every RetroSoundBank SFX and stinger without errors", () => {
    const fake = createFakeAudioContext("running");
    const sfxBus = fake.ctx.createGain();
    const musicBus = fake.ctx.createGain();
    const bank = new RetroSoundBank(fake.ctx, sfxBus, musicBus);

    expect(bank.getStepCount()).toBe(64);

    bank.playStinger("ready", 1);
    bank.playStinger("level_clear", 3);
    bank.playStinger("run_won", 5);
    bank.playStinger("game_over", 9);

    const cueCases = [
      { kind: "bubble_push", variant: "clear" },
      { kind: "bubble_blocked", variant: "jewel" },
      { kind: "bubble_bounce", variant: "bounce3", step: 2 },
      { kind: "bubble_stop", variant: "bounce1" },
      { kind: "bubble_pop", variant: "blocked_push" },
      { kind: "bubble_pop", variant: "high_bonus" },
      { kind: "dynamite_fuse", variant: "dynamite_std" },
      { kind: "dynamite_blast", variant: "std" },
      { kind: "dynamite_blast", variant: "super" },
      { kind: "enemy_crushed", variant: "urchin", step: 3 },
      { kind: "enemy_trapped", variant: "freeze" },
      { kind: "enemy_freed", variant: "crab" },
      { kind: "ink_trap_fired", variant: "ink" },
      { kind: "jewel_fused", variant: "edge", step: 0 },
      { kind: "jewel_fused", variant: "interior_l", step: 1 },
      { kind: "jewel_fused", variant: "interior_line", step: 2 },
      { kind: "drifter_spawned", variant: "pearl" },
      { kind: "drifter_collected", variant: "pearl" },
      { kind: "drifter_collected", variant: "pearl_complete" },
      { kind: "drifter_collected", variant: "freeze" },
      { kind: "drifter_collected", variant: "invis" },
      { kind: "extra_life", variant: "score_threshold" },
      { kind: "pip_died", variant: "enemy" },
      { kind: "close_call", variant: "" },
      { kind: "friendly_fire", variant: "" },
      { kind: "friendly_fire", variant: "own_goal" },
      { kind: "pip_respawned", variant: "respawn" },
      { kind: "ammo_respawned", variant: "bounce1" },
      { kind: "current_deflect", variant: "right", step: 1 },
      { kind: "boss_telegraph", variant: "telegraph" },
      { kind: "boss_slam", variant: "slam" },
      { kind: "boss_damaged", variant: "ricochet_bubble", step: 1 },
      { kind: "boss_defeated", variant: "defeated" },
    ] as const;

    for (const c of cueCases) {
      bank.playCue(
        {
          kind: c.kind,
          priority: "normal",
          durationMs: 100,
          cooldownMs: 40,
          pan: 0,
          step: "step" in c ? c.step : 0,
          variant: c.variant,
        },
        12,
      );
    }

    expect(fake.getStats().oscillatorCount).toBeGreaterThan(50);
    expect(fake.getStats().bufferSourceCount).toBeGreaterThanOrEqual(4);
  });

  it("releases the nodes of every Retro effect and music note once it has ended", () => {
    const fake = createFakeAudioContext("running");
    const bank = new RetroSoundBank(
      fake.ctx,
      fake.ctx.createGain(),
      fake.ctx.createGain(),
    );
    const made = (
      create:
        | "createOscillator"
        | "createBufferSource"
        | "createGain"
        | "createBiquadFilter",
    ) =>
      (fake.ctx as unknown as Record<typeof create, ReturnType<typeof vi.fn>>)[
        create
      ].mock.results.map(
        (result) =>
          result.value as {
            onended?: (() => void) | null;
            disconnect: ReturnType<typeof vi.fn>;
          },
      );
    const buses = 2;

    bank.playCue(
      {
        kind: "dynamite_blast",
        priority: "normal",
        durationMs: 100,
        cooldownMs: 40,
        pan: 0,
        step: 0,
        variant: "super",
      },
      1,
    );
    bank.scheduleMusicStep(0, 1, 0.13, {
      active: true,
      track: "act1",
      tempoBpm: 116,
      freezeTimbre: false,
      lowTimePulse: false,
      ducked: false,
      bossPhase: 0,
      bonusMultiplier: 1,
    });

    const sources = [
      ...made("createOscillator"),
      ...made("createBufferSource"),
    ];
    const chain = [
      ...made("createGain").slice(buses),
      ...made("createBiquadFilter"),
    ];
    expect(made("createOscillator").length).toBeGreaterThan(1);
    expect(made("createBufferSource").length).toBeGreaterThan(0);
    for (const node of [...sources, ...chain]) {
      expect(node.disconnect).not.toHaveBeenCalled();
    }

    for (const source of sources) source.onended?.();
    for (const node of [...sources, ...chain]) {
      expect(node.disconnect).toHaveBeenCalled();
    }
  });

  it("adds Retro voices with the multiplier, and plays its rise and fall", () => {
    const fake = createFakeAudioContext("running");
    const bus = fake.ctx.createGain();
    const bank = new RetroSoundBank(fake.ctx, bus, bus);
    const voices = (act: () => void) => {
      const before = fake.getStats();
      const from = [before.oscillatorCount, before.bufferSourceCount];
      act();
      const after = fake.getStats();
      return [
        after.oscillatorCount - (from[0] ?? 0),
        after.bufferSourceCount - (from[1] ?? 0),
      ];
    };
    const beat = (bonusMultiplier: 1 | 2 | 3 | 4 | 5) =>
      voices(() => {
        for (const step of [0, 1]) {
          bank.scheduleMusicStep(step, 1, 0.12, {
            active: true,
            track: "act1",
            tempoBpm: 116,
            freezeTimbre: false,
            lowTimePulse: false,
            ducked: false,
            bonusMultiplier,
          });
        }
      });
    expect(([1, 2, 3, 4, 5] as const).map(beat)).toEqual([
      [2, 0],
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 1],
    ]);

    for (const kind of ["multiplier_up", "multiplier_lost"] as const) {
      const cue = {
        kind,
        priority: "normal",
        durationMs: 500,
        cooldownMs: 40,
        pan: 0,
        step: 4,
        variant: "x4",
      } as const;
      expect(
        voices(() => {
          bank.playCue(cue, 2);
        }),
      ).toEqual([5, 0]);
    }
  });

  it("degrades silently when AudioContext is unavailable or resume rejects", async () => {
    const noCtxSink = new WebAudioSink({
      createAudioContext: () => null,
      visibilityTarget: null,
    });
    await noCtxSink.unlock();
    noCtxSink.sync(
      {
        phase: "playing",
        musicTrack: "act1",
        bossPhase: 0,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      [],
    );
    noCtxSink.dispose();

    const fake = createFakeAudioContext("suspended");
    vi.spyOn(fake.ctx, "resume").mockRejectedValueOnce(
      new Error("autoplay blocked"),
    );
    const blockedSink = new WebAudioSink({
      createAudioContext: () => fake.ctx,
      visibilityTarget: null,
    });
    // Sync before unlock updates planner state safely without touching graph.
    blockedSink.sync(
      {
        phase: "ready",
        musicTrack: "act1",
        bossPhase: 0,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      [],
    );
    blockedSink.tickMusicScheduler();

    await expect(blockedSink.unlock()).resolves.toBeUndefined();
    // Rejected resume leaves sink locked/suspended and never spams resume() on subsequent sync().
    expect(fake.getStats().state).toBe("suspended");
    expect(fake.getStats().resumeCalls).toBe(0);
    blockedSink.sync(
      {
        phase: "playing",
        musicTrack: "act1",
        bossPhase: 0,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      [],
    );
    expect(fake.getStats().resumeCalls).toBe(0);
    expect(fake.getStats().state).toBe("suspended");

    // Second unlock succeeds, transitions to running, and resumes cleanly.
    await expect(blockedSink.unlock()).resolves.toBeUndefined();
    expect(fake.getStats().state).toBe("running");
    expect(fake.getStats().resumeCalls).toBe(1);
    const events: SimEvent[] = [
      {
        type: "bubblePushed",
        tick: 1,
        entityId: 1,
        kind: "clear",
        x: 5,
        y: 5,
        dir: "up",
      },
    ];
    blockedSink.sync(
      {
        phase: "playing",
        musicTrack: "act1",
        bossPhase: 0,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      events,
    );
    blockedSink.dispose();

    // Default global AudioContext constructor path (both throwing and non-existent)
    const nodeDefaultSink = new WebAudioSink();
    await expect(nodeDefaultSink.unlock()).resolves.toBeUndefined();
    nodeDefaultSink.sync(
      {
        phase: "playing",
        musicTrack: "act1",
        bossPhase: 0,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      [],
    );
    nodeDefaultSink.setSettings({ ...DEFAULT_AUDIO_SETTINGS, muted: true });
    nodeDefaultSink.dispose();

    // Dispose while async ctx.resume() is still pending does not leak scheduler timers
    const pendingFake = createFakeAudioContext("suspended");
    const resumeRef: { resolve: (() => void) | null } = { resolve: null };
    vi.spyOn(pendingFake.ctx, "resume").mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resumeRef.resolve = resolve;
        }),
    );
    const setIntervalSpy = vi.fn(() => 99);
    const clearPendingSpy = vi.fn();
    const pendingSink = new WebAudioSink({
      createAudioContext: () => pendingFake.ctx,
      setIntervalFn: setIntervalSpy,
      clearIntervalFn: clearPendingSpy,
      visibilityTarget: null,
    });
    const pendingUnlock = pendingSink.unlock();
    pendingSink.dispose();
    resumeRef.resolve?.();
    await pendingUnlock;
    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(pendingFake.getStats().closed).toBe(true);

    function ThrowingAudioContext() {
      throw new Error("audio hardware unavailable");
    }
    vi.stubGlobal("AudioContext", ThrowingAudioContext);
    try {
      const defaultFallbackSink = new WebAudioSink({ visibilityTarget: null });
      await expect(defaultFallbackSink.unlock()).resolves.toBeUndefined();
      defaultFallbackSink.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stops and disconnects in-flight stinger oscillators on quick restart and natural completion", async () => {
    const fake = createFakeAudioContext("running");
    let nowMs = 0;
    const sink = new WebAudioSink({
      createAudioContext: () => fake.ctx,
      nowMs: () => nowMs,
      visibilityTarget: null,
    });
    await sink.unlock();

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

    // Start long run_won stinger (12 oscillators)
    sink.sync({ ...baseCtx, phase: "run_won" }, []);
    const wonOscCount = fake.getStats().oscillatorCount;
    expect(wonOscCount).toBe(12);

    // Trigger natural onended cleanup on the first stinger node
    fake.getStats().oscillators[0]?.onended?.();
    expect(fake.getStats().oscillators[0]?.disconnected).toBe(true);

    // Quick restart transitions to ready before run_won finishes: stops & disconnects remaining run_won oscillators
    nowMs = 150;
    sink.sync({ ...baseCtx, phase: "ready" }, []);
    const allOscs = fake.getStats().oscillators;
    for (let i = 1; i < wonOscCount; i += 1) {
      expect(allOscs[i]?.disconnected).toBe(true);
      expect(allOscs[i]?.stopCalls).toBe(2);
    }

    // Also test RetroSoundBank.stopStinger handles throwing stop() cleanly
    const throwingFake = createFakeAudioContext("running");
    const sfxBus = throwingFake.ctx.createGain();
    const musicBus = throwingFake.ctx.createGain();
    const bank = new RetroSoundBank(throwingFake.ctx, sfxBus, musicBus);
    bank.playStinger("game_over", 1);
    for (const res of (
      throwingFake.ctx.createOscillator as ReturnType<typeof vi.fn>
    ).mock.results) {
      const oscObj = res.value as { stop: () => void };
      vi.spyOn(oscObj, "stop").mockImplementation(() => {
        throw new Error("already stopped");
      });
    }
    expect(() => {
      bank.stopStinger();
    }).not.toThrow();

    sink.dispose();
  });

  it("schedules act2, act3, act4, and escalating kraken music motifs plus Kraken Showcase SFX cues", async () => {
    const fake = createFakeAudioContext("running");
    let nowMs = 0;
    const timerRef: { cb: (() => void) | null } = { cb: null };

    const sink = new WebAudioSink({
      createAudioContext: () => fake.ctx,
      nowMs: () => nowMs,
      setIntervalFn: (cb) => {
        timerRef.cb = cb;
        return 7;
      },
      clearIntervalFn: vi.fn(),
      visibilityTarget: null,
    });
    await sink.unlock();

    const tracks = ["act2", "act3", "act4", "kraken"] as const;
    for (const track of tracks) {
      nowMs += 400;
      fake.advanceTime(0.4);
      const before = fake.getStats().oscillatorCount;
      sink.sync(
        {
          phase: "playing",
          musicTrack: track,
          bossPhase: track === "kraken" ? 2 : 0,
          bonusMultiplier: 1,
          freezeActive: false,
          lowTime: track === "kraken",
          paused: false,
          simSpeedMultiplier: 1,
        },
        [],
      );
      timerRef.cb?.();
      fake.advanceTime(0.2);
      timerRef.cb?.();
      expect(fake.getStats().oscillatorCount).toBeGreaterThan(before);
    }

    // Exercise Kraken Showcase events directly against WebAudioSink
    const bossEventsBefore = fake.getStats().oscillatorCount;
    sink.sync(
      {
        phase: "playing",
        musicTrack: "kraken",
        bossPhase: 3,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      [
        {
          type: "currentDeflect",
          tick: 1,
          entityId: 1,
          x: 2,
          y: 2,
          fromDir: "right",
          toDir: "down",
          deflections: 1,
        },
        { type: "currentsShifted", tick: 2, phase: 2 },
        {
          type: "bossTelegraph",
          tick: 3,
          lanes: ["N", "S"],
          ticksRemaining: 60,
        },
        { type: "bossSlam", tick: 4, lanes: ["N"], tiles: [{ x: 7, y: 2 }] },
        {
          type: "bossDamaged",
          tick: 5,
          hpRemaining: 2,
          source: "ricochet_bubble",
          x: 7,
          y: 5,
        },
        { type: "bossPhaseChanged", tick: 5, phase: 2 },
        {
          type: "ammoRespawned",
          tick: 6,
          entityId: 2,
          kind: "bounce2",
          x: 4,
          y: 2,
        },
        { type: "bossDefeated", tick: 7, score: 15000 },
      ],
    );
    expect(fake.getStats().oscillatorCount).toBeGreaterThan(bossEventsBefore);
    sink.dispose();
  });

  it("provides distinct Act 1–4 procedural motifs and resets scheduler step on track changes", async () => {
    expect(ACT1_C_MAJOR_MOTIF).toHaveLength(64);
    expect(ACT2_D_DORIAN_MOTIF).toHaveLength(64);
    expect(ACT3_A_MINOR_MOTIF).toHaveLength(64);
    expect(ACT4_E_PHRYGIAN_MOTIF).toHaveLength(64);

    expect(getMotifForTrack("act1")).toBe(ACT1_C_MAJOR_MOTIF);
    expect(getMotifForTrack("act2")).toBe(ACT2_D_DORIAN_MOTIF);
    expect(getMotifForTrack("act3")).toBe(ACT3_A_MINOR_MOTIF);
    expect(getMotifForTrack("act4")).toBe(ACT4_E_PHRYGIAN_MOTIF);
    expect(getMotifForTrack("kraken")).toBe(KRAKEN_G_MINOR_MOTIF);

    expect(ACT2_D_DORIAN_MOTIF).not.toEqual(ACT1_C_MAJOR_MOTIF);
    expect(ACT3_A_MINOR_MOTIF).not.toEqual(ACT2_D_DORIAN_MOTIF);
    expect(ACT4_E_PHRYGIAN_MOTIF).not.toEqual(ACT3_A_MINOR_MOTIF);

    const fake = createFakeAudioContext("running");
    const sfxBus = fake.ctx.createGain();
    const musicBus = fake.ctx.createGain();
    const bank = new RetroSoundBank(fake.ctx, sfxBus, musicBus);
    expect(bank.getStepCount("act1")).toBe(64);
    expect(bank.getStepCount("act2")).toBe(64);
    expect(bank.getStepCount("act3")).toBe(64);
    expect(bank.getStepCount("act4")).toBe(64);
    expect(bank.getStepCount("kraken")).toBe(64);

    const step0At = (
      track: "act1" | "act2" | "act3" | "act4" | "kraken",
      tempoBpm: number,
    ) => {
      const before = fake.getStats().oscillatorCount;
      bank.scheduleMusicStep(0, 1, 60 / tempoBpm / 4, {
        active: true,
        track,
        tempoBpm,
        ducked: false,
        freezeTimbre: false,
        lowTimePulse: false,
        bonusMultiplier: 1,
      });
      return fake.getStats().oscillatorCount - before;
    };

    expect(step0At("act2", 122)).toBeGreaterThanOrEqual(2);
    expect(step0At("act3", 112)).toBeGreaterThanOrEqual(2);
    expect(step0At("act4", 128)).toBeGreaterThanOrEqual(2);
    expect(step0At("kraken", 126)).toBeGreaterThanOrEqual(2);

    const sinkFake = createFakeAudioContext("running");
    const sink = new WebAudioSink({
      createAudioContext: () => sinkFake.ctx,
      visibilityTarget: null,
    });
    await sink.unlock();

    sink.sync(
      {
        phase: "playing",
        musicTrack: "act1",
        bossPhase: 0,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      [],
    );
    sink.tickMusicScheduler();
    const oscsAfterAct1 = sinkFake.getStats().oscillatorCount;
    expect(oscsAfterAct1).toBeGreaterThan(0);

    // Switching track from act1 -> act2 -> act3 -> act4 resets step index and schedules new motif notes
    sinkFake.advanceTime(0.2);
    sink.sync(
      {
        phase: "playing",
        musicTrack: "act2",
        bossPhase: 0,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      [],
    );
    sink.tickMusicScheduler();
    const oscsAfterAct2 = sinkFake.getStats().oscillatorCount;
    expect(oscsAfterAct2).toBeGreaterThan(oscsAfterAct1);

    sinkFake.advanceTime(0.2);
    sink.sync(
      {
        phase: "playing",
        musicTrack: "act3",
        bossPhase: 0,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      [],
    );
    sinkFake.advanceTime(0.2);
    sink.sync(
      {
        phase: "playing",
        musicTrack: "act4",
        bossPhase: 0,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      [],
    );
    sink.tickMusicScheduler();
    expect(sinkFake.getStats().oscillatorCount).toBeGreaterThan(oscsAfterAct2);
    sink.dispose();
  });

  describe("phase stingers while audio cannot play yet", () => {
    const READY: AudioSyncState = {
      phase: "ready",
      musicTrack: "act1",
      bossPhase: 0,
      bonusMultiplier: 1,
      freezeActive: false,
      lowTime: false,
      paused: false,
      simSpeedMultiplier: 1,
    };

    function setup() {
      const fake = createFakeAudioContext("suspended");
      const clock = { nowMs: 0 };
      const sink = new WebAudioSink({
        createAudioContext: () => fake.ctx,
        nowMs: () => clock.nowMs,
        setIntervalFn: () => 1,
        clearIntervalFn: vi.fn(),
        visibilityTarget: null,
      });
      const oscillators = () => fake.getStats().oscillatorCount;
      return { fake, clock, sink, oscillators };
    }

    it("plays the opening ready stinger once the first gesture unlocks audio, and music waits for it", async () => {
      const { fake, clock, sink, oscillators } = setup();
      sink.sync(READY, []);
      clock.nowMs = 1000;
      sink.sync(READY, []);
      expect(oscillators()).toBe(0);

      await sink.unlock();
      sink.sync(READY, []);
      const afterStinger = oscillators();
      expect(afterStinger).toBeGreaterThan(0);

      // It plays once, and is not cut off by the music when play starts 0.5 s later.
      clock.nowMs = 1500;
      fake.advanceTime(0.5);
      sink.sync({ ...READY, phase: "playing" }, []);
      sink.tickMusicScheduler();
      expect(oscillators()).toBe(afterStinger);
      expect(fake.getStats().oscillators.every((o) => !o.disconnected)).toBe(
        true,
      );

      clock.nowMs = 2300;
      fake.advanceTime(0.8);
      sink.sync({ ...READY, phase: "playing" }, []);
      sink.tickMusicScheduler();
      expect(oscillators()).toBeGreaterThan(afterStinger);
      sink.dispose();
    });

    it("skips the ready stinger when play has already started before the first gesture", async () => {
      const { clock, sink, oscillators } = setup();
      sink.sync(READY, []);
      clock.nowMs = 5000;
      sink.sync({ ...READY, phase: "playing" }, []);
      await sink.unlock();
      sink.sync({ ...READY, phase: "playing" }, []);
      expect(oscillators()).toBe(0);
      sink.dispose();
    });

    it("keeps the stinger through a pause and plays it when a restart resumes the context", async () => {
      const { clock, fake, sink, oscillators } = setup();
      await sink.unlock();
      sink.sync({ ...READY, phase: "playing" }, []);
      sink.sync({ ...READY, phase: "playing", paused: true }, []);
      expect(fake.getStats().state).toBe("suspended");

      // Browsers report "suspended" until the resume() promise settles.
      vi.spyOn(fake.ctx, "resume").mockResolvedValueOnce(undefined);
      sink.sync(READY, []);
      expect(oscillators()).toBe(0);

      clock.nowMs = 16;
      sink.sync(READY, []);
      expect(fake.getStats().state).toBe("running");
      expect(oscillators()).toBeGreaterThan(0);
      sink.dispose();
    });

    it("does not play a stinger late when the phase began while muted", async () => {
      const { sink, oscillators } = setup();
      await sink.unlock();
      sink.setSettings({ ...DEFAULT_AUDIO_SETTINGS, muted: true });
      sink.sync(READY, []);
      sink.setSettings(DEFAULT_AUDIO_SETTINGS);
      sink.sync(READY, []);
      sink.sync(READY, []);
      expect(oscillators()).toBe(0);
      sink.dispose();
    });

    it("skips redundant musicFilter updates when freezeTimbre is unchanged", async () => {
      const { fake, sink } = setup();
      await sink.unlock();
      const musicFilter = fake.getStats().filters[0];
      if (musicFilter === undefined) {
        throw new Error("Expected musicFilter");
      }
      const initialCount = musicFilter.freqValues.length;

      sink.sync({ ...READY, phase: "playing", freezeActive: false }, []);
      sink.sync({ ...READY, phase: "playing", freezeActive: false }, []);
      expect(musicFilter.freqValues).toHaveLength(initialCount + 1);
      expect(musicFilter.type).toBe("lowpass");

      sink.sync({ ...READY, phase: "playing", freezeActive: true }, []);
      sink.sync({ ...READY, phase: "playing", freezeActive: true }, []);
      expect(musicFilter.freqValues).toHaveLength(initialCount + 2);
      expect(musicFilter.type).toBe("highpass");

      sink.sync({ ...READY, phase: "playing", freezeActive: false }, []);
      expect(musicFilter.freqValues).toHaveLength(initialCount + 3);
      expect(musicFilter.type).toBe("lowpass");
      sink.dispose();
    });
  });
});
