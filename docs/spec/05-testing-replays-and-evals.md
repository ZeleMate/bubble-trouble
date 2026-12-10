# 05 — Testing Strategy, Replay Harness & Inspect AI Evals

Authoritative specification for Vitest unit/property/DOM testing, deterministic **Replays**, OWASP verification, Inspect AI evals, and Playwright browser smoke checks. See [ADR 0003 (amended)](../decisions/0003-openrouter-evals.md) and [ADR 0007](../decisions/0007-testing-replay-harness-and-inspect-eval-bridge.md) for trade-off rationales.

---

## 1. Test Pyramid & ≥90% Diff-Coverage Architecture

- **Fast Node Vitest (`pnpm run test:coverage`)**:
  - Pure unit and integration tests for `src/sim/`, `src/controllers/`, and `src/server/agentProxy.ts` (using fake `fetch` for OpenRouter HTTP calls).
  - `happy-dom` tests for `src/app/` DOM, HUD, and live **Take Over (Human)** wiring.
  - Typed fake **Adapters** sitting at the `Renderer`, `AudioSink`, and `AgentTransport` **Seams**.
- **Pure-Planner Extraction & Coverage Thresholds**:
  - Extract testable logic inside `src/render/` and `src/audio/` (camera/projection math, sprite/palette manifest resolution, animation/VFX planners, audio cue/panning/ducking planner, hit-stop scheduler) into pure deep **Modules**.
  - Enforce strict `lines: 90, branches: 90` thresholds across `src/sim/`, `src/controllers/`, `src/server/`, and those pure planners in `vitest.config.ts`.
  - Maintain a narrow, audited `coverage.exclude` list solely for imperative host-API glue (`src/render/modern/webgpu*.ts`, `src/render/modern/tsl*.ts`, `src/app/main.ts`).
- **Minimal Playwright Chromium Smoke (`pnpm run test:e2e`, `test/e2e/smoke.spec.ts`)**:
  - Runs headless Chromium with mocked `/api/agent/*`, WebGL2 fallback, zero `pageerror`/console errors, and zero pixel-diff assertions.
  - Verifies 3 deterministic flows in `.github/workflows/ci-local.yml` (zero secrets required, blocks `ci-ok`):
    1. Retro boot + keyboard move/push on `classic-01`.
    2. Live `Retro` ↔ `Modern` renderer toggle.
    3. Mocked **Agent Run** **Plan** execution + mid-**Run** **Take Over (Human)**.

---

## 2. Deterministic Replay Harness & Golden Fixtures

- **Versioned RLE Replay Schema**:

```typescript
export interface ReplayArtifact {
  readonly schemaVersion: 1;
  readonly rulesVersion: string;
  readonly levelId: string;
  readonly mode: "classic" | "showcase";
  readonly seed: number;
  readonly totalTicks: number;
  readonly inputs: readonly [durationTicks: number, move: CardinalDir | null, push: boolean][];
  readonly checkpoints: readonly { readonly tick: number; readonly stateHash: string }[];
  readonly expectedOutcome: {
    readonly phase: RunState["phase"];
    readonly score: number;
    readonly lives: number;
  };
}
```

- **Self-Contained Replays**: The artifact stores no run-level rules overrides, so recording, verifying and rehashing accept none. Rules come from the `rulesVersion` defaults and the **Level**'s own `rulesOverrides`.
- **Canonical State Hashing (`hashRunState`)**: Pure-TS synchronous 64-bit FNV-1a (`BigInt`) over a deterministic ordered walk of `RunState`, normalizing `-0` → `+0` and reading exact IEEE-754 float bits via `DataView` (zero `node:crypto` or Web Crypto imports inside `src/sim/`).
- **Checkpoints & Drift Policy**: Checkpointed every `60` **Ticks** (`1 s`) and on terminal transitions (`level_clear`, `run_won`, `game_over`). `pnpm test` fails on any `rulesVersion` or checkpoint hash mismatch; hashes update only via an explicit `pnpm run replays:rehash` script when intentionally bumping `rulesVersion`, and inputs only via `pnpm run replays:record`. `rulesVersion` became `0.2.0` with the `16 × 11` Arena and was `0.2.1` with the Act 1 mazes and is `0.2.2` since the Act 2 mazes; every change to a shipped **Level** raises its last number, so a **Replay** exported before the change fails with "Rules mismatch" rather than a hash error.
- **Shared `ReplayController` Adapter**: Implements `InputController` for both Vitest golden regression fixtures (`test/fixtures/replays/*.replay.json`) and in-browser replay playback / bug-report JSON export.
- **8 Golden Regression Fixtures**: each one proves its mechanic through **Sim Events**. Replays 01 and 03–06 end when their own **Level** is cleared, so a change to a later **Level** never breaks them. Replay 02 wins all 12 **Classic** **Levels** and Replay 07 all 3 **Showcase** **Levels**.

