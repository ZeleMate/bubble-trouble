import { noiseBits, toSample } from "./noise.js";
import { SmoothedParam } from "./smoothedParam.js";

export const UNDERWATER_REVERB_DURATION_SEC = 1.15;
export const UNDERWATER_REVERB_DECAY = 2.8;
const DEFAULT_SAMPLE_RATE = 44_100;
/** When the first echoes come back. */
const ECHO_SECONDS = [0.014, 0.031, 0.052];

export interface UnderwaterImpulseData {
  readonly sampleRate: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
}

function clampOr(
  value: number,
  min: number,
  max: number,
  fallback: number,
): number {
  return Number.isFinite(value) && value > 0
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

function buildImpulseChannel(
  length: number,
  seed: number,
  sampleRate: number,
  decay: number,
): Float32Array {
  const nextBits = noiseBits(seed);
  const echoes = ECHO_SECONDS.map((sec) => Math.floor(sampleRate * sec));
  let smoothed = 0;
  return Float32Array.from({ length }, (_, i) => {
    const bits = nextBits();
    const envelope = Math.pow(1 - i / length, decay);
    let sample = toSample(bits) * envelope * 0.42;
    if (echoes.includes(i)) {
      sample += ((bits & 1) === 1 ? 0.28 : -0.28) * envelope;
    }
    smoothed = smoothed * 0.65 + sample * 0.35;
    return smoothed;
  });
}

/**
 * Deterministically synthesize a stereo underwater reverb impulse response (zero Math.random()).
 */
export function buildUnderwaterReverbImpulse(
  sampleRate = DEFAULT_SAMPLE_RATE,
  durationSec = UNDERWATER_REVERB_DURATION_SEC,
  decay = UNDERWATER_REVERB_DECAY,
): UnderwaterImpulseData {
  const rate = Math.round(
    clampOr(sampleRate, 8000, 192_000, DEFAULT_SAMPLE_RATE),
  );
  const seconds = clampOr(durationSec, 0.1, 4, UNDERWATER_REVERB_DURATION_SEC);
  const safeDecay = clampOr(decay, 0.5, 8, UNDERWATER_REVERB_DECAY);
  const length = Math.max(256, Math.floor(rate * seconds));
  return {
    sampleRate: rate,
    left: buildImpulseChannel(length, 0x9e3779b9, rate, safeDecay),
    right: buildImpulseChannel(length, 0x85ebca6b, rate, safeDecay),
  };
}

/** The impulse response as a buffer, or null if the browser cannot convolve. */
export function createReverbImpulse(context: AudioContext): AudioBuffer | null {
  if (!("createConvolver" in context)) {
    return null;
  }
  const { left, right, sampleRate } = buildUnderwaterReverbImpulse(
    context.sampleRate,
  );
  const buffer = context.createBuffer(2, left.length, sampleRate);
  buffer.getChannelData(0).set(left);
  buffer.getChannelData(1).set(right);
  return buffer;
}

/** A reverb that sends its echoes to a bus. */
export class UnderwaterReverb {
  /** Voices send a part of their sound here. */
  readonly input: GainNode;
  private readonly context: AudioContext;
  private readonly convolver: ConvolverNode;
  private readonly output: GainNode;
  private readonly level: SmoothedParam;

  constructor(
    context: AudioContext,
    impulse: AudioBuffer,
    bus: AudioNode,
    level: number,
  ) {
    this.context = context;
    this.convolver = context.createConvolver();
    this.convolver.buffer = impulse;
    this.input = context.createGain();
    this.output = context.createGain();
    this.input.gain.setValueAtTime(1, context.currentTime);
    this.level = new SmoothedParam(
      this.output.gain,
      level,
      context.currentTime,
    );
    this.input.connect(this.convolver);
    this.convolver.connect(this.output);
    this.output.connect(bus);
  }

  setLevel(level: number, durationSec: number): void {
    this.level.rampTo(level, this.context.currentTime, durationSec);
  }

  dispose(): void {
    this.input.disconnect();
    this.convolver.disconnect();
    this.output.disconnect();
  }
}
