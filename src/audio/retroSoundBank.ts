import type { MusicTrackId } from "../sim/index.js";
import type { PlannedSfxCue, StingerId } from "./cues.js";
import {
  NOTE_HZ as N,
  PENTATONIC_BOUNCE_FREQS_HZ,
  PENTATONIC_CRUSH_FREQS_HZ,
  getMotifForTrack,
  motifStepAt,
} from "./motifs.js";
import {
  planMultiplierLayers,
  planMultiplierNotes,
} from "./multiplierLayers.js";
import type { PlannedMusicState } from "./musicPlanner.js";
import type { SoundBank } from "./soundBank.js";
import { Synth, VoiceGroup, type Voice } from "./synth.js";

const NOISE_SEED = 0x9e3779b9;

interface StingerNote {
  readonly offsetSec: number;
  readonly durationSec: number;
  readonly freqHz: number;
  readonly wave: OscillatorType;
  readonly gain: number;
}

function note(
  offsetSec: number,
  durationSec: number,
  wave: OscillatorType,
  freqHz: number,
  gain: number,
): StingerNote {
  return { offsetSec, durationSec, wave, freqHz, gain };
}

const STINGERS: Readonly<Record<StingerId, readonly StingerNote[]>> = {
  ready: [
    note(0.0, 0.14, "square", N.C4, 0.16),
    note(0.14, 0.14, "square", N.E4, 0.16),
    note(0.28, 0.14, "square", N.G4, 0.18),
    note(0.42, 0.22, "square", N.C5, 0.2),
    note(0.66, 0.45, "triangle", N.E5, 0.22),
    note(0.66, 0.45, "triangle", N.C4, 0.16),
  ],
  level_clear: [
    note(0.0, 0.14, "square", N.C5, 0.18),
    note(0.14, 0.14, "square", N.D5, 0.18),
    note(0.28, 0.14, "square", N.E5, 0.19),
    note(0.44, 0.2, "square", N.G5, 0.2),
    note(0.66, 0.18, "square", N.A5, 0.2),
    note(0.86, 0.18, "square", N.G5, 0.18),
    note(1.06, 0.5, "triangle", N.C6, 0.24),
    note(1.06, 0.5, "triangle", N.C4, 0.18),
  ],
  run_won: [
    note(0.0, 0.16, "square", N.G4, 0.17),
    note(0.16, 0.16, "square", N.C5, 0.18),
    note(0.32, 0.16, "square", N.E5, 0.19),
    note(0.48, 0.3, "square", N.G5, 0.2),
    note(0.82, 0.18, "square", N.F5, 0.19),
    note(1.02, 0.18, "square", N.A5, 0.2),
    note(1.22, 0.32, "square", N.C6, 0.22),
    note(1.6, 0.18, "square", N.G5, 0.2),
    note(1.8, 0.18, "square", N.B5, 0.2),
    note(2.0, 0.9, "triangle", N.C6, 0.24),
    note(2.0, 0.9, "triangle", N.E5, 0.18),
    note(2.0, 0.9, "triangle", N.C4, 0.16),
  ],
  game_over: [
    note(0.0, 0.26, "triangle", N.G4, 0.2),
    note(0.28, 0.26, "triangle", N.F4, 0.2),
    note(0.56, 0.28, "triangle", N.E4, 0.19),
    note(0.88, 0.28, "triangle", N.D4, 0.18),
    note(1.2, 0.7, "sawtooth", N.C4, 0.15),
    note(1.2, 0.7, "triangle", N.G2, 0.16),
  ],
};

/** Clean-room procedural mono chiptune/FM synthesizer for Retro audio playback. */
export class RetroSoundBank implements SoundBank {
  readonly profile = "retro" as const;
  private readonly synth: Synth;
  private readonly sfxBus: AudioNode;
  private readonly musicBus: AudioNode;
  private readonly stinger = new VoiceGroup();

  constructor(context: AudioContext, sfxBus: AudioNode, musicBus: AudioNode) {
    this.synth = new Synth(context, NOISE_SEED);
    this.sfxBus = sfxBus;
    this.musicBus = musicBus;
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
    this.stinger.replace(() =>
      STINGERS[stinger].map((note) =>
        this.playMusicTone(
          startTime + note.offsetSec,
          note.durationSec,
          note.wave,
          note.freqHz,
          note.gain,
          this.musicBus,
        ),
      ),
    );
  }

