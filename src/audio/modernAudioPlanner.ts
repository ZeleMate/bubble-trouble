import type { MusicTrackId } from "../sim/index.js";
import type { PlannedSfxCue, StingerId } from "./cues.js";
import {
  NOTE_HZ,
  PENTATONIC_BOUNCE_FREQS_HZ,
  PENTATONIC_CRUSH_FREQS_HZ,
  motifStepAt,
  type MotifStep,
} from "./motifs.js";
import {
  planMultiplierLayers,
  planMultiplierNotes,
  type MultiplierLayers,
} from "./multiplierLayers.js";
import type { PlannedMusicState } from "./musicPlanner.js";

export interface ModernToneSpec {
  readonly delaySec: number;
  readonly durationSec: number;
  readonly wave: OscillatorType;
  readonly startHz: number;
  readonly endHz: number;
  readonly gain: number;
  readonly panOffset?: number;
  readonly filterType?: BiquadFilterType;
  readonly filterHz?: number;
}

export interface ModernNoiseSpec {
  readonly delaySec: number;
  readonly durationSec: number;
  readonly filterType: BiquadFilterType;
  readonly startHz: number;
  readonly endHz?: number;
  readonly gain: number;
  /** Swell up to the full gain over this time. Without it the noise starts at once. */
  readonly attackSec?: number;
}

export interface ModernCuePlan {
  readonly pan: number;
  readonly reverbSend: number;
  readonly tones: readonly ModernToneSpec[];
  readonly noises: readonly ModernNoiseSpec[];
}

export interface ModernMusicToneSpec {
  readonly durationSec: number;
  readonly wave: OscillatorType;
  readonly freqHz: number;
  readonly endHz?: number;
  readonly gain: number;
  readonly pan: number;
  readonly reverbSend: number;
  readonly attackSec: number;
  readonly filterHz?: number;
}

export interface ModernMusicNoiseSpec {
  readonly durationSec: number;
  readonly filterType: BiquadFilterType;
  readonly cutoffHz: number;
  readonly gain: number;
  readonly pan: number;
}

export interface ModernMusicStepPlan {
  readonly tones: readonly ModernMusicToneSpec[];
  readonly noises: readonly ModernMusicNoiseSpec[];
}

export interface ModernStingerNote {
  readonly offsetSec: number;
  readonly durationSec: number;
  readonly wave: OscillatorType;
  readonly freqHz: number;
  readonly gain: number;
  readonly pan: number;
  readonly reverbSend: number;
}

function clampPan(pan: number): number {
  if (!Number.isFinite(pan)) {
    return 0;
  }
  return Math.max(-0.65, Math.min(0.65, pan));
}

function tone(
  delaySec: number,
  durationSec: number,
  wave: OscillatorType,
  startHz: number,
  endHz: number,
  gain: number,
  extra?: Pick<ModernToneSpec, "panOffset" | "filterType" | "filterHz">,
): ModernToneSpec {
  return { delaySec, durationSec, wave, startHz, endHz, gain, ...extra };
}

