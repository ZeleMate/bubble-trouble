import type { ActionShotCue, RenderFrame } from "../render/index.js";
import {
  SIM_TICK_RATE_HZ,
  stepSimulation,
  type CardinalDir,
  type GridCoord,
  type Intent,
  type RunState,
  type SimEvent,
  type StepResult,
} from "../sim/index.js";

/** A keyframe this often is enough to find any start within a few dozen ticks. */
const KEYFRAME_TICKS = 30;
/** How much of the Run before a hit a shot can show. */
export const MAX_LEAD_TICKS = 90;
/** Without a push to start from, for example when a blast hits. */
const DEFAULT_LEAD_TICKS = 54;
const MIN_LEAD_TICKS = 40;
/** Pip is seen lining up before the push. */
const BEFORE_PUSH_TICKS = 14;
/** How much of the Run after the hit a shot shows. */
export const TAIL_TICKS = 34;
/** Hits, bounces and blasts this close together count as one moment. */
const MOMENT_TICKS = 45;
/** An Enemy between two tiles still counts as inside a blast. */
const BLAST_REACH = 0.75;

/** The hit is seen at this share of normal speed. */
export const IMPACT_SPEED = 0.22;
const TAIL_SPEED = 0.5;
const IMPACT_BEFORE_TICKS = 9;
const IMPACT_AFTER_TICKS = 6;
/** The way up to the hit takes about this long, however far the Bubble slides. */
const APPROACH_SEC = 1.15;
const MIN_APPROACH_SPEED = 0.5;

/** What happens on screen during a shot, without the end of the Level itself. */
const AUDIBLE: ReadonlySet<SimEvent["type"]> = new Set<SimEvent["type"]>([
  "bubblePushed",
  "bubbleBounced",
  "bubbleStopped",
  "bubblePopped",
  "currentDeflect",
  "dynamiteFuseLit",
  "dynamiteDetonated",
  "enemyCrushed",
  "jewelFused",
  "bossDamaged",
]);

/**
 * A short part of a Run around its best hit. It holds one state and the Intents that
 * follow, because the simulation gives the same result every time.
 */
export interface LevelShot {
  readonly keyframe: Readonly<RunState>;
  readonly intents: readonly Intent[];
  /** Steps from the keyframe to the first tick on screen, and from there to the hit. */
  readonly skipTicks: number;
  readonly leadTicks: number;
  readonly target: GridCoord;
  /** The Bubble that made the hit, if there was one, and how it was launched. */
  readonly bubbleId: number | null;
  readonly launch: GridCoord;
  readonly dir: CardinalDir;
  readonly blast: boolean;
  readonly score: number;
}

interface RecordedTick {
  readonly before: Readonly<RunState> | null;
  readonly intent: Intent;
  readonly events: readonly SimEvent[];
}

interface Hit {
  readonly x: number;
  readonly y: number;
  /** A blast made this hit, so no Bubble led to it. */
  readonly byBlast: boolean;
}

function inBlast({ x, y }: GridCoord, sameTick: readonly SimEvent[]): boolean {
  return sameTick.some(
    (event) =>
      event.type === "dynamiteDetonated" &&
      event.blastTiles.some(
        (tile) => Math.hypot(tile.x - x, tile.y - y) < BLAST_REACH,
      ),
  );
}

/** How much an event adds to a moment. Bank shots and chains beat a plain hit. */
function excitement(event: SimEvent): number {
  switch (event.type) {
    case "enemyCrushed":
      return 10 * Math.max(1, event.comboCount);
    case "bubbleBounced":
    case "currentDeflect":
      return 3;
    case "dynamiteDetonated":
      return event.kind === "dynamite_super" ? 8 : 5;
    case "jewelFused":
      return 30;
    case "bossDamaged":
      return 25;
    case "bossDefeated":
      return 60;
    default:
      return 0;
  }
}

function hitOf(event: SimEvent, sameTick: readonly SimEvent[]): Hit | null {
  switch (event.type) {
    case "enemyCrushed":
      return { x: event.x, y: event.y, byBlast: inBlast(event, sameTick) };
    case "bossDamaged":
      return {
        x: event.x,
        y: event.y,
        byBlast: event.source === "dynamite_blast",
      };
    case "jewelFused": {
      const count = Math.max(1, event.tiles.length);
      return {
        x: event.tiles.reduce((sum, tile) => sum + tile.x, 0) / count,
        y: event.tiles.reduce((sum, tile) => sum + tile.y, 0) / count,
        byBlast: false,
      };
    }
    default:
      return null;
  }
}

