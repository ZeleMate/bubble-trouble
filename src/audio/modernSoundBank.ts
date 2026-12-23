import type { MusicTrackId } from "../sim/index.js";
import type { PlannedSfxCue, StingerId } from "./cues.js";
import { planDiveRecipe } from "./diveSound.js";
import {
  planModernCueRecipe,
  planModernMusicStep,
  planModernStingerNotes,
  type ModernCuePlan,
} from "./modernAudioPlanner.js";
import { getMotifForTrack } from "./motifs.js";
import type { PlannedMusicState } from "./musicPlanner.js";
import type { SoundBank } from "./soundBank.js";
import { Synth, VoiceGroup, type Voice, type VoiceOutput } from "./synth.js";
import { UnderwaterReverb, createReverbImpulse } from "./underwaterReverb.js";

const NOISE_SEED = 0x517cc1b7;
const MUSIC_WET_LEVEL = 0.24;
const SFX_WET_LEVEL = 0.32;

/**
 * Clean-room procedural Modern underwater SoundBank with stereo spatial panning
 * ([-0.65, +0.65]), deterministic ConvolverNode underwater reverb, pentatonic
 * SFX escalation, and 3-phase adaptive Abyssal Kraken orchestration.
 */
export class ModernSoundBank implements SoundBank {
  readonly profile = "modern" as const;
  private readonly synth: Synth;
  private readonly sfxBus: AudioNode;
  private readonly musicBus: AudioNode;
  private readonly sfxReverb: UnderwaterReverb | null;
  private readonly musicReverb: UnderwaterReverb | null;
  private readonly stinger = new VoiceGroup();
  private readonly dive = new VoiceGroup();
  private disposed = false;

  constructor(context: AudioContext, sfxBus: AudioNode, musicBus: AudioNode) {
    this.synth = new Synth(context, NOISE_SEED);
    this.sfxBus = sfxBus;
    this.musicBus = musicBus;
    const impulse = createReverbImpulse(context);
    const createReverb = (
      bus: AudioNode,
      level: number,
    ): UnderwaterReverb | null =>
      impulse === null
        ? null
        : new UnderwaterReverb(context, impulse, bus, level);
    this.sfxReverb = createReverb(sfxBus, SFX_WET_LEVEL);
    this.musicReverb = createReverb(musicBus, MUSIC_WET_LEVEL);
  }

  getStepCount(track: MusicTrackId = "act1"): number {
    return getMotifForTrack(track).length;
  }

  /** Smoothly ramp Modern music reverb return level during Retro <-> Modern crossfades. */
  setMusicReverbLevel(active: boolean, durationSec: number): void {
    if (!this.disposed) {
      this.musicReverb?.setLevel(active ? MUSIC_WET_LEVEL : 0, durationSec);
    }
  }

  playCue(cue: PlannedSfxCue, startTime: number): void {
    if (this.disposed) {
      return;
    }
    this.playRecipe(planModernCueRecipe(cue), startTime);
  }

  playDive(swellSec: number, startTime: number): void {
    if (!this.disposed) {
      this.dive.replace(() =>
        this.playRecipe(planDiveRecipe(swellSec), startTime),
      );
    }
  }

  stopDive(): void {
    this.dive.stop();
  }

  private playRecipe(
    { pan, reverbSend, tones, noises }: ModernCuePlan,
    startTime: number,
  ): readonly Voice[] {
    const outputAt = (panOffset = 0): VoiceOutput =>
      this.route(this.sfxBus, this.sfxReverb, pan + panOffset, reverbSend);

    const toneVoices = tones.map((tone) => {
      const { filterType, filterHz } = tone;
      return this.synth.playTone({
        ...tone,
        startTime: startTime + tone.delaySec,
        attackSec: Math.min(0.012, tone.durationSec * 0.25),
        output: outputAt(tone.panOffset),
        ...(filterType !== undefined && filterHz !== undefined
          ? { filter: { type: filterType, hz: filterHz } }
          : {}),
      });
    });
    const noiseVoices = noises.map((noise) =>
      this.synth.playNoise({
        ...noise,
        startTime: startTime + noise.delaySec,
        output: outputAt(),
      }),
    );
    return [...toneVoices, ...noiseVoices];
  }

  playStinger(stinger: StingerId, startTime: number): void {
    if (this.disposed) {
      return;
    }
    this.stinger.replace(() =>
      planModernStingerNotes(stinger).map((note) =>
        this.synth.playTone({
          startTime: startTime + note.offsetSec,
          durationSec: note.durationSec,
          wave: note.wave,
          startHz: note.freqHz,
          gain: note.gain,
          attackSec: Math.min(0.016, note.durationSec * 0.22),
          output: this.route(
            this.musicBus,
            this.musicReverb,
            note.pan,
            note.reverbSend,
          ),
        }),
      ),
    );
  }

  /** Immediately stop and disconnect any in-flight stinger oscillators. */
  stopStinger(): void {
    this.stinger.stop();
  }

  scheduleMusicStep(
    stepIndex: number,
    startTime: number,
    stepDurationSec: number,
    state: PlannedMusicState,
    musicBus: AudioNode = this.musicBus,
  ): void {
    if (this.disposed) {
      return;
    }
    const plan = planModernMusicStep(stepIndex, stepDurationSec, state);
    for (const { freqHz, filterHz, pan, reverbSend, ...tone } of plan.tones) {
      this.synth.playTone({
        ...tone,
        startTime,
        startHz: freqHz,
        output: this.route(musicBus, this.musicReverb, pan, reverbSend),
        ...(filterHz !== undefined
          ? { filter: { type: "lowpass", hz: filterHz } }
          : {}),
      });
    }
    for (const { cutoffHz, pan, ...noise } of plan.noises) {
      this.synth.playNoise({
        ...noise,
        startTime,
        startHz: cutoffHz,
        output: { bus: musicBus, pan },
      });
    }
  }

  /** Stop stingers and disconnect internal reverb nodes cleanly. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stinger.stop();
    this.dive.stop();
    this.sfxReverb?.dispose();
    this.musicReverb?.dispose();
  }

  private route(
    bus: AudioNode,
    reverb: UnderwaterReverb | null,
    pan: number,
    level: number,
  ): VoiceOutput {
    return {
      bus,
      pan,
      reverb: reverb === null ? null : { input: reverb.input, level },
    };
  }
}