/** Plan rich Modern spatialized SFX synthesis layers with pentatonic escalation and reverb sends. */
export function planModernCueRecipe(cue: PlannedSfxCue): ModernCuePlan {
  const pan = clampPan(cue.pan);

  switch (cue.kind) {
    case "bubble_push":
      return {
        pan,
        reverbSend: 0.16,
        tones: [
          tone(0, 0.1, "sine", 210, 490, 0.18),
          tone(0.015, 0.08, "triangle", 420, 660, 0.09),
        ],
        noises: [],
      };
    case "bubble_blocked":
      return {
        pan,
        reverbSend: 0.1,
        tones: [tone(0, 0.075, "triangle", 165, 84, 0.16)],
        noises: [],
      };
    case "bubble_bounce": {
      const freq =
        PENTATONIC_BOUNCE_FREQS_HZ[cue.step] ?? PENTATONIC_BOUNCE_FREQS_HZ[0];
      return {
        pan,
        reverbSend: 0.24,
        tones: [
          tone(0, 0.11, "triangle", freq, freq * 1.03, 0.15),
          tone(0, 0.09, "sine", freq * 2, freq * 2.02, 0.07),
        ],
        noises: [],
      };
    }
    case "bubble_stop":
      return {
        pan,
        reverbSend: 0.08,
        tones: [tone(0, 0.055, "sine", 170, 118, 0.08)],
        noises: [],
      };
    case "bubble_pop":
      if (cue.variant === "high_bonus") {
        return {
          pan,
          reverbSend: 0.34,
          tones: [
            tone(0, 0.09, "sine", NOTE_HZ.E5, NOTE_HZ.E5, 0.14),
            tone(0.035, 0.09, "triangle", NOTE_HZ.G5, NOTE_HZ.G5, 0.13),
            tone(0.07, 0.14, "sine", NOTE_HZ.C6, NOTE_HZ.C6, 0.15),
          ],
          noises: [],
        };
      }
      return {
        pan,
        reverbSend: 0.2,
        tones: [tone(0, 0.085, "sine", 620, 185, 0.18)],
        noises: [
          {
            delaySec: 0,
            durationSec: 0.075,
            filterType: "bandpass",
            startHz: 1800,
            endHz: 850,
            gain: 0.12,
          },
        ],
      };
    case "dynamite_fuse":
      return {
        pan,
        reverbSend: 0.16,
        tones: [tone(0, 0.08, "triangle", 780, 520, 0.07)],
        noises: [
          {
            delaySec: 0,
            durationSec: 0.1,
            filterType: "highpass",
            startHz: 2600,
            gain: 0.12,
          },
        ],
      };
    case "dynamite_blast": {
      const isSuper = cue.variant === "super";
      const dur = isSuper ? 0.44 : 0.3;
      return {
        pan,
        reverbSend: isSuper ? 0.42 : 0.32,
        tones: [
          tone(0, dur, "sine", isSuper ? 118 : 132, isSuper ? 28 : 36, 0.26),
          tone(0, dur * 0.85, "triangle", 175, 44, 0.18, {
            filterType: "lowpass",
            filterHz: 680,
          }),
        ],
        noises: [
          {
            delaySec: 0,
            durationSec: dur,
            filterType: "lowpass",
            startHz: isSuper ? 1200 : 950,
            endHz: 180,
            gain: isSuper ? 0.26 : 0.21,
          },
        ],
      };
    }
    case "enemy_crushed": {
      const root =
        PENTATONIC_CRUSH_FREQS_HZ[cue.step] ?? PENTATONIC_CRUSH_FREQS_HZ[0];
      const tones: ModernToneSpec[] = [
        tone(0, 0.18, "triangle", root, root * 1.01, 0.14),
        tone(0.03, 0.17, "sine", root * 1.25, root * 1.25, 0.12),
        tone(0.06, 0.2, "triangle", root * 1.5, root * 1.5, 0.13),
      ];
      if (cue.step >= 2) {
        tones.push(tone(0.08, 0.24, "sine", root * 2, root * 2, 0.1));
      }
      return {
        pan,
        reverbSend: 0.28 + Math.min(0.16, cue.step * 0.04),
        tones,
        noises: [],
      };
    }
    case "enemy_trapped":
      return {
        pan,
        reverbSend: 0.3,
        tones: [
          tone(0, 0.1, "sine", NOTE_HZ.E5, NOTE_HZ.E5, 0.13),
          tone(0.055, 0.14, "triangle", NOTE_HZ.B5, NOTE_HZ.B5, 0.13),
        ],
        noises: [],
      };
    case "enemy_freed":
      return {
        pan,
        reverbSend: 0.22,
        tones: [
          tone(0, 0.14, "triangle", 220, 360, 0.13),
          tone(0.02, 0.12, "sine", 330, 480, 0.07),
        ],
        noises: [],
      };
    case "ink_trap_fired":
      return {
        pan,
        reverbSend: 0.22,
        tones: [
          tone(0, 0.14, "sawtooth", 720, 210, 0.11, {
            filterType: "lowpass",
            filterHz: 1400,
          }),
          tone(0, 0.12, "sine", 360, 140, 0.1),
        ],
        noises: [],
      };
    case "jewel_fused": {
      const notes =
        cue.step >= 2
          ? [NOTE_HZ.E5, NOTE_HZ.G5, NOTE_HZ.B5, NOTE_HZ.E6]
          : cue.step === 1
            ? [NOTE_HZ.D5, NOTE_HZ.G5, NOTE_HZ.B5, NOTE_HZ.D6]
            : [NOTE_HZ.C5, NOTE_HZ.E5, NOTE_HZ.G5, NOTE_HZ.C6];
      return {
        pan,
        reverbSend: 0.45,
        tones: notes.map((freq, idx) =>
          tone(
            idx * 0.055,
            0.24,
            idx % 2 === 0 ? "sine" : "triangle",
            freq,
            freq,
            0.14,
            {
              panOffset: (idx - 1.5) * 0.12,
            },
          ),
        ),
        noises: [],
      };
    }
    case "drifter_spawned":
      return {
        pan,
        reverbSend: 0.28,
        tones: [tone(0, 0.14, "sine", 330, 680, 0.11)],
        noises: [],
      };
    case "drifter_collected": {
      const notes =
        cue.variant === "pearl_complete"
          ? [NOTE_HZ.C5, NOTE_HZ.E5, NOTE_HZ.G5, NOTE_HZ.C6, NOTE_HZ.E6]
          : cue.variant === "freeze"
            ? [NOTE_HZ.G5, NOTE_HZ.C6, NOTE_HZ.E6]
            : cue.variant === "invis"
              ? [NOTE_HZ.E5, NOTE_HZ.A5, NOTE_HZ.D6]
              : [NOTE_HZ.C5, NOTE_HZ.E5, NOTE_HZ.G5];
      return {
        pan,
        reverbSend: cue.variant === "pearl_complete" ? 0.44 : 0.34,
        tones: notes.map((freq, idx) =>
          tone(idx * 0.055, 0.2, "sine", freq, freq, 0.14),
        ),
        noises: [],
      };
    }
    case "extra_life":
      return {
        pan,
        reverbSend: 0.42,
        tones: [
          NOTE_HZ.E5,
          NOTE_HZ.G5,
          NOTE_HZ.E6,
          NOTE_HZ.C6,
          NOTE_HZ.D6,
          NOTE_HZ.G6,
        ].map((freq, idx) =>
          tone(idx * 0.06, 0.22, "triangle", freq, freq, 0.15),
        ),
        noises: [],
      };
    case "pip_died":
      return {
        pan,
        reverbSend: 0.36,
        tones: [
          tone(0, 0.46, "triangle", 420, 92, 0.2),
          tone(0.04, 0.42, "sine", 210, 52, 0.16),
        ],
        noises: [],
      };
    case "multiplier_up":
      return {
        pan,
        reverbSend: 0.4,
        tones: planMultiplierNotes(cue.step, false).flatMap((freq, idx) => [
          // After the chord of the hit itself.
          tone(0.12 + idx * 0.055, 0.32, "triangle", freq, freq, 0.12),
          tone(0.12 + idx * 0.055, 0.4, "sine", freq * 2, freq * 2, 0.045),
        ]),
        noises: [],
      };
    case "multiplier_lost":
      return {
        pan,
        reverbSend: 0.42,
        tones: planMultiplierNotes(cue.step, true).map((freq, idx) =>
          tone(0.3 + idx * 0.075, 0.24, "sine", freq, freq * 0.96, 0.13),
        ),
        noises: [],
      };
    case "close_call":
      // It swishes past, and Pip gasps.
      return {
        pan,
        reverbSend: 0.24,
        tones: [
          tone(0.02, 0.24, "sine", 240, 95, 0.16),
          tone(0.12, 0.16, "triangle", 520, 1180, 0.12),
        ],
        noises: [
          {
            delaySec: 0,
            durationSec: 0.32,
            filterType: "bandpass",
            startHz: 2600,
            endHz: 420,
            gain: 0.3,
          },
        ],
      };
    case "friendly_fire": {
      // "Wah-waah", lower for the one who did it to itself.
      const low = cue.variant === "own_goal" ? 0.75 : 1;
      return {
        pan,
        reverbSend: 0.26,
        tones: [
          tone(0.12, 0.17, "sawtooth", NOTE_HZ.E4 * low, NOTE_HZ.D4 * low, 0.1),
          tone(0.29, 0.33, "sawtooth", NOTE_HZ.D4 * low, NOTE_HZ.A3 * low, 0.1),
          tone(0.12, 0.17, "sine", NOTE_HZ.E5 * low, NOTE_HZ.D5 * low, 0.06),
          tone(0.29, 0.33, "sine", NOTE_HZ.D5 * low, NOTE_HZ.A4 * low, 0.06),
        ],
        noises: [],
      };
    }
    case "pip_respawned":
      return {
        pan,
        reverbSend: 0.26,
        tones: [NOTE_HZ.E4, NOTE_HZ.G4, NOTE_HZ.C5].map((freq, idx) =>
          tone(idx * 0.045, 0.14, "sine", freq, freq, 0.13),
        ),
        noises: [],
      };
    case "ammo_respawned":
      return {
        pan,
        reverbSend: 0.1,
        tones: [tone(0, 0.08, "sine", 285, 395, 0.075)],
        noises: [],
      };
    case "current_deflect":
      return {
        pan,
        reverbSend: 0.22,
        tones: [tone(0, 0.08, "sine", 430 + cue.step * 48, 590, 0.09)],
        noises: [
          {
            delaySec: 0,
            durationSec: 0.065,
            filterType: "bandpass",
            startHz: 1100,
            gain: 0.06,
          },
        ],
      };
    case "boss_telegraph":
      return {
        pan,
        reverbSend: 0.34,
        tones: [
          tone(0, 0.18, "sawtooth", 175, 255, 0.12, {
            filterType: "lowpass",
            filterHz: 850,
          }),
          tone(0, 0.18, "sine", 88, 128, 0.14),
        ],
        noises: [],
      };
    case "boss_slam":
      return {
        pan,
        reverbSend: 0.38,
        tones: [tone(0, 0.28, "sine", 122, 34, 0.25)],
        noises: [
          {
            delaySec: 0,
            durationSec: 0.25,
            filterType: "lowpass",
            startHz: 680,
            endHz: 160,
            gain: 0.22,
          },
        ],
      };
    case "boss_damaged": {
      const shift = 1 + Math.max(0, Math.min(2, cue.step - 1)) * 0.12;
      return {
        pan,
        reverbSend: 0.4,
        tones: [
          tone(
            0,
            0.18,
            "triangle",
            NOTE_HZ.C5 * shift,
            NOTE_HZ.C5 * shift,
            0.16,
          ),
          tone(
            0.06,
            0.2,
            "triangle",
            NOTE_HZ.G4 * shift,
            NOTE_HZ.G4 * shift,
            0.16,
          ),
          tone(
            0.12,
            0.24,
            "sine",
            NOTE_HZ.E5 * shift,
            NOTE_HZ.E5 * shift,
            0.18,
          ),
        ],
        noises: [
          {
            delaySec: 0,
            durationSec: 0.15,
            filterType: "bandpass",
            startHz: 950,
            gain: 0.16,
          },
        ],
      };
    }
    case "boss_defeated":
      return {
        pan,
        reverbSend: 0.5,
        tones: [
          NOTE_HZ.C5,
          NOTE_HZ.E5,
          NOTE_HZ.G5,
          NOTE_HZ.C6,
          NOTE_HZ.E6,
          NOTE_HZ.G6,
        ].map((freq, idx) =>
          tone(
            idx * 0.08,
            0.34,
            idx % 2 === 0 ? "triangle" : "sine",
            freq,
            freq,
            0.16,
            {
              panOffset: (idx - 2.5) * 0.1,
            },
          ),
        ),
        noises: [],
      };
  }
}

