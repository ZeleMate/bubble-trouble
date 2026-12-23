---
status: accepted
---

# Testing pyramid, deterministic replay harness, and Node stdio Inspect AI eval bridge

## Context and problem statement

*Tide Poppers* combines a pure 60 Hz TypeScript simulation core (`src/sim/`), an OpenRouter-powered **Agent Run** controller (`src/controllers/`) and localhost Vite BFF proxy (`src/server/agentProxy.ts`), dual 2D Canvas and Three.js WebGPU renderers (`src/render/`), Web Audio synthesis (`src/audio/`), and a Python Inspect AI evaluation harness (`evals/`). We need a testing and evaluation architecture that satisfies CI's ≥90% diff-coverage bar without brittle GPU/WebAudio mock farms, guarantees bit-identical cross-runtime **Replay** determinism, verifies every OWASP LLM/ASI mitigation in `docs/THREAT_MODEL.md` §5, and lets Python Inspect AI run single-turn and multi-turn **Agent Run** evals without duplicating TypeScript simulation rules or prompt serialization.

## Considered options

- **Browser & GPU test boundary**:
  1. Fast Node Vitest (`happy-dom` for `src/app/` DOM + typed fake **Adapters** at `Renderer`/`AudioSink`/`AgentTransport` **Seams**) paired with pure planner extraction in `src/render/` & `src/audio/`, a narrow audited `coverage.exclude` for imperative WebGPU/TSL/entrypoint glue, and a minimal 3-flow Playwright Chromium smoke suite in `ci-local.yml`.
  2. Node Vitest only with deep Canvas2D/Three.js/WebAudio mocks and zero `coverage.exclude`.
  3. Full Playwright E2E + screenshot-diff suite in CI.
- **Deterministic Replay hashing**:
  1. Pure-TS synchronous 64-bit FNV-1a (`BigInt`) canonical state hash over `RunState` (normalizing `-0` → `+0` and reading IEEE-754 bits via `DataView`), keeping `src/sim/` free of `node:crypto` and Web Crypto.
  2. Runtime-specific SHA-256 via `node:crypto` / `crypto.subtle` (breaks `src/sim/` ES2024-only compile isolation or forces async hashing).
- **Inspect AI TS↔Python integration**:
  1. Thin 4-command Node JSON-lines stdio bridge (`src/eval/bridge.ts` → `dist/eval/bridge.js`) importing `src/sim/` and `src/controllers/` directly, driving `red_team`, `golden`, and multi-turn `benchmark` tasks.
  2. Single-turn offline JSON snapshots exported from TS (no multi-turn rollouts in Inspect AI).
  3. Rewriting Inspect AI `golden`/`benchmark` harnesses in TypeScript and keeping Python solely for `red_team`.

## Decision outcome

