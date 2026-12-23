import type { MusicTrackId } from "../sim/index.js";
import {
  PENTATONIC_BOUNCE_FREQS_HZ,
  PENTATONIC_CRUSH_FREQS_HZ,
  type PlannedMusicState,
  type PlannedSfxCue,
  type SoundBank,
  type StingerId,
} from "./cuePlanner.js";
import {
  planMultiplierLayers,
  planMultiplierNotes,
} from "./multiplierLayers.js";

const MIN_GAIN = 0.0001;

export interface MotifStep {
  readonly leadHz: number | null;
  readonly leadSteps: number;
  readonly bassHz: number | null;
  readonly bassSteps: number;
  readonly hat: boolean;
}

// Note frequencies (Hz) for our 100% original Tide Poppers motifs across all keys.
export const NOTE_HZ = {
  D2: 73.42,
  E2: 82.41,
  F2: 87.31,
  G2: 98.0,
  A2: 110.0,
  Bb2: 116.54,
  B2: 123.47,
  C3: 130.81,
  D3: 146.83,
  Eb3: 155.56,
  E3: 164.81,
  F3: 174.61,
  Fs3: 185.0,
  G3: 196.0,
  A3: 220.0,
  Bb3: 233.08,
  B3: 246.94,
  C4: 261.63,
  D4: 293.66,
  Eb4: 311.13,
  E4: 329.63,
  F4: 349.23,
  Fs4: 369.99,
  G4: 392.0,
  A4: 440.0,
  Bb4: 466.16,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  Eb5: 622.25,
  E5: 659.25,
  F5: 698.46,
  Fs5: 739.99,
  G5: 783.99,
  A5: 880.0,
  Bb5: 932.33,
  B5: 987.77,
  C6: 1046.5,
  D6: 1174.66,
  E6: 1318.51,
  G6: 1567.98,
} as const;
const N = NOTE_HZ;

function m(
  leadHz: number | null,
  leadSteps: number,
  bassHz: number | null,
  bassSteps: number,
  hat = false,
): MotifStep {
  return { leadHz, leadSteps, bassHz, bassSteps, hat };
}

/**
 * 64-step (4-bar, 16th-note grid) C-Major loopable Act 1 motif (116 BPM).
 * Original Tide Poppers underwater arcade composition.
 */
export const ACT1_C_MAJOR_MOTIF: readonly MotifStep[] = Object.freeze([
  // Bar 1: C major groove
  m(N.C5, 2, N.C3, 2, false),
  m(null, 0, null, 0, false),
  m(N.E5, 2, N.C4, 2, true),
  m(null, 0, null, 0, false),
  m(N.G5, 2, N.G3, 2, false),
  m(null, 0, null, 0, false),
  m(N.A5, 2, N.C3, 2, true),
  m(null, 0, null, 0, false),
  m(N.G5, 2, N.E3, 2, false),
  m(null, 0, null, 0, false),
  m(N.E5, 2, N.G3, 2, true),
  m(null, 0, null, 0, false),
  m(N.D5, 2, N.C3, 2, false),
  m(null, 0, null, 0, false),
  m(N.C5, 2, N.G2, 2, true),
  m(null, 0, null, 0, false),

  // Bar 2: Am -> F lift
  m(N.A4, 2, N.A2, 2, false),
  m(null, 0, null, 0, false),
  m(N.C5, 2, N.E3, 2, true),
  m(null, 0, null, 0, false),
  m(N.E5, 2, N.A3, 2, false),
  m(null, 0, null, 0, false),
  m(N.F5, 2, N.E3, 2, true),
  m(null, 0, null, 0, false),
  m(N.E5, 2, N.F2, 2, false),
  m(null, 0, null, 0, false),
  m(N.D5, 2, N.C3, 2, true),
  m(null, 0, null, 0, false),
  m(N.C5, 2, N.F3, 2, false),
  m(null, 0, null, 0, false),
  m(N.E5, 2, N.C3, 2, true),
  m(null, 0, null, 0, false),

  // Bar 3: F -> G tension
  m(N.F5, 2, N.F2, 2, false),
  m(null, 0, null, 0, false),
  m(N.A5, 2, N.C3, 2, true),
  m(null, 0, null, 0, false),
  m(N.G5, 2, N.F3, 2, false),
  m(null, 0, null, 0, false),
  m(N.E5, 2, N.C3, 2, true),
  m(null, 0, null, 0, false),
  m(N.D5, 2, N.G2, 2, false),
  m(null, 0, null, 0, false),
  m(N.G5, 2, N.D3, 2, true),
  m(null, 0, null, 0, false),
  m(N.F5, 2, N.G3, 2, false),
  m(null, 0, null, 0, false),
  m(N.D5, 2, N.B2, 2, true),
  m(null, 0, null, 0, false),

  // Bar 4: C sparkle -> G turnaround
  m(N.C5, 2, N.C3, 2, false),
  m(null, 0, null, 0, false),
  m(N.E5, 2, N.G3, 2, true),
  m(null, 0, null, 0, false),
  m(N.G5, 2, N.C4, 2, false),
  m(null, 0, null, 0, false),
  m(N.C6, 2, N.G3, 2, true),
  m(null, 0, null, 0, false),
  m(N.G5, 2, N.G2, 2, false),
  m(null, 0, null, 0, false),
  m(N.E5, 2, N.D3, 2, true),
  m(null, 0, null, 0, false),
  m(N.D5, 2, N.G3, 2, false),
  m(null, 0, null, 0, false),
  m(N.G4, 2, N.G2, 2, true),
  m(null, 0, null, 0, false),
]);

