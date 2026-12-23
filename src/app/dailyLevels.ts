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

const LEVEL_ID = /^daily-(\d{4}-\d{2}-\d{2})-[1-3]$/;

/** The day of a Daily Reef Level, or null for any other Level. */
export function reefDateOf(levelId: string): ReefDate | null {
  return LEVEL_ID.exec(levelId)?.[1] ?? null;
}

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

/** The seam is somewhere in the middle, so that both halves can be seen. */
const FIRST_SEAM = 4;
const SEAMS = 4;
const MAX_TRIES = 500;

type Layout = Pick<ClassicLevelDefinition, "grid" | "enemies">;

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

export interface DailyReef {
  readonly date: ReefDate;
  readonly seed: number;
  readonly levels: readonly ClassicLevelDefinition[];
}

/**
 * Three new Levels for a day, the same for everyone. Each is spliced from two Levels of the
 * campaign, and has to pass the same checks as those do.
 */
export function createDailyReef(date: ReefDate): DailyReef {
  const seed = Number(date.replaceAll("-", ""));
  let state = seed;
  const draw = (count: number): number => {
    const { value, nextState } = nextInt(state, count);
    state = nextState;
    return value;
  };
  const pick = <T>(items: readonly T[]): T => {
    const item = items[draw(items.length)];
    if (item === undefined) {
      throw new RangeError("Cannot pick from an empty list.");
    }
    return item;
  };
  const looks = [...LOOKS];

  const createLevel = (
    {
      from,
      to,
      enemies: [fewest, most],
      parTimeBonus,
    }: (typeof STAGES)[number],
    index: number,
  ): ClassicLevelDefinition => {
    const pool = CLASSIC_CAMPAIGN_LEVELS.slice(from, to);
    const look = pick(looks);
    looks.splice(looks.indexOf(look), 1);
    const name = `${pick(look.words)} ${pick(PLACES)}`;
    for (let i = 0; i < MAX_TRIES; i += 1) {
      const top = pick(pool);
      const bottom = pick(pool.filter((level) => level !== top));
      const spliced = splice(
        draw(2) === 0 ? top : flipRows(top),
        draw(2) === 0 ? bottom : flipRows(bottom),
        FIRST_SEAM + draw(SEAMS),
      );
      const { grid, enemies } = draw(2) === 0 ? spliced : flipColumns(spliced);
      const level: ClassicLevelDefinition = {
        schemaVersion: 1,
        mode: "classic",
        id: `daily-${date}-${String(index + 1)}`,
        order: index + 1,
        act: look.act,
        theme: look.theme,
        musicTrack: look.musicTrack,
        name,
        width: ARENA_WIDTH,
        height: ARENA_HEIGHT,
        grid,
        enemies,
        parSeconds: 50 + 5 * enemies.length,
        parTimeBonus,
      };
      if (
        enemies.length >= fewest &&
        enemies.length <= most &&
        validateLevel(level).ok
      ) {
        return level;
      }
    }
    throw new Error(`No Level found for the Daily Reef of ${date}.`);
  };
  return { date, seed, levels: STAGES.map(createLevel) };
}