  /** Immediately stop and disconnect any in-flight stinger oscillators. */
  stopStinger(): void {
    this.stinger.stop();
  }

  /** Retro has no dive: its screen just changes. */
  playDive(): void {
    // Nothing to hear.
  }

  stopDive(): void {
    // Nothing to stop.
  }

  /** Stop stingers and release bank resources cleanly. */
  dispose(): void {
    this.stinger.stop();
  }

  scheduleMusicStep(
    stepIndex: number,
    startTime: number,
    stepDurationSec: number,
    state: PlannedMusicState,
    musicBus: AudioNode = this.musicBus,
  ): void {
    const { motif, index, step } = motifStepAt(state.track, stepIndex);
    const extra = planMultiplierLayers(
      motif,
      index,
      state.bonusMultiplier,
      state.freezeTimbre,
    );
    const { leadHz, bassHz } = step;
    const leadSec = stepDurationSec * step.leadSteps * 0.88;
    const bassSec = stepDurationSec * step.bassSteps * 0.85;
    const extraSec = stepDurationSec * 0.8;
    const tones: readonly (readonly [
      hz: number | null,
      durationSec: number,
      wave: OscillatorType,
      gain: number,
    ])[] = [
      ...(state.freezeTimbre
        ? ([
            [leadHz === null ? null : leadHz * 2, leadSec, "triangle", 0.09],
            [leadHz, leadSec, "sine", 0.08],
          ] as const)
        : ([[leadHz, leadSec, "square", 0.085]] as const)),
      [bassHz, bassSec, "triangle", 0.12],
      [extra.bassHz, extraSec, "triangle", 0.075],
      [extra.echoHz, extraSec, "square", 0.035],
      [extra.sparkleHz, extraSec, "square", 0.028],
    ];
    for (const [hz, durationSec, wave, gain] of tones) {
      if (hz !== null) {
        this.playMusicTone(startTime, durationSec, wave, hz, gain, musicBus);
      }
    }

    if (step.hat || (state.lowTimePulse && index % 2 === 1)) {
      const gain = state.lowTimePulse ? 0.06 : 0.03;
      this.playMusicNoise(startTime, 0.025, gain, musicBus);
    }
    if (extra.shaker !== null) {
      // Loud, because the low-pass on the music takes most of it away.
      this.playMusicNoise(startTime, 0.05, 0.16 * extra.shaker, musicBus);
    }
  }

  private playArpeggio(
    startTime: number,
    freqs: readonly number[],
    noteDurSec: number,
    wave: OscillatorType,
    gain: number,
  ): void {
    for (const [i, hz] of freqs.entries()) {
      this.playToneSweep(
        startTime + i * noteDurSec,
        noteDurSec * 1.1,
        wave,
        hz,
        hz,
        gain,
      );
    }
  }

  private playToneSweep(
    startTime: number,
    durationSec: number,
    wave: OscillatorType,
    startHz: number,
    endHz: number,
    gain: number,
  ): void {
    this.synth.playTone({
      startTime,
      durationSec,
      wave,
      startHz,
      endHz,
      gain,
      attackSec: Math.min(0.008, durationSec * 0.25),
      output: { bus: this.sfxBus },
    });
  }

  private playFilteredNoise(
    startTime: number,
    durationSec: number,
    filterType: BiquadFilterType,
    startHz: number,
    gain: number,
  ): void {
    this.synth.playNoise({
      startTime,
      durationSec,
      filterType,
      startHz,
      gain,
      output: { bus: this.sfxBus },
    });
  }

  private playMusicTone(
    startTime: number,
    durationSec: number,
    wave: OscillatorType,
    startHz: number,
    gain: number,
    bus: AudioNode,
  ): Voice {
    return this.synth.playTone({
      startTime,
      durationSec,
      wave,
      startHz,
      gain,
      attackSec: Math.min(0.012, durationSec * 0.2),
      output: { bus },
    });
  }

  private playMusicNoise(
    startTime: number,
    durationSec: number,
    gain: number,
    bus: AudioNode,
  ): void {
    this.synth.playNoise({
      startTime,
      durationSec,
      filterType: "highpass",
      startHz: 5000,
      gain,
      output: { bus },
    });
  }
}
