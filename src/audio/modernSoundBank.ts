import type { MusicTrackId } from "../sim/index.js";
import type {
  PlannedMusicState,
  PlannedSfxCue,
  SoundBank,
  StingerId,
} from "./cuePlanner.js";
import {
  buildUnderwaterReverbImpulse,
  planModernCueRecipe,
  planModernMusicStep,
  planModernStingerNotes,
} from "./modernAudioPlanner.js";
import { getMotifForTrack } from "./retroSoundBank.js";

const MIN_GAIN = 0.0001;
const DEFAULT_MUSIC_WET_LEVEL = 0.24;
const DEFAULT_SFX_WET_LEVEL = 0.32;

interface StingerNodeEntry {
  readonly osc: OscillatorNode;
  readonly gain: GainNode;
  readonly panNode: AudioNode;
  readonly wetSend: GainNode | null;
}

interface RoutedPanResult {
  readonly panNode: AudioNode;
  readonly wetSend: GainNode | null;
}

function disconnectNodes(
  ...nodes: readonly (AudioNode | null | undefined)[]
): void {
  for (const node of nodes) {
    if (node !== null && node !== undefined) {
      node.disconnect();
    }
  }
}

interface NoiseVoiceParams {
  readonly startTime: number;
  readonly durationSec: number;
  readonly filterType: BiquadFilterType;
  readonly startHz: number;
  readonly endHz?: number;
  readonly gainLevel: number;
  readonly pan: number;
  readonly targetBus: AudioNode;
  readonly reverbInput: GainNode | null;
  readonly reverbSend: number;
}

interface OscVoiceParams {
  readonly startTime: number;
  readonly durationSec: number;
  readonly wave: OscillatorType;
  readonly startHz: number;
  readonly endHz: number;
  readonly gainLevel: number;
  readonly attackSec: number;
  readonly pan: number;
  readonly targetBus: AudioNode;
  readonly reverbInput: GainNode | null;
  readonly reverbSend: number;
  readonly filterType?: BiquadFilterType;
  readonly filterHz?: number;
}

/**
 * Clean-room procedural Modern underwater SoundBank with stereo spatial panning
 * ([-0.65, +0.65]), deterministic ConvolverNode underwater reverb, pentatonic
 * SFX escalation, and 3-phase adaptive Abyssal Kraken orchestration.
 */
export class ModernSoundBank implements SoundBank {
  readonly profile = "modern" as const;
  private readonly context: AudioContext;
  private readonly sfxBus: AudioNode;
  private readonly musicBus: AudioNode;
  private readonly noiseBuffer: AudioBuffer;
  private readonly sfxReverbInput: GainNode | null;
  private readonly sfxReverbReturn: GainNode | null;
  private readonly musicReverbInput: GainNode | null;
  private readonly musicReverbReturn: GainNode | null;
  private readonly sfxConvolver: ConvolverNode | null;
  private readonly musicConvolver: ConvolverNode | null;
  private readonly activeStingerNodes = new Set<StingerNodeEntry>();
  private currentMusicReverbLevel = DEFAULT_MUSIC_WET_LEVEL;
  private disposed = false;