type BarTuple = readonly [
  number | null,
  number,
  number | null,
  number,
  boolean,
];

function build64StepMotif(phrase: readonly BarTuple[]): readonly MotifStep[] {
  const steps: MotifStep[] = [];
  for (let i = 0; i < 64; i += 1) {
    const tuple = phrase[i % phrase.length];
    if (tuple !== undefined) {
      steps.push(m(tuple[0], tuple[1], tuple[2], tuple[3], tuple[4]));
    }
  }
  return Object.freeze(steps);
}

/** 64-step D-Dorian Act 2 motif (122 BPM). */
export const ACT2_D_DORIAN_MOTIF: readonly MotifStep[] = build64StepMotif([
  [N.D5, 2, N.D3, 2, false],
  [null, 0, null, 0, false],
  [N.F5, 2, N.A3, 2, true],
  [null, 0, null, 0, false],
  [N.A5, 2, N.D3, 2, false],
  [null, 0, null, 0, false],
  [N.B5, 2, N.C4, 2, true],
  [null, 0, null, 0, false],
  [N.A5, 2, N.G3, 2, false],
  [null, 0, null, 0, false],
  [N.G5, 2, N.B3, 2, true],
  [null, 0, null, 0, false],
  [N.F5, 2, N.C3, 2, false],
  [null, 0, null, 0, false],
  [N.E5, 2, N.A2, 2, true],
  [null, 0, null, 0, false],
]);

/** 64-step A-Minor Act 3 / Showcase-02 motif (112 BPM). */
export const ACT3_A_MINOR_MOTIF: readonly MotifStep[] = build64StepMotif([
  [N.A4, 2, N.A2, 2, false],
  [null, 0, null, 0, false],
  [N.C5, 2, N.E3, 2, true],
  [null, 0, null, 0, false],
  [N.E5, 2, N.A3, 2, false],
  [null, 0, null, 0, false],
  [N.G5, 2, N.E3, 2, true],
  [null, 0, null, 0, false],
  [N.F5, 2, N.F2, 2, false],
  [null, 0, null, 0, false],
  [N.E5, 2, N.C3, 2, true],
  [null, 0, null, 0, false],
  [N.D5, 2, N.G2, 2, false],
  [null, 0, null, 0, false],
  [N.C5, 2, N.E3, 2, true],
  [null, 0, null, 0, false],
]);