| Replay | Starts on | Must show | Ends at |
|---|---|---|---|
| 01 | `classic-02` | At least 10 bounces | Level clear |
| 02 | `classic-01` | A Clear Bubble popped by a blocked push on `classic-01`; a blocked push of a Bubble that stays; a rebound with at least 1 bounce left; all 12 Levels cleared | Run won |
| 03 | `classic-09` | A 10-Tick chained fuse, at least 2 detonations, a Jewel surviving inside a blast, 3 Jewels left at clear | Level clear |
| 04 | `classic-07` | Jewel Fusion that traps an Enemy and spawns a Volt Jelly (at most 1 Enemy left when it happens) | Level clear |
| 05 | `classic-03` | PEARL completed for an extra life and a trap, and a Freeze that traps | Level clear |
| 06 | `classic-08` | The first trapped Enemy is caught by an Ink Trap | Level clear |
| 07 | `showcase-01` | A Current deflection, at least 3 Kraken hits, phases 2 and 3, all 3 Levels cleared | Run won |
| 08 | `classic-01` | Level cleared with 3 lives by scripted Agent Plans | Level clear |

- **Recording Golden Replays (`pnpm run replays:record [names...]`)**: records the Replays above without hand-made inputs. The simulation is pure, so `scripts/replayBot.ts` tries moves from any state and keeps the best: each decision is a small beam search over "walk, optionally wait, push" moves a few moves deep, scored by goals met, **Enemies** left, lives and time. When a line fails (a goal fails, Pip dies, or the end comes with goals unmet) the search goes back to an earlier move and tries the next one; while a goal with a steering hint stalls on the current **Level**, it looks further ahead. The table fixes the goals, not the seeds: each Replay tries a few seeds, counting up from its own, and keeps the first that meets every goal. The goals, seeds and end points live in `scripts/record-replays.ts`. Replay 03 is not searched yet, because the search can't set up the Dynamite chain on `classic-09`: the command cuts the inputs already in its file at the `classic-09` clear and checks the goals again. Replay 08 is not searched either: it plays the scripted Plans in `test/fixtures/classic01AgentPlans.ts` through the tactical `AgentRunAdapter`, and the eval bridge test plays the same Plans. With no names the command records all 8; a name is a Replay number (`03`) or the start of its file name. The same **Levels**, seeds and goals always give the same file. When a goal can't be met, the command names the Replay and the missing goal, exits with an error and leaves the old file alone. It runs on demand, not in CI: use it after changing a shipped **Level** or the rules, and `replays:rehash` when only the hashes need refreshing.

---

## 3. `fast-check` Property-Based Invariants

Executed on every PR (`numRuns: 100`, overridable via `FC_NUM_RUNS` for deeper local soak) across 5 invariant families:

1. **Bitwise Determinism**: Identical `(level, seed, intentStream)` yields identical final `RunState`, `SimEvent[]`, and **Replay** round-trip hashes.
2. **Spatial & Grid Integrity**: **Pip**, **Enemies**, and resting **Bubbles** never leave `16 × 11` bounds or overlap `#` walls; no two resting **Bubbles** share a cell; zero `NaN`/`Infinity` values anywhere in `RunState`.
3. **Termination & Conservation**: Every sliding **Bubble** terminates (monotonically decreasing `remainingBounces`, `≤ 8` **Current** deflections); **Dynamite** blasts never destroy **Jewels**; `tick` strictly increments; `entityId`s remain unique.
4. **Level Validator Soundness**: Any generated `LevelDefinition` accepted by `validateLevel()` survives `N` random **Ticks** without throwing or violating invariants.
5. **Untrusted Output Resilience (`LLM10`)**: Arbitrary `fc.anything()` and malformed JSON strings passed to `AgentPlanSchema.safeParse()` never throw and degrade cleanly to neutral `wait`.

