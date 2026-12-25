import { DIVE_CLOSE_SEC, type RenderFrame } from "../../render/index.js";
import type { Intent, RunState, StepResult } from "../../sim/index.js";
import { LevelShotPlayer, LevelShotRecorder } from "../levelShot.js";
import type { ReplaySession } from "./replaySession.js";
import type { TickClock } from "./tickClock.js";

export interface LevelEndingContext {
  readonly clock: TickClock;
  readonly replay: ReplaySession;
  /** Shots and dives need the Modern camera, and are motion that nobody asked for. */
  readonly hasCameraMotion: () => boolean;
  /** The controller had no Intent for the last Tick, so the Run stands still. */
  readonly isRunWaiting: () => boolean;
  readonly onShotVisible: (visible: boolean) => void;
}

/**
 * What comes between a cleared Level and the next one: the Shot of the Level, for which the
 * last Tick waits, and the countdown to the dive that follows it.
 */
export class LevelEnding {
  private readonly recorder = new LevelShotRecorder();
  private player: LevelShotPlayer | null = null;

  constructor(private readonly context: LevelEndingContext) {}

  /** A shot is on screen. The Run goes on after it. */
  get inShot(): boolean {
    return this.player !== null;
  }

  /** Watch one Tick of the Run, for the hits in it. */
  record(
    before: Readonly<RunState>,
    intent: Intent,
    stepped: StepResult,
  ): void {
    this.recorder.record(before, intent, stepped);
  }

  /** The last Tick of a cleared Level waits until its best hit has been shown again. */
  startShotIfDue({ phase, phaseTicksRemaining }: Readonly<RunState>): boolean {
    if (
      phase !== "level_clear" ||
      phaseTicksRemaining > 1 ||
      !this.canShowShot()
    ) {
      return false;
    }
    const shot = this.recorder.take();
    if (shot === null) {
      return false;
    }
    this.player = new LevelShotPlayer(shot);
    this.context.clock.dropBacklog();
    this.context.onShotVisible(true);
    return true;
  }

  /** The next picture of a running shot. Null if there is none, or it just ended. */
  advanceShot(deltaMs: number): RenderFrame | null {
    if (this.player === null) {
      return null;
    }
    if (this.player.done || !this.canShowShot()) {
      this.endShot();
      return null;
    }
    return this.player.advance(deltaMs);
  }

  endShot(): void {
    if (this.player !== null) {
      this.player = null;
      this.context.clock.dropBacklog();
      this.context.onShotVisible(false);
    }
  }

  /** Forget the Level so far, for example because another Run starts. */
  reset(): void {
    this.endShot();
    this.recorder.reset();
  }

  /** For the picture only: when the next Level comes, once a shot can't come first. */
  nextLevelCue({
    phase,
    phaseTicksRemaining,
    tick,
    levelIndex,
    levels,
  }: Readonly<RunState>): { nextLevelInSec?: number } {
    const { clock, replay, isRunWaiting } = this.context;
    if (
      phase !== "level_clear" ||
      levelIndex + 1 >= levels.length ||
      // A Replay can end before the next Level.
      replay.endsBefore(tick + phaseTicksRemaining)
    ) {
      return {};
    }
    if (this.player !== null) {
      return { nextLevelInSec: this.player.remainingSec };
    }
    if (isRunWaiting() || (this.canShowShot() && this.recorder.hasShot)) {
      return {};
    }
    return { nextLevelInSec: clock.msUntilTick(phaseTicksRemaining) / 1000 };
  }

  /** For the sound of the dive. It needs what a shot needs. */
  diveCue(
    state: Readonly<RunState>,
    hasLevelChanged: boolean,
  ): { diveInSec?: number } {
    // After a skipped shot the next Level can be there before anything announced it.
    const nextLevelInSec = hasLevelChanged
      ? 0
      : this.nextLevelCue(state).nextLevelInSec;
    return nextLevelInSec !== undefined &&
      nextLevelInSec < DIVE_CLOSE_SEC &&
      this.canShowShot()
      ? { diveInSec: nextLevelInSec }
      : {};
  }

  private canShowShot(): boolean {
    return (
      this.context.replay.speedMultiplier === 1 &&
      this.context.hasCameraMotion()
    );
  }
}
