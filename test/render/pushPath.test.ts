import { describe, expect, it } from "vitest";
import { AimRibbon } from "../../src/render/modern/aimRibbon.js";
import { planPushPath } from "../../src/render/modern/pushPath.js";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  CLASSIC_CAMPAIGN_LEVELS,
  createInitialRunState,
  DIR_DELTA,
  isWalkableCell,
  SHOWCASE_LEVELS,
  stepSimulation,
  type BubbleKind,
  type CardinalDir,
  type GridCoord,
  type RunState,
  type SimEvent,
} from "../../src/sim/index.js";
import { CARDINAL_DIRS, parseCurrentGrid } from "../../src/sim/grid.js";

const PUSH = { move: null, push: true } as const;
const IDLE = { move: null, push: false } as const;

/** A Level in play with one Enemy that stays where it is, and a Pip who can't die. */
function calm(state: RunState): RunState {
  const [enemy] = state.arena.enemies;
  if (enemy === undefined) {
    throw new Error("Expected an Enemy");
  }
  return {
    ...state,
    phase: "playing",
    phaseTicksRemaining: 0,
    rules: { ...state.rules, incubationTicks: 100_000 },
    arena: {
      ...state.arena,
      enemies: [
        { ...enemy, state: "incubating", x: 0, y: 0, stateTicks: 100_000 },
      ],
      pip: { ...state.arena.pip, invulnTicks: 100_000 },
    },
  };
}

function aimAt(state: RunState, x: number, y: number, dir: CardinalDir) {
  const { x: dx, y: dy } = DIR_DELTA[dir];
  return {
    ...state,
    arena: {
      ...state.arena,
      pip: { ...state.arena.pip, x: x - dx, y: y - dy, facing: dir },
    },
  };
}

/** Push for real and note every tile the Bubble crosses until it stops or turns twice. */
function push(from: RunState, entityId: number) {
  const ways: GridCoord[][] = [[]];
  const events: SimEvent[] = [];
  let state: RunState = from;
  const note = (x: number, y: number): void => {
    const way = ways.at(-1);
    const last = way?.at(-1);
    if (way !== undefined && (last?.x !== x || last.y !== y)) {
      way.push({ x, y });
    }
  };
  for (let tick = 0; tick < 900; tick += 1) {
    const before = state.arena.bubbles.sliding.find(
      (b) => b.entityId === entityId,
    );
    const next = stepSimulation(state, tick === 0 ? PUSH : IDLE);
    state = next.state;
    events.push(...next.events);
    for (const event of next.events) {
      if (
        (event.type === "currentDeflect" ||
          event.type === "bubbleStopped" ||
          event.type === "dynamiteDetonated") &&
        event.entityId === entityId
      ) {
        note(event.x, event.y);
      }
      if (event.type === "bubbleBounced" && event.entityId === entityId) {
        note(event.x, event.y);
        ways.push([{ x: event.x, y: event.y }]);
      }
    }
    const now = state.arena.bubbles.sliding.find(
      (b) => b.entityId === entityId,
    );
    if (ways.length > 2 || (now === undefined && (tick > 0 || !before))) {
      break;
    }
    if (now !== undefined) {
      note(Math.round(now.x), Math.round(now.y));
    }
  }
  // A blast can take a Bubble that has just turned round.
  const [out = [], back = []] = ways;
  return { out, back: back.length > 1 ? back : [], events };
}

/** The tiles between the noted ones: a fast Bubble skips some within a Tick. */
function fill(tiles: readonly GridCoord[]): GridCoord[] {
  const full: GridCoord[] = [];
  for (const tile of tiles) {
    let last = full.at(-1);
    while (last !== undefined && (last.x !== tile.x || last.y !== tile.y)) {
      last = {
        x: last.x + Math.sign(tile.x - last.x),
        y: last.y + Math.sign(tile.y - last.y),
      };
      full.push(last);
    }
    if (last === undefined) {
      full.push(tile);
    }
  }
  return full;
}

/** Every kind of Bubble, and Dynamite with fuses that end on the way. */
const KINDS: readonly (readonly [BubbleKind, number | undefined])[] = [
  ["clear", undefined],
  ["bounce1", undefined],
  ["bounce2", undefined],
  ["bounce3", undefined],
  ["jewel", undefined],
  ["dynamite_std", undefined],
  ["dynamite_super", 100],
  ["dynamite_std", 23],
  ["dynamite_std", 9],
  ["dynamite_std", 2],
];