function note(
  offsetSec: number,
  durationSec: number,
  wave: OscillatorType,
  freqHz: number,
  gain: number,
  pan: number,
  reverbSend: number,
): ModernStingerNote {
  return { offsetSec, durationSec, wave, freqHz, gain, pan, reverbSend };
}

/** Orchestrated lush notes for each phase transition. */
const STINGERS: Readonly<Record<StingerId, readonly ModernStingerNote[]>> = {
  ready: [
    note(0.0, 0.2, "triangle", NOTE_HZ.C4, 0.14, -0.2, 0.3),
    note(0.14, 0.2, "triangle", NOTE_HZ.E4, 0.14, 0.15, 0.3),
    note(0.28, 0.22, "triangle", NOTE_HZ.G4, 0.16, -0.1, 0.32),
    note(0.42, 0.28, "sine", NOTE_HZ.C5, 0.18, 0.2, 0.36),
    note(0.66, 0.52, "sine", NOTE_HZ.E5, 0.2, 0, 0.42),
    note(0.66, 0.52, "triangle", NOTE_HZ.C4, 0.14, 0, 0.36),
  ],
  level_clear: [
    note(0.0, 0.18, "triangle", NOTE_HZ.C5, 0.15, -0.25, 0.34),
    note(0.14, 0.18, "triangle", NOTE_HZ.D5, 0.15, -0.1, 0.34),
    note(0.28, 0.18, "triangle", NOTE_HZ.E5, 0.16, 0.1, 0.36),
    note(0.44, 0.24, "sine", NOTE_HZ.G5, 0.18, 0.25, 0.38),
    note(0.66, 0.22, "sine", NOTE_HZ.A5, 0.18, -0.15, 0.4),
    note(0.86, 0.22, "sine", NOTE_HZ.G5, 0.16, 0.15, 0.4),
    note(1.06, 0.54, "sine", NOTE_HZ.C6, 0.22, 0, 0.46),
    note(1.06, 0.54, "triangle", NOTE_HZ.C4, 0.16, 0, 0.4),
  ],
  run_won: [
    note(0.0, 0.22, "triangle", NOTE_HZ.G4, 0.15, -0.25, 0.35),
    note(0.16, 0.22, "triangle", NOTE_HZ.C5, 0.16, -0.1, 0.36),
    note(0.32, 0.22, "triangle", NOTE_HZ.E5, 0.17, 0.1, 0.38),
    note(0.48, 0.36, "sine", NOTE_HZ.G5, 0.18, 0.25, 0.4),
    note(0.82, 0.24, "triangle", NOTE_HZ.F5, 0.17, -0.2, 0.38),
    note(1.02, 0.24, "sine", NOTE_HZ.A5, 0.18, 0.2, 0.4),
    note(1.22, 0.38, "sine", NOTE_HZ.C6, 0.2, 0, 0.42),
    note(1.6, 0.24, "triangle", NOTE_HZ.G5, 0.18, -0.2, 0.4),
    note(1.8, 0.24, "sine", NOTE_HZ.B5, 0.18, 0.2, 0.42),
    note(2.0, 0.96, "sine", NOTE_HZ.C6, 0.22, 0, 0.48),
    note(2.0, 0.96, "triangle", NOTE_HZ.E5, 0.16, -0.22, 0.46),
    note(2.0, 0.96, "triangle", NOTE_HZ.C4, 0.15, 0.22, 0.44),
  ],
  game_over: [
    note(0.0, 0.3, "triangle", NOTE_HZ.G4, 0.18, -0.15, 0.38),
    note(0.28, 0.3, "triangle", NOTE_HZ.F4, 0.18, 0.15, 0.38),
    note(0.56, 0.34, "triangle", NOTE_HZ.E4, 0.17, -0.1, 0.4),
    note(0.88, 0.34, "triangle", NOTE_HZ.D4, 0.16, 0.1, 0.4),
    note(1.2, 0.76, "sine", NOTE_HZ.C4, 0.16, 0, 0.46),
    note(1.2, 0.76, "triangle", NOTE_HZ.G2, 0.16, 0, 0.42),
  ],
};