/** Watches a Level and keeps the part of it that is worth seeing again. */
export class LevelShotRecorder {
  private ticks: RecordedTick[] = [];
  private levelId: string | null = null;
  private lastTick = -1;
  private best: (LevelShot & { readonly closed: boolean }) | null = null;

  reset(): void {
    this.ticks = [];
    this.levelId = null;
    this.lastTick = -1;
    this.best = null;
  }

  record(
    before: Readonly<RunState>,
    intent: Intent,
    { state, events }: StepResult,
  ): void {
    if (before.levelId !== this.levelId || before.tick !== this.lastTick) {
      this.reset();
      this.levelId = before.levelId;
    }
    this.lastTick = state.tick;

    this.extendBest(intent, state, events);
    if (
      events.some(
        (event) => event.type === "pipDied" || event.type === "pipRespawned",
      )
    ) {
      // Nobody wants to see Pip die again, not even on the way to a good hit.
      this.ticks = [];
      return;
    }
    this.ticks.push({
      before:
        this.ticks.length === 0 || before.tick % KEYFRAME_TICKS === 0
          ? before
          : null,
      intent,
      events,
    });
    this.forgetOldTicks();

    if (before.phase !== "playing") {
      return;
    }
    let hit: Hit | null = null;
    for (const event of events) {
      hit = hitOf(event, events) ?? hit;
    }
    if (hit !== null) {
      this.consider(before, hit);
    }
  }

  /** Whether `take` would give a shot. */
  get hasShot(): boolean {
    return this.best !== null;
  }

  /** The best shot of the Level so far. The recorder forgets it. */
  take(): LevelShot | null {
    const shot = this.best;
    this.reset();
    return shot;
  }

  private extendBest(
    intent: Intent,
    state: Readonly<RunState>,
    events: readonly SimEvent[],
  ): void {
    const best = this.best;
    if (best === null || best.closed) {
      return;
    }
    // The shot ends before Pip dies or the next Level starts.
    if (
      state.levelId !== this.levelId ||
      events.some((event) => event.type === "pipDied")
    ) {
      this.best = { ...best, closed: true };
      return;
    }
    const intents = [...best.intents, intent];
    this.best = {
      ...best,
      intents,
      closed: intents.length >= best.skipTicks + best.leadTicks + TAIL_TICKS,
    };
  }

  private forgetOldTicks(): void {
    // Keep a keyframe that is at least the longest lead away from the newest tick.
    const oldest = this.ticks.length - MAX_LEAD_TICKS;
    for (let i = Math.min(oldest, this.ticks.length - 1); i > 0; i -= 1) {
      if (this.ticks[i]?.before != null) {
        this.ticks = this.ticks.slice(i);
        return;
      }
    }
  }

  private consider(before: Readonly<RunState>, hit: Hit): void {
    const last = this.ticks.length - 1;
    let score = 0;
    let blast = false;
    for (const { events } of this.ticks.slice(-MOMENT_TICKS)) {
      for (const event of events) {
        score += excitement(event);
        blast ||= event.type === "dynamiteDetonated";
      }
    }
    // On a tie the later hit wins, so a Level of plain hits ends on its last one.
    if (this.best !== null && score < this.best.score) {
      return;
    }

    let bubble: { id: number; dir: CardinalDir; distance: number } | null =
      null;
    const sliding = hit.byBlast ? [] : before.arena.bubbles.sliding;
    for (const { entityId, x, y, dir } of sliding) {
      const distance = Math.hypot(x - hit.x, y - hit.y);
      if (distance < 2.5 && (bubble === null || distance < bubble.distance)) {
        bubble = { id: entityId, dir, distance };
      }
    }
    let leadTicks = DEFAULT_LEAD_TICKS;
    let launch: GridCoord = { x: hit.x, y: hit.y };
    if (bubble !== null) {
      for (let i = last; i >= 0; i -= 1) {
        const push = this.ticks[i]?.events.find(
          (event) =>
            event.type === "bubblePushed" && event.entityId === bubble.id,
        );
        if (push?.type === "bubblePushed") {
          leadTicks = last - i + BEFORE_PUSH_TICKS;
          launch = { x: push.x, y: push.y };
          break;
        }
      }
    }
    leadTicks = Math.max(MIN_LEAD_TICKS, Math.min(MAX_LEAD_TICKS, leadTicks));

    // The hit happens during the last step, so that step counts towards the lead.
    const start = Math.max(0, last + 1 - leadTicks);
    let key = start;
    while (key > 0 && this.ticks[key]?.before == null) {
      key -= 1;
    }
    const keyframe = this.ticks[key]?.before;
    if (keyframe == null) {
      return;
    }
    this.best = {
      keyframe,
      intents: this.ticks.slice(key).map((tick) => tick.intent),
      skipTicks: start - key,
      leadTicks: last + 1 - start,
      target: { x: hit.x, y: hit.y },
      bubbleId: bubble?.id ?? null,
      launch,
      dir: bubble?.dir ?? before.arena.pip.facing,
      blast,
      score,
      closed: false,
    };
  }
}