const LEVEL_STATES: readonly (readonly [string, RunState])[] = [
  ...CLASSIC_CAMPAIGN_LEVELS.map((level, i) => {
    const state = createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
      mode: "classic",
      seed: 1,
      startLevelIndex: i,
    });
    return [level.id, calm(state)] as const;
  }),
  ...SHOWCASE_LEVELS.flatMap((level, i) => {
    const state = calm(
      createInitialRunState(SHOWCASE_LEVELS, {
        mode: "showcase",
        seed: 1,
        startLevelIndex: i,
      }),
    );
    const grids = level.boss?.phases.map((phase) => phase.currentGrid) ?? [];
    return [
      [level.id, state] as const,
      ...grids.map((grid, phase) => {
        const arena = { ...state.arena, currentGrid: parseCurrentGrid(grid) };
        return [`${level.id} ${String(phase)}`, { ...state, arena }] as const;
      }),
    ];
  }),
];

function pushes(state: RunState) {
  const { walls, bubbles, boss } = state.arena;
  return bubbles.resting
    .flat()
    .filter((bubble) => bubble !== null)
    .flatMap((bubble) =>
      CARDINAL_DIRS.map((dir) => ({ bubble, dir })).filter(({ dir }) =>
        isWalkableCell(
          walls,
          bubbles.resting,
          bubble.x - DIR_DELTA[dir].x,
          bubble.y - DIR_DELTA[dir].y,
          boss,
        ),
      ),
    );
}

