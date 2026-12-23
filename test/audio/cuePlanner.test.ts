import { describe, expect, it } from "vitest";

import {
  DEFAULT_AUDIO_SETTINGS,
  INITIAL_AUDIO_PLANNER_STATE,
  INITIAL_CROSSFADE_STATE,
  MAX_SFX_VOICES,
  MUSIC_CROSSFADE_DURATION_SEC,
  NullAudioSink,
  computeCrossfadeCurve,
  computeDuckingProfile,
  computeMusicTempoBpm,
  deriveAudioSyncState,
  panFromArenaX,
  panFromCameraRelative,
  planAudioStep,
  planMusicCrossfade,
  resolveAudioSettings,
  trackFrozenEnemies,
  type AudioSyncState,
} from "../../src/audio/index.js";
import {
  ARENA_WIDTH,
  ACT1_CLASSIC_LEVELS,
  createInitialRunState,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";

const BASE_SYNC: AudioSyncState = {
  phase: "playing",
  musicTrack: "act1",
  bossPhase: 0,
  bonusMultiplier: 1,
  freezeActive: false,
  lowTime: false,
  paused: false,
  simSpeedMultiplier: 1,
};

describe("audio settings, sync derivation, and NullAudioSink", () => {
  it("normalizes and clamps AudioSettings safely", () => {
    expect(resolveAudioSettings()).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(
      resolveAudioSettings({
        muted: true,
        masterVolume: 2.5,
        musicVolume: -1,
        sfxVolume: Number.NaN,
        profile: "modern",
      }),
    ).toEqual({
      muted: true,
      masterVolume: 1,
      musicVolume: 0,
      sfxVolume: DEFAULT_AUDIO_SETTINGS.sfxVolume,
      profile: "modern",
    });
  });

  it("derives freezeActive and lowTime from RunState", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const playingLowFreeze: RunState = {
      ...base,
      phase: "playing",
      arena: {
        ...base.arena,
        levelTicksRemaining: 10 * 60,
        enemies: base.arena.enemies.map((e, idx) =>
          idx === 0 ? { ...e, state: "trapped" } : e,
        ),
      },
    };

    expect(deriveAudioSyncState(base)).toEqual({
      phase: "ready",
      musicTrack: "act1",
      bossPhase: 0,
      bonusMultiplier: 1,
      freezeActive: false,
      lowTime: false,
      paused: false,
      simSpeedMultiplier: 1,
    });

    expect(
      deriveAudioSyncState(playingLowFreeze, {
        paused: true,
        simSpeedMultiplier: 2,
        frozenEnemyIds: new Set([1]),
      }),
    ).toEqual({
      phase: "playing",
      musicTrack: "act1",
      bossPhase: 0,
      bonusMultiplier: 1,
      freezeActive: true,
      lowTime: true,
      paused: true,
      simSpeedMultiplier: 2,
    });
  });

  it("reports a freeze only for Enemies trapped by a Freeze or PEARL, until they are free again", () => {
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const [first, second] = base.arena.enemies;
    if (first === undefined || second === undefined) {
      throw new Error("Expected two enemies");
    }
    const withTrapped = (...ids: number[]): RunState => ({
      ...base,
      phase: "playing",
      arena: {
        ...base.arena,
        enemies: base.arena.enemies.map((e) => ({
          ...e,
          state: ids.includes(e.entityId) ? "trapped" : "active",
        })),
      },
    });
    const trappedBy = (
      enemy: typeof first,
      source: "ink_trap" | "freeze" | "jewel_fusion" | "pearl",
    ): SimEvent => ({
      type: "enemyTrapped",
      tick: 1,
      entityId: enemy.entityId,
      archetype: enemy.archetype,
      x: enemy.x,
      y: enemy.y,
      source,
    });
    const none: ReadonlySet<number> = new Set();
    const firstTrapped = withTrapped(first.entityId);

    for (const source of ["ink_trap", "jewel_fusion"] as const) {
      const ids = trackFrozenEnemies(none, firstTrapped, [
        trappedBy(first, source),
      ]);
      expect(
        deriveAudioSyncState(firstTrapped, { frozenEnemyIds: ids })
          .freezeActive,
      ).toBe(false);
    }
    for (const source of ["freeze", "pearl"] as const) {
      const ids = trackFrozenEnemies(none, firstTrapped, [
        trappedBy(first, source),
      ]);
      expect(
        deriveAudioSyncState(firstTrapped, { frozenEnemyIds: ids })
          .freezeActive,
      ).toBe(true);
    }

    // A frozen Enemy stays tracked without new events, next to an inked one.
    let ids = trackFrozenEnemies(none, firstTrapped, [
      trappedBy(first, "freeze"),
    ]);
    ids = trackFrozenEnemies(
      ids,
      withTrapped(first.entityId, second.entityId),
      [trappedBy(second, "ink_trap")],
    );
    expect([...ids]).toEqual([first.entityId]);

    // Once the frozen Enemy is free, the inked one alone does not keep the freeze going.
    ids = trackFrozenEnemies(ids, withTrapped(second.entityId), []);
    expect(ids.size).toBe(0);

    // Freed and inked again within one frame: no longer a freeze.
    expect(
      trackFrozenEnemies(new Set([first.entityId]), firstTrapped, [
        trappedBy(first, "ink_trap"),
      ]).size,
    ).toBe(0);
  });

  it("runs NullAudioSink silently and handles post-dispose calls safely", () => {
    const sink = new NullAudioSink({ muted: false });
    sink.unlock();
    sink.setSettings({ ...DEFAULT_AUDIO_SETTINGS, muted: true });
    sink.sync(BASE_SYNC, []);

    expect(sink.isUnlocked()).toBe(true);
    expect(sink.getSettings().muted).toBe(true);
    expect(sink.getLastSync().context).toEqual(BASE_SYNC);

    sink.dispose();
    expect(sink.isDisposed()).toBe(true);
    sink.unlock();
    sink.setSettings(DEFAULT_AUDIO_SETTINGS);
    sink.sync(BASE_SYNC, []);
    expect(sink.getLastSync().context).toBeNull();
  });
});