/** Playback speed at a point of the shot, in simulation time per real time. */
export function shotSpeedAt(position: number, leadTicks: number): number {
  const toHit = leadTicks - position;
  const approach = Math.max(
    MIN_APPROACH_SPEED,
    Math.min(
      1,
      (leadTicks - IMPACT_BEFORE_TICKS) / (APPROACH_SEC * SIM_TICK_RATE_HZ),
    ),
  );
  if (toHit > IMPACT_BEFORE_TICKS) {
    // Brake over the last ticks instead of dropping into slow motion.
    const brake = Math.min(1, (toHit - IMPACT_BEFORE_TICKS) / 6);
    return IMPACT_SPEED + (approach - IMPACT_SPEED) * brake;
  }
  if (toHit > -IMPACT_AFTER_TICKS) {
    return IMPACT_SPEED;
  }
  return TAIL_SPEED;
}

/** Plays a shot in slow motion. It runs its own simulation and leaves the Run alone. */
export class LevelShotPlayer {
  private prevState: Readonly<RunState>;
  private currState: Readonly<RunState>;
  private stepped = 0;
  private position = 0;
  private subject: GridCoord;
  private finished = false;

  constructor(private readonly shot: LevelShot) {
    let state = shot.keyframe;
    for (const intent of shot.intents.slice(0, shot.skipTicks)) {
      state = stepSimulation(state, intent).state;
    }
    this.prevState = state;
    this.currState = state;
    this.subject = shot.bubbleId === null ? shot.target : shot.launch;
  }

  get done(): boolean {
    return this.finished;
  }

  /** Real time until the end, from the hit on. */
  get remainingSec(): number {
    const left = this.shot.leadTicks + TAIL_TICKS - this.position;
    return left / (TAIL_SPEED * SIM_TICK_RATE_HZ);
  }

  advance(deltaMs: number): RenderFrame {
    const { shot } = this;
    const speed = shotSpeedAt(this.position, shot.leadTicks);
    const end = shot.leadTicks + TAIL_TICKS;
    this.position = Math.min(
      end,
      this.position + (Math.max(0, deltaMs) / 1000) * SIM_TICK_RATE_HZ * speed,
    );
    this.finished = this.position >= end;

    const events: SimEvent[] = [];
    let alpha = this.position - Math.floor(this.position);
    while (this.stepped < Math.floor(this.position)) {
      const intent = shot.intents[shot.skipTicks + this.stepped];
      if (intent === undefined) {
        // A tail that was cut short holds its last picture.
        this.prevState = this.currState;
        alpha = 1;
        break;
      }
      const next = stepSimulation(this.currState, intent);
      this.prevState = this.currState;
      this.currState = next.state;
      this.stepped += 1;
      events.push(...next.events);
    }

    return {
      prevState: this.prevState,
      currState: this.currState,
      alpha,
      events,
      actionShot: this.cue(alpha, speed, end),
    };
  }

  private cue(alpha: number, speed: number, end: number): ActionShotCue {
    const { shot } = this;
    if (this.position >= shot.leadTicks) {
      this.subject = shot.target;
    } else if (shot.bubbleId !== null) {
      const inState = (
        state: Readonly<RunState>,
      ): RunState["arena"]["bubbles"]["sliding"][number] | undefined =>
        state.arena.bubbles.sliding.find(
          (bubble) => bubble.entityId === shot.bubbleId,
        );
      const curr = inState(this.currState);
      if (curr !== undefined) {
        const prev = inState(this.prevState) ?? curr;
        const x = prev.x + (curr.x - prev.x) * alpha;
        const y = prev.y + (curr.y - prev.y) * alpha;
        // The Bubble hits before the two centres meet, so close the last gap smoothly.
        const near = Math.max(
          0,
          1 - (shot.leadTicks - this.position) / IMPACT_BEFORE_TICKS,
        );
        this.subject = {
          x: x + (shot.target.x - x) * near,
          y: y + (shot.target.y - y) * near,
        };
      }
    }
    return {
      target: shot.target,
      subject: this.subject,
      dir: shot.dir,
      blast: shot.blast,
      progress: this.position / end,
      timeScale: speed,
    };
  }
}

/** The sounds of a shot. The Level has already played its closing jingle. */
export function audibleShotEvents(events: readonly SimEvent[]): SimEvent[] {
  return events.filter((event) => AUDIBLE.has(event.type));
}
