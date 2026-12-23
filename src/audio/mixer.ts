import type { MusicTrackId } from "../sim/index.js";
import type { AudioSettings, SoundBankProfile } from "./audioSink.js";
import { ModernSoundBank } from "./modernSoundBank.js";
import {
  INITIAL_CROSSFADE_STATE,
  planMusicCrossfade,
  type DuckingProfile,
  type MusicCrossfadeState,
  type PlannedMusicState,
} from "./musicPlanner.js";
import { RetroSoundBank } from "./retroSoundBank.js";
import { SmoothedParam } from "./smoothedParam.js";
import type { SoundBank } from "./soundBank.js";

export const MUSIC_LOOKAHEAD_SEC = 0.1;
const OPEN_FILTER_HZ = 20_000;
const MUSIC_LOW_PASS_HZ = 3600;
const FREEZE_HIGH_PASS_HZ = 680;

/** Connect each node to the next, and the last one to `end`. */
function connectInRow(nodes: readonly AudioNode[], end: AudioNode): void {
  nodes.forEach((node, i) => {
    node.connect(nodes[i + 1] ?? end);
  });
}

function createCompressor(context: AudioContext): DynamicsCompressorNode {
  const compressor = context.createDynamicsCompressor();
  const now = context.currentTime;
  compressor.threshold.setValueAtTime(-14, now);
  compressor.knee.setValueAtTime(12, now);
  compressor.ratio.setValueAtTime(6, now);
  compressor.attack.setValueAtTime(0.003, now);
  compressor.release.setValueAtTime(0.15, now);
  return compressor;
}

/**
 * Everything between the sound banks and the speakers of one AudioContext:
 *
 *     music lanes A, B -> freeze filter -> ducking -> music volume -> compressor -> master
 *     sound effects                     -> effects volume          -> compressor
 *
 * It also keeps the place in the music. A new track or a new sound bank fades in on the lane
 * that is not in use.
 */
export class Mixer {
  readonly context: AudioContext;
  private readonly master: GainNode;
  private readonly compressor: DynamicsCompressorNode;
  private readonly sfxVolume: GainNode;
  private readonly musicVolume: GainNode;
  private readonly musicFilter: BiquadFilterNode;
  private readonly duckFilter: BiquadFilterNode;
  private readonly duckGain: GainNode;
  private readonly lanes: Readonly<Record<"A" | "B", GainNode>>;
  private readonly laneLevels: Readonly<Record<"A" | "B", SmoothedParam>>;
  private readonly duckGainLevel: SmoothedParam;
  private readonly duckFilterHz: SmoothedParam;
  private retroBank: RetroSoundBank | null = null;
  private modernBank: ModernSoundBank | null = null;
  private activeBank: SoundBank;
  private crossfade: MusicCrossfadeState;
  private isDucked = false;
  private isFrozen: boolean | null = null;
  private nextStepIndex = 0;
  private nextStepTime: number;

  constructor(
    context: AudioContext,
    track: MusicTrackId,
    settings: AudioSettings,
  ) {
    this.context = context;
    const now = context.currentTime;
    this.master = context.createGain();
    this.compressor = createCompressor(context);
    this.sfxVolume = context.createGain();
    this.musicVolume = context.createGain();
    this.musicFilter = context.createBiquadFilter();
    this.musicFilter.type = "lowpass";
    this.musicFilter.frequency.setValueAtTime(MUSIC_LOW_PASS_HZ, now);
    this.duckFilter = context.createBiquadFilter();
    this.duckFilter.type = "lowpass";
    this.duckGain = context.createGain();
    this.lanes = { A: context.createGain(), B: context.createGain() };

    this.lanes.A.connect(this.musicFilter);
    this.lanes.B.connect(this.musicFilter);
    this.sfxVolume.connect(this.compressor);
    connectInRow(
      [
        this.musicFilter,
        this.duckFilter,
        this.duckGain,
        this.musicVolume,
        this.compressor,
        this.master,
      ],
      context.destination,
    );

    this.laneLevels = {
      A: new SmoothedParam(this.lanes.A.gain, 1, now),
      B: new SmoothedParam(this.lanes.B.gain, 0, now),
    };
    this.duckGainLevel = new SmoothedParam(this.duckGain.gain, 1, now);
    this.duckFilterHz = new SmoothedParam(
      this.duckFilter.frequency,
      OPEN_FILTER_HZ,
      now,
    );
    this.activeBank = this.bankFor(settings.profile);
    this.nextStepTime = now;
    this.crossfade = planMusicCrossfade(
      INITIAL_CROSSFADE_STATE,
      track,
      settings.profile,
      false,
    ).nextState;
    this.applySettings(settings);
  }