export function planModernStingerNotes(
  stinger: StingerId,
): readonly ModernStingerNote[] {
  return STINGERS[stinger];
}

const PAD_CHORDS_BY_TRACK: Readonly<
  Record<MusicTrackId, readonly (readonly [number, number, number])[]>
> = Object.freeze({
  act1: [
    [NOTE_HZ.C4, NOTE_HZ.E4, NOTE_HZ.G4],
    [NOTE_HZ.A3, NOTE_HZ.C4, NOTE_HZ.E4],
    [NOTE_HZ.F3, NOTE_HZ.A3, NOTE_HZ.C4],
    [NOTE_HZ.C4, NOTE_HZ.G4, NOTE_HZ.B4],
  ],
  act2: [
    [NOTE_HZ.D4, NOTE_HZ.F4, NOTE_HZ.A4],
    [NOTE_HZ.G3, NOTE_HZ.B3, NOTE_HZ.D4],
    [NOTE_HZ.D4, NOTE_HZ.F4, NOTE_HZ.C5],
    [NOTE_HZ.A3, NOTE_HZ.C4, NOTE_HZ.E4],
  ],
  act3: [
    [NOTE_HZ.A3, NOTE_HZ.C4, NOTE_HZ.E4],
    [NOTE_HZ.F3, NOTE_HZ.A3, NOTE_HZ.C4],
    [NOTE_HZ.D4, NOTE_HZ.F4, NOTE_HZ.A4],
    [NOTE_HZ.E3, NOTE_HZ.G3, NOTE_HZ.B3],
  ],
  act4: [
    [NOTE_HZ.E4, NOTE_HZ.G4, NOTE_HZ.B4],
    [NOTE_HZ.F3, NOTE_HZ.A3, NOTE_HZ.C4],
    [NOTE_HZ.G3, NOTE_HZ.B3, NOTE_HZ.D4],
    [NOTE_HZ.B3, NOTE_HZ.Eb4, NOTE_HZ.Fs4],
  ],
  kraken: [
    [NOTE_HZ.G3, NOTE_HZ.Bb3, NOTE_HZ.D4],
    [NOTE_HZ.Eb3, NOTE_HZ.G3, NOTE_HZ.Bb3],
    [NOTE_HZ.C4, NOTE_HZ.Eb4, NOTE_HZ.G4],
    [NOTE_HZ.D4, NOTE_HZ.Fs4, NOTE_HZ.A4],
  ],
});

