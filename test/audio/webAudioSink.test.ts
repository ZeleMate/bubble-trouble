import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_AUDIO_SETTINGS,
  RetroSoundBank,
  WebAudioSink,
  type AudioSyncState,
  type VisibilityTarget,
} from "../../src/audio/index.js";
import type { SimEvent } from "../../src/sim/index.js";

function createFakeAudioContext(initialState: AudioContextState = "suspended") {
  let state: AudioContextState = initialState;
  let currentTime = 1;
  const oscillators: {
    type: OscillatorType;
    startedAt: number[];
    stoppedAt: number[];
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
      };
      oscillators.push(record);
      return {
        get type() {
          return record.type;
        },
        set type(next: OscillatorType) {
          record.type = next;
        },
        frequency: makeParam(),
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
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      [],
    );
    blockedSink.tickMusicScheduler();

    await expect(blockedSink.unlock()).resolves.toBeUndefined();
    // Second unlock reuses existing graph & scheduler timer safely.
    await expect(blockedSink.unlock()).resolves.toBeUndefined();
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
});
