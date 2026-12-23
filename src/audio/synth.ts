import { noiseBits, toSample } from "./noise.js";

/** Exponential ramps cannot reach 0. */
const MIN_GAIN = 0.0001;
const MIN_HZ = 20;
const MIN_NOISE_FILTER_HZ = 40;
const NOISE_SECONDS = 0.5;
/** Let a voice fade completely before it stops, so it does not click. */
const STOP_DELAY_SEC = 0.01;
const MAX_PAN = 0.65;

/** Where a voice goes. A bus on its own keeps it mono and dry. */
export interface VoiceOutput {
  readonly bus: AudioNode;
  readonly pan?: number;
  readonly reverb?: {
    readonly input: AudioNode;
    readonly level: number;
  } | null;
}

interface VoiceTiming {
  readonly startTime: number;
  readonly durationSec: number;
  readonly gain: number;
  readonly output: VoiceOutput;
}

export interface ToneVoice extends VoiceTiming {
  readonly wave: OscillatorType;
  readonly startHz: number;
  /** Glide to this frequency. */
  readonly endHz?: number;
  readonly attackSec: number;
  readonly filter?: { readonly type: BiquadFilterType; readonly hz: number };
}

export interface NoiseVoice extends VoiceTiming {
  readonly filterType: BiquadFilterType;
  readonly startHz: number;
  readonly endHz?: number;
  /** Swell up to the full gain over this time. Without it the noise starts at once. */
  readonly attackSec?: number;
}

/** A voice that has been scheduled. It cleans up after itself when it ends. */
export interface Voice {
  /** Silence it now. Does nothing if it has ended. */
  stop(): void;
}

function chain(...nodes: readonly AudioNode[]): void {
  nodes.reduce((from, to) => {
    from.connect(to);
    return to;
  });
}

/** Schedules tones and noise on an AudioContext, and frees their nodes when they end. */
export class Synth {
  private readonly context: AudioContext;
  private readonly noiseBuffer: AudioBuffer;

  constructor(context: AudioContext, noiseSeed: number) {
    this.context = context;
    const { sampleRate } = context;
    const length = Math.max(1024, Math.floor(sampleRate * NOISE_SECONDS));
    this.noiseBuffer = context.createBuffer(1, length, sampleRate);
    const nextBits = noiseBits(noiseSeed);
    this.noiseBuffer
      .getChannelData(0)
      .set(Float32Array.from({ length }, () => toSample(nextBits())));
  }

  playTone(tone: ToneVoice): Voice {
    const { startTime, durationSec, startHz, endHz = startHz } = tone;
    const endTime = startTime + durationSec;
    const output = this.connectOutput(tone.output, startTime);

    const osc = this.context.createOscillator();
    osc.type = tone.wave;
    osc.frequency.setValueAtTime(Math.max(MIN_HZ, startHz), startTime);
    if (Math.abs(endHz - startHz) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(MIN_HZ, endHz),
        endTime,
      );
    }

    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(MIN_GAIN, startTime);
    envelope.gain.linearRampToValueAtTime(
      tone.gain,
      startTime + tone.attackSec,
    );
    envelope.gain.exponentialRampToValueAtTime(MIN_GAIN, endTime);

    const nodes: AudioNode[] = [osc];
    if (tone.filter !== undefined) {
      const filter = this.context.createBiquadFilter();
      filter.type = tone.filter.type;
      filter.frequency.setValueAtTime(tone.filter.hz, startTime);
      nodes.push(filter);
    }
    nodes.push(envelope);
    return this.schedule(osc, nodes, output, startTime, endTime);
  }

  playNoise(noise: NoiseVoice): Voice {
    const { startTime, durationSec, startHz, endHz = startHz } = noise;
    const endTime = startTime + durationSec;
    const output = this.connectOutput(noise.output, startTime);

    const source = this.context.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = durationSec > NOISE_SECONDS;

    const filter = this.context.createBiquadFilter();
    filter.type = noise.filterType;
    filter.frequency.setValueAtTime(startHz, startTime);
    if (endHz !== startHz) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(MIN_NOISE_FILTER_HZ, endHz),
        endTime,
      );
    }

    const envelope = this.context.createGain();
    if (noise.attackSec === undefined) {
      envelope.gain.setValueAtTime(noise.gain, startTime);
    } else {
      envelope.gain.setValueAtTime(MIN_GAIN, startTime);
      envelope.gain.linearRampToValueAtTime(
        noise.gain,
        startTime + noise.attackSec,
      );
    }
    envelope.gain.exponentialRampToValueAtTime(MIN_GAIN, endTime);
    return this.schedule(
      source,
      [source, filter, envelope],
      output,
      startTime,
      endTime,
    );
  }

  /** The nodes between a voice and its bus. The voice connects to the first. */
  private connectOutput(
    { bus, pan, reverb }: VoiceOutput,
    startTime: number,
  ): { readonly input: AudioNode; readonly nodes: readonly AudioNode[] } {
    if (pan === undefined) {
      return { input: bus, nodes: [] };
    }
    const panner = this.createPanner(pan);
    panner.connect(bus);
    if (!reverb || reverb.level <= 0) {
      return { input: panner, nodes: [panner] };
    }
    const send = this.context.createGain();
    send.gain.setValueAtTime(reverb.level, startTime);
    chain(panner, send, reverb.input);
    return { input: panner, nodes: [panner, send] };
  }

  /** Some browsers have no stereo panner. There the voice stays in the middle. */
  private createPanner(pan: number): AudioNode {
    const context: Partial<Pick<AudioContext, "createStereoPanner">> =
      this.context;
    if (typeof context.createStereoPanner !== "function") {
      return this.context.createGain();
    }
    const panner = this.context.createStereoPanner();
    panner.pan.setValueAtTime(
      Math.max(-MAX_PAN, Math.min(MAX_PAN, pan)),
      this.context.currentTime,
    );
    return panner;
  }

  private schedule(
    source: AudioScheduledSourceNode,
    nodes: readonly AudioNode[],
    output: ReturnType<Synth["connectOutput"]>,
    startTime: number,
    endTime: number,
  ): Voice {
    chain(...nodes, output.input);
    let isOver = false;
    const release = (): void => {
      isOver = true;
      source.onended = null;
      for (const node of [...nodes, ...output.nodes]) {
        node.disconnect();
      }
    };
    source.onended = release;
    source.start(startTime);
    source.stop(endTime + STOP_DELAY_SEC);
    return {
      stop: () => {
        if (isOver) {
          return;
        }
        try {
          source.stop();
        } catch {
          // It has already ended, or never started.
        }
        release();
      },
    };
  }
}

/** Voices that are stopped together, such as the notes of a stinger. */
export class VoiceGroup {
  private voices: readonly Voice[] = [];

  /** Stop what is still playing, and play these instead. */
  replace(play: () => readonly Voice[]): void {
    this.stop();
    this.voices = play();
  }

  stop(): void {
    for (const voice of this.voices) {
      voice.stop();
    }
    this.voices = [];
  }
}
