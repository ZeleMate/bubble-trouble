import type {
  InputController,
  Intent,
  PollIntentResult,
  RunState,
} from "../sim/index.js";
import type { ReplayArtifact } from "./replay/artifact.js";

/** Shared InputController adapter playing back a versioned RLE ReplayArtifact. */
export class ReplayController implements InputController {
  readonly replay: ReplayArtifact;
  private runIndex = 0;
  private runOffset = 0;
  private currentTick = 0;

  constructor(replay: ReplayArtifact) {
    this.replay = replay;
  }

  get artifact(): ReplayArtifact {
    return this.replay;
  }

  get totalTicks(): number {
    return this.replay.totalTicks;
  }

  start(state: Readonly<RunState>): void {
    this.seekToTick(state.tick);
  }

  pollIntent(_state: Readonly<RunState>, tick: number): PollIntentResult {
    if (tick < 0 || tick >= this.replay.totalTicks) {
      return { kind: "waiting" };
    }

    if (tick !== this.currentTick) {
      this.seekToTick(tick);
    }

    const run = this.replay.inputs[this.runIndex];
    if (run === undefined) {
      return { kind: "waiting" };
    }

    const intent: Intent = {
      move: run[1],
      push: run[2],
    };

    this.advanceCursor();
    return { kind: "intent", intent };
  }

  isFinished(tick: number): boolean {
    return tick >= this.replay.totalTicks;
  }

  dispose(): void {
    this.resetCursor();
  }

  private resetCursor(): void {
    this.runIndex = 0;
    this.runOffset = 0;
    this.currentTick = 0;
  }

  private advanceCursor(): void {
    const run = this.replay.inputs[this.runIndex];
    if (run === undefined) {
      return;
    }
    this.currentTick += 1;
    this.runOffset += 1;
    if (this.runOffset >= run[0]) {
      this.runIndex += 1;
      this.runOffset = 0;
    }
  }

  private seekToTick(targetTick: number): void {
    this.resetCursor();
    if (targetTick <= 0) {
      return;
    }
    let remaining = targetTick;
    while (this.runIndex < this.replay.inputs.length) {
      const run = this.replay.inputs[this.runIndex];
      if (run === undefined) {
        break;
      }
      if (remaining < run[0]) {
        this.runOffset = remaining;
        this.currentTick = targetTick;
        return;
      }
      remaining -= run[0];
      this.runIndex += 1;
    }
    this.currentTick = targetTick;
  }
}
