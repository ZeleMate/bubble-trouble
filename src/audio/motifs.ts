import type { MusicTrackId } from "../sim/index.js";

export interface MotifStep {
  readonly leadHz: number | null;
  readonly leadSteps: number;
  readonly bassHz: number | null;
  readonly bassSteps: number;
  readonly hat: boolean;
}

export const PENTATONIC_BOUNCE_FREQS_HZ: readonly [
  number,
  number,
  number,
  number,
] = [523.25, 587.33, 659.25, 783.99];

export const PENTATONIC_CRUSH_FREQS_HZ: readonly [
  number,
  number,
  number,
  number,
  number,
] = [523.25, 587.33, 659.25, 783.99, 1046.5];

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

const REST: MotifStep = {
  leadHz: null,
  leadSteps: 0,
  bassHz: null,
  bassSteps: 0,
  hat: false,
};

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

/** A step of a track's motif. It loops, so any index has a step. */
export function motifStepAt(
  track: MusicTrackId,
  stepIndex: number,
): {
  readonly motif: readonly MotifStep[];
  readonly index: number;
  readonly step: MotifStep;
} {
  const motif = getMotifForTrack(track);
  const index = ((stepIndex % motif.length) + motif.length) % motif.length;
  return { motif, index, step: motif[index] ?? REST };
}