/** 64-step E-Minor / Phrygian Act 4 motif (128 BPM). */
export const ACT4_E_PHRYGIAN_MOTIF: readonly MotifStep[] = build64StepMotif([
  [N.E5, 2, N.E3, 2, false],
  [null, 0, null, 0, false],
  [N.F5, 2, N.B3, 2, true],
  [null, 0, null, 0, false],
  [N.G5, 2, N.E3, 2, false],
  [null, 0, null, 0, false],
  [N.A5, 2, N.F3, 2, true],
  [null, 0, null, 0, false],
  [N.B5, 2, N.G3, 2, false],
  [null, 0, null, 0, false],
  [N.A5, 2, N.F3, 2, true],
  [null, 0, null, 0, false],
  [N.G5, 2, N.D3, 2, false],
  [null, 0, null, 0, false],
  [N.F5, 2, N.B2, 2, true],
  [null, 0, null, 0, false],
]);

/**
 * 64-step G-Minor Abyssal Kraken boss motif (126 -> 134 -> 142 BPM across phases 1..3).
 * Original Tide Poppers driving underwater boss theme.
 */
export const KRAKEN_G_MINOR_MOTIF: readonly MotifStep[] = Object.freeze([
  // Bar 1: Gm driving ostinato
  m(N.G5, 2, N.G2, 1, false),
  m(null, 0, N.G3, 1, true),
  m(N.Bb5, 2, N.G2, 1, false),
  m(null, 0, N.D3, 1, true),
  m(N.D6, 2, N.G2, 1, false),
  m(null, 0, N.G3, 1, true),
  m(N.C6, 2, N.Bb2, 1, false),
  m(null, 0, N.D3, 1, true),
  m(N.Bb5, 2, N.G2, 1, false),
  m(null, 0, N.G3, 1, true),
  m(N.A5, 2, N.F3, 1, false),
  m(null, 0, N.D3, 1, true),
  m(N.G5, 2, N.G2, 1, false),
  m(null, 0, N.D3, 1, true),
  m(N.Fs5, 2, N.D3, 1, false),
  m(null, 0, N.A2, 1, true),

  // Bar 2: Eb -> F -> Gm escalation
  m(N.Eb5, 2, N.Eb3, 1, false),
  m(null, 0, N.Bb3, 1, true),
  m(N.G5, 2, N.Eb3, 1, false),
  m(null, 0, N.Bb3, 1, true),
  m(N.Bb5, 2, N.F3, 1, false),
  m(null, 0, N.C4, 1, true),
  m(N.A5, 2, N.F3, 1, false),
  m(null, 0, N.A3, 1, true),
  m(N.G5, 2, N.G2, 1, false),
  m(null, 0, N.D3, 1, true),
  m(N.Bb5, 2, N.G3, 1, false),
  m(null, 0, N.D3, 1, true),
  m(N.C6, 2, N.D3, 1, false),
  m(null, 0, N.Fs3, 1, true),
  m(N.D6, 2, N.A3, 1, false),
  m(null, 0, N.D3, 1, true),

  // Bar 3: Cm -> D7 tension
  m(N.C6, 2, N.C3, 1, false),
  m(null, 0, N.G3, 1, true),
  m(N.Eb5, 2, N.C3, 1, false),
  m(null, 0, N.Eb3, 1, true),
  m(N.G5, 2, N.C3, 1, false),
  m(null, 0, N.G3, 1, true),
  m(N.Bb5, 2, N.Bb2, 1, false),
  m(null, 0, N.F3, 1, true),
  m(N.A5, 2, N.D3, 1, false),
  m(null, 0, N.A3, 1, true),
  m(N.Fs5, 2, N.D3, 1, false),
  m(null, 0, N.Fs3, 1, true),
  m(N.D5, 2, N.D3, 1, false),
  m(null, 0, N.A2, 1, true),
  m(N.A5, 2, N.D3, 1, false),
  m(null, 0, N.Fs3, 1, true),

  // Bar 4: Gm turnaround
  m(N.G5, 2, N.G2, 1, false),
  m(null, 0, N.D3, 1, true),
  m(N.A5, 2, N.G2, 1, false),
  m(null, 0, N.G3, 1, true),
  m(N.Bb5, 2, N.Bb2, 1, false),
  m(null, 0, N.F3, 1, true),
  m(N.D6, 2, N.D3, 1, false),
  m(null, 0, N.G3, 1, true),
  m(N.C6, 2, N.C3, 1, false),
  m(null, 0, N.G3, 1, true),
  m(N.Bb5, 2, N.Eb3, 1, false),
  m(null, 0, N.Bb3, 1, true),
  m(N.A5, 2, N.D3, 1, false),
  m(null, 0, N.Fs3, 1, true),
  m(N.Fs5, 2, N.D3, 1, false),
  m(null, 0, N.D3, 1, true),
]);