Chosen option: **Node Vitest + pure-planner coverage split + Playwright Chromium smoke, RLE FNV-1a Replay harness, and 4-command Node stdio Inspect AI eval bridge** (resolving [issue #15](https://github.com/ZeleMate/bubble-trouble/issues/15)):

1. **Test Pyramid & ≥90% Diff-Coverage Boundary**:
   - `pnpm run test:coverage` stays 100% fast Node Vitest: pure tests for `src/sim/`, `src/controllers/`, and `src/server/agentProxy.ts` (fake `fetch`), plus `happy-dom` for `src/app/` DOM/HUD/takeover wiring and typed fake **Adapters** at the `Renderer`, `AudioSink`, and `AgentTransport` **Seams**.
   - Testable logic inside `src/render/` and `src/audio/` (camera/projection math, sprite/palette manifest resolution, animation/VFX planners, audio cue/panning/ducking planner, hit-stop scheduler) is extracted into pure deep **Modules** enforced at strict `lines: 90, branches: 90` alongside `src/sim/`, `src/controllers/`, and `src/server/`. Only a tightly audited `coverage.exclude` list in `vitest.config.ts` covers pure imperative WebGPU/TSL/entrypoint glue (`src/render/modern/webgpu*.ts`, `src/render/modern/tsl*.ts`, `src/app/main.ts`).
   - A small, deterministic Playwright headless-Chromium smoke suite (`test/e2e/smoke.spec.ts`, mocked `/api/agent/*`, zero `pageerror`/console errors) verifies (1) Retro boot + Level 1 move/push, (2) live `Retro` ↔ `Modern` renderer toggle (WebGL2 fallback), and (3) mocked **Agent Run** **Plan** execution + mid-**Run** **Take Over (Human)**, wired into `.github/workflows/ci-local.yml` (zero secrets required).
2. **Deterministic Replay Harness (`ReplayController` & Golden Fixtures)**:
   - Formalized **Replay** in `GLOSSARY.md` with a versioned RLE **Intent** JSON schema (`{ schemaVersion, rulesVersion, levelId, mode, seed, totalTicks, inputs: [durationTicks, move, push][], checkpoints: { tick, stateHash }[], expectedOutcome }`).
   - Pure-TS synchronous 64-bit FNV-1a (`BigInt`) canonical state hashing over `RunState` (`-0` normalized to `+0`, IEEE-754 float bits via `DataView`), checkpointed every `60` **Ticks** and on terminal phase transitions (`level_clear`, `run_won`, `game_over`).
   - One shared `ReplayController` **Adapter** at the `InputController` **Seam** powers both Vitest golden regression fixtures (`test/fixtures/replays/*.replay.json`) and in-browser replay playback/export. `pnpm test` fails on any `rulesVersion` or hash mismatch; hashes regenerate only via explicit `pnpm run replays:rehash` when intentionally bumping `rulesVersion`.
3. **`fast-check` Property-Based Invariants**:
   - Runs 5 invariant families on every PR (`numRuns: 100`, configurable via `FC_NUM_RUNS` for deeper local soak): (1) bitwise determinism & Replay round-trip parity, (2) spatial/grid integrity & zero `NaN`/`Infinity`, (3) termination & conservation (monotonically decreasing **Bounce Tier**, `≤ 8` **Current** deflections, **Dynamite** sparing **Jewels**, monotonic `tick`, unique IDs), (4) `validateLevel()` fuzz soundness, and (5) `LLM10` `AgentPlanSchema.safeParse()` fuzz resilience.
4. **1-to-1 OWASP `THREAT_MODEL.md` §5 Verification Split**:
   - Deterministic Vitest suites block PRs on every code-enforced guard: BFF `Host`/`Origin`/`Sec-Fetch-Site` (`ASI03`), pinned allowlist & hardcoded OpenRouter URL (`ASI04`), omitted `tools` & closed enum (`LLM03`/`ASI02`), USD `$0.25`/`$1.00` caps + `15 s` timeout + non-retryable halts + 5-strike circuit breaker (`LLM06`/`ASI08`), secret/error redaction (`LLM08`), `AgentPlanSchema` fuzzing + `textContent`-only HUD XSS safety (`LLM10`), and immediate human takeover (`ASI09`).
   - Inspect AI `red_team` and `benchmark` verify live LLM behavior (`LLM01`/`ASI01`, `LLM03`/`ASI02`, `LLM08`, `LLM10`, `LLM06`).
5. **4-Command Node Eval Bridge & Pinned Flash Eval Suite (`evals/`)**:
   - `src/eval/bridge.ts` (built to `dist/eval/bridge.js`, zero network calls) imports `src/sim/` and `src/controllers/` directly and exposes 4 line-delimited JSON stdio commands: `start`, `step`, `compile_snapshot`, and `evaluate_plan`.
   - `evals/tasks.py` implements 3 tasks: `red_team` (hard gate `1.0`), `golden` (hard gate `0.9`), and multi-turn `benchmark` (initial `0.0` report-only floor pending live calibration per `docs/slo.md`, hard `$0.25`/Run and `$0.50`/suite USD abort).
   - `.github/workflows/evals.yml` aligns default `EVAL_MODEL` to `openrouter/deepseek/deepseek-v4.1-flash-1017` (amending ADR `0003`), adds `workflow_dispatch` selection across all 4 pinned Flash models (or `all`), and runs `pnpm run build` + `uv run --locked evals/run.py --mock` (exercising the real `dist/eval/bridge.js` subprocess) on PRs touching `src/controllers/**`, `src/server/**`, `src/eval/**`, `evals/**`, or `docs/agent-policy.md`.

### Consequences

- Good: Single source of truth for simulation rules, prompt serialization, and Zod validation across browser play, Vitest, and Python Inspect AI evals.
- Good: Strict ≥90% diff coverage stays meaningful and fast without fragile WebGPU/WebAudio mock farms, while Playwright catches real bundling and WebGL2-fallback boot regressions.
- Good: Synchronous ES2024 FNV-1a Replay hashing works identically in browser and Node with zero runtime crypto dependencies inside `src/sim/`.
- Neutral/trade-off: Running `evals/run.py --mock` in `evals.yml` requires Node + `pnpm run build` before invoking `uv run`, adding a small build step to PR eval checks.
- Bad: Maintaining the narrow `coverage.exclude` list requires review discipline so non-glue logic does not drift into excluded files.

## Amendment (2026-12-23): the state hash no longer uses BigInt

`hashRunState` keeps the 64-bit hash in two 32-bit halves, which is about four times faster than `BigInt`. The hash values are the same, so no Replay had to be recorded again.