/** What every part of the arrangement has to know about the current step. */
interface MusicMoment {
  readonly state: PlannedMusicState;
  readonly step: MotifStep;
  readonly index: number;
  readonly stepSec: number;
  /** 0 unless the Kraken is fought. */
  readonly bossPhase: 0 | 1 | 2 | 3;
}

/** Lush sustained underwater pad chord on bar downbeats (steps 0, 16, 32, 48). */
function planPad({
  state,
  index,
  stepSec,
}: MusicMoment): ModernMusicToneSpec[] {
  const chord =
    index % 16 === 0
      ? PAD_CHORDS_BY_TRACK[state.track][Math.floor(index / 16) % 4]
      : undefined;
  const durationSec = stepSec * 14.5;
  return (chord ?? []).map((hz, i) => ({
    durationSec,
    wave: "sine",
    freqHz: state.freezeTimbre ? hz * 2 : hz,
    gain: state.freezeTimbre ? 0.032 : 0.042,
    pan: (i - 1) * 0.28,
    reverbSend: 0.36,
    attackSec: Math.min(0.14, durationSec * 0.25),
    filterHz: state.freezeTimbre ? 3400 : 1800,
  }));
}

/** Lead melody: warm dual-layer or crystalline celesta under Freeze. */
function planLead({
  state,
  step,
  index,
  stepSec,
  bossPhase,
}: MusicMoment): ModernMusicToneSpec[] {
  if (step.leadHz === null) {
    return [];
  }
  const durationSec = stepSec * step.leadSteps * 1.1;
  const pan = Math.sin((index / 16) * Math.PI) * 0.18;
  if (state.freezeTimbre) {
    return [
      {
        durationSec,
        wave: "sine",
        freqHz: step.leadHz * 2,
        gain: 0.08,
        pan,
        reverbSend: 0.38,
        attackSec: 0.01,
      },
      {
        durationSec: durationSec * 0.9,
        wave: "triangle",
        freqHz: step.leadHz,
        gain: 0.065,
        pan: -pan,
        reverbSend: 0.3,
        attackSec: 0.012,
      },
    ];
  }
  const isClimax = bossPhase === 3;
  return [
    {
      durationSec,
      wave: isClimax ? "sawtooth" : "triangle",
      freqHz: step.leadHz,
      gain: isClimax ? 0.07 : 0.082,
      pan,
      reverbSend: 0.28,
      attackSec: 0.016,
      filterHz: isClimax ? 2800 : 2200,
    },
    {
      durationSec: durationSec * 0.95,
      wave: "sine",
      freqHz: step.leadHz * 1.003,
      gain: 0.048,
      pan: -pan,
      reverbSend: 0.24,
      attackSec: 0.02,
    },
  ];
}

