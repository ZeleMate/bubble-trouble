# 01 — Simulation Core & Gameplay Mechanics

Authoritative specification for `src/sim/`, covering pure state transitions, locked 60 Hz physics, Classic mechanics, **Enemy** AI, **Showcase** opt-in extensions, and `SimEvent` contracts. See [ADR 0004](../decisions/0004-pure-simulation-architecture-and-seams.md) and [ADR 0005](../decisions/0005-modern-webgpu-renderer-and-showcase-extensions.md) for architectural rationales.

---

## 1. Pure Simulation Interface & `InputController` Seam

`src/sim/` exposes a synchronous, deterministic state-transition **Module**:

```typescript
export type CardinalDir = "up" | "down" | "left" | "right";

export interface Intent {
  readonly move: CardinalDir | null;
  readonly push: boolean;
}

export type PollIntentResult =
  | { readonly kind: "intent"; readonly intent: Intent }
  | { readonly kind: "waiting" };

export interface InputController {
  pollIntent(state: Readonly<RunState>, tick: number): PollIntentResult;
  start?(state: Readonly<RunState>): void;
  dispose?(): void;
}

export interface StepResult {
  readonly state: RunState;
  readonly events: readonly SimEvent[];
}

export function createInitialRunState(
  levels: readonly LevelDefinition[],
  options: {
    readonly mode: "classic" | "showcase";
    readonly seed: number;
    readonly startLevelIndex?: number;
    readonly rulesOverrides?: Partial<RulesConfig>;
  },
): RunState;

export function stepSimulation(
  state: Readonly<RunState>,
  intent: Intent,
): StepResult;
```

### Purity & Determinism Rules

- **Zero Browser/Node Globals**: No `DOM`, `window`, `performance.now()`, `Date.now()`, `Math.random()`, `Math.sin`/`cos`, or `crypto` inside `src/sim/`.
- **Seeded PRNG**: All simulation randomness draws from a serializable 32-bit PRNG state stored inside `RunState` (e.g., `mulberry32` / `xorshift32` over unsigned 32-bit integers).
- **Copy-on-Write Snapshots**: `stepSimulation` treats `state` as readonly and returns a new `RunState` plus `SimEvent[]` emitted during that **Tick**.
- **60 Hz Clock**: `dt = 1 / 60` s, integer `tick` counter starting at `0`. `src/app/` drives `stepSimulation` with a `requestAnimationFrame` fixed-timestep accumulator (clamped frame delta spiral-of-death guard) passing `{ prevState, currState, alpha, events }` to `Renderer`.

---

## 2. `RunState` & `ArenaState` Ownership

`RunState` owns all simulation and progression state across a **Run**:

- **`mode`**: `"classic" | "showcase"`
- **`phase`**: `"ready" | "playing" | "player_dying" | "level_clear" | "run_won" | "game_over"`
- **`rulesVersion`**: Semantic/integer version string (bumped whenever simulation rules change **Replay** hashes)
- **`levelIndex` / `levelId`**: Current index and ID within the loaded campaign roster
- **`score`**, **`lives`** (`3` initial), **`nextExtraLifeScore`** (`10_000` → `40_000` → `+40_000` increments)
- **`bonusMultiplier`**: `1 | 2 | 3 | 4 | 5` (persistent across **Levels**, resets to `1` on life loss)
- **`pearlProgress`**: Collected bitmask/letters of `P-E-A-R-L` (persists across deaths and **Levels**; resets on completing all 5)
- **`rngState`**: Current 32-bit PRNG seed state
- **`tick`**: Monotonic global **Run** **Tick** counter
- **`phaseTicksRemaining`**: Countdown for `ready`, `player_dying`, and `level_clear` transitions
- **`arena`**: `ArenaState` containing:
  - `width: 16`, `height: 11` (interior playable cells; `18 × 13` rendered with 1-tile outer reef wall)
  - `walls`: Static `#` reef wall grid (`boolean[][]` or bitset)
  - `pip`: `{ x, y, facing, alive, invulnTicks, invisTicks, pushCooldownTicks, pushBufferTicks, pushBufferedDir }`
  - `bubbles`: Resting grid cells (`0..15 × 0..10`) and active sliding `Bubble` entities (`entityId`, kind, `remainingBounces`, position, `dir`, `launchGraceTicks`, `startMultiplier`, `slideKills`, `currentDeflections`, `fuseTicksRemaining?`)
  - `enemies`: Active/incubating/trapped `Enemy` entities (`entityId`, `archetype`, `state`, position, `dir`, `stateTicks`, `cooldownTicks`, `pushTarget?`)
  - `inkTraps`: Active **Ink Trap** projectiles (`entityId`, position, `dir`, `hasBounced`, `ownerId`)
  - `drifters`: Active floating **Drifter** bonuses (`entityId`, `kind`, position, `spawnTick`)
  - `explosions`: Active lethal blast tiles (`x`, `y`, `ticksRemaining`)
  - `levelTicksRemaining` / `parTicks`: Decaying time bonus clock
  - **Showcase opt-in fields** (omitted/inactive on Classic **Levels**): `currentGrid`, `boss` (**Abyssal Kraken** `hp`, `phase`, `shieldTicks`, `slamState`, `ammoSpawnTimers`)

---

## 3. Deterministic 9-Pass Tick Pipeline

Every **Tick** executes these passes in exact order, breaking simultaneous entity ties by ascending `entityId`:

1. **`applyPlayerIntent`**: Buffers directional/push **Intent** (`pushBufferTicks = 6`), checks **Pip** push eligibility (`pushCooldownTicks === 0`, `pushAlignTolerance = 0.38`), applies blocked-push rules or launches a sliding **Bubble** (`launchGraceTicks = 6`, `startMultiplier = state.bonusMultiplier`), and applies `pipSpeed` (`5.0` tiles/s) with smooth corner-assist (`0.35` tiles).
2. **`tickEnemyAI`**: Updates incubation timers, trapped timers (`360` **Ticks**), **Pinch Crab** / **Volt Jelly** push telegraphs and triggers, **Ink Squid** spit windups (`24` **Ticks**), and tile-center directional choices via the seeded PRNG.
3. **`moveActors`**: Advances **Pip**, active **Enemies**, and **Current** swimmer drift (`1.2` tiles/s on **Showcase** **Levels**), snapping within `cornerSnapWindow` via smooth lane gliding.
4. **`advanceProjectiles`**: Advances sliding **Bubbles** (`12.0` tiles/s) and **Ink Traps** (`6.0` tiles/s) using swept 1D axis checks, handling wall/resting-**Bubble** rebounds (`180°`), **Current** `90°` deflections (max `8`, ignoring `180°` opposing currents), head-on meetings, and ascending `entityId` perpendicular crossings.
5. **`resolveCollisions`**: Evaluates sliding **Bubble** → **Enemy**/**Pip**/**Dynamite**/**Abyssal Kraken** impacts, **Pip** → **Enemy**/**Ink Trap**/**Drifter**/**Tentacle Slam** overlaps, and **Jewel** resting adjacency (**Jewel Fusion**).
6. **`tickFusesAndExplosions`**: Decrements lit **Dynamite** fuses (`90` **Ticks**), triggers staggered `10`-**Tick** chain cascades across blasts, expires `12`-**Tick** blast tiles, and resolves **Abyssal Kraken** blast damage / **Tentacle Slam** telegraphs & strikes.
7. **`tickDriftersAndTimers`**: Spawns/advances **Drifters** (`720` **Ticks**, `1.8` tiles/s), decrements invulnerability (`120` **Ticks**), **Invisibility** (`480` **Ticks**), **Abyssal Kraken** phase shields (`60` **Ticks**), and round-robin ammo spawners.
8. **`evaluateOutcome`**: Checks **Level** clear (all **Enemies** eliminated or **Abyssal Kraken** `hp === 0`), **Pip** death (`player_dying` `60` **Ticks**, respawn via deterministic N/E/S/W BFS vs. `game_over`), campaign completion (`run_won`), and `10k`/`40k`/`+40k` extra-life milestones.
9. **`advanceClock`**: Increments `tick`, decrements `parTicks` / `phaseTicksRemaining`, and returns `{ state, events }`.

