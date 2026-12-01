---
status: accepted
---

# Pure fixed-timestep simulation core and module seams

## Context and problem statement

Bubble Trouble is a clean-room, retro-inspired remake of the 1996 *Pengo*-descended underwater maze-arcade game, designed both as a fundamentals-first game development codebase and as a host for an OpenRouter-powered Agent Run mode. We need an architecture that supports deterministic replays, property-based testing, dual visual renderers (1996 Mac 2D retro and modernized 2D/2.5D showcase), Web Audio feedback, and asynchronous LLM controllers without tangling simulation rules with browser APIs or framework lock-in.

## Considered options

- **Simulation state & entity paradigm**:
  1. Pure state-transition **Module** (`stepSimulation(state, intent) -> { state, events }`) using plain readonly data, discriminated unions, and explicit ordered pass functions.
  2. Mutable class-based simulation engine with OOP entity hierarchy.
  3. Hand-rolled Entity Component System (ECS) with IDs and component maps.
- **Spatial & movement model**:
  1. Continuous sub-tile coordinates in tile units with grid-aligned lanes and corner-assist snapping, paired with integer-grid occupancy for static walls and resting bubbles.
  2. Strictly discrete cell-to-cell locked movement.
  3. Unconstrained 2D continuous physics without lane snapping.
- **Input seam for async LLM agents**:
  1. Synchronous `pollIntent(state, tick) -> { kind: "intent", intent } | { kind: "waiting" }` **Interface**, hiding async fetches and pacing modes inside `AgentRunAdapter`.
  2. Async `Promise<Intent>` polled on every simulation **Tick**.

## Decision outcome

Chosen option: **Pure 60 Hz fixed-timestep simulation core with sub-tile lane movement, discriminated unions, and synchronous/event-driven seams** (resolving [issue #5](https://github.com/ZeleMate/bubble-trouble/issues/5)):

1. **Pure state-transition Simulation Module (`src/sim/`)**:
   - Exposes `stepSimulation(state, intent) -> { state, events }` on plain readonly data snapshots (copy-on-write per **Tick**), wrapped by a thin stateful runner only in `src/app/`.
   - Owns the full `RunState` discriminated union (`mode: "classic" | "showcase"`, `phase: "ready" | "playing" | "player_dying" | "level_clear" | "run_won" | "game_over"`, persistent score, lives, bonus multiplier, `EXTRA`-style letters, level index, and active `ArenaState`), keeping menus, pause overlay, settings, model selector, and replay transport strictly in `src/app/`.
2. **60 Hz fixed timestep, interpolation, and deterministic replays**:
   - Fixed **Tick** (`dt = 1/60 s`, integer `tick` counter, zero `Date.now()` or `Math.random()` inside `src/sim/`).
   - Browser `src/app/` runs a `requestAnimationFrame` accumulator with frame-delta clamping (spiral-of-death guard) and passes render interpolation `alpha ∈ [0, 1]` alongside `prevState` and `currState`.
   - All randomness comes from a serializable seeded PRNG stored inside simulation state, making replays compact `{ levelId, seed, rulesVersion, inputLog }` artifacts.
3. **Spatial model & within-tick deterministic pipeline**:
   - Static walls and resting bubbles occupy integer grid cells; moving actors, sliding bubbles, and drifting bonuses use IEEE-754 tile-unit coordinates (zero trig functions in `src/sim/`, explicit center-snapping epsilons) with grid-aligned lanes and corner-assist snapping.
   - Fast sliding bubbles and projectiles resolve via swept 1D axis checks to prevent tunneling, with deterministic tie-breaking by ascending `entityId`.
   - Fixed 9-pass **Tick** pipeline: `applyPlayerIntent` → `tickEnemyAI` → `moveActors` → `advanceProjectiles` → `resolveCollisions` → `tickFusesAndExplosions` → `tickDriftersAndTimers` → `evaluateOutcome` → `advanceClock`.
4. **Data & entity modeling**:
   - TypeScript discriminated unions + plain data records + explicit ordered passes (leveraging `strict`, `noFallthroughCasesInSwitch`, `exactOptionalPropertyTypes`, and `noUncheckedIndexedAccess`) instead of ECS or OOP inheritance.
5. **Single-package coarse deep modules & seams**:
   - Single pnpm package structured as `src/sim/`, `src/controllers/`, `src/render/`, `src/audio/`, and thin Vite host `src/app/`. `src/index.ts` exports the headless simulation/replay API for Vitest and Inspect AI evals; `index.html` → `src/app/main.ts` is the browser entry.
   - **`InputController` seam**: synchronous `pollIntent(state, tick) -> { kind: "intent", intent } | { kind: "waiting" }` (+ optional `start`/`dispose`) with `Intent = { move: CardinalDir | null; push: boolean }`. `AgentRunAdapter` hides async `/api/agent/act` calls, Zod validation, and both pause-on-think (`waiting`) and real-time macro-step pacing behind this seam.
   - **`Renderer` & `AudioSink` seams**: `src/sim/` emits typed `SimEvent[]` each **Tick**. `Renderer` receives `RenderFrame = { prevState, currState, alpha, events }` (batching all **Sim Events** since the last rendered **Frame**), renders only the **Arena** + in-world VFX/telegraphs, and owns all purely cosmetic state (particles, shake, 2.5D projection/lighting) internally. `src/app/` owns outer HTML/DOM HUD, menus, and Agent Run controls. `AudioSink` consumes the same `SimEvent[]` stream.
6. **Compile-time & lint-time isolation**:
   - Split TypeScript configs (`tsconfig.sim.json` with `"lib": ["es2024"]` and zero DOM/Node globals vs. `tsconfig.app.json` with `"DOM"`) plus an ESLint `no-restricted-imports` rule blocking `src/sim/` from importing `controllers/`, `render/`, `audio/`, or `app/`.

### Consequences

- Good: Deterministic simulation, effortless `fast-check` property testing, headless end-to-end **Run** testing for Vitest and Inspect AI evals, trivial render interpolation (`prevState` + `currState` + `alpha`), and clean swappability across retro/modern renderers and human/agent/replay controllers.
- Good: Strict compile- and lint-time isolation makes accidental DOM or browser coupling inside `src/sim/` a CI failure rather than a review burden.
- Bad: Copy-on-write state snapshots allocate small objects per **Tick** (negligible at <100 entities at 60 Hz, but benchmarked if showcase arenas scale significantly).
- Bad: Moving to cross-language networked lockstep in the future would require revisiting IEEE-754 arithmetic in favor of integer fixed-point (explicitly out of scope).
