# 04 — Level Schema, Validator Invariants & Campaign Blueprints

Authoritative specification for all 15 authored **Levels** (`12` Classic across `4` **Acts** + `3` **Showcase** **Arenas**), the reconciled discriminated `LevelDefinition` schema, `BossConfig`, and `validateLevel()` structural invariants. Resolved in [Specify clean-room classic gameplay mechanics, original identity, and campaign structure](https://github.com/ZeleMate/bubble-trouble/issues/6), [Design level-by-level layouts for the 12 classic levels and 3 showcase arenas](https://github.com/ZeleMate/bubble-trouble/issues/13), and Ticket `#19`.

---

## 1. Reconciled Discriminated `LevelDefinition` & `BossConfig` Schemas

To maintain clean `exactOptionalPropertyTypes` ergonomics and decouple visual/audio theme selection from `mode + order`, `LevelDefinition` is a discriminated union on `mode`:

```typescript
export type LevelTheme =
  | "act1_shallows"
  | "act2_coral"
  | "act3_kelp"
  | "act4_abyss"
  | "showcase_biolum"
  | "showcase_volcanic";

export type MusicTrackId = "act1" | "act2" | "act3" | "act4" | "kraken";

export interface EnemySpawn {
  readonly archetype: "urchin" | "crab" | "squid" | "jelly";
  readonly x: number;
  readonly y: number;
  readonly spawnDelayTicks?: number; // default 0
}

interface LevelDefinitionBase {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly order: number;
  readonly name: string;
  readonly theme: LevelTheme;
  readonly musicTrack: MusicTrackId;
  readonly width: 16;
  readonly height: 11;
  readonly grid: readonly string[]; // 11 rows × 16 chars: . # c 1 2 3 d D J P
  readonly enemies: readonly EnemySpawn[];
  readonly parSeconds: number;
  readonly parTimeBonus: number;
  readonly rulesOverrides?: Partial<RulesConfig>;
}

export interface ClassicLevelDefinition extends LevelDefinitionBase {
  readonly mode: "classic";
  readonly act: 1 | 2 | 3 | 4;
}

export interface ShowcaseLevelDefinition extends LevelDefinitionBase {
  readonly mode: "showcase";
  readonly currentGrid?: readonly string[]; // 11 rows × 16 chars: . ^ v < >
  readonly boss?: BossConfig;
}

export type LevelDefinition = ClassicLevelDefinition | ShowcaseLevelDefinition;
```

### `BossConfig` (`showcase-03` **Abyssal Kraken**)

```typescript
export type SlamPattern =
  | "single_cardinal"
  | "double_perpendicular"
  | "triple_aimed";

export interface BossPhaseConfig {
  readonly phase: 1 | 2 | 3;
  readonly currentGrid: readonly string[];
  readonly slamIntervalTicks: number;
  readonly slamPattern: SlamPattern;
  readonly ammoPool: readonly ("bounce1" | "bounce2" | "bounce3" | "dynamite_std" | "dynamite_super")[];
  readonly minionWave: readonly EnemySpawn[];
}

export interface BossConfig {
  readonly kind: "abyssal_kraken";
  readonly anchorX: number; // 6
  readonly anchorY: number; // 4
  readonly width: number;   // 3 (occupies x: 6..8, y: 4..6)
  readonly height: number;  // 3
  readonly maxHp: 3;
  readonly shieldTicks: 60;
  readonly slamTelegraphTicks: 60;
  readonly slamLanes: {
    readonly N: readonly { readonly x: number; readonly y: number }[];
    readonly S: readonly { readonly x: number; readonly y: number }[];
    readonly W: readonly { readonly x: number; readonly y: number }[];
    readonly E: readonly { readonly x: number; readonly y: number }[];
  };
  readonly ammoSpawners: readonly { readonly x: number; readonly y: number }[];
  readonly minActiveAmmo: 4;
  readonly refillIntervalTicks: 180;
  readonly emergencyRefillTicks: 60;
  readonly phases: readonly [BossPhaseConfig, BossPhaseConfig, BossPhaseConfig];
}
```

- **Grid Hygiene**: On `showcase-03`, tiles under the **Abyssal Kraken** `3 × 3` footprint and `ammoSpawners` remain open floor `.` in `grid`.

---

## 2. `validateLevel()` Structural & Fairness Invariants

Every authored and property-generated `LevelDefinition` is verified by Zod schema parsing plus pure structural `validateLevel(level)` checks:

1. **Exact Dimensions & Legend**: `grid` has exact dimensions `16 × 11` (`width: 16`, `height: 11`); contains only `. # c 1 2 3 d D J P`; contains **exactly one `P`**.
2. **Valid Enemy & Jewel Counts**: All `enemies` sit in-bounds on open `.` tiles (never overlapping `#`, `P`, or boss footprint); `Jewel` count is in `{0, 3, 4}`.
3. **Graph Reachability**: BFS from `P` (blocking on `#` and any boss footprint, ignoring pushable **Bubbles**) reaches every initial and delayed **Enemy** spawn cell.
4. **Fair Start Buffer**:
   - Every initial (`spawnDelayTicks === 0` or omitted) **Enemy** starts at Manhattan distance `≥ 4` from `P`.
   - Initial **Ink Squids** have zero unobstructed cardinal line-of-sight onto `P` at **Tick** `0`.
   - `P` has `≥ 2` orthogonally adjacent open `.` tiles.
5. **Anti-Starvation Ammo Floor**: Classic **Levels** and `showcase-01`/`showcase-02` have `pushableBubbles ≥ 3 × totalEnemies`, with `≥ 1` Bounce **Bubble** (`1`/`2`/`3`) or **Dynamite** (`d`/`D`) starting at `classic-02`.
6. **Jewel Playability**: Initial **Jewels** are never already `3`-contiguous at **Tick** `0`, and every **Jewel** is pushable along at least one unobstructed cardinal axis.
7. **Showcase Geometry Hygiene**: Every `currentGrid` matches `16 × 11` (`. ^ v < >`) with zero arrows on `#` walls or inside the **Abyssal Kraken** `3 × 3` footprint; `boss` footprint, `ammoSpawners`, `slamLanes`, and `minionWave` spawns sit on valid, reachable floor tiles clear of `#` and `P`.

---

## 3. Campaign Pacing, Par Schedule & `rulesOverrides`

- **Per-Act Structure**: Each Classic **Act** follows **Teach → Twist → Act Exam**, balancing symmetric ricochet **Arenas** with asymmetric tactical layouts.
- **Dense Bubble Mazes** ([ADR 0008](../decisions/0008-sixteen-by-eleven-arena-and-bubble-mazes.md)): Redrawn Classic **Levels** (Acts 1 and 2 so far) build their rooms and corridors from **Bubbles** of any kind: `62–88` of the `176` cells, no `#` walls, and open floor from `P` to every **Enemy** spawn. Bounce **Bubbles** are the lasting walls, since a blocked push can't pop them. Acts 3 and 4 keep their trimmed layouts until they are redrawn.
- **Enemy Count Curve**: Act 1 (`3 → 4 → 4`), Act 2 (`4 → 5 → 5`), Act 3 (`5 → 6 → 6`), Act 4 (`6 → 7 → 8`).
- **Reinforcements (`spawnDelayTicks > 0`)**: None in Act 1; `1–2` incubating waves (`540–900` **Ticks**) from `classic-05` through `classic-12` and `showcase-01`/`showcase-02`.
- **Jewel Fusion Cadence**: `3` **Jewels** on `classic-07`, `classic-09`, `showcase-02`; `4` **Jewels** on `classic-10`, `classic-12`.
- **Par Schedule**:
  - Act 1: `60 / 65 / 70 s` (`parTimeBonus: 2,000`)
  - Act 2: `70 / 75 / 80 s` (`parTimeBonus: 3,000`)
  - Act 3: `75 / 80 / 85 s` (`parTimeBonus: 4,000`)
  - Act 4: `80 / 85 / 90 s` (`parTimeBonus: 5,000`)
  - Showcase 1–3: `75 s / 4,000`, `85 s / 5,000`, `120 s / 7,500`
- **`rulesOverrides` Policy**: Empty `{}` on `classic-01`–`classic-12`, `showcase-01`, and `showcase-02`. `showcase-03` sets `{ drifterSpawnTicks: 600 }`.

---

## 4. Classic Campaign Blueprints (`classic-01` – `classic-12`)

Legend: `.` floor, `#` reef wall, `c` Clear (`0`), `1` Blue (`1`), `2` Purple (`2`), `3` Gold (`3`), `d` Standard **Dynamite**, `D` Super **Dynamite**, `J` **Jewel**, `P` **Pip**.

### Act 1 — Sunlit Shallows (`theme: "act1_shallows"`, `musicTrack: "act1"`, `parTimeBonus: 2000`)

**`classic-01` — Tidepool Warmup** (`act: 1, order: 1, parSeconds: 60`)
- Enemies (3): `urchin (7,4)`, `urchin (1,2)`, `urchin (14,2)`

```text
..c...c..c...c..
.cccc.ccc.ccc.c.
................
cc.ccc.cc.ccc.cc
....c......c....
.ccc.cccccc.ccc.
......c..c......
cc.cc.c.cc.cc.cc
................
c.ccc.c...cc.cc.
.c..c..P..c..c..
```

**`classic-02` — Reef Ricochet** (`act: 1, order: 2, parSeconds: 65`)
- Enemies (4): `urchin (0,0)`, `urchin (15,10)`, `urchin (1,5)`, `urchin (14,5)`

```text
...............1
.11c11c..c11c11.
.1............1.
.c.1c11cc11c1.c.
.1.c........c.1.
.....cc.Pcc.....
.1.c........c.1.
.c.1c11cc11c1.c.
.1............1.
.11c11c..c11c11.
1...............
```

**`classic-03` — Shoal Crossing** (`act: 1, order: 3, parSeconds: 70`)
- Enemies (4): `urchin (7,0)`, `urchin (0,5)`, `urchin (15,5)`, `urchin (7,2)`

```text
.cc..11..1c..cc.
.cc..1c..cc..c1.
................
c..1c..cc..c1..c
1..cc..1c..cc..1
................
.c1..cc..1c..cc.
.cc..c1..cc..1c.
.......P........
c..cc..1c..c1..c
1..c1..cc..cc..1
```

### Act 2 — Coral Canyons (`theme: "act2_coral"`, `musicTrack: "act2"`, `parTimeBonus: 3000`)

**`classic-04` — Claw Corridor** (`act: 2, order: 1, parSeconds: 70`)
- Enemies (4): `urchin (0,0)`, `urchin (15,0)`, `crab (4,5)`, `crab (11,5)`

```text
..c..........c..
c.c..2.cc.2..c.c
..1..c.cc.c..1..
c.c..c....c..c.c
..c..1.2..1..c..
c.c..cc..cc..c.c
..c..c..2.c..c..
c.c..1....1..c.c
..1..c.cc.c..1..
c.c..c.P..c..c.c
c....c1..1c....c
```

**`classic-05` — Powder Keg Reef** (`act: 2, order: 2, parSeconds: 75`)
- Enemies (5): `urchin (2,0)`, `urchin (13,0)`, `crab (1,6)`, `crab (14,6)`, `crab (7,3) @600t`

```text
....c..11..c....
.1...c.c.c.c.1.c
ccc.c.c.c.c..cc.
..c..........c..
.c.c.2.d...2.c..
..cc1.c.c.1.ccc.
....c..d..c.....
..c..........c..
cc.c.c...c.c...c
cc..c.c.c.c.c.c.
c.c.c..P..c..c.c
```

**`classic-06` — Pincer Citadel** (`act: 2, order: 3, parSeconds: 80`)
- Enemies (5): `urchin (8,0)`, `crab (0,3)`, `crab (15,3)`, `crab (7,4)`, `crab (7,6) @720t`

```text
.c.c........c.c.
.c2c.c2..2c.c2c.
.c....c..c....c.
.cdc..cccc..cdc.
....c.c..c.c....
c..............c
....c.c..c.c....
.cdc..cccc..cdc.
.c....c..c....c.
.c2c.c2..2c.c2c.
..c....P.....c..
```

### Act 3 — Kelp Trenches (`theme: "act3_kelp"`, `musicTrack: "act3"`, `parTimeBonus: 4000`)

**`classic-07` — Emerald Vault** (`act: 3, order: 1, parSeconds: 75`, 3 **Jewels**)
- Enemies (5): `urchin (7,0)`, `urchin (1,5)`, `crab (14,5)`, `squid (14,2)`, `crab (1,2) @660t`

```text
..c..#....#..c..
..J..1....1..J..
..#..........#..
....c..3...c....
.#..2......2..#.
....c..J...c....
.#..1......1..#.
....c..3...c....
..#..........#..
..c....P.....c..
.....#....#.....
```

**`classic-08` — Inky Switchback** (`act: 3, order: 2, parSeconds: 80`)
- Enemies (6): `urchin (7,0)`, `crab (1,3)`, `crab (14,7)`, `squid (10,0)`, `squid (2,8)`, `squid (7,2) @780t`

```text
.###..1....c..#.
...c..#...2...#.
.1...d...#..3...
...##....c..##..
.c....D....1..c.
...#..2...#.....
.c..1....D....c.
..##..c....##...
...3..#...d...1.
.#...2...#..P...
.#..c....1..###.
```

**`classic-09` — Sunken Reliquary** (`act: 3, order: 3, parSeconds: 85`, 3 **Jewels**)
- Enemies (6): `crab (0,1)`, `crab (15,1)`, `squid (5,4)`, `squid (10,4)`, `crab (0,6) @540t`, `squid (15,6) @900t`

```text
.#..c..3...c..#.
...1..dd....1...
.##.#..J...#.##.
..c...2..2...c..
...#........#...
..J..D.c..D..J..
...#........#...
..c...2..c...c..
.##.#......#.##.
...1...P....1...
.#..c..3...c..#.
```

### Act 4 — Abyssal Reef (`theme: "act4_abyss"`, `musicTrack: "act4"`, `parTimeBonus: 5000`)

**`classic-10` — Spark Spiral** (`act: 4, order: 1, parSeconds: 80`, 4 **Jewels**)
- Enemies (6): `urchin (7,0)`, `crab (0,2)`, `crab (15,8)`, `squid (14,1)`, `jelly (1,7)`, `jelly (14,3) @720t`

```text
..c..1....2..c..
..#..J.#....##..
..#....c...J....
....2..d...1....
.c..#......#..c.
....c..3...c....
.c..#......#..c.
....1..d...2....
....J..c.....#..
..##...#...J.#..
..c..2.P..1..c..
```

**`classic-11` — Maelstrom Columns** (`act: 4, order: 2, parSeconds: 85`)
- Enemies (7): `crab (0,1)`, `squid (14,1)`, `squid (1,7)`, `jelly (7,1)`, `jelly (14,6)`, `crab (2,4) @540t`, `jelly (14,3) @840t`

```text
.#..c..3...1..#.
...2..#...#..c..
.c..d....2...d..
..#...c...#..1..
...1..D...c...3.
.#..c..#...2..#.
.3...c...D..1...
..1..#...c...#..
..d...2....d..c.
..c..#...#..2...
.#..1..P...c..#.
```

**`classic-12` — Crown of the Abyss** (`act: 4, order: 3, parSeconds: 90`, 4 **Jewels**)
- Enemies (8): `urchin (8,0)`, `crab (0,2)`, `crab (15,2)`, `squid (4,4)`, `squid (11,4)`, `jelly (7,5)`, `jelly (0,8) @600t`, `jelly (15,8) @900t`

```text
.#..c..3...c..#.
..J..1.#..1..J..
..#..d....d..#..
.c..2..D...2..c.
...#..c..c..#...
..1..3....3..1..
...#..c..c..#...
.c..2..D...2..c.
..#..........#..
..J..c.P..c..J..
.#..c..1...c..#.
```

---

## 5. Showcase Level Blueprints (`showcase-01` – `showcase-03`)

**`showcase-01` — Sunbeam Slipstream** (`mode: "showcase", order: 1, theme: "act1_shallows", musicTrack: "act1", parSeconds: 75, parTimeBonus: 4000`)
- Enemies (5): `urchin (5,0)`, `urchin (10,0)`, `crab (1,5)`, `crab (14,5)`, `squid (7,1) @660t`
- `grid`:

```text
..c....1.....c..
..##..c..c..##..
..#..2....2..#..
....1..#...1....
.c...d....d...c.
....2..3...2....
.c...1....1...c.
....c..#...c....
..#..........#..
..##...P....##..
..c....3.....c..
```

- `currentGrid`:

```text
.>>>>>>>>>>>>>v.
.^............v.
.^...>>>>>v...v.
.^...^....v...v.
.^...^....v...v.
.^...^....v...v.
.^...^....v...v.
.^...^....v...v.
.^...^<<<<<...v.
.^............v.
.^<<<<<<<<<<<<<.
```

**`showcase-02` — Bioluminescent Rift** (`mode: "showcase", order: 2, theme: "showcase_biolum", musicTrack: "act3", parSeconds: 85, parTimeBonus: 5000`, 3 **Jewels**)
- Enemies (6): `crab (0,1)`, `squid (14,1)`, `squid (1,7)`, `jelly (8,0)`, `crab (15,7) @540t`, `jelly (7,5) @840t`
- `grid`:

```text
.#..c..3...c..#.
...1..#..#..1...
.c..J..d...J..c.
..#...2..2...#..
...d..D..D..d...
..c...#..#...c..
...1..J..c..1...
..#...2..2...#..
.c....3..c....c.
...c...P....c...
.#....1..c....#.
```

- `currentGrid`:

```text
....v......^....
....v......^....
....v......^....
....v......^....
..>>>......<<<..
....v......^....
..>>>......<<<..
....v......^....
....v......^....
....v......^....
....v......^....
```

**`showcase-03` — Caldera of the Abyssal Kraken** (`mode: "showcase", order: 3, theme: "showcase_volcanic", musicTrack: "kraken", parSeconds: 120, parTimeBonus: 7500`, `rulesOverrides: { drifterSpawnTicks: 600 }`)
- Initial Enemies (2): `urchin (2,2)`, `urchin (12,2)`
- `boss`: `kind: "abyssal_kraken"`, `anchorX: 6`, `anchorY: 4`, `width: 3`, `height: 3` (`x: 6..8, y: 4..6`), `maxHp: 3`, `shieldTicks: 60`, `slamTelegraphTicks: 60`
  - `slamLanes`: N `[(7,1),(7,2),(7,3)]`, S `[(7,7),(7,8),(7,9)]`, W `[(3,5),(4,5),(5,5)]`, E `[(9,5),(10,5),(11,5)]`
  - `ammoSpawners`: `(4,2)`, `(10,2)`, `(4,8)`, `(10,8)` (`minActiveAmmo: 4`, `refillIntervalTicks: 180`, `emergencyRefillTicks: 60`)
  - **Phase 1 (3 HP)**: `slamIntervalTicks: 240`, `slamPattern: "single_cardinal"`, `ammoPool: ["bounce1", "bounce1", "bounce2", "dynamite_std"]`, `minionWave: []`
  - **Phase 2 (2 HP)**: `slamIntervalTicks: 210`, `slamPattern: "double_perpendicular"`, `ammoPool: ["bounce2", "bounce2", "dynamite_std", "dynamite_std"]`, `minionWave: [crab (2,8) @60t, crab (12,8) @60t]`
  - **Phase 3 (1 HP)**: `slamIntervalTicks: 180`, `slamPattern: "triple_aimed"`, `ammoPool: ["bounce3", "bounce3", "dynamite_std", "dynamite_super"]`, `minionWave: [squid (2,2) @60t, jelly (12,8) @60t]`
- `grid`:

```text
................
................
.....1...1......
..2.........2...
................
................
................
..d.........d...
................
................
.......P........
```

- **Phase 1 `currentGrid`** (Clockwise + 4 cardinal inward injectors):

```text
................
.>>>>>>v>>>>>>v.
.^............v.
.^............v.
.^............v.
.>............<.
.^............v.
.^............v.
.^............v.
.^<<<<<^<<<<<<<.
................
```

- **Phase 2 `currentGrid`** (Counter-clockwise reversal + 4 cardinal inward injectors):

```text
................
.v<<<<<v<<<<<<<.
.v............^.
.v............^.
.v............^.
.>............<.
.v............^.
.v............^.
.v............^.
.>>>>>>^>>>>>>^.
................
```

- **Phase 3 `currentGrid`** (Converging rim currents + inner flank injectors into Kraken shell):

```text
................
.>>>>>>v<<<<<<<.
.^............^.
..>>>>v.v<<<<...
................
.>............<.
................
..>>>>^.^<<<<...
.v............v.
.>>>>>>^<<<<<<<.
................
```