  constructor(context: AudioContext, sfxBus: AudioNode, musicBus: AudioNode) {
    this.context = context;
    this.sfxBus = sfxBus;
    this.musicBus = musicBus;
    this.noiseBuffer = this.createNoiseBuffer();

    const maybeCreateConvolver = (
      context as { readonly createConvolver?: () => ConvolverNode }
    ).createConvolver;

    if (typeof maybeCreateConvolver === "function") {
      const impulseBuffer = this.createReverbImpulseBuffer();

      const sfxConvolver = maybeCreateConvolver.call(context);
      sfxConvolver.buffer = impulseBuffer;
      const sfxReverbInput = context.createGain();
      const sfxReverbReturn = context.createGain();
      sfxReverbInput.gain.setValueAtTime(1, context.currentTime);
      sfxReverbReturn.gain.setValueAtTime(
        DEFAULT_SFX_WET_LEVEL,
        context.currentTime,
      );
      sfxReverbInput.connect(sfxConvolver);
      sfxConvolver.connect(sfxReverbReturn);
      sfxReverbReturn.connect(sfxBus);

      const musicConvolver = maybeCreateConvolver.call(context);
      musicConvolver.buffer = impulseBuffer;
      const musicReverbInput = context.createGain();
      const musicReverbReturn = context.createGain();
      musicReverbInput.gain.setValueAtTime(1, context.currentTime);
      musicReverbReturn.gain.setValueAtTime(
        DEFAULT_MUSIC_WET_LEVEL,
        context.currentTime,
      );
      musicReverbInput.connect(musicConvolver);
      musicConvolver.connect(musicReverbReturn);
      musicReverbReturn.connect(musicBus);

      this.sfxConvolver = sfxConvolver;
      this.sfxReverbInput = sfxReverbInput;
      this.sfxReverbReturn = sfxReverbReturn;
      this.musicConvolver = musicConvolver;
      this.musicReverbInput = musicReverbInput;
      this.musicReverbReturn = musicReverbReturn;
    } else {
      this.sfxConvolver = null;
      this.sfxReverbInput = null;
      this.sfxReverbReturn = null;
      this.musicConvolver = null;
      this.musicReverbInput = null;
      this.musicReverbReturn = null;
    }
  }

  getStepCount(track: MusicTrackId = "act1"): number {
    return getMotifForTrack(track).length;
  }

  /** Smoothly ramp Modern music reverb return level during Retro <-> Modern crossfades. */
  setMusicReverbLevel(active: boolean, durationSec: number): void {
    if (this.disposed || this.musicReverbReturn === null) {
      return;
    }
    const target = active ? DEFAULT_MUSIC_WET_LEVEL : 0;
    const now = this.context.currentTime;
    const param = this.musicReverbReturn.gain;
    const maybeCancel = (
      param as { readonly cancelScheduledValues?: (t: number) => void }
    ).cancelScheduledValues;
    if (typeof maybeCancel === "function") {
      maybeCancel.call(param, now);
    }
    if (durationSec > 0) {
      param.setValueAtTime(this.currentMusicReverbLevel, now);
      param.linearRampToValueAtTime(target, now + durationSec);
    } else {
      param.setValueAtTime(target, now);
    }
    this.currentMusicReverbLevel = target;
  }

  playCue(cue: PlannedSfxCue, startTime: number): void {
    if (this.disposed) {
      return;
    }
    const plan = planModernCueRecipe(cue);

    for (const toneSpec of plan.tones) {
      this.scheduleOscVoice({
        startTime: startTime + toneSpec.delaySec,
        durationSec: toneSpec.durationSec,
        wave: toneSpec.wave,
        startHz: toneSpec.startHz,
        endHz: toneSpec.endHz,
        gainLevel: toneSpec.gain,
        attackSec: Math.min(0.012, toneSpec.durationSec * 0.25),
        pan: plan.pan + (toneSpec.panOffset ?? 0),
        targetBus: this.sfxBus,
        reverbInput: this.sfxReverbInput,
        reverbSend: plan.reverbSend,
        ...(toneSpec.filterType !== undefined
          ? { filterType: toneSpec.filterType }
          : {}),
        ...(toneSpec.filterHz !== undefined
          ? { filterHz: toneSpec.filterHz }
          : {}),
      });
    }

    for (const noiseSpec of plan.noises) {
      this.scheduleNoiseVoice({
        startTime: startTime + noiseSpec.delaySec,
        durationSec: noiseSpec.durationSec,
        filterType: noiseSpec.filterType,
        startHz: noiseSpec.startHz,
        ...(noiseSpec.endHz !== undefined ? { endHz: noiseSpec.endHz } : {}),
        gainLevel: noiseSpec.gain,
        pan: plan.pan,
        targetBus: this.sfxBus,
        reverbInput: this.sfxReverbInput,
        reverbSend: plan.reverbSend,
      });
    }
  }

