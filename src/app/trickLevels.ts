import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type ClassicLevelDefinition,
} from "../sim/index.js";

interface TrickShotPlan {
  readonly name: string;
  /** So many pushes are enough, and fewer are not. */
  readonly pushes: number;
  /** The grid of a Level, with an `e` for each Enemy. */
  readonly map: readonly string[];
}

/** They get harder, and most show a new trick. */
const PLANS: readonly TrickShotPlan[] = [
  {
    name: "All in a Row",
    pushes: 1,
    map: [
      "................",
      "..#.#......#.#..",
      "..c..........c..",
      "..#..c....#.....",
      "...c..e...e..e..",
      ".2..........c...",
      "....##...1##....",
      "....#.....#.....",
      "...c.....c......",
      "......#..#......",
      ".......P........",
    ],
  },
  {
    name: "There and Back",
    pushes: 1,
    map: [
      "............1...",
      "...#.c..#.......",
      "................",
      "................",
      ".......##.......",
      "......#..#.c....",
      ".e...1....e.....",
      "..#...#..#...#..",
      ".c.....##....c..",
      "..c.......c.....",
      "......P.........",
    ],
  },
  {
    name: "Round the Corner",
    pushes: 2,
    map: [
      "..c......2......",
      "..#...........#.",
      "................",
      "....#......#....",
      "...#.....c..#...",
      "...#..c.e...e...",
      "c..c...........e",
      "................",
      "...........c...e",
      "..#....c......#.",
      "............P.c.",
    ],
  },
  {
    name: "Special Delivery",
    pushes: 1,
    map: [
      "................",
      "P...............",
      "..#..........#..",
      ".c#....dee.e.#..",
      "#..........ec.#.",
      ".c.....##.......",
      ".......##c......",
      "..#.#..cc..#.#..",
      "....#.#d...##...",
      "................",
      "................",
    ],
  },
  {
    name: "Slow Burn",
    pushes: 1,
    map: [
      "................",
      "................",
      "................",
      "..........1..d..",
      "....#........#..",
      "#.....#P.#.....#",
      "......#..#...c..",
      "...#.....c..#...",
      "...#..e.....#...",
      "....ede...2.....",
      "....ec........2.",
    ],
  },
  {
    name: "Two Charges",
    pushes: 2,
    map: [
      "#.........eee..#",
      "....c.....e.....",
      "................",
      "......e...D.....",
      "e...c......d.d..",
      "e.#...........#.",
      "c......##.....c.",
      "...#..#...#..#..",
      "...#.1......#...",
      "..P.............",
      "................",
    ],
  },
  {
    name: "Treasure Corner",
    pushes: 3,
    map: [
      "J...............",
      "...c..#2.##.....",
      ".........P..Jee.",
      "................",
      "................",
      "...........1....",
      "................",
      "e.J..........e..",
      "...#....#..##...",
      "......#e.#......",
      "...c...#.c..#...",
    ],
  },
  {
    name: "Spring Cleaning",
    pushes: 3,
    map: [
      "................",
      "................",
      "..1.....ce....e.",
      ".e..2...........",
      "..e......D......",
      "#.....#..#....P#",
      "....#......#....",
      ".......#..#.....",
      "e......####.....",
      "de....e...ec....",
      ".......c..c.c...",
    ],
  },
  {
    name: "The Long Way Round",
    pushes: 3,
    map: [
      "..e.e..........e",
      "...2...##.......",
      "..e......c....c.",
      "....#......#....",
      "...#.....#......",
      "................",
      ".....c..ce....e.",
      "..c.........c...",
      "....#P..#.......",
      ".#1......2....#.",
      "................",
    ],
  },
  {
    name: "String of Pearls",
    pushes: 4,
    map: [
      "......c.........",
      ".J..............",
      "......#..#......",
      "e...............",
      "...e..eJ.....e..",
      "#c.............#",
      "22.e..#..#...J.1",
      "................",
      "......d.........",
      "..P...###....e..",
      ".............c..",
    ],
  },
];

/** Every Act lends its seabed and music to some of them. */
const LOOKS = [
  { act: 1, theme: "act1_shallows", musicTrack: "act1" },
  { act: 2, theme: "act2_coral", musicTrack: "act2" },
  { act: 3, theme: "act3_kelp", musicTrack: "act3" },
  { act: 4, theme: "act4_abyss", musicTrack: "act4" },
] as const;

const ID_PREFIX = "trick-";

function buildLevel(
  { name, map }: TrickShotPlan,
  index: number,
): ClassicLevelDefinition {
  const look = LOOKS[Math.floor((index * LOOKS.length) / PLANS.length)];
  return {
    schemaVersion: 1,
    mode: "classic",
    id: `${ID_PREFIX}${String(index + 1).padStart(2, "0")}`,
    order: index + 1,
    ...(look ?? LOOKS[0]),
    name,
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    grid: map.map((row) => row.replaceAll("e", ".")),
    enemies: map.flatMap((row, y) =>
      Array.from(row).flatMap((char, x) =>
        char === "e" ? [{ archetype: "urchin" as const, x, y }] : [],
      ),
    ),
    // There is time to think: without a bonus no clock is shown, and it never runs low.
    parSeconds: 86_400,
    parTimeBonus: 0,
    rulesOverrides: {
      // The Enemies hold still, so that the same shot always does the same. They need five
      // minutes for a thirtieth of a cell. Any slower, and they would count as standing at
      // a crossing and choose a new way on every Tick.
      urchinSpeed: 0.0001,
      maxActiveDrifters: 0,
      readyTicks: 60,
      // Longer than a miss is shown, so that Pip is not back before the next try.
      playerDyingTicks: 90,
    },
  };
}

export const TRICK_LEVELS: readonly ClassicLevelDefinition[] =
  PLANS.map(buildLevel);

export interface TrickCourse {
  readonly kind: "tricks";
  readonly seed: number;
  readonly levels: readonly ClassicLevelDefinition[];
}

/** All Trick Shots in one Run. Nothing in them is random. */
export const TRICK_COURSE: TrickCourse = {
  kind: "tricks",
  seed: 1,
  levels: TRICK_LEVELS,
};

/** With how many pushes a Trick Shot has to be solved, or null for any other Level. */
export function trickPushesOf(levelId: string): number | null {
  const index = TRICK_LEVELS.findIndex(({ id }) => id === levelId);
  return PLANS[index]?.pushes ?? null;
}