const MOTIFS_BY_TRACK: Readonly<Record<MusicTrackId, readonly MotifStep[]>> =
  Object.freeze({
    act1: ACT1_C_MAJOR_MOTIF,
    act2: ACT2_D_DORIAN_MOTIF,
    act3: ACT3_A_MINOR_MOTIF,
    act4: ACT4_E_PHRYGIAN_MOTIF,
    kraken: KRAKEN_G_MINOR_MOTIF,
  });

/** Return the 64-step procedural motif assigned to a MusicTrackId. */
export function getMotifForTrack(track: MusicTrackId): readonly MotifStep[] {
  return MOTIFS_BY_TRACK[track];
}

interface StingerNote {
  readonly offsetSec: number;
  readonly durationSec: number;
  readonly freqHz: number;
  readonly wave: OscillatorType;
  readonly gain: number;
}

const STINGER_PATTERNS: Readonly<Record<StingerId, readonly StingerNote[]>> =
  Object.freeze({
    ready: [
      {
        offsetSec: 0.0,
        durationSec: 0.14,
        freqHz: N.C4,
        wave: "square",
        gain: 0.16,
      },
      {
        offsetSec: 0.14,
        durationSec: 0.14,
        freqHz: N.E4,
        wave: "square",
        gain: 0.16,
      },
      {
        offsetSec: 0.28,
        durationSec: 0.14,
        freqHz: N.G4,
        wave: "square",
        gain: 0.18,
      },
      {
        offsetSec: 0.42,
        durationSec: 0.22,
        freqHz: N.C5,
        wave: "square",
        gain: 0.2,
      },
      {
        offsetSec: 0.66,
        durationSec: 0.45,
        freqHz: N.E5,
        wave: "triangle",
        gain: 0.22,
      },
      {
        offsetSec: 0.66,
        durationSec: 0.45,
        freqHz: N.C4,
        wave: "triangle",
        gain: 0.16,
      },
    ],
    level_clear: [
      {
        offsetSec: 0.0,
        durationSec: 0.14,
        freqHz: N.C5,
        wave: "square",
        gain: 0.18,
      },
      {
        offsetSec: 0.14,
        durationSec: 0.14,
        freqHz: N.D5,
        wave: "square",
        gain: 0.18,
      },
      {
        offsetSec: 0.28,
        durationSec: 0.14,
        freqHz: N.E5,
        wave: "square",
        gain: 0.19,
      },
      {
        offsetSec: 0.44,
        durationSec: 0.2,
        freqHz: N.G5,
        wave: "square",
        gain: 0.2,
      },
      {
        offsetSec: 0.66,
        durationSec: 0.18,
        freqHz: N.A5,
        wave: "square",
        gain: 0.2,
      },
      {
        offsetSec: 0.86,
        durationSec: 0.18,
        freqHz: N.G5,
        wave: "square",
        gain: 0.18,
      },
      {
        offsetSec: 1.06,
        durationSec: 0.5,
        freqHz: N.C6,
        wave: "triangle",
        gain: 0.24,
      },
      {
        offsetSec: 1.06,
        durationSec: 0.5,
        freqHz: N.C4,
        wave: "triangle",
        gain: 0.18,
      },
    ],
    run_won: [
      {
        offsetSec: 0.0,
        durationSec: 0.16,
        freqHz: N.G4,
        wave: "square",
        gain: 0.17,
      },
      {
        offsetSec: 0.16,
        durationSec: 0.16,
        freqHz: N.C5,
        wave: "square",
        gain: 0.18,
      },
      {
        offsetSec: 0.32,
        durationSec: 0.16,
        freqHz: N.E5,
        wave: "square",
        gain: 0.19,
      },
      {
        offsetSec: 0.48,
        durationSec: 0.3,
        freqHz: N.G5,
        wave: "square",
        gain: 0.2,
      },
      {
        offsetSec: 0.82,
        durationSec: 0.18,
        freqHz: N.F5,
        wave: "square",
        gain: 0.19,
      },
      {
        offsetSec: 1.02,
        durationSec: 0.18,
        freqHz: N.A5,
        wave: "square",
        gain: 0.2,
      },
      {
        offsetSec: 1.22,
        durationSec: 0.32,
        freqHz: N.C6,
        wave: "square",
        gain: 0.22,
      },
      {
        offsetSec: 1.6,
        durationSec: 0.18,
        freqHz: N.G5,
        wave: "square",
        gain: 0.2,
      },
      {
        offsetSec: 1.8,
        durationSec: 0.18,
        freqHz: N.B5,
        wave: "square",
        gain: 0.2,
      },
      {
        offsetSec: 2.0,
        durationSec: 0.9,
        freqHz: N.C6,
        wave: "triangle",
        gain: 0.24,
      },
      {
        offsetSec: 2.0,
        durationSec: 0.9,
        freqHz: N.E5,
        wave: "triangle",
        gain: 0.18,
      },
      {
        offsetSec: 2.0,
        durationSec: 0.9,
        freqHz: N.C4,
        wave: "triangle",
        gain: 0.16,
      },
    ],
    game_over: [
      {
        offsetSec: 0.0,
        durationSec: 0.26,
        freqHz: N.G4,
        wave: "triangle",
        gain: 0.2,
      },
      {
        offsetSec: 0.28,
        durationSec: 0.26,
        freqHz: N.F4,
        wave: "triangle",
        gain: 0.2,
      },
      {
        offsetSec: 0.56,
        durationSec: 0.28,
        freqHz: N.E4,
        wave: "triangle",
        gain: 0.19,
      },
      {
        offsetSec: 0.88,
        durationSec: 0.28,
        freqHz: N.D4,
        wave: "triangle",
        gain: 0.18,
      },
      {
        offsetSec: 1.2,
        durationSec: 0.7,
        freqHz: N.C4,
        wave: "sawtooth",
        gain: 0.15,
      },
      {
        offsetSec: 1.2,
        durationSec: 0.7,
        freqHz: N.G2,
        wave: "triangle",
        gain: 0.16,
      },
    ],
  });