  playStinger(stinger: StingerId, startTime: number): void {
    if (this.disposed) {
      return;
    }
    this.stopStinger();
    const notes = planModernStingerNotes(stinger);
    for (const note of notes) {
      const t0 = startTime + note.offsetSec;
      const { panNode, wetSend } = this.createRoutedPan(
        note.pan,
        t0,
        this.musicBus,
        this.musicReverbInput,
        note.reverbSend,
      );

      const osc = this.context.createOscillator();
      const gain = this.context.createGain();
      osc.type = note.wave;
      osc.frequency.setValueAtTime(Math.max(20, note.freqHz), t0);

      const attack = Math.min(0.016, note.durationSec * 0.22);
      gain.gain.setValueAtTime(MIN_GAIN, t0);
      gain.gain.linearRampToValueAtTime(note.gain, t0 + attack);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN, t0 + note.durationSec);

      osc.connect(gain);
      gain.connect(panNode);
      osc.start(t0);
      osc.stop(t0 + note.durationSec + 0.01);

      const entry: StingerNodeEntry = { osc, gain, panNode, wetSend };
      this.activeStingerNodes.add(entry);
      osc.onended = () => {
        this.activeStingerNodes.delete(entry);
        disconnectNodes(osc, gain, panNode, wetSend);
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
        // Ignore oscillators that already ended or failed to start.
      }
      disconnectNodes(entry.osc, entry.gain, entry.panNode, entry.wetSend);
    }
    this.activeStingerNodes.clear();
  }

  scheduleMusicStep(
    stepIndex: number,
    startTime: number,
    stepDurationSec: number,
    state: PlannedMusicState,
    musicBusOverride?: AudioNode,
  ): void {
    if (this.disposed) {
      return;
    }
    const targetBus = musicBusOverride ?? this.musicBus;
    const plan = planModernMusicStep(stepIndex, stepDurationSec, state);

    for (const toneSpec of plan.tones) {
      this.scheduleOscVoice({
        startTime,
        durationSec: toneSpec.durationSec,
        wave: toneSpec.wave,
        startHz: toneSpec.freqHz,
        endHz: toneSpec.endHz ?? toneSpec.freqHz,
        gainLevel: toneSpec.gain,
        attackSec: toneSpec.attackSec,
        pan: toneSpec.pan,
        targetBus,
        reverbInput: this.musicReverbInput,
        reverbSend: toneSpec.reverbSend,
        ...(toneSpec.filterHz !== undefined
          ? { filterType: "lowpass", filterHz: toneSpec.filterHz }
          : {}),
      });
    }

    for (const noiseSpec of plan.noises) {
      this.scheduleNoiseVoice({
        startTime,
        durationSec: noiseSpec.durationSec,
        filterType: noiseSpec.filterType,
        startHz: noiseSpec.cutoffHz,
        gainLevel: noiseSpec.gain,
        pan: noiseSpec.pan,
        targetBus,
        reverbInput: null,
        reverbSend: 0,
      });
    }
  }

  /** Stop stingers and disconnect internal reverb nodes cleanly. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopStinger();
    this.sfxReverbInput?.disconnect();
    this.sfxConvolver?.disconnect();
    this.sfxReverbReturn?.disconnect();
    this.musicReverbInput?.disconnect();
    this.musicConvolver?.disconnect();
    this.musicReverbReturn?.disconnect();
  }

  private scheduleOscVoice(params: OscVoiceParams): void {
    const { panNode, wetSend } = this.createRoutedPan(
      params.pan,
      params.startTime,
      params.targetBus,
      params.reverbInput,
      params.reverbSend,
    );

    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.type = params.wave;
    osc.frequency.setValueAtTime(
      Math.max(20, params.startHz),
      params.startTime,
    );
    if (Math.abs(params.endHz - params.startHz) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, params.endHz),
        params.startTime + params.durationSec,
      );
    }

    gain.gain.setValueAtTime(MIN_GAIN, params.startTime);
    gain.gain.linearRampToValueAtTime(
      params.gainLevel,
      params.startTime + params.attackSec,
    );
    gain.gain.exponentialRampToValueAtTime(
      MIN_GAIN,
      params.startTime + params.durationSec,
    );

    let filter: BiquadFilterNode | null = null;
    if (params.filterType !== undefined && params.filterHz !== undefined) {
      filter = this.context.createBiquadFilter();
      filter.type = params.filterType;
      filter.frequency.setValueAtTime(params.filterHz, params.startTime);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(panNode);

    osc.onended = () => {
      osc.onended = null;
      disconnectNodes(osc, filter, gain, panNode, wetSend);
    };

    osc.start(params.startTime);
    osc.stop(params.startTime + params.durationSec + 0.01);
  }

  private scheduleNoiseVoice(params: NoiseVoiceParams): void {
    const { panNode, wetSend } = this.createRoutedPan(
      params.pan,
      params.startTime,
      params.targetBus,
      params.reverbInput,
      params.reverbSend,
    );

    const src = this.context.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.context.createBiquadFilter();
    filter.type = params.filterType;
    filter.frequency.setValueAtTime(params.startHz, params.startTime);
    if (params.endHz !== undefined && params.endHz !== params.startHz) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, params.endHz),
        params.startTime + params.durationSec,
      );
    }

    const gain = this.context.createGain();
    gain.gain.setValueAtTime(params.gainLevel, params.startTime);
    gain.gain.exponentialRampToValueAtTime(
      MIN_GAIN,
      params.startTime + params.durationSec,
    );

    src.connect(filter);
    filter.connect(gain);
    gain.connect(panNode);

    src.onended = () => {
      src.onended = null;
      disconnectNodes(src, filter, gain, panNode, wetSend);
    };

    src.start(params.startTime);
    src.stop(params.startTime + params.durationSec + 0.01);
  }

  private createRoutedPan(
    pan: number,
    startTime: number,
    targetBus: AudioNode,
    reverbInput: GainNode | null,
    reverbSend: number,
  ): RoutedPanResult {
    const maybeCreatePanner = (
      this.context as { readonly createStereoPanner?: () => StereoPannerNode }
    ).createStereoPanner;
    const panNode: AudioNode =
      typeof maybeCreatePanner === "function"
        ? (() => {
            const panner = maybeCreatePanner.call(this.context);
            panner.pan.setValueAtTime(
              clampPanValue(pan),
              this.context.currentTime,
            );
            return panner;
          })()
        : this.context.createGain();

    panNode.connect(targetBus);
    let wetSend: GainNode | null = null;
    if (reverbInput !== null && reverbSend > 0) {
      wetSend = this.context.createGain();
      wetSend.gain.setValueAtTime(reverbSend, startTime);
      panNode.connect(wetSend);
      wetSend.connect(reverbInput);
    }
    return { panNode, wetSend };
  }

  private createReverbImpulseBuffer(): AudioBuffer {
    const data = buildUnderwaterReverbImpulse(this.context.sampleRate);
    const buffer = this.context.createBuffer(
      2,
      data.left.length,
      data.sampleRate,
    );
    buffer.getChannelData(0).set(data.left);
    buffer.getChannelData(1).set(data.right);
    return buffer;
  }

  private createNoiseBuffer(): AudioBuffer {
    const length = Math.max(1024, Math.floor(this.context.sampleRate * 0.5));
    const buffer = this.context.createBuffer(
      1,
      length,
      this.context.sampleRate,
    );
    const channel = buffer.getChannelData(0);
    let seed = 0x517cc1b7;
    for (let i = 0; i < length; i += 1) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      channel[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
    }
    return buffer;
  }
}

function clampPanValue(pan: number): number {
  return Math.max(-0.65, Math.min(0.65, pan));
}
