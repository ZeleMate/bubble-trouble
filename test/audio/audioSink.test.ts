import { describe, expect, it } from "vitest";

import type { AudioStatus } from "../../src/audio/audioSink.js";
import {
  DEFAULT_AUDIO_SETTINGS,
  resolveAudioSettings,
} from "../../src/audio/index.js";
import { NullAudioSink } from "../../src/audio/nullAudioSink.js";
import type { RunState, SimEvent } from "../../src/sim/index.js";
import {
  FIRST_ENEMY,
  LIVE,
  SECOND_ENEMY,
  runIn,
  trappedBy,
} from "../support/audio.js";

/** A silent AudioSink that tells after every sync whether a Freeze is heard. */
function listen() {
  const sink = new NullAudioSink();
  return (
    trapped: readonly number[],
    events: readonly SimEvent[] = [],
    status: AudioStatus = LIVE,
  ): boolean | undefined => {
    sink.sync(runIn("playing", { trapped }), status, events);
    return sink.getLastSync().context?.freezeActive;
  };
}

describe("AudioSink", () => {
  it("normalizes and clamps AudioSettings safely", () => {
    expect(resolveAudioSettings()).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(
      resolveAudioSettings({
        muted: true,
        masterVolume: 2.5,
        musicVolume: -1,
        sfxVolume: Number.NaN,
        profile: "modern",
      }),
    ).toEqual({
      muted: true,
      masterVolume: 1,
      musicVolume: 0,
      sfxVolume: DEFAULT_AUDIO_SETTINGS.sfxVolume,
      profile: "modern",
    });
  });

  it("works out what one Frame sounds like from the Run and the host", () => {
    const sink = new NullAudioSink();
    sink.sync(runIn("ready"), LIVE, []);
    expect(sink.getLastSync()).toEqual({
      context: {
        phase: "ready",
        musicTrack: "act1",
        bossPhase: 0,
        bonusMultiplier: 1,
        freezeActive: false,
        lowTime: false,
        paused: false,
        simSpeedMultiplier: 1,
      },
      events: [],
    });

    const status: AudioStatus = {
      paused: true,
      simSpeedMultiplier: 2,
      agentWaiting: true,
      listener: { x: 7, y: 7, cameraYawRad: 1, thirdPerson: true },
      callouts: [{ kind: "close_call", x: 3, y: 4 }],
      diveInSec: 0.4,
    };
    const lair: RunState = {
      ...runIn("playing", {
        musicTrack: "kraken",
        bossPhase: 2,
        secondsLeft: 10,
        trapped: [FIRST_ENEMY],
      }),
      bonusMultiplier: 3,
    };
    const events = [trappedBy("pearl")];
    sink.sync(lair, status, events);
    expect(sink.getLastSync()).toEqual({
      context: {
        ...status,
        phase: "playing",
        musicTrack: "kraken",
        bossPhase: 2,
        bonusMultiplier: 3,
        freezeActive: true,
        lowTime: true,
      },
      events,
    });
  });

  it.each([
    ["freeze", true],
    ["pearl", true],
    ["ink_trap", false],
    ["jewel_fusion", false],
  ] as const)(
    "hears a Freeze in Enemies trapped by %s: %s",
    (source, heard) => {
      expect(listen()([FIRST_ENEMY], [trappedBy(source)])).toBe(heard);
    },
  );

  it("hears a Freeze until the last frozen Enemy is free, whoever else is trapped", () => {
    const hear = listen();
    const both = [FIRST_ENEMY, SECOND_ENEMY];
    expect(hear([FIRST_ENEMY], [trappedBy("freeze")])).toBe(true);
    expect(hear([FIRST_ENEMY])).toBe(true);
    expect(hear(both, [trappedBy("ink_trap", SECOND_ENEMY)])).toBe(true);
    expect(hear([SECOND_ENEMY])).toBe(false);
    // It does not come back when the same Enemy is trapped for another reason.
    expect(hear(both, [trappedBy("ink_trap")])).toBe(false);
  });

  it("ends a Freeze when its Enemy is freed and inked again within one Frame", () => {
    const hear = listen();
    expect(hear([FIRST_ENEMY], [trappedBy("freeze")])).toBe(true);
    expect(hear([FIRST_ENEMY], [trappedBy("ink_trap")])).toBe(false);
  });

  it("carries no Freeze into a new Run, whose Enemies have the same ids", () => {
    const hear = listen();
    expect(hear([FIRST_ENEMY], [trappedBy("freeze")])).toBe(true);
    expect(hear([])).toBe(false);
    expect(hear([FIRST_ENEMY], [trappedBy("ink_trap")])).toBe(false);
  });

  it("follows a Freeze while paused", () => {
    const hear = listen();
    const paused = { ...LIVE, paused: true };
    expect(hear([FIRST_ENEMY], [trappedBy("freeze")], paused)).toBe(true);
    expect(hear([FIRST_ENEMY])).toBe(true);
  });

  it("takes no news of a Freeze from the Sim Events of a Shot of the Level", () => {
    const hear = listen();
    const shot = { ...LIVE, inShot: true };
    // An Ink Trap from before the Freeze is shown again.
    expect(hear([FIRST_ENEMY], [trappedBy("freeze")])).toBe(true);
    expect(hear([FIRST_ENEMY], [trappedBy("ink_trap")], shot)).toBe(true);
    expect(hear([FIRST_ENEMY])).toBe(true);

    // So is a Freeze that is long over.
    const inked = listen();
    expect(inked([FIRST_ENEMY], [trappedBy("ink_trap")])).toBe(false);
    expect(inked([FIRST_ENEMY], [trappedBy("freeze")], shot)).toBe(false);
    expect(inked([FIRST_ENEMY])).toBe(false);
  });

  it("runs NullAudioSink silently and handles post-dispose calls safely", () => {
    const sink = new NullAudioSink({ muted: false });
    sink.unlock();
    sink.setSettings({ ...DEFAULT_AUDIO_SETTINGS, muted: true });
    sink.sync(runIn("playing"), LIVE, []);

    expect(sink.isUnlocked()).toBe(true);
    expect(sink.getSettings().muted).toBe(true);
    expect(sink.getLastSync().context?.phase).toBe("playing");

    sink.dispose();
    expect(sink.isDisposed()).toBe(true);
    sink.unlock();
    sink.setSettings(DEFAULT_AUDIO_SETTINGS);
    sink.sync(runIn("playing"), LIVE, []);
    expect(sink.getLastSync().context).toBeNull();
  });
});