describe("way of a pushed Bubble", () => {
  it("is only shown when a living Pip faces a Bubble that can move", () => {
    const base = calm(
      createInitialRunState(CLASSIC_CAMPAIGN_LEVELS, {
        mode: "classic",
        seed: 1,
      }),
    );
    const first = pushes(base).find(
      ({ bubble, dir }) =>
        planPushPath(aimAt(base, bubble.x, bubble.y, dir)) !== null,
    );
    if (first === undefined) {
      throw new Error("Expected a Bubble that can move");
    }
    const { bubble, dir } = first;
    const aimed = aimAt(base, bubble.x, bubble.y, dir);
    expect(planPushPath({ ...aimed, phase: "ready" })).toBeNull();
    const { arena } = aimed;
    const dead = { ...arena, pip: { ...arena.pip, alive: false } };
    expect(planPushPath({ ...aimed, arena: dead })).toBeNull();
    const row = arena.bubbles.resting.map((r) =>
      r.map((b) => (b === bubble ? null : b)),
    );
    const gone = { ...arena, bubbles: { ...arena.bubbles, resting: row } };
    expect(planPushPath({ ...aimed, arena: gone })).toBeNull();
  });

  it.each(LEVEL_STATES)("is what the simulation does in %s", (_id, base) => {
    let checked = 0;
    for (const { bubble, dir } of pushes(base)) {
      // Every kind of Bubble in every place.
      for (const [kind, fuseTicksRemaining] of KINDS) {
        const fuse =
          fuseTicksRemaining === undefined ? {} : { fuseTicksRemaining };
        const resting = base.arena.bubbles.resting.map((row) =>
          row.map((b) => (b === bubble ? { ...b, kind, ...fuse } : b)),
        );
        const state = aimAt(
          {
            ...base,
            arena: {
              ...base.arena,
              bubbles: { ...base.arena.bubbles, resting },
            },
          },
          bubble.x,
          bubble.y,
          dir,
        );
        const path = planPushPath(state);
        const { out, back, events } = push(state, bubble.entityId);
        checked += 1;
        const label = `${kind} ${String(fuseTicksRemaining)} ${String(bubble.x)},${String(bubble.y)} ${dir}`;
        if (path === null) {
          expect(
            events.some((event) => event.type === "bubblePushed"),
            label,
          ).toBe(false);
          continue;
        }
        expect(path.out, label).toEqual(fill(out));
        expect(path.back, label).toEqual(fill(back));
        const fused = events.find((event) => event.type === "jewelFused");
        expect(path.fusion, label).toEqual(fused?.tiles ?? []);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe("thread along the way", () => {
  const row = (from: number, to: number, y = 5): GridCoord[] =>
    Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => ({
      x: from + Math.sign(to - from) * i,
      y,
    }));

  function read(ribbon: AimRibbon) {
    const { geometry } = ribbon;
    const position = geometry.getAttribute("position");
    const reach = geometry.getAttribute("aimReach");
    const vertices = new Set<number>();
    for (let i = 0; i < geometry.drawRange.count; i += 1) {
      vertices.add(geometry.index?.getX(i) ?? -1);
    }
    return [...vertices].map((i) => ({
      x: position.getX(i) + (ARENA_WIDTH - 1) / 2,
      y: position.getZ(i) + (ARENA_HEIGHT - 1) / 2,
      along: reach.getX(i),
      left: reach.getY(i),
      weight: reach.getZ(i),
    }));
  }

  it("runs from the Bubble to where it stops, and fades at both ends", () => {
    const ribbon = new AimRibbon();
    ribbon.lay({ bounces: false, out: row(3, 8), back: [], fusion: [] });
    const points = read(ribbon);
    expect(Math.min(...points.map((p) => p.x))).toBe(3);
    expect(Math.max(...points.map((p) => p.x))).toBe(8);
    expect(Math.max(...points.map((p) => p.along))).toBeCloseTo(5, 5);
    expect(points.every((p) => Math.abs(p.along + p.left - 5) < 1e-5)).toBe(
      true,
    );
    expect(points.every((p) => Math.abs(p.y - 5) < 0.2)).toBe(true);
    ribbon.dispose();
  });

  it("turns corners in an arc that stays inside the tile", () => {
    const ribbon = new AimRibbon();
    const out = [...row(3, 5), { x: 5, y: 6 }, { x: 5, y: 7 }];
    ribbon.lay({ bounces: false, out, back: [], fusion: [] });
    const points = read(ribbon);
    expect(points.length).toBeGreaterThan(20);
    for (const { x, y } of points) {
      const isOnWay = out.some(
        (tile) => Math.abs(tile.x - x) <= 0.5 && Math.abs(tile.y - y) <= 0.5,
      );
      expect(isOnWay).toBe(true);
    }
    // The arc cuts the corner, so the way is shorter than the tiles.
    const length = Math.max(...points.map((p) => p.along));
    expect(length).toBeLessThan(4);
    expect(length).toBeGreaterThan(3.5);
    ribbon.dispose();
  });

  it("comes back from the wall next to the way there, and dimmer", () => {
    const ribbon = new AimRibbon();
    ribbon.lay({ bounces: true, out: row(3, 8), back: row(8, 1), fusion: [] });
    const points = read(ribbon);
    const back = points.filter((p) => p.weight < 0);
    const there = points.filter((p) => p.weight > 0);
    // The way there doesn't end at the wall.
    expect(there.every((p) => p.left > 5)).toBe(true);
    expect(Math.min(...back.map((p) => p.x))).toBe(1);
    const middle = back.filter((p) => p.x < 7);
    expect(middle.every((p) => p.y < 5 - 0.17)).toBe(true);
    expect(middle.every((p) => p.y > 4.4)).toBe(true);
    expect(Math.max(...back.map((p) => p.weight))).toBeGreaterThan(-0.5);
    ribbon.dispose();
  });

  it("keeps its distance on every lap of the way back", () => {
    const ribbon = new AimRibbon();
    // Twice round clockwise and out to the right.
    const lap = [
      { x: 4, y: 3 },
      { x: 5, y: 3 },
      { x: 6, y: 3 },
      { x: 6, y: 4 },
      { x: 6, y: 5 },
      { x: 5, y: 5 },
      { x: 4, y: 5 },
      { x: 4, y: 4 },
    ];
    const back = [...lap, ...lap, ...row(4, 9, 3)];
    ribbon.lay({ bounces: true, out: row(2, 4, 3), back, fusion: [] });
    const points = read(ribbon).filter((p) => p.weight < 0);
    const onTop = points.filter((p) => p.x > 4.7 && p.y < 4);
    expect(onTop.some((p) => p.x > 8)).toBe(true);
    expect(
      onTop.filter((p) => p.x > 6.7).every((p) => p.y > 3.17 && p.y < 3.6),
    ).toBe(true);
    // Its middle never runs backwards: every step is as long as the way it covers.
    const middles = points.flatMap((p, i) => {
      const other = points[i + 1];
      return i % 2 === 0 && other !== undefined
        ? [{ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2, along: p.along }]
        : [];
    });
    expect(middles.every((p) => p.x > 3.8 && p.y > 2.9 && p.y < 4.9)).toBe(
      true,
    );
    ribbon.dispose();
  });

  it("draws every lap through a ring of Currents only once", () => {
    const ring = [
      { x: 3, y: 5 },
      { x: 4, y: 5 },
      { x: 4, y: 6 },
      { x: 3, y: 6 },
    ];
    const once = new AimRibbon();
    once.lay({
      bounces: false,
      out: [...ring, { x: 3, y: 5 }],
      back: [],
      fusion: [],
    });
    const twice = new AimRibbon();
    const out = [...ring, ...ring, ...row(3, 9)];
    twice.lay({ bounces: false, out, back: [], fusion: [] });
    const xs = read(twice).map((p) => p.x);
    expect(Math.max(...xs)).toBe(9);
    // One lap and the way out of it, but no second lap.
    expect(read(twice).length).toBeLessThan(read(once).length + 40);
    once.dispose();
    twice.dispose();
  });

  it("is laid again only when the way changes", () => {
    const ribbon = new AimRibbon();
    const { index } = ribbon.geometry;
    const path = { bounces: false, back: [], fusion: [] };
    const before = index?.version ?? NaN;
    ribbon.lay({ ...path, out: row(3, 8) });
    ribbon.lay({ ...path, out: row(3, 8) });
    expect(index?.version).toBe(before + 1);
    ribbon.lay({ ...path, out: row(3, 7) });
    expect(index?.version).toBe(before + 2);
    ribbon.dispose();
  });
});
