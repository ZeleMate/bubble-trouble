import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type ClassicLevelDefinition,
} from "../../src/sim/index.js";

/** Original layout where the Bubbles themselves are the maze walls (91 of 195 cells). */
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
    "ccccc...ccccccc",
    "c...........1..",
    "c.c.c.1.cJc.c..",
    "..c...c...c....",
    "..1.c.c.c.c.c.c",
    "..c...c.c.....c",
    "c.ccc.J.cc1cccc",
    "c...c.......c.c",
    "c.ccc.ccccc.c.c",
    "c......Pc.....c",
    "c.c.ccc.c.ccc.c",
    "c.J...........c",
    "ccccccc...ccccc",
  ],
  enemies: [
    { archetype: "urchin", x: 3, y: 1 },
    { archetype: "urchin", x: 11, y: 1 },
    { archetype: "urchin", x: 1, y: 7 },
  ],
  parSeconds: 60,
  parTimeBonus: 2000,
};
