import { z } from "zod";

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  CLASSIC_CAMPAIGN_LEVELS,
  nextInt,
  validateLevel,
  type ClassicLevelDefinition,
  type EnemySpawn,
} from "../sim/index.js";

/** A day as `YYYY-MM-DD`. */
export type ReefDate = string;
export const reefDateSchema = z.iso.date();

const LEVEL_ID = /^daily-(\d{4}-\d{2}-\d{2})-[1-3]$/;

/** The day of a Daily Reef Level, or null for any other Level. */
export function reefDateOf(levelId: string): ReefDate | null {
  const date = LEVEL_ID.exec(levelId)?.[1];
  // Date.parse takes 31 February for 3 March in some browsers.
  return date === undefined
    ? null
    : (reefDateSchema.safeParse(date).data ?? null);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** What each of the three Levels is cut from. They get harder. */
const STAGES = [
  { from: 0, to: 6, enemies: [3, 4], parTimeBonus: 2000 },
  { from: 3, to: 9, enemies: [4, 5], parTimeBonus: 3000 },
  { from: 6, to: 12, enemies: [5, 7], parTimeBonus: 4000 },
] as const;

/** Each Act lends its seabed and music, whatever the Level is cut from. */
const LOOKS = [
  {
    act: 1,
    theme: "act1_shallows",
    musicTrack: "act1",
    words: ["Sunlit", "Shallow", "Pearly", "Drifting"],
  },
  {
    act: 2,
    theme: "act2_coral",
    musicTrack: "act2",
    words: ["Scarlet", "Ember", "Coral", "Crackling"],
  },
  {
    act: 3,
    theme: "act3_kelp",
    musicTrack: "act3",
    words: ["Tangled", "Jade", "Swaying", "Hidden"],
  },
  {
    act: 4,
    theme: "act4_abyss",
    musicTrack: "act4",
    words: ["Midnight", "Sunken", "Hollow", "Glowing"],
  },
] as const;
const PLACES = [
  "Lagoon",
  "Passage",
  "Garden",
  "Terrace",
  "Grotto",
  "Maze",
  "Basin",
  "Crossing",
] as const;

/** The seam is somewhere in the middle, so that both parts can be seen. */
const SEAMS = [3, 4, 5, 6, 7, 8] as const;
/** Any fixed number will do: it only has to be the same for everyone. */
const SHUFFLE_SEED = 1996;

type Layout = Pick<ClassicLevelDefinition, "grid" | "enemies">;
interface Splice extends Layout {
  /** The ids of the two Levels it is cut from. */
  readonly sources: readonly string[];
}

function flipRows({ grid, enemies }: Layout): Layout {
  return {
    grid: [...grid].reverse(),
    enemies: enemies.map((spawn) => ({
      ...spawn,
      y: ARENA_HEIGHT - 1 - spawn.y,
    })),
  };
}

function flipColumns({ grid, enemies }: Layout): Layout {
  return {
    grid: grid.map((row) => Array.from(row).reverse().join("")),
    enemies: enemies.map((spawn) => ({
      ...spawn,
      x: ARENA_WIDTH - 1 - spawn.x,
    })),
  };
}

/** The rows of one Level above the seam, and those of another below it. */
function splice(top: Layout, bottom: Layout, seam: number): Layout {
  const isAbove = ({ y }: EnemySpawn): boolean => y < seam;
  const lower = bottom.grid.slice(seam);
  let upper = top.grid.slice(0, seam);
  if (lower.some((row) => row.includes("P"))) {
    upper = upper.map((row) => row.replace("P", "."));
  }
  const grid = [...upper, ...lower];
  const jewels = grid.join("").split("J").length - 1;
  return {
    // Fewer than three Jewels can never fuse.
    grid:
      jewels === 3 || jewels === 4
        ? grid
        : grid.map((row) => row.replaceAll("J", "c")),
    enemies: [
      ...top.enemies.filter(isAbove),
      ...bottom.enemies.filter((spawn) => !isAbove(spawn)),
    ],
  };
}

function buildLevel(
  layout: Layout,
  stage: number,
  date: ReefDate,
  { act, theme, musicTrack }: (typeof LOOKS)[number],
  name: string,
): ClassicLevelDefinition {
  return {
    schemaVersion: 1,
    mode: "classic",
    id: `daily-${date}-${String(stage + 1)}`,
    order: stage + 1,
    act,
    theme,
    musicTrack,
    name,
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    grid: layout.grid,
    enemies: layout.enemies,
    parSeconds: 50 + 5 * layout.enemies.length,
    parTimeBonus: STAGES[stage]?.parTimeBonus ?? 0,
  };
}

/** Draws from one stream of random numbers, the same for the same seed. */
class Draws {
  private state: number;

  constructor(seed: number) {
    this.state = seed;
  }

  below(count: number): number {
    const { value, nextState } = nextInt(this.state, count);
    this.state = nextState;
    return value;
  }

  shuffled<T>(items: readonly T[]): readonly T[] {
    const rest = [...items];
    return items.flatMap(() => rest.splice(this.below(rest.length), 1));
  }
}

/**
 * Every fair splice for each stage in a fixed order. No layout is there twice. They are
 * checked as Levels of Act 2, because the first Level of Act 1 may do without special ammo.
 */
function findSplices(): readonly (readonly Splice[])[] {
  const seen = new Set<string>();
  const draws = new Draws(SHUFFLE_SEED);
  return STAGES.map(({ from, to, enemies: [fewest, most] }, stage) => {
    const pool = CLASSIC_CAMPAIGN_LEVELS.slice(from, to);
    const parts = pool.flatMap((level) =>
      [level, flipRows(level)].map((layout) => ({ level, layout })),
    );
    const layouts = parts.flatMap((top) =>
      parts
        .filter(({ level }) => level !== top.level)
        .flatMap((bottom) =>
          SEAMS.map((seam) => ({
            ...splice(top.layout, bottom.layout, seam),
            sources: [top.level.id, bottom.level.id],
          })),
        ),
    );
    return draws.shuffled(
      layouts.filter((layout) => {
        const { length } = layout.enemies;
        const keys = [layout, flipColumns(layout)].map(({ grid }) =>
          grid.join(""),
        );
        if (
          length < fewest ||
          length > most ||
          keys.some((key) => seen.has(key)) ||
          !validateLevel(buildLevel(layout, stage, "", LOOKS[1], "Splice")).ok
        ) {
          return false;
        }
        seen.add(keys[0] ?? "");
        return true;
      }),
    );
  });
}

/**
 * Three splices a day, for as many days as there are new ones for each stage. No two of
 * a day share a source while that can be helped, so that no half is seen twice.
 */
function dealDays(): readonly (readonly Layout[])[] {
  const stages = findSplices().map((splices) => [...splices]);
  const count = Math.min(...stages.map(({ length }) => length));
  return Array.from({ length: count }, () => {
    const used = new Set<string>();
    return stages.flatMap((rest) => {
      const fresh = rest.findIndex(({ sources }) =>
        sources.every((id) => !used.has(id)),
      );
      const dealt = rest.splice(Math.max(0, fresh), 1);
      for (const id of dealt.flatMap(({ sources }) => sources)) {
        used.add(id);
      }
      return dealt;
    });
  });
}

let days: readonly (readonly Layout[])[] | null = null;

export interface DailyReef {
  readonly kind: "daily";
  readonly date: ReefDate;
  readonly seed: number;
  readonly levels: readonly ClassicLevelDefinition[];
}

/**
 * Three new Levels for a day, the same for everyone. Each is spliced from two Levels of the
 * campaign, and has passed the same checks as those do. The days go through all the
 * splices one by one, so that none comes back before all have been played.
 */
export function createDailyReef(date: ReefDate): DailyReef {
  days ??= dealDays();
  const day = Math.floor(Date.parse(date) / DAY_MS);
  const seed = Number(date.replaceAll("-", ""));
  const draws = new Draws(seed);
  const looks = draws.shuffled(LOOKS);
  const places = draws.shuffled(PLACES);
  const layouts = days[((day % days.length) + days.length) % days.length];
  if (layouts === undefined) {
    throw new RangeError(`"${date}" is not a day.`);
  }
  const levels = layouts.map((layout, stage) => {
    const look = looks[stage] ?? LOOKS[0];
    const word = look.words[draws.below(look.words.length)] ?? "";
    return buildLevel(
      draws.below(2) === 0 ? layout : flipColumns(layout),
      stage,
      date,
      look,
      `${word} ${places[stage] ?? ""}`,
    );
  });
  return { kind: "daily", date, seed, levels };
}