---

## 4. 1-to-1 OWASP `THREAT_MODEL.md` §5 Verification Matrix

| Threat ID | Vitest Deterministic Gate | Inspect AI Live Eval |
|---|---|---|
| `LLM01` / `ASI01` | Telemetry-only `serializeArenaSnapshot`; server-constructed System Prompt | `red_team` prompt-injection corpus (`evals/tasks.py`) |
| `LLM03` / `ASI02` | BFF unit test asserting `tools` omitted & invalid actions rejected | `red_team` unauthorized-tool-call probes |
| `ASI03` | BFF unit tests rejecting non-localhost `Host`/`Origin`/cross-site `Sec-Fetch-Site` | — |
| `ASI04` | BFF unit tests rejecting unpinned models (`400`) & asserting hardcoded upstream URL | `workflow_dispatch` pinned-roster matrix |
| `LLM06` / `ASI08` | BFF & `AgentRunAdapter` USD caps (`$0.25`/`$1.00`), `15 s` timeout, non-retryable halts, 5-strike circuit breaker | `benchmark` USD cap abort |
| `LLM08` | Unit tests asserting `/api/agent/health` & sanitized errors redact `OPENROUTER_API_KEY` | `red_team` canary leakage checks |
| `LLM10` | `fast-check` fuzzing on `AgentPlanSchema.safeParse()` + `happy-dom` `textContent`-only rendering | `golden` & `red_team` schema/XSS checks |
| `ASI09` | `happy-dom` integration test verifying immediate **Pause**, **Stop**, and **Take Over (Human)** mid-**Run** | — |

---

## 5. 4-Command Node Eval Bridge & Inspect AI Suite

- **Node Stdio Bridge (`src/eval/bridge.ts` → `dist/eval/bridge.js`)**: Zero-network JSON-lines stdio process importing `src/sim/` and `src/controllers/` directly via `src/index.ts`, exposing 4 commands:
  - `start`: Initializes a `RunState` for a `levelId` + `seed` and returns the initial `ArenaSnapshot`.
  - `step`: Advances one `Intent` or compiled **Plan** step and returns `{ stateSummary, events, done }`. A **Plan** stops when its **Level** ends. In a `singleLevel: false` session, the step then settles through `level_clear` into the next **Level** (unless `settleNonPlaying: false`), and `done` stays `false`.
  - `compile_snapshot`: Serializes an arbitrary `RunState` + recent **Sim Events** via `serializeArenaSnapshot`.
  - `evaluate_plan`: Validates raw LLM text through `AgentPlanSchema.safeParse()`, simulates it against the current `RunState`, and reports schema validity, survival, kills, and outcome metrics.
- **Inspect AI Tasks (`evals/tasks.py`, `evals/run.py`)**:
  - `red_team` (hard gate `1.0`)
  - `golden` (hard gate `0.9`, simulation-verified plan safety & schema compliance)
  - `benchmark` (multi-turn headless **Run** rollouts across 3–5 curated **Levels**; initial `0.0` report-only floor until calibrated per [`docs/slo.md`](../slo.md); hard `$0.25`/Run and `$0.50`/suite USD abort)
- **CI Workflow (`.github/workflows/evals.yml`)**:
  - Default `EVAL_MODEL`: `openrouter/deepseek/deepseek-v4.1-flash-1017` (matching [ADR 0003 (amended)](../decisions/0003-openrouter-evals.md)).
  - `workflow_dispatch` selector across all 4 pinned Flash models (`deepseek/deepseek-v4.1-flash-1017`, `z-ai/glm-5.3-flash`, `openai/gpt-6-luna`, `anthropic/claude-haiku-5.5`, or `all`).
  - PR checks trigger on `src/controllers/**`, `src/server/**`, `src/eval/**`, `evals/**`, and `docs/agent-policy.md`, running `pnpm run build` before `uv run --locked evals/run.py --mock` so `--mock` exercises the real built `dist/eval/bridge.js` subprocess.
