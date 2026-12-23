import { describe, expect, it } from "vitest";
import {
  INITIAL_AUDIO_PLANNER_STATE,
  MAX_SFX_VOICES,
  planAudioStep,
  type AudioPlannerState,
} from "../../src/audio/cuePlanner.js";
import {
  DEFAULT_AUDIO_SETTINGS,
  type AudioSyncState,
} from "../../src/audio/audioSink.js";
import {
  planModernCueRecipe,
  planModernMusicStep,
} from "../../src/audio/modernAudioPlanner.js";
import {
  planMultiplierLayers,
  planMultiplierNotes,
} from "../../src/audio/multiplierLayers.js";
import { getMotifForTrack } from "../../src/audio/motifs.js";
import type { PlannedMusicState } from "../../src/audio/musicPlanner.js";
import type { BonusMultiplier, SimEvent } from "../../src/sim/index.js";

const TRACKS = ["act1", "act2", "act3", "act4", "kraken"] as const;
const MULTIPLIERS = [1, 2, 3, 4, 5] as const;

const sync = (bonusMultiplier: BonusMultiplier): AudioSyncState => ({
  phase: "playing",
  musicTrack: "act1",
  bossPhase: 0,
  bonusMultiplier,
  freezeActive: false,
  lowTime: false,
  paused: false,
  simSpeedMultiplier: 1,
});

const crushed = (multiplier: BonusMultiplier): SimEvent => ({
  type: "enemyCrushed",
  tick: 1,
  entityId: 1,
  archetype: "squid",
  x: 4,
  y: 4,
  points: 300,
  comboCount: 3,
  bounces: 0,
  multiplier,
});

const died: SimEvent = {
  type: "pipDied",
  tick: 2,
  x: 4,
  y: 4,
  cause: "enemy",
};

function hear(
  from: AudioPlannerState,
  context: AudioSyncState,
  events: readonly SimEvent[],
  nowMs = 1000,
) {
  const plan = planAudioStep(
    from,
    context,
    events,
    nowMs,
    DEFAULT_AUDIO_SETTINGS,
  );
  return {
    state: plan.nextState,
    music: plan.music,
    cues: plan.cues
      .filter((cue) => cue.kind.startsWith("multiplier"))
      .map((cue) => `${cue.kind} ${String(cue.step)}`),
  };
}

describe("the bonus multiplier in the music", () => {
  it("adds one layer per step to every track and takes none away", () => {
    for (const track of TRACKS) {
      const motif = getMotifForTrack(track);
      const layers = MULTIPLIERS.map((multiplier) => {
        const used = new Set<string>();
        for (let i = 0; i < motif.length; i += 1) {
          const plan = planMultiplierLayers(motif, i, multiplier, false);
          for (const [name, value] of Object.entries(plan)) {
            if (value !== null) {
              used.add(name);
            }
          }
        }
        return [...used].sort();
      });
      expect(layers).toEqual([
        [],
        ["shaker"],
        ["bassHz", "shaker"],
        ["bassHz", "echoHz", "shaker"],
        ["bassHz", "echoHz", "shaker", "sparkleHz"],
      ]);
    }
  });

  it("only plays notes of the motif, an octave up at most", () => {
    for (const track of TRACKS) {
      const motif = getMotifForTrack(track);
      motif.forEach((step, i) => {
        const before = motif.at(i - 1);
        const plan = planMultiplierLayers(motif, i, 5, false);
        expect([null, (before?.bassHz ?? 0) * 2]).toContain(plan.bassHz);
        expect([null, before?.leadHz]).toContain(plan.echoHz);
        expect([null, (step.leadHz ?? 0) * 2]).toContain(plan.sparkleHz);
      });
    }
  });

  it("moves out of the way of the melody that a Freeze lifts", () => {
    const motif = getMotifForTrack("act1");
    const lead = motif[0]?.leadHz ?? NaN;
    const bass = motif[0]?.bassHz ?? NaN;
    expect(planMultiplierLayers(motif, 0, 5, true).sparkleHz).toBe(lead * 4);
    expect(planMultiplierLayers(motif, 1, 5, true).bassHz).toBe(bass * 4);
  });

  it("makes the Modern music busier with every step", () => {
    const voices = MULTIPLIERS.map((bonusMultiplier) => {
      const state: PlannedMusicState = {
        active: true,
        track: "act2",
        tempoBpm: 122,
        freezeTimbre: false,
        lowTimePulse: false,
        ducked: false,
        bonusMultiplier,
      };
      let count = 0;
      for (let i = 0; i < 16; i += 1) {
        const plan = planModernMusicStep(i, 0.12, state);
        count += plan.tones.length + plan.noises.length;
      }
      return count;
    });
    expect(voices).toEqual([...new Set(voices)].sort((a, b) => a - b));
    expect(voices).toHaveLength(5);
  });
});