/** Warm bass, with a sub-bass from the Kraken's second phase on. */
function planBass({
  step,
  index,
  stepSec,
  bossPhase,
}: MusicMoment): ModernMusicToneSpec[] {
  if (step.bassHz === null) {
    return [];
  }
  const durationSec = stepSec * step.bassSteps * 0.95;
  const bass: ModernMusicToneSpec = {
    durationSec,
    wave: "triangle",
    freqHz: step.bassHz,
    gain: 0.115,
    pan: 0,
    reverbSend: 0.1,
    attackSec: 0.012,
    filterHz: 1100,
  };
  if (bossPhase < 2 || index % 4 !== 0) {
    return [bass];
  }
  return [
    bass,
    {
      durationSec: durationSec * 1.15,
      wave: "sine",
      freqHz: Math.max(40, step.bassHz * 0.5),
      gain: bossPhase === 3 ? 0.11 : 0.075,
      pan: 0,
      reverbSend: 0.06,
      attackSec: 0.01,
    },
  ];
}

/** The Kraken's off-beat pulse from phase 2 on, and its accents at the climax. */
function planKrakenPulse({
  index,
  stepSec,
  bossPhase,
}: MusicMoment): ModernMusicToneSpec[] {
  const tones: ModernMusicToneSpec[] = [];
  if (bossPhase >= 2 && index % 4 === 2) {
    tones.push({
      durationSec: stepSec * 1.2,
      wave: "triangle",
      freqHz: NOTE_HZ.D4,
      gain: bossPhase === 3 ? 0.075 : 0.055,
      pan: index % 8 === 2 ? -0.32 : 0.32,
      reverbSend: 0.25,
      attackSec: 0.008,
    });
  }
  if (bossPhase === 3 && index % 8 === 0) {
    tones.push({
      durationSec: stepSec * 2.5,
      wave: "sine",
      freqHz: NOTE_HZ.G2,
      endHz: NOTE_HZ.D2,
      gain: 0.12,
      pan: 0,
      reverbSend: 0.16,
      attackSec: 0.01,
    });
  }
  return tones;
}