interface StingerNodeEntry {
  readonly osc: OscillatorNode;
  readonly gain: GainNode;
}

/** Clean-room procedural mono chiptune/FM synthesizer for Retro audio playback. */
export class RetroSoundBank implements SoundBank {
  readonly profile = "retro" as const;
  private readonly context: AudioContext;
  private readonly sfxBus: AudioNode;
  private readonly musicBus: AudioNode;
  private readonly noiseBuffer: AudioBuffer;
  private readonly activeStingerNodes = new Set<StingerNodeEntry>();

  constructor(context: AudioContext, sfxBus: AudioNode, musicBus: AudioNode) {
    this.context = context;
    this.sfxBus = sfxBus;
    this.musicBus = musicBus;
    this.noiseBuffer = this.createWhiteNoiseBuffer();
  }

  getStepCount(track: MusicTrackId = "act1"): number {
    return getMotifForTrack(track).length;
  }

  playCue(cue: PlannedSfxCue, startTime: number): void {
    switch (cue.kind) {
      case "bubble_push":
        this.playToneSweep(startTime, 0.095, "triangle", 190, 440, 0.2);
        return;
      case "bubble_blocked":
        this.playToneSweep(startTime, 0.065, "triangle", 150, 88, 0.16);
        return;
      case "bubble_bounce": {
        const freq =
          PENTATONIC_BOUNCE_FREQS_HZ[cue.step] ?? PENTATONIC_BOUNCE_FREQS_HZ[0];
        this.playToneSweep(startTime, 0.085, "square", freq, freq * 1.06, 0.14);
        return;
      }
      case "bubble_stop":
        this.playToneSweep(startTime, 0.045, "sine", 185, 130, 0.08);
        return;
      case "bubble_pop":
        if (cue.variant === "high_bonus") {
          this.playArpeggio(
            startTime,
            [N.E5, N.G5, N.C6],
            0.04,
            "square",
            0.14,
          );
        } else {
          this.playToneSweep(startTime, 0.075, "sine", 540, 170, 0.18);
          this.playFilteredNoise(startTime, 0.06, "bandpass", 1400, 0.12);
        }
        return;
      case "dynamite_fuse":
        this.playFilteredNoise(startTime, 0.09, "highpass", 2400, 0.13);
        this.playToneSweep(startTime, 0.06, "square", 720, 460, 0.08);
        return;
      case "dynamite_blast": {
        const dur = cue.variant === "super" ? 0.38 : 0.25;
        this.playFilteredNoise(startTime, dur, "lowpass", 920, 0.26);
        this.playToneSweep(startTime, dur * 0.9, "sawtooth", 155, 42, 0.2);
        return;
      }
      case "enemy_crushed": {
        const root =
          PENTATONIC_CRUSH_FREQS_HZ[cue.step] ?? PENTATONIC_CRUSH_FREQS_HZ[0];
        this.playArpeggio(
          startTime,
          [root, root * 1.25, root * 1.5],
          0.045,
          "square",
          0.16,
        );
        return;
      }
      case "enemy_trapped":
        this.playArpeggio(startTime, [N.E5, N.B5], 0.06, "triangle", 0.16);
        return;
      case "enemy_freed":
        this.playToneSweep(startTime, 0.13, "sawtooth", 230, 340, 0.13);
        return;
      case "ink_trap_fired":
        this.playToneSweep(startTime, 0.13, "square", 740, 240, 0.14);
        return;
      case "jewel_fused": {
        const notes =
          cue.step >= 2
            ? [N.E5, N.G5, N.B5, N.E6]
            : cue.step === 1
              ? [N.D5, N.G5, N.B5, N.D6]
              : [N.C5, N.E5, N.G5, N.C6];
        this.playArpeggio(startTime, notes, 0.065, "square", 0.16);
        return;
      }
      case "drifter_spawned":
        this.playToneSweep(startTime, 0.11, "sine", 330, 660, 0.12);
        return;
      case "drifter_collected":
        if (cue.variant === "pearl_complete") {
          this.playArpeggio(
            startTime,
            [N.C5, N.E5, N.G5, N.C6, N.E6],
            0.06,
            "square",
            0.18,
          );
        } else if (cue.variant === "freeze") {
          this.playArpeggio(
            startTime,
            [N.G5, N.C6, N.E6],
            0.055,
            "triangle",
            0.18,
          );
        } else if (cue.variant === "invis") {
          this.playArpeggio(startTime, [N.E5, N.A5, N.D6], 0.055, "sine", 0.18);
        } else {
          this.playArpeggio(
            startTime,
            [N.C5, N.E5, N.G5],
            0.055,
            "square",
            0.16,
          );
        }
        return;
      case "extra_life":
        this.playArpeggio(
          startTime,
          [N.E5, N.G5, N.E6, N.C6, N.D6, N.G6],
          0.065,
          "square",
          0.18,
        );
        return;
      case "pip_died":
        this.playToneSweep(startTime, 0.45, "sawtooth", 440, 110, 0.2);
        return;
      case "multiplier_up":
        // After the chord of the hit itself.
        this.playArpeggio(
          startTime + 0.12,
          planMultiplierNotes(cue.step, false),
          0.05,
          "square",
          0.13,
        );
        return;
      case "multiplier_lost":
        this.playArpeggio(
          startTime + 0.3,
          planMultiplierNotes(cue.step, true),
          0.07,
          "triangle",
          0.14,
        );
        return;
      case "close_call":
        // It swishes past, and Pip gasps.
        this.playFilteredNoise(startTime, 0.2, "bandpass", 1500, 0.16);
        this.playToneSweep(startTime + 0.1, 0.13, "square", 520, 1150, 0.1);
        return;
      case "friendly_fire": {
        // "Wah-waah", lower for the one who did it to itself.
        const low = cue.variant === "own_goal" ? 0.75 : 1;
        this.playToneSweep(
          startTime + 0.12,
          0.15,
          "sawtooth",
          N.E4 * low,
          N.D4 * low,
          0.13,
        );
        this.playToneSweep(
          startTime + 0.29,
          0.32,
          "sawtooth",
          N.D4 * low,
          N.A3 * low,
          0.13,
        );
        return;
      }
      case "pip_respawned":
        this.playArpeggio(
          startTime,
          [N.E4, N.G4, N.C5],
          0.045,
          "triangle",
          0.16,
        );
        return;
      case "ammo_respawned":
        this.playToneSweep(startTime, 0.08, "sine", 280, 380, 0.08);
        return;
      case "current_deflect":
        this.playToneSweep(
          startTime,
          0.07,
          "sine",
          420 + cue.step * 45,
          560,
          0.09,
        );
        return;
      case "boss_telegraph":
        this.playToneSweep(startTime, 0.16, "sawtooth", 190, 260, 0.15);
        return;
      case "boss_slam":
        this.playFilteredNoise(startTime, 0.24, "lowpass", 700, 0.24);
        this.playToneSweep(startTime, 0.22, "triangle", 130, 48, 0.2);
        return;
      case "boss_damaged": {
        const shift = 1 + Math.max(0, Math.min(2, cue.step - 1)) * 0.12;
        this.playFilteredNoise(startTime, 0.14, "bandpass", 900, 0.18);
        this.playArpeggio(
          startTime,
          [N.C5 * shift, N.G4 * shift, N.E5 * shift],
          0.08,
          "square",
          0.18,
        );
        return;
      }
      case "boss_defeated":
        this.playArpeggio(
          startTime,
          [N.C5, N.E5, N.G5, N.C6, N.E6, N.G6],
          0.08,
          "square",
          0.2,
        );
        return;
    }
  }