---

## 4. Locked 60 Hz `RulesConfig` Constants

Constants validated in [Specify clean-room classic gameplay mechanics, original identity, and campaign structure](https://github.com/ZeleMate/bubble-trouble/issues/6) and [Prototype push, bounce, and crush game feel](https://github.com/ZeleMate/bubble-trouble/issues/10), with `playerDyingTicks: 60` reconciled in Ticket `#19`:

| Parameter | Locked Value | Notes |
|---|---|---|
| `tickRateHz` | `60` | Fixed `dt = 1/60` s |
| `pipSpeed` | `5.0` tiles/s | Controllable in `16 × 11` lanes and fair against `12.0` rebounds |
| `bubbleSpeed` | `12.0` tiles/s | ~51–61 **Tick** round-trip reaction window |
| `urchinSpeed` / `crabSpeed` / `squidSpeed` / `jellySpeed` | `2.2` / `3.2` / `4.0` / `4.8` tiles/s | `enemySpeedScale: 1.0` |
| `inkTrapSpeed` / `drifterSpeed` | `6.0` / `1.8` tiles/s | Single-bounce trap shot / rising bonus bubble |
| `cornerSnapWindow` | `0.35` tiles | Smooth lane alignment over ~3–4 **Ticks** |
| `cornerAssistMode` | `"smooth"` | Never teleports (`instant` rejected in prototype) |
| `pushBufferTicks` / `pushCooldownTicks` | `6` / `8` **Ticks** | `100 ms` input buffer / `133 ms` anti-double-push cooldown |
| `pushAlignTolerance` | `0.38` tiles | Accepts slight off-center push while preventing adjacent-lane misfires |
| `launchGraceTicks` | `6` **Ticks** | Prevents self-crush on release; 1st+ rebound is lethal |
| `actorHitRadius` / `bubbleHitRadius` | `0.34` / `0.42` tiles | Sum `0.76 < 1.0` preserves clean 1-tile lane clearances |
| `readyTicks` / `playerDyingTicks` | `90` / `60` **Ticks** | `1.5 s` ready intro / `1.0 s` dying pause |
| `respawnInvulnTicks` / `incubationTicks` | `120` / `120` **Ticks** | `2.0 s` safe spawn / `2.0 s` mid-level spawn incubation |
| `dynamiteFuseTicks` / `dynamiteChainDelayTicks` / `blastLethalTicks` | `90` / `10` / `12` **Ticks** | `1.5 s` fuse / `~0.17 s` staggered cascade / `0.2 s` blast |
| `trappedTicks` / `trappedWarningTicks` | `360` / `90` **Ticks** | `6.0 s` trapped window; wobble warning final `1.5 s` |
| `invisTicks` / `invisWarningTicks` | `480` / `90` **Ticks** | `8.0 s` Invisibility; blink warning final `1.5 s` |
| `drifterSpawnTicks` / `maxActiveDrifters` | `720` **Ticks** / `2` | `12.0 s` cadence (`600` override on `showcase-03`) |
| `currentDriftSpeed` / `maxCurrentDeflections` | `1.2` tiles/s / `8` | Upstream-navigable drift / cycle-safe deflection cap |

---

## 5. Classic Gameplay Rules

### Bubbles, Bounce Tiers & Pushing

- **4 Bounce Tiers**: **Clear** (`0` bounces), **Blue** (`1` bounce), **Purple** (`2` bounces), **Gold** (`3` bounces). Sliding **Bubbles** decrement `remainingBounces` on every wall or resting-**Bubble** rebound (`180°`) and come to rest cleanly in the adjacent open cell when `remainingBounces === 0`.
- **Blocked-Push Rules** (adjacent cell behind target **Bubble** is a wall or another resting **Bubble**):
  - **Clear**: Pops immediately (`+1` pt, or `+50` pts if holding an incubating **Enemy**, no combo).
  - **Bounce (1–3)** & **Jewel**: Deliberate no-op (remains solid so scarce tools aren't lost); emits `bubblePushBlocked` for cosmetic nudge/sound.
  - **Dynamite**: Lights a `90`-**Tick** fuse (`dynamiteFuseLit`).
- **Collision Edge Cases**:
  - **Head-on sliding Bubbles**: Both treat the meeting boundary as a solid impact independently.
  - **Perpendicular same-Tick crossing**: Ascending `entityId` wins the shared cell; the higher `entityId` treats it as occupied and bounces/stops/detonates in its prior cell.
  - **Sliding Bubble hits resting/fusing Dynamite**: Immediate detonation of that **Dynamite**.
  - **Multi-kill pierce**: A sliding **Bubble** passes straight through and crushes every **Enemy** along its path until hitting a solid obstacle (and is symmetrically lethal to **Pip** after `launchGraceTicks`).

### Dynamite, Jewels & Drifters

- **Dynamite**:
  - **Standard**: `3 × 3` square blast (`1` tile orthogonally and diagonally).
  - **Super**: `2` tiles orthogonally + `1` tile diagonally (`13`-tile star).
  - **Chains & Destructibility**: Blasts touching other **Dynamite** schedule a `10`-**Tick** staggered cascade. Blasts eliminate **Enemies**, **Pip**, Clear, and Bounce **Bubbles**, while **always sparing Jewels**.
- **Jewel Fusion**:
  - Triggers when `3` **Jewels** come to rest orthogonally contiguous upon a pushed **Jewel** stopping.
  - Awards `1,000` pts (any fused tile touches outer wall), `5,000` pts (interior L-cluster), or `10,000` pts (interior straight line); consumes the `3` **Jewels**; traps all active **Enemies** in breakable bubbles; and spawns `1` **Volt Jelly** escalation threat if `≤ 1` **Enemy** remains in the **Arena**.
- **Drifters & PEARL**:
  - Spawn along the bottom row every `720` **Ticks** (max `2` active; seeded weights: **PEARL** `45%`, Freeze `30%`, Invisibility `25%`), rising across static **Bubbles**.
  - **Invisibility**: Immune to **Enemy** touch and **Ink Traps** (still vulnerable to sliding **Bubbles** and blasts).
  - **Freeze**: Traps all active **Enemies** in breakable bubbles (does not freeze **Abyssal Kraken**).
  - **PEARL**: Always spawns the next uncollected letter in `P → E → A → R → L`. Collecting all 5 awards `+5,000` pts, `+1` life, and a full-**Arena** enemy freeze, then resets `pearlProgress`.

### Enemy Archetypes & AI State Machines

All **Enemies** share lifecycle `incubating → active ↔ trapped → eliminated`, making turns at integer tile centers via the seeded PRNG:

| Archetype | Speed | Base Pts | Behavior & Telegraphs |
|---|---|---|---|
| **Drift Urchin** | `2.2` | `100` | `60%` continue straight / `40%` seeded turn; avoids `180°` reversal unless dead-ended; never pushes. |
| **Pinch Crab** | `3.2` | `200` | `50%` Manhattan-greedy toward **Pip** / `50%` wander; `18`-**Tick** claw telegraph before pushing open-backed **Bubbles** (avoids blocked **Dynamite**). |
| **Ink Squid** | `4.0` | `350` | Pushes **Bubbles** and fires a `1`-bounce **Ink Trap** (`24`-**Tick** spit windup, `240`-**Tick** cooldown, unobstructed orthogonal LOS `≤ 8` tiles). **Ink Trap** eliminates **Pip** or traps any **Enemy**—including itself—on rebound. |
| **Volt Jelly** | `4.8` | `500` | Fast erratic pursuer with rapid **Bubble** pushing (`10`-**Tick** windup, `45`-**Tick** cooldown). |

### Scoring, Combos & Respawn

- **Multi-Kill Combos**: Computed relative to the slide's `startMultiplier` (`[1, 1, 2, 3, 5]`):
  - `2` kills in one slide → `2×` kill points for those kills.
  - `3` kills → **Bonus Multiplier** becomes `max(startMultiplier + 1 step, ×2)`.
  - `4` kills → **Bonus Multiplier** becomes `max(startMultiplier + 2 steps, ×3)`.
  - `5+` kills → immediate `×5` cap.
- **Bank Shots**: every rebound of a **Bubble** before it hits adds the **Enemy**'s base points once more: `points = base × (pair × multiplier + bounces)`, where `pair` is `2` for the second kill of a slide and `1` for every other. The combo and the **Bonus Multiplier** don't multiply that part. **Currents** don't count. `enemyCrushed.bounces` tells how many there were. See [ADR 0015](../decisions/0015-bank-shots-score.md).
- **Time Bonus & Death**: Linearly decaying `parTimeBonus` (`2,000`–`7,500`) over `parSeconds` multiplied by **Bonus Multiplier** on clear. On **Pip** death: reset **Bonus Multiplier** to `×1`, preserve remaining **Bubbles** and eliminated **Enemies**, and respawn on `P` (or nearest open cell via N/E/S/W BFS) with `120`-**Tick** invulnerability.

---

## 6. Opt-In Showcase Mechanics (`mode: "showcase"`)

- **Currents (`currentGrid`)**:
  - Swimmers (**Pip** and **Enemies**) drift along tile arrows at `1.2` tiles/s (always weaker than `pipSpeed`, remaining upstream-navigable).
  - Sliding **Bubbles** entering a perpendicular **Current** turn `90°` cleanly onto the current axis without decrementing `remainingBounces`, capped at `maxCurrentDeflections = 8` per slide. Opposing `180°` currents do not reverse sliding **Bubbles**. Resting **Bubbles**, **Drifters**, and **Ink Traps** ignore **Currents**.
- **Abyssal Kraken (`boss`)**:
  - Occupies a `3 × 3` solid footprint (`3` HP, `1` armor crack per phase). Immune to straight `0`-bounce hits; damaged only by ricocheted **Bubbles** (`≥ 1` bounce or **Current** deflection) or **Dynamite** blasts.
  - Taking damage triggers a `60`-**Tick** invulnerable phase shield, clears active blasts/traps, updates phase `currentGrid` (`currentsShifted`), spawns the phase's `minionWave`, and escalates **Tentacle Slam** patterns (`60`-**Tick** `3`-tile lane telegraph before lethal strike).
  - Deterministic round-robin `ammoSpawners` spawn ammo every `180` **Ticks** when usable ammo `< 4` (accelerated to `60` **Ticks** at `0` usable ammo).
  - Reducing HP to `0` immediately emits `bossDefeated`, clears remaining minions, and wins the **Level**.

---

## 7. Canonical `SimEvent` Union

`src/sim/` emits typed readonly `SimEvent` records consumed by `Renderer`, `AudioSink`, and `AgentRunAdapter`:

- **Classic Events**: `pipMoved`, `bubblePushed`, `bubblePushBlocked`, `bubbleBounced`, `bubbleStopped`, `bubblePopped`, `dynamiteFuseLit`, `dynamiteDetonated`, `enemyCrushed`, `enemyTrapped`, `enemyFreed`, `inkTrapFired`, `jewelFused`, `drifterSpawned`, `drifterCollected`, `extraLife`, `pipDied`, `pipRespawned`, `levelCleared`, `runWon`, `gameOver`
- **Showcase Additive Events**: `currentDeflect`, `currentsShifted`, `bossTelegraph`, `bossSlam`, `bossDamaged`, `bossPhaseChanged`, `bossDefeated`, `ammoRespawned`