describe("pure audio cue, stinger, voice-cap, tempo, and ducking planners", () => {
  it("plans panning, tempo, lowTime +10% escalation, and waiting ducking", () => {
    expect(panFromArenaX(0, "retro")).toBe(0);
    expect(panFromArenaX(ARENA_WIDTH - 1, "retro")).toBe(0);
    expect(panFromArenaX(0, "modern")).toBe(-0.65);
    expect(panFromArenaX((ARENA_WIDTH - 1) / 2, "modern")).toBe(0);
    expect(panFromArenaX(ARENA_WIDTH - 1, "modern")).toBe(0.65);
    expect(panFromArenaX(Number.NaN, "modern")).toBe(0);

    expect(computeMusicTempoBpm("act1", 0, false)).toBe(116);
    expect(computeMusicTempoBpm("act1", 0, true)).toBe(127.6);
    expect(computeMusicTempoBpm("act2", 0, false)).toBe(122);
    expect(computeMusicTempoBpm("kraken", 1, false)).toBe(126);
    expect(computeMusicTempoBpm("kraken", 2, false)).toBe(134);
    expect(computeMusicTempoBpm("kraken", 3, false)).toBe(142);

    const ducked = computeDuckingProfile(true);
    expect(ducked.gainLinear).toBeCloseTo(0.501187, 5);
    expect(ducked.lowPassHz).toBe(1200);
    expect(ducked.sweepSeconds).toBe(0.3);

    const normal = computeDuckingProfile(false);
    expect(normal).toEqual({
      gainLinear: 1,
      lowPassHz: 20_000,
      sweepSeconds: 0.3,
    });
  });

  it("triggers phase stingers once on entry and activates music only during playing after stingers", () => {
    const stepReady = planAudioStep(
      INITIAL_AUDIO_PLANNER_STATE,
      { ...BASE_SYNC, phase: "ready" },
      [],
      0,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(stepReady.stinger).toBe("ready");
    expect(stepReady.music.active).toBe(false);

    // Same phase does not re-trigger ready stinger.
    const stepReady2 = planAudioStep(
      stepReady.nextState,
      { ...BASE_SYNC, phase: "ready" },
      [],
      500,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(stepReady2.stinger).toBeNull();

    // Entering playing after 1.2s stinger finishes starts Act 1 116 BPM motif.
    const stepPlaying = planAudioStep(
      stepReady2.nextState,
      BASE_SYNC,
      [],
      1500,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(stepPlaying.stinger).toBeNull();
    expect(stepPlaying.music.active).toBe(true);
    expect(stepPlaying.music.tempoBpm).toBe(116);

    const stepClear = planAudioStep(
      stepPlaying.nextState,
      { ...BASE_SYNC, phase: "level_clear" },
      [],
      2000,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(stepClear.stinger).toBe("level_clear");
    expect(stepClear.music.active).toBe(false);

    const stepWon = planAudioStep(
      stepClear.nextState,
      { ...BASE_SYNC, phase: "run_won" },
      [],
      4000,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(stepWon.stinger).toBe("run_won");

    const stepOver = planAudioStep(
      stepPlaying.nextState,
      { ...BASE_SYNC, phase: "game_over" },
      [],
      2500,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(stepOver.stinger).toBe("game_over");

    // Event-driven stinger fallbacks when phase transitions are skipped
    const instantClear = planAudioStep(
      stepPlaying.nextState,
      BASE_SYNC,
      [
        {
          type: "levelCleared",
          tick: 50,
          levelId: "classic-01",
          timeBonus: 100,
          score: 500,
        },
      ],
      2100,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(instantClear.stinger).toBe("level_clear");

    const eventWon = planAudioStep(
      stepPlaying.nextState,
      BASE_SYNC,
      [{ type: "runWon", tick: 51, levelId: "classic-03", score: 1000 }],
      2150,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(eventWon.stinger).toBe("run_won");

    const eventOver = planAudioStep(
      stepPlaying.nextState,
      BASE_SYNC,
      [{ type: "gameOver", tick: 52, levelId: "classic-01", score: 100 }],
      2200,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(eventOver.stinger).toBe("game_over");
  });

  it("climbs C-major pentatonic bounce steps, enforces cooldowns, and protects combat voices at <= 12 cap", () => {
    const bounce1: SimEvent = {
      type: "bubbleBounced",
      tick: 1,
      entityId: 1,
      kind: "bounce3",
      x: 2,
      y: 3,
      dir: "right",
      remainingBounces: 2,
    };
    const bounce2: SimEvent = {
      ...bounce1,
      tick: 5,
      remainingBounces: 1,
    };
    const bounce3: SimEvent = {
      ...bounce1,
      tick: 10,
      remainingBounces: 0,
    };
    const bounce4: SimEvent = {
      ...bounce1,
      tick: 15,
      entityId: 2,
      kind: "bounce1",
      remainingBounces: 0,
    };

    const s1 = planAudioStep(
      INITIAL_AUDIO_PLANNER_STATE,
      BASE_SYNC,
      [bounce1],
      1000,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(s1.cues[0]?.step).toBe(0);

    const s2 = planAudioStep(
      s1.nextState,
      BASE_SYNC,
      [bounce2],
      1100,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(s2.cues[0]?.step).toBe(1);

    const s3 = planAudioStep(
      s2.nextState,
      BASE_SYNC,
      [bounce3],
      1200,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(s3.cues[0]?.step).toBe(2);

    const s4 = planAudioStep(
      s3.nextState,
      BASE_SYNC,
      [bounce4],
      1300,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(s4.cues[0]?.step).toBe(3);

    // Cooldown rejects rapid duplicate event inside 30ms window.
    const blockedByCooldown = planAudioStep(
      s4.nextState,
      BASE_SYNC,
      [bounce4],
      1310,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(blockedByCooldown.cues).toHaveLength(0);

    // Voice cap <= 12: fill 12 active voices (1 low + 11 normal), then test low drop & high steal.
    const fullState = {
      ...INITIAL_AUDIO_PLANNER_STATE,
      lastPhase: "playing" as const,
      activeVoices: [
        {
          id: 1,
          kind: "ammo_respawned" as const,
          priority: "low" as const,
          endsAtMs: 5000,
        },
        ...Array.from({ length: MAX_SFX_VOICES - 1 }, (_, idx) => ({
          id: idx + 2,
          kind: "bubble_push" as const,
          priority: "normal" as const,
          endsAtMs: 5000,
        })),
      ],
      nextVoiceId: 20,
    };

    const lowDropped = planAudioStep(
      fullState,
      BASE_SYNC,
      [
        {
          type: "ammoRespawned",
          tick: 20,
          entityId: 99,
          kind: "bounce1",
          x: 7,
          y: 6,
        },
      ],
      2000,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(lowDropped.cues).toHaveLength(0);
    expect(lowDropped.nextState.activeVoices).toHaveLength(MAX_SFX_VOICES);

    const highStealsLow = planAudioStep(
      fullState,
      BASE_SYNC,
      [
        {
          type: "enemyCrushed",
          tick: 21,
          entityId: 4,
          archetype: "urchin",
          x: 5,
          y: 5,
          points: 200,
          comboCount: 2,
          multiplier: 1,
        },
      ],
      2000,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(highStealsLow.cues).toHaveLength(1);
    expect(highStealsLow.cues[0]?.kind).toBe("enemy_crushed");
    expect(highStealsLow.nextState.activeVoices).toHaveLength(MAX_SFX_VOICES);
    expect(
      highStealsLow.nextState.activeVoices.some(
        (v) => v.kind === "ammo_respawned",
      ),
    ).toBe(false);

    // Lowest priority is evicted even when higher-priority (normal) voices appear earlier in activeVoices,
    // breaking ties by earliest endsAtMs.
    const mixedOrderState = {
      ...INITIAL_AUDIO_PLANNER_STATE,
      lastPhase: "playing" as const,
      activeVoices: [
        ...Array.from({ length: MAX_SFX_VOICES - 2 }, (_, idx) => ({
          id: idx + 1,
          kind: "bubble_push" as const,
          priority: "normal" as const,
          endsAtMs: 5000 + idx,
        })),
        {
          id: 98,
          kind: "current_deflect" as const,
          priority: "low" as const,
          endsAtMs: 6500,
        },
        {
          id: 99,
          kind: "ammo_respawned" as const,
          priority: "low" as const,
          endsAtMs: 4200,
        },
      ],
      nextVoiceId: 100,
    };

    const highStealsLowestEarliest = planAudioStep(
      mixedOrderState,
      BASE_SYNC,
      [
        {
          type: "enemyCrushed",
          tick: 22,
          entityId: 5,
          archetype: "crab",
          x: 6,
          y: 5,
          points: 200,
          comboCount: 2,
          multiplier: 1,
        },
      ],
      2000,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(highStealsLowestEarliest.cues).toHaveLength(1);
    expect(highStealsLowestEarliest.nextState.activeVoices).toHaveLength(
      MAX_SFX_VOICES,
    );
    // All normal voices survive, newer low voice (id 98) survives, earliest low voice (id 99) evicted.
    expect(
      highStealsLowestEarliest.nextState.activeVoices.filter(
        (v) => v.priority === "normal",
      ),
    ).toHaveLength(MAX_SFX_VOICES - 2);
    expect(
      highStealsLowestEarliest.nextState.activeVoices.some((v) => v.id === 98),
    ).toBe(true);
    expect(
      highStealsLowestEarliest.nextState.activeVoices.some((v) => v.id === 99),
    ).toBe(false);
  });

  it("suppresses SFX above 2x speed, suppresses all audio on pause/mute, and maps every SimEvent", () => {
    const allEvents: readonly SimEvent[] = [
      { type: "pipMoved", tick: 1, x: 1, y: 1, dir: "right" },
      {
        type: "bubblePushed",
        tick: 1,
        entityId: 1,
        kind: "clear",
        x: 2,
        y: 2,
        dir: "right",
      },
      {
        type: "bubblePushBlocked",
        tick: 1,
        entityId: 2,
        kind: "jewel",
        x: 3,
        y: 2,
        dir: "right",
      },
      {
        type: "bubbleStopped",
        tick: 1,
        entityId: 3,
        kind: "bounce1",
        x: 4,
        y: 2,
      },
      {
        type: "bubblePopped",
        tick: 1,
        entityId: 4,
        kind: "clear",
        x: 5,
        y: 2,
        points: 50,
        reason: "blocked_push",
      },
      {
        type: "dynamiteFuseLit",
        tick: 1,
        entityId: 5,
        kind: "dynamite_std",
        x: 6,
        y: 2,
        fuseTicks: 90,
      },
      {
        type: "dynamiteDetonated",
        tick: 1,
        entityId: 6,
        kind: "dynamite_super",
        x: 7,
        y: 2,
        blastTiles: [{ x: 7, y: 2 }],
      },
      {
        type: "enemyTrapped",
        tick: 1,
        entityId: 7,
        archetype: "crab",
        x: 8,
        y: 2,
        source: "freeze",
      },
      {
        type: "enemyFreed",
        tick: 1,
        entityId: 8,
        archetype: "squid",
        x: 9,
        y: 2,
      },
      {
        type: "inkTrapFired",
        tick: 1,
        entityId: 9,
        ownerId: 8,
        x: 10,
        y: 2,
        dir: "left",
      },
      {
        type: "jewelFused",
        tick: 1,
        tiles: [
          { x: 1, y: 1 },
          { x: 2, y: 1 },
          { x: 3, y: 1 },
        ],
        points: 10000,
        pattern: "interior_line",
      },
      {
        type: "drifterSpawned",
        tick: 1,
        entityId: 10,
        kind: "pearl",
        x: 4,
        y: 12,
        letter: "P",
      },
      {
        type: "drifterCollected",
        tick: 1,
        entityId: 11,
        kind: "pearl",
        x: 4,
        y: 8,
        points: 5000,
        letter: "L",
        pearlCompleted: true,
      },
      { type: "extraLife", tick: 1, lives: 4, reason: "pearl_completed" },
      { type: "pipDied", tick: 1, x: 7, y: 10, cause: "enemy" },
      { type: "pipRespawned", tick: 1, x: 7, y: 10, lives: 3 },
      {
        type: "currentDeflect",
        tick: 1,
        entityId: 12,
        x: 5,
        y: 5,
        fromDir: "up",
        toDir: "right",
        deflections: 1,
      },
      { type: "currentsShifted", tick: 1, phase: 2 },
      { type: "bossTelegraph", tick: 1, lanes: ["N"], ticksRemaining: 60 },
      { type: "bossSlam", tick: 1, lanes: ["N"], tiles: [{ x: 7, y: 2 }] },
      {
        type: "bossDamaged",
        tick: 1,
        hpRemaining: 2,
        source: "ricochet_bubble",
        x: 7,
        y: 5,
      },
      { type: "bossPhaseChanged", tick: 1, phase: 2 },
      { type: "bossDefeated", tick: 1, score: 50000 },
    ];

    const fastForward = planAudioStep(
      INITIAL_AUDIO_PLANNER_STATE,
      { ...BASE_SYNC, simSpeedMultiplier: 4 },
      allEvents,
      1000,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(fastForward.cues).toHaveLength(0);

    const muted = planAudioStep(
      INITIAL_AUDIO_PLANNER_STATE,
      { ...BASE_SYNC, phase: "ready" },
      allEvents,
      1000,
      { ...DEFAULT_AUDIO_SETTINGS, muted: true },
    );
    expect(muted.cues).toHaveLength(0);
    expect(muted.stinger).toBeNull();
    expect(muted.music.active).toBe(false);

    // Unmuted at 1x plays top 12 cues prioritized cleanly and maps every non-silent event.
    const active = planAudioStep(
      INITIAL_AUDIO_PLANNER_STATE,
      BASE_SYNC,
      allEvents,
      2000,
      DEFAULT_AUDIO_SETTINGS,
      { agentWaiting: true },
    );
    expect(active.cues.length).toBe(MAX_SFX_VOICES);
    expect(active.music.ducked).toBe(true);
    expect(active.ducking.lowPassHz).toBe(1200);
  });

  it("maps Act 1–4 tempos cleanly and keeps SFX audible at 2x while suppressing at > 2x", () => {
    expect(computeMusicTempoBpm("act1", 0, false)).toBe(116);
    expect(computeMusicTempoBpm("act2", 0, false)).toBe(122);
    expect(computeMusicTempoBpm("act3", 0, false)).toBe(112);
    expect(computeMusicTempoBpm("act4", 0, false)).toBe(128);

    const events: SimEvent[] = [
      {
        type: "bubbleBounced",
        tick: 1,
        entityId: 1,
        kind: "bounce1",
        x: 7,
        y: 5,
        dir: "right",
        remainingBounces: 0,
      },
    ];

    const doubleSpeed = planAudioStep(
      INITIAL_AUDIO_PLANNER_STATE,
      { ...BASE_SYNC, musicTrack: "act2", simSpeedMultiplier: 2 },
      events,
      1000,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(doubleSpeed.cues).toHaveLength(1);
    expect(doubleSpeed.music.track).toBe("act2");
    expect(doubleSpeed.music.tempoBpm).toBe(122);

    const quadSpeed = planAudioStep(
      doubleSpeed.nextState,
      { ...BASE_SYNC, musicTrack: "act4", simSpeedMultiplier: 4 },
      events,
      2000,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(quadSpeed.cues).toHaveLength(0);
    expect(quadSpeed.music.track).toBe("act4");
    expect(quadSpeed.music.tempoBpm).toBe(128);
  });

  it("plans ~300ms dual-lane crossfades across track changes and Retro <-> Modern swaps, and forwards agentWaiting", () => {
    expect(computeCrossfadeCurve(0)).toEqual({ outGain: 1, inGain: 0 });
    expect(computeCrossfadeCurve(1)).toEqual({ outGain: 0, inGain: 1 });
    expect(computeCrossfadeCurve(0.5).inGain).toBeCloseTo(Math.SQRT1_2, 3);
    expect(computeCrossfadeCurve(Number.NaN)).toEqual({
      outGain: 0,
      inGain: 1,
    });

    const init = planMusicCrossfade(
      INITIAL_CROSSFADE_STATE,
      "act1",
      "retro",
      true,
    );
    expect(init.switched).toBe(false);
    expect(init.laneATargetGain).toBe(1);
    expect(init.laneBTargetGain).toBe(0);

    const noChange = planMusicCrossfade(init.nextState, "act1", "retro", true);
    expect(noChange.switched).toBe(false);
    expect(noChange.fadeDurationSec).toBe(0);

    // Switching Retro -> Modern while playing swaps A -> B with 300ms crossfade without resetting stepIndex
    const toModern = planMusicCrossfade(
      noChange.nextState,
      "act1",
      "modern",
      true,
    );
    expect(toModern.switched).toBe(true);
    expect(toModern.resetStepIndex).toBe(false);
    expect(toModern.fadeDurationSec).toBe(MUSIC_CROSSFADE_DURATION_SEC);
    expect(toModern.incomingLane).toBe("B");
    expect(toModern.outgoingLane).toBe("A");
    expect(toModern.laneATargetGain).toBe(0);
    expect(toModern.laneBTargetGain).toBe(1);

    // Switching track act1 -> act2 swaps B -> A and resets stepIndex
    const toAct2 = planMusicCrossfade(
      toModern.nextState,
      "act2",
      "modern",
      true,
    );
    expect(toAct2.switched).toBe(true);
    expect(toAct2.resetStepIndex).toBe(true);
    expect(toAct2.incomingLane).toBe("A");
    expect(toAct2.laneATargetGain).toBe(1);
    expect(toAct2.laneBTargetGain).toBe(0);

    // Switching while music is silent uses 0s instant swap
    const silentSwap = planMusicCrossfade(
      toAct2.nextState,
      "kraken",
      "retro",
      false,
    );
    expect(silentSwap.switched).toBe(true);
    expect(silentSwap.fadeDurationSec).toBe(0);

    // deriveAudioSyncState forwards agentWaiting when provided and planAudioStep honors it
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const waitingSync = deriveAudioSyncState(
      { ...base, phase: "playing" },
      { agentWaiting: true },
    );
    expect(waitingSync.agentWaiting).toBe(true);
    const duckedPlan = planAudioStep(
      INITIAL_AUDIO_PLANNER_STATE,
      waitingSync,
      [],
      1000,
      { ...DEFAULT_AUDIO_SETTINGS, profile: "modern" },
    );
    expect(duckedPlan.music.ducked).toBe(true);
    expect(duckedPlan.ducking.lowPassHz).toBe(1200);
  });

  it("computes camera-relative stereo panning for 3rd-person orbit and mono 0 for Retro", () => {
    // Retro stays centered mono even with a rotated 3rd-person listener
    const listenerNorth = { x: 7, y: 7, cameraYawRad: 0, thirdPerson: true };
    expect(panFromCameraRelative(12, 7, "retro", listenerNorth)).toBe(0);

    // Without thirdPerson listener, falls back to panFromArenaX
    expect(panFromCameraRelative(15, 7, "modern")).toBe(
      panFromArenaX(15, "modern"),
    );

    // Looking North (yaw = 0): east (x=12) is right (+), west (x=2) is left (-)
    expect(
      panFromCameraRelative(12, 7, "modern", listenerNorth),
    ).toBeGreaterThan(0.4);
    expect(panFromCameraRelative(2, 7, "modern", listenerNorth)).toBeLessThan(
      -0.4,
    );

    // Orbited 90° CCW (Q -> looking West): North (y=2) is to the right (+), South (y=12) is left (-)
    const listenerWest = {
      x: 7,
      y: 7,
      cameraYawRad: Math.PI * 0.5,
      thirdPerson: true,
    };
    expect(panFromCameraRelative(7, 2, "modern", listenerWest)).toBeGreaterThan(
      0.4,
    );
    expect(panFromCameraRelative(7, 12, "modern", listenerWest)).toBeLessThan(
      -0.4,
    );

    // deriveAudioSyncState & planAudioStep forward listener into emitted SFX pan
    const base = createInitialRunState(ACT1_CLASSIC_LEVELS, {
      mode: "classic",
      seed: 1,
    });
    const syncWest = deriveAudioSyncState(
      { ...base, phase: "playing" },
      { listener: listenerWest },
    );
    expect(syncWest.listener).toEqual(listenerWest);
    const blastNorth: SimEvent = {
      type: "dynamiteDetonated",
      tick: 5,
      entityId: 99,
      kind: "dynamite_std",
      x: 7,
      y: 1,
      blastTiles: [{ x: 7, y: 1 }],
    };
    const stepped = planAudioStep(
      INITIAL_AUDIO_PLANNER_STATE,
      syncWest,
      [blastNorth],
      2000,
      { ...DEFAULT_AUDIO_SETTINGS, profile: "modern" },
    );
    expect(stepped.cues[0]?.pan).toBeGreaterThan(0.5);
  });
});