/** Soft ocean-brush hi-hat. */
function planHat({
  step,
  index,
  bossPhase,
}: MusicMoment): ModernMusicNoiseSpec[] {
  if (!step.hat && (bossPhase < 2 || index % 4 !== 3)) {
    return [];
  }
  return [
    {
      durationSec: 0.03,
      filterType: "highpass",
      cutoffHz: bossPhase >= 2 ? 4600 : 5400,
      gain: bossPhase === 3 ? 0.042 : 0.026,
      pan: index % 4 === 2 ? -0.2 : 0.2,
    },
  ];
}

/** An urgent sonar ping when the time runs out. */
function planSonar({ state, index }: MusicMoment): ModernMusicToneSpec[] {
  if (!state.lowTimePulse || index % 2 !== 1) {
    return [];
  }
  return [
    {
      durationSec: 0.045,
      wave: "sine",
      freqHz: NOTE_HZ.C6,
      gain: 0.06,
      pan: 0,
      reverbSend: 0.2,
      attackSec: 0.004,
    },
  ];
}

/** What the bonus multiplier adds. */
function planMultiplier(
  { index, stepSec }: MusicMoment,
  { shaker, bassHz, echoHz, sparkleHz }: MultiplierLayers,
): ModernMusicStepPlan {
  const side = index % 4 === 1 ? -1 : 1;
  const tones: ModernMusicToneSpec[] = [];
  if (bassHz !== null) {
    tones.push({
      durationSec: stepSec * 0.9,
      wave: "triangle",
      freqHz: bassHz,
      gain: 0.07,
      pan: 0,
      reverbSend: 0.1,
      attackSec: 0.008,
      filterHz: 1400,
    });
  }
  if (echoHz !== null) {
    tones.push({
      durationSec: stepSec * 1.4,
      wave: "triangle",
      freqHz: echoHz,
      gain: 0.042,
      pan: side * 0.45,
      reverbSend: 0.42,
      attackSec: 0.01,
      filterHz: 2600,
    });
  }
  if (sparkleHz !== null) {
    tones.push({
      durationSec: stepSec * 2.4,
      wave: "sine",
      freqHz: sparkleHz,
      gain: 0.04,
      pan: side * -0.3,
      reverbSend: 0.5,
      attackSec: 0.006,
    });
  }
  const noises: ModernMusicNoiseSpec[] =
    shaker === null
      ? []
      : [
          {
            durationSec: 0.05,
            // Low enough to come through the low-pass on the music.
            filterType: "bandpass",
            cutoffHz: 3000,
            gain: 0.2 * shaker,
            pan: side * 0.35,
          },
        ];
  return { tones, noises };
}

/**
 * Plan one 16th-note step of lush Modern underwater music across all 5 motifs,
 * including chord pads, freeze celesta shift, low-time sonar pulse, and 3-phase Kraken escalation.
 */
export function planModernMusicStep(
  stepIndex: number,
  stepDurationSec: number,
  state: PlannedMusicState,
): ModernMusicStepPlan {
  const { motif, index, step } = motifStepAt(state.track, stepIndex);
  const moment: MusicMoment = {
    state,
    step,
    index,
    stepSec: stepDurationSec,
    bossPhase: state.track === "kraken" ? (state.bossPhase ?? 1) : 0,
  };
  const multiplier = planMultiplier(
    moment,
    planMultiplierLayers(
      motif,
      index,
      state.bonusMultiplier,
      state.freezeTimbre,
    ),
  );
  return {
    tones: [
      ...planPad(moment),
      ...planLead(moment),
      ...planBass(moment),
      ...planKrakenPulse(moment),
      ...planSonar(moment),
      ...multiplier.tones,
    ],
    noises: [...planHat(moment), ...multiplier.noises],
  };
}
