import { describe, expect, it } from "vitest";
import {
  IMPACT_SPEED,
  LevelShotPlayer,
  LevelShotRecorder,
  MAX_LEAD_TICKS,
  TAIL_TICKS,
  audibleShotEvents,
  shotSpeedAt,
  type LevelShot,
} from "../../src/app/levelShot.js";
import {
  createInitialRunState,
  hashRunState,
  stepSimulation,
  type ClassicLevelDefinition,
  type EnemySpawn,
  type Intent,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";
import { CLASSIC_01 } from "../../src/sim/levels/act1.js";
import { arenaGrid } from "../support/arena.js";

const IDLE: Intent = { move: null, push: false };
const PUSH_RIGHT: Intent = { move: "right", push: true };

function start(
  row: string,
  enemies: readonly EnemySpawn[],
  levelClearTicks = 60,
): RunState {
  const level: ClassicLevelDefinition = {
    ...CLASSIC_01,
    grid: arenaGrid(["", "", "", "", "", row]),
    enemies,
    rulesOverrides: { readyTicks: 0, levelClearTicks, urchinSpeed: 0.0001 },
  };
  return createInitialRunState([level, { ...level, id: "classic-02" }], {
    mode: "classic",
    seed: 1,
  });
}

/** Play `intents`, then stand still for `rest` ticks. Returns every state on the way. */
function play(
  recorder: LevelShotRecorder,
  from: RunState,
  intents: readonly Intent[],
  rest: number,
): { states: RunState[]; events: SimEvent[] } {
  const states = [from];
  const events: SimEvent[] = [];
  let state = from;
  for (let i = 0; i < intents.length + rest; i += 1) {
    const intent = intents[i] ?? IDLE;
    const result = stepSimulation(state, intent);
    recorder.record(state, intent, result);
    state = result.state;
    states.push(state);
    events.push(...result.events);
  }
  return { states, events };
}

function idle(ticks: number): Intent[] {
  return Array.from({ length: ticks }, () => IDLE);
}

function mustTake(recorder: LevelShotRecorder): LevelShot {
  const shot = recorder.take();
  if (shot === null) {
    throw new Error("Expected a shot");
  }
  return shot;
}

function watch(shot: LevelShot, frameMs = 1000 / 60) {
  const player = new LevelShotPlayer(shot);
  const frames = [];
  while (!player.done) {
    frames.push(player.advance(frameMs));
    if (frames.length > 2000) {
      throw new Error("The shot never ends");
    }
  }
  return frames;
}

const ONE = [{ archetype: "urchin", x: 10, y: 5 }] as const;

describe("LevelShotRecorder", () => {
  it("keeps the hit with the push that led to it", () => {
    const recorder = new LevelShotRecorder();
    const { events } = play(
      recorder,
      start("..Pc", ONE),
      [...idle(200), PUSH_RIGHT],
      70,
    );
    const crushed = events.find((event) => event.type === "enemyCrushed");
    const shot = mustTake(recorder);

    expect(shot.target.x).toBeCloseTo(10, 0);
    expect(shot.target.y).toBeCloseTo(5);
    expect(shot.launch).toEqual({ x: 3, y: 5 });
    expect(shot.dir).toBe("right");
    expect(shot.blast).toBe(false);
    expect(shot.bubbleId).not.toBeNull();
    // The hit falls on the last tick of the lead, which starts before the push.
    expect(shot.keyframe.tick + shot.skipTicks + shot.leadTicks - 1).toBe(
      crushed?.tick,
    );
    expect(shot.keyframe.tick + shot.skipTicks).toBeLessThan(200);
    expect(shot.intents).toHaveLength(
      shot.skipTicks + shot.leadTicks + TAIL_TICKS,
    );
  });

  it("prefers a chain over a later single hit, and the later one of equals", () => {
    const enemies: EnemySpawn[] = [
      { archetype: "urchin", x: 6, y: 5 },
      { archetype: "urchin", x: 9, y: 5 },
    ];
    const recorder = new LevelShotRecorder();
    play(recorder, start("..Pc", enemies), [PUSH_RIGHT], 60);
    expect(mustTake(recorder).target.x).toBeCloseTo(9, 0);

    // Two hits far apart in time are worth the same.
    const single = start("..Pc", [
      { archetype: "urchin", x: 6, y: 5 },
      { archetype: "urchin", x: 1, y: 1 },
    ]);
    const first = play(recorder, single, [PUSH_RIGHT], 100).states.at(-1);
    if (first === undefined) {
      throw new Error("Expected a state");
    }
    const crush: SimEvent = {
      type: "enemyCrushed",
      tick: first.tick,
      entityId: 99,
      archetype: "urchin",
      x: 1,
      y: 1,
      points: 100,
      comboCount: 1,
      bounces: 0,
      multiplier: 1,
    };
    const next = stepSimulation(first, IDLE);
    recorder.record(first, IDLE, { state: next.state, events: [crush] });
    const shot = mustTake(recorder);
    expect(shot.target).toEqual({ x: 1, y: 1 });
    // No Bubble was near, so it has a plain lead and nothing to follow.
    expect(shot.bubbleId).toBeNull();
    expect(shot.launch).toEqual(shot.target);
  });

  it("finds the middle of a Jewel Fusion and a wide picture for a blast", () => {
    const from = start("..P", [{ archetype: "urchin", x: 1, y: 1 }]);
    const { state } = stepSimulation(from, IDLE);
    const recorder = new LevelShotRecorder();
    recorder.record(from, IDLE, {
      state,
      events: [
        {
          type: "dynamiteDetonated",
          tick: 0,
          entityId: 5,
          kind: "dynamite_super",
          x: 5,
          y: 5,
          blastTiles: [],
        },
        {
          type: "jewelFused",
          tick: 0,
          tiles: [
            { x: 3, y: 4 },
            { x: 4, y: 4 },
            { x: 5, y: 4 },
          ],
          points: 10_000,
          pattern: "interior_line",
        },
      ],
    });
    const shot = mustTake(recorder);
    expect(shot.target).toEqual({ x: 4, y: 4 });
    expect(shot.blast).toBe(true);
  });

  it("ranks bank shots, plain blasts and the Abyssal Kraken by how exciting they are", () => {
    const from = start("..P", [{ archetype: "urchin", x: 1, y: 1 }]);
    const { state } = stepSimulation(from, IDLE);
    const hit = {
      type: "bossDamaged",
      tick: 0,
      hpRemaining: 0,
      source: "ricochet_bubble",
      x: 6,
      y: 6,
    } as const;
    const scoreOf = (...extra: SimEvent[]): number => {
      const recorder = new LevelShotRecorder();
      recorder.record(from, IDLE, { state, events: [...extra, hit] });
      return mustTake(recorder).score;
    };
    const plain = scoreOf();
    const bounced = scoreOf({
      type: "bubbleBounced",
      tick: 0,
      entityId: 5,
      kind: "bounce1",
      x: 1,
      y: 1,
      remainingBounces: 0,
      dir: "right",
    });
    const blast = scoreOf({
      type: "dynamiteDetonated",
      tick: 0,
      entityId: 5,
      kind: "dynamite_std",
      x: 5,
      y: 5,
      blastTiles: [],
    });
    const defeated = scoreOf({ type: "bossDefeated", tick: 0, score: 1 });
    expect(bounced).toBeGreaterThan(plain);
    expect(blast).toBeGreaterThan(bounced);
    expect(defeated).toBeGreaterThan(blast);
  });

  it("starts over for another Level or Run, and has nothing to show without a hit", () => {
    const recorder = new LevelShotRecorder();
    const from = start("..Pc", ONE);
    play(recorder, from, [], 30);
    expect(recorder.take()).toBeNull();

    play(recorder, from, [PUSH_RIGHT], 60);
    // The same Level from its first tick again is another Run.
    play(recorder, from, [], 5);
    expect(recorder.take()).toBeNull();

    play(recorder, from, [PUSH_RIGHT], 60);
    recorder.reset();
    expect(recorder.take()).toBeNull();
  });

  it("ends the shot before Pip dies or the next Level starts", () => {
    const recorder = new LevelShotRecorder();
    // The Level ends right after the hit, well within the tail.
    play(recorder, start("..Pc", ONE, 5), [PUSH_RIGHT], 60);
    expect(recorder.take()).toBeNull();

    const from = start("..Pc", [...ONE, { archetype: "urchin", x: 1, y: 1 }]);
    const { states } = play(recorder, from, [PUSH_RIGHT], 45);
    const last = states.at(-1);
    if (last === undefined) {
      throw new Error("Expected a state");
    }
    const { state } = stepSimulation(last, IDLE);
    recorder.record(last, IDLE, {
      state,
      events: [
        { type: "pipDied", tick: last.tick, x: 2, y: 5, cause: "enemy" },
      ],
    });
    const shot = mustTake(recorder);
    expect(shot.intents.length).toBeLessThan(
      shot.skipTicks + shot.leadTicks + TAIL_TICKS,
    );
    // It still plays to its end, on the last picture it has.
    const frames = watch(shot);
    expect(frames.at(-1)?.alpha).toBe(1);
    expect(frames.at(-1)?.actionShot?.progress).toBe(1);
  });

  it("never shows Pip dying, neither as the hit nor on the way to it", () => {
    const enemies: EnemySpawn[] = [...ONE, { archetype: "urchin", x: 1, y: 1 }];
    const from = start("..Pc", enemies);
    const died = (tick: number): SimEvent => ({
      type: "pipDied",
      tick,
      x: 2,
      y: 5,
      cause: "blast",
    });
    const crushed = (tick: number): SimEvent => ({
      type: "enemyCrushed",
      tick,
      entityId: 9,
      archetype: "urchin",
      x: 4,
      y: 5,
      points: 800,
      comboCount: 3,
      bounces: 0,
      multiplier: 1,
    });
    const recorder = new LevelShotRecorder();
    let state = from;
    const tick = (...events: SimEvent[]): void => {
      const next = stepSimulation(state, IDLE);
      recorder.record(state, IDLE, { state: next.state, events });
      state = next.state;
    };
    for (let i = 0; i < 40; i += 1) {
      tick();
    }
    tick(crushed(state.tick), died(state.tick));
    const deathTick = state.tick;
    for (let i = 0; i < 10; i += 1) {
      tick();
    }
    tick(crushed(state.tick));
    const shot = mustTake(recorder);
    expect(shot.keyframe.tick).toBeGreaterThanOrEqual(deathTick);
    expect(shot.leadTicks).toBe(11);

    // With only the deadly blast there is nothing to show.
    state = from;
    tick(crushed(0), died(0));
    expect(recorder.take()).toBeNull();
  });

  it("does not follow a Bubble that only slides past a blast", () => {
    for (const blastTiles of [[], [{ x: 4, y: 5 }]]) {
      const recorder = new LevelShotRecorder();
      const { states } = play(
        recorder,
        start("..Pc", ONE),
        [PUSH_RIGHT, IDLE, IDLE],
        0,
      );
      const last = states.at(-1);
      if (last === undefined) {
        throw new Error("Expected a state");
      }
      recorder.record(last, IDLE, {
        state: stepSimulation(last, IDLE).state,
        events: [
          {
            type: "dynamiteDetonated",
            tick: last.tick,
            entityId: 5,
            kind: "dynamite_std",
            x: 5,
            y: 5,
            blastTiles,
          },
          {
            type: "enemyCrushed",
            tick: last.tick,
            entityId: 9,
            archetype: "urchin",
            x: 4,
            y: 5,
            points: 100,
            comboCount: 1,
            bounces: 0,
            multiplier: 1,
          },
        ],
      });
      expect(mustTake(recorder).bubbleId === null).toBe(blastTiles.length > 0);
    }
  });
});

describe("LevelShotPlayer", () => {
  it("shows exactly what happened, in slow motion, in about three seconds", () => {
    const recorder = new LevelShotRecorder();
    const { states, events } = play(
      recorder,
      start("..Pc", ONE),
      [...idle(95), PUSH_RIGHT],
      70,
    );
    const before = states.map(hashRunState);
    const shot = mustTake(recorder);
    const frames = watch(shot);

    const seconds = frames.length / 60;
    expect(seconds).toBeGreaterThan(2.5);
    expect(seconds).toBeLessThan(4);
    for (const frame of frames) {
      expect(hashRunState(frame.currState)).toBe(before[frame.currState.tick]);
    }
    expect(states.map(hashRunState)).toEqual(before);

    const seen = frames.flatMap((frame) => frame.events);
    const from = shot.keyframe.tick + shot.skipTicks;
    expect(seen).toEqual(
      events.filter(
        (event) =>
          event.tick >= from && event.tick < from + shot.leadTicks + TAIL_TICKS,
      ),
    );
  });

  it("follows the Bubble to the hit without a jump", () => {
    const recorder = new LevelShotRecorder();
    play(recorder, start("..Pc", ONE), [...idle(95), PUSH_RIGHT], 70);
    const shot = mustTake(recorder);
    const xs = watch(shot).map((frame) => frame.actionShot?.subject.x ?? NaN);
    expect(xs[0]).toBe(3);
    expect(xs.at(-1)).toBe(shot.target.x);
    for (let i = 1; i < xs.length; i += 1) {
      const step = (xs[i] ?? NaN) - (xs[i - 1] ?? NaN);
      expect(step).toBeGreaterThan(-0.5);
      expect(step).toBeLessThan(0.5);
    }
  });

  it("knows how long it still takes once the hit has landed", () => {
    const recorder = new LevelShotRecorder();
    play(recorder, start("..Pc", ONE), [PUSH_RIGHT], 60);
    expect(recorder.hasShot).toBe(true);
    const player = new LevelShotPlayer(mustTake(recorder));
    expect(recorder.hasShot).toBe(false);
    // A second is more than the time left after the hit, so it can't be over yet.
    expect(player.remainingSec).toBeGreaterThan(1);
    let clock = 0;
    let atHalf: number | null = null;
    while (!player.done) {
      player.advance(1000 / 60);
      clock += 1 / 60;
      if (atHalf === null && player.remainingSec <= 0.5) {
        atHalf = clock;
      }
    }
    expect(clock - (atHalf ?? NaN)).toBeCloseTo(0.5, 1);
  });

  it("is slowest around the hit, for short and long approaches", () => {
    for (const lead of [40, MAX_LEAD_TICKS]) {
      expect(shotSpeedAt(0, lead)).toBeGreaterThanOrEqual(0.5);
      expect(shotSpeedAt(0, lead)).toBeLessThanOrEqual(1);
      expect(shotSpeedAt(lead, lead)).toBe(IMPACT_SPEED);
      expect(shotSpeedAt(lead + TAIL_TICKS, lead)).toBeGreaterThan(
        IMPACT_SPEED,
      );
    }
  });

  it("leaves the jingle of a cleared Level out of its sounds", () => {
    const recorder = new LevelShotRecorder();
    play(recorder, start("..Pc", ONE), [PUSH_RIGHT], 60);
    const events = watch(mustTake(recorder)).flatMap((frame) => frame.events);
    const types = audibleShotEvents(events).map((event) => event.type);
    expect(events.map((event) => event.type)).toContain("levelCleared");
    expect(types).toContain("enemyCrushed");
    expect(types).not.toContain("levelCleared");
  });
});