  playStinger(stinger: StingerId, startTime: number): void {
    this.stopStinger();
    const notes = STINGER_PATTERNS[stinger];
    for (const note of notes) {
      const entry = this.playMusicTone(
        startTime + note.offsetSec,
        note.durationSec,
        note.wave,
        note.freqHz,
        note.gain,
      );
      this.activeStingerNodes.add(entry);
      entry.osc.onended = () => {
        this.activeStingerNodes.delete(entry);
        entry.osc.disconnect();
        entry.gain.disconnect();
      };
    }
  }

  /** Immediately stop and disconnect any in-flight stinger oscillators. */
  stopStinger(): void {
    for (const entry of this.activeStingerNodes) {
      entry.osc.onended = null;
      try {
        entry.osc.stop();
      } catch {
        // Ignore oscillators that have already ended or failed to start.
      }
      entry.osc.disconnect();
      entry.gain.disconnect();
    }
    this.activeStingerNodes.clear();
  }

  /** Stop stingers and release bank resources cleanly. */
  dispose(): void {
    this.stopStinger();
  }

  scheduleMusicStep(
    stepIndex: number,
    startTime: number,
    stepDurationSec: number,
    state: PlannedMusicState,
    musicBusOverride?: AudioNode,
  ): void {
    const targetBus = musicBusOverride ?? this.musicBus;
    const motif = getMotifForTrack(state.track);
    const wrapped = ((stepIndex % motif.length) + motif.length) % motif.length;
    const step = motif[wrapped];
    if (step === undefined) {
      return;
    }

    if (step.leadHz !== null) {
      const dur = stepDurationSec * step.leadSteps * 0.88;
      if (state.freezeTimbre) {
        this.playMusicTone(
          startTime,
          dur,
          "triangle",
          step.leadHz * 2,
          0.09,
          targetBus,
        );
        this.playMusicTone(
          startTime,
          dur,
          "sine",
          step.leadHz,
          0.08,
          targetBus,
        );
      } else {
        this.playMusicTone(
          startTime,
          dur,
          "square",
          step.leadHz,
          0.085,
          targetBus,
        );
      }
    }

    if (step.bassHz !== null) {
      const dur = stepDurationSec * step.bassSteps * 0.85;
      this.playMusicTone(
        startTime,
        dur,
        "triangle",
        step.bassHz,
        0.12,
        targetBus,
      );
    }

    if (step.hat || (state.lowTimePulse && wrapped % 2 === 1)) {
      const gain = state.lowTimePulse ? 0.06 : 0.03;
      this.playMusicNoiseTick(startTime, 0.025, gain, targetBus);
    }

    const extra = planMultiplierLayers(
      motif,
      wrapped,
      state.bonusMultiplier,
      state.freezeTimbre,
    );
    if (extra.shaker !== null) {
      // Loud, because the low-pass on the music takes most of it away.
      this.playMusicNoiseTick(startTime, 0.05, 0.16 * extra.shaker, targetBus);
    }
    for (const [hz, wave, gain] of [
      [extra.bassHz, "triangle", 0.075],
      [extra.echoHz, "square", 0.035],
      [extra.sparkleHz, "square", 0.028],
    ] as const) {
      if (hz !== null) {
        this.playMusicTone(
          startTime,
          stepDurationSec * 0.8,
          wave,
          hz,
          gain,
          targetBus,
        );
      }
    }
  }

