import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type ClassicLevelDefinition,
} from "../../src/sim/index.js";

/** Original layout where the Bubbles themselves are the maze walls (68 of 176 cells). */
export const PEARL_GARDEN: ClassicLevelDefinition = {
  schemaVersion: 1,
  mode: "classic",
  act: 1,
  id: "classic-01",
  order: 1,
  name: "Pearl Garden",
  theme: "act1_shallows",
  musicTrack: "act1",
  width: ARENA_WIDTH,
  height: ARENA_HEIGHT,
  grid: [
    "c............1..",
    "c.c.c.1..cJc.c..",
    "..c...c....c....",
    "..1.c.c..c.c.c.c",
    "..c...c..c.....c",
    "c.ccc.J..cc1cccc",
    "c...c........c.c",
    "c.ccc.cccccc.c.c",
    "c......P.c.....c",
    "c.c.ccc..c.ccc.c",
    "c.J............c",
  ],
  enemies: [
    { archetype: "urchin", x: 3, y: 0 },
    { archetype: "urchin", x: 12, y: 0 },
    { archetype: "urchin", x: 1, y: 6 },
  ],
  parSeconds: 60,
  parTimeBonus: 2000,
};