  /** The sound bank in use. */
  get bank(): SoundBank {
    return this.activeBank;
  }

  /** Set the volumes. The sound bank changes with `selectMusic`. */
  applySettings(settings: AudioSettings): void {
    const now = this.context.currentTime;
    this.master.gain.setValueAtTime(
      settings.muted ? 0 : settings.masterVolume,
      now,
    );
    this.sfxVolume.gain.setValueAtTime(settings.sfxVolume, now);
    this.musicVolume.gain.setValueAtTime(settings.musicVolume, now);
  }

  /** Fade to this track and sound bank. A new track starts from the beginning. */
  selectMusic(
    track: MusicTrackId,
    profile: SoundBankProfile,
    isAudible: boolean,
  ): void {
    this.activeBank = this.bankFor(profile);
    const plan = planMusicCrossfade(this.crossfade, track, profile, isAudible);
    this.crossfade = plan.nextState;
    if (!plan.switched) {
      return;
    }
    if (plan.resetStepIndex) {
      this.nextStepIndex = 0;
    }
    const now = this.context.currentTime;
    const { fadeDurationSec } = plan;
    this.laneLevels.A.rampTo(plan.laneATargetGain, now, fadeDurationSec);
    this.laneLevels.B.rampTo(plan.laneBTargetGain, now, fadeDurationSec);
    this.modernBank?.setMusicReverbLevel(profile === "modern", fadeDurationSec);
  }

  /** Under a Freeze the music loses its low notes. */
  setFrozen(isFrozen: boolean): void {
    if (this.isFrozen === isFrozen) {
      return;
    }
    this.isFrozen = isFrozen;
    this.musicFilter.type = isFrozen ? "highpass" : "lowpass";
    this.musicFilter.frequency.setValueAtTime(
      isFrozen ? FREEZE_HIGH_PASS_HZ : MUSIC_LOW_PASS_HZ,
      this.context.currentTime,
    );
  }

  setDucked(isDucked: boolean, profile: DuckingProfile): void {
    if (this.isDucked === isDucked) {
      return;
    }
    this.isDucked = isDucked;
    const { gainLinear, lowPassHz, sweepSeconds } = profile;
    const now = this.context.currentTime;
    this.duckGainLevel.rampTo(gainLinear, now, sweepSeconds);
    this.duckFilterHz.rampTo(lowPassHz, now, sweepSeconds);
  }

  /** Start the music from the beginning, this many seconds from now. */
  restartMusic(delaySec: number): void {
    this.nextStepIndex = 0;
    this.nextStepTime = this.context.currentTime + delaySec;
  }

  /** Schedule the steps of the music that are due within the lookahead. */
  scheduleMusic(music: PlannedMusicState): void {
    const now = this.context.currentTime;
    const stepDurationSec = 60 / music.tempoBpm / 4;
    if (this.nextStepTime < now) {
      this.nextStepTime = now + 0.01;
    }
    while (this.nextStepTime < now + MUSIC_LOOKAHEAD_SEC) {
      this.activeBank.scheduleMusicStep(
        this.nextStepIndex,
        this.nextStepTime,
        stepDurationSec,
        music,
        this.lanes[this.crossfade.activeLane],
      );
      this.nextStepTime += stepDurationSec;
      this.nextStepIndex =
        (this.nextStepIndex + 1) % this.activeBank.getStepCount(music.track);
    }
  }

  dispose(): void {
    this.retroBank?.dispose();
    this.modernBank?.dispose();
    for (const node of [
      this.lanes.A,
      this.lanes.B,
      this.sfxVolume,
      this.musicFilter,
      this.duckFilter,
      this.duckGain,
      this.musicVolume,
      this.compressor,
      this.master,
    ]) {
      node.disconnect();
    }
    void this.context.close().catch(() => undefined);
  }

  /** Each sound bank is made when it is first needed, and then kept. */
  private bankFor(profile: SoundBankProfile): SoundBank {
    const { context, sfxVolume, musicFilter } = this;
    return profile === "modern"
      ? (this.modernBank ??= new ModernSoundBank(
          context,
          sfxVolume,
          musicFilter,
        ))
      : (this.retroBank ??= new RetroSoundBank(
          context,
          sfxVolume,
          musicFilter,
        ));
  }
}