  private playArpeggio(
    startTime: number,
    freqs: readonly number[],
    noteDurSec: number,
    wave: OscillatorType,
    gainLevel: number,
  ): void {
    for (let i = 0; i < freqs.length; i += 1) {
      const freq = freqs[i];
      if (freq !== undefined) {
        this.playToneSweep(
          startTime + i * noteDurSec,
          noteDurSec * 1.1,
          wave,
          freq,
          freq,
          gainLevel,
        );
      }
    }
  }

  private playToneSweep(
    startTime: number,
    durationSec: number,
    wave: OscillatorType,
    startHz: number,
    endHz: number,
    gainLevel: number,
  ): void {
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(Math.max(20, startHz), startTime);
    if (Math.abs(endHz - startHz) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endHz),
        startTime + durationSec,
      );
    }

    const attack = Math.min(0.008, durationSec * 0.25);
    gain.gain.setValueAtTime(MIN_GAIN, startTime);
    gain.gain.linearRampToValueAtTime(gainLevel, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(MIN_GAIN, startTime + durationSec);

    osc.connect(gain);
    gain.connect(this.sfxBus);

    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.01);
  }

  private playFilteredNoise(
    startTime: number,
    durationSec: number,
    filterType: BiquadFilterType,
    cutoffHz: number,
    gainLevel: number,
  ): void {
    const src = this.context.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.context.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoffHz, startTime);

    const gain = this.context.createGain();
    gain.gain.setValueAtTime(gainLevel, startTime);
    gain.gain.exponentialRampToValueAtTime(MIN_GAIN, startTime + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);

    src.start(startTime);
    src.stop(startTime + durationSec + 0.01);
  }

  private playMusicTone(
    startTime: number,
    durationSec: number,
    wave: OscillatorType,
    freqHz: number,
    gainLevel: number,
    targetBus: AudioNode = this.musicBus,
  ): StingerNodeEntry {
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(Math.max(20, freqHz), startTime);

    const attack = Math.min(0.012, durationSec * 0.2);
    gain.gain.setValueAtTime(MIN_GAIN, startTime);
    gain.gain.linearRampToValueAtTime(gainLevel, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(MIN_GAIN, startTime + durationSec);

    osc.connect(gain);
    gain.connect(targetBus);

    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.01);
    return { osc, gain };
  }

  private playMusicNoiseTick(
    startTime: number,
    durationSec: number,
    gainLevel: number,
    targetBus: AudioNode = this.musicBus,
  ): void {
    const src = this.context.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.context.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(5000, startTime);

    const gain = this.context.createGain();
    gain.gain.setValueAtTime(gainLevel, startTime);
    gain.gain.exponentialRampToValueAtTime(MIN_GAIN, startTime + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(targetBus);

    src.start(startTime);
    src.stop(startTime + durationSec + 0.01);
  }

  private createWhiteNoiseBuffer(): AudioBuffer {
    const length = Math.max(1024, Math.floor(this.context.sampleRate * 0.5));
    const buffer = this.context.createBuffer(
      1,
      length,
      this.context.sampleRate,
    );
    const channel = buffer.getChannelData(0);
    // Deterministic PRNG white noise buffer so sound bank initialization never calls Math.random().
    let seed = 0x9e3779b9;
    for (let i = 0; i < length; i += 1) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      channel[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
    }
    return buffer;
  }
}