describe("the sounds of a rising and a lost multiplier", () => {
  it("greets a new multiplier once and passes it to the music", () => {
    const first = hear(INITIAL_AUDIO_PLANNER_STATE, sync(2), [crushed(2)]);
    expect(first.cues).toEqual(["multiplier_up 2"]);
    expect(first.music.bonusMultiplier).toBe(2);

    const same = hear(first.state, sync(2), [crushed(2)], 2000);
    expect(same.cues).toEqual([]);

    const jump = hear(
      same.state,
      sync(5),
      [crushed(3), crushed(4), crushed(5)],
      3000,
    );
    expect(jump.cues).toEqual(["multiplier_up 5"]);
  });

  it("mourns the multiplier when Pip dies, unless there was none", () => {
    const high = hear(INITIAL_AUDIO_PLANNER_STATE, sync(4), []);
    expect(hear(high.state, sync(1), [died], 2000).cues).toEqual([
      "multiplier_lost 4",
    ]);
    expect(
      hear(INITIAL_AUDIO_PLANNER_STATE, sync(1), [crushed(3), died]).cues,
    ).toEqual(["multiplier_lost 3"]);
    expect(hear(INITIAL_AUDIO_PLANNER_STATE, sync(1), [died]).cues).toEqual([]);
  });

  it("leaves the last free voice to the death itself", () => {
    const { state } = hear(INITIAL_AUDIO_PLANNER_STATE, sync(4), []);
    const plan = planAudioStep(
      {
        ...state,
        activeVoices: Array.from({ length: MAX_SFX_VOICES - 1 }, (_, id) => ({
          id,
          kind: "enemy_crushed" as const,
          priority: "high" as const,
          endsAtMs: 9000,
        })),
      },
      sync(1),
      [died],
      2000,
      DEFAULT_AUDIO_SETTINGS,
    );
    expect(plan.cues.map((cue) => cue.kind)).toEqual(["pip_died"]);
  });

  it("holds its voice until the last note has faded", () => {
    for (const events of [[crushed(5)], [crushed(5), died]]) {
      const plan = planAudioStep(
        INITIAL_AUDIO_PLANNER_STATE,
        sync(5),
        events,
        1000,
        DEFAULT_AUDIO_SETTINGS,
      );
      const cue = plan.cues.find((c) => c.kind.startsWith("multiplier"));
      if (cue === undefined) {
        throw new Error("Expected a multiplier cue");
      }
      const ends = planModernCueRecipe(cue).tones.map(
        (t) => t.delaySec + t.durationSec,
      );
      expect(cue.durationMs).toBeGreaterThanOrEqual(
        Math.floor(Math.max(...ends) * 1000),
      );
    }
  });

  it("stays silent when another Run begins or an old one is loaded", () => {
    const loaded = hear(INITIAL_AUDIO_PLANNER_STATE, sync(4), []);
    expect(loaded.cues).toEqual([]);
    expect(hear(loaded.state, sync(1), [], 2000).cues).toEqual([]);
  });

  it("climbs further for a higher multiplier and comes down when it is lost", () => {
    const up = [2, 3, 4, 5].map((m) => planMultiplierNotes(m, false));
    expect(up.map((notes) => notes.length)).toEqual([3, 4, 5, 6]);
    for (const notes of up) {
      expect(notes).toEqual([...notes].sort((a, b) => a - b));
    }
    const down = planMultiplierNotes(5, true);
    expect(down).toEqual([...down].sort((a, b) => b - a));
    expect(down).toHaveLength(6);

    for (const kind of ["multiplier_up", "multiplier_lost"] as const) {
      const recipe = planModernCueRecipe({
        kind,
        step: 3,
        priority: "high",
        durationMs: 500,
        cooldownMs: 40,
        pan: 0,
        variant: "x3",
      });
      expect(recipe.tones.length).toBeGreaterThanOrEqual(4);
    }
  });
});
