# 06 — Vertical-Slice Implementation Milestones (`M0`–`M6`)

Ordered, PR-sized vertical-slice roadmap taking *Tide Poppers* from an empty `src/index.ts` template to the complete Classic campaign, **Agent Run**, **Modern** WebGPU **Showcase**, and CI eval/Playwright verification.

Each sub-slice is sized for a single focused PR following [`AGENTS.md`](../../AGENTS.md) conventions (Conventional Commits, `≥ 90%` diff coverage, and passing local checks before merge).

---

## 1. Milestone Dependency Graph & Lazy Dependency Staging

```mermaid
flowchart LR
  M0["M0: Toolchain & Purity Guardrails"] --> M1["M1: Pure Sim & Replay Core"]
  M1 --> M2["M2: Playable 1996 Retro Slice"]
  M2 --> M3["M3: Full 12-Level Classic Campaign"]
  M2 --> M4["M4: OpenRouter Agent Run & BFF"]
  M2 --> M5["M5: Modern WebGPU & 3 Showcase Levels"]
  M3 --> M6["M6: Eval Bridge & Playwright CI"]
  M4 --> M6
  M5 --> M6
```

### Lazy Package Staging (`pnpm add`, 7-Day Cooldown Observed)

Do not add packages upfront in `M0` for features built in later milestones. Verify registry existence, maintenance, and 7-day release cooldown per [`AGENTS.md`](../../AGENTS.md) when adding each batch:

| Milestone | Packages Added | Purpose |
|---|---|---|
| `M0` | `vite`, `zod` (v4), `happy-dom` | Browser bundler/dev server, strict schemas + `z.toJSONSchema()`, DOM unit tests |
| `M5b` | `three`, `@types/three` | Lazy-loaded `three/webgpu` + `three/tsl` 3D renderer |
| `M6b` | `@playwright/test` | Minimal 3-flow headless Chromium smoke suite in `ci-local.yml` |

---

## 2. Milestone & PR Sub-Slice Breakdown

### `M0` — Toolchain, Purity Guardrails & Host Bootstrap (1 PR)

- **Scope**:
  - Configure Vite (`vite.config.ts`, `index.html`, minimal `src/app/main.ts` boot stub) with `public/fonts/` bundled SIL OFL `.woff2` fonts (**Pixelify Sans**, **Silkscreen**).
  - Split `tsconfig.sim.json` (`"lib": ["es2024"]`, zero `"DOM"`/`"node"`) and `tsconfig.app.json` (`"DOM"`), plus ESLint `no-restricted-imports` forbidding `src/sim/` from importing `controllers/`, `render/`, `audio/`, `server/`, `eval/`, or `app/`.
  - Configure `vitest.config.ts` (`happy-dom` environment matching, `lines: 90, branches: 90` thresholds, narrow audited `coverage.exclude`).
  - Add `zod`, `vite`, and `happy-dom` via `pnpm add`.
- **Acceptance Criteria**:
  - Attempting to import `window` or `src/app/*` inside `src/sim/` fails both `pnpm run typecheck` and `pnpm run lint`.
  - `vite build` bundles `index.html` cleanly.
- **Verification**: `pnpm run format:check && pnpm run lint && pnpm run typecheck && pnpm run test:coverage && pnpm run build`

---

### `M1` — Pure Simulation Core & Deterministic Replay Foundation (3 PRs)

- **`M1a` — Core Types, PRNG, Level Schema & Validator (`src/sim/`)**
  - **Modules**: `types.ts`, `rules.ts`, `prng.ts`, `levels/schema.ts`, `levels/validateLevel.ts` (`01` §1–4, `04` §1–2).
  - **Acceptance Criteria**: Discriminated `RunState`, `SimEvent`, `LevelDefinition`, locked `RulesConfig` (`playerDyingTicks: 60`), deterministic seeded PRNG, and `validateLevel()` rejecting invalid dimensions, missing `P`, close initial enemies (`< 4`), initial **Ink Squid** LOS, low ammo, contiguous **Jewels**, and unreachable spawns.
- **`M1b` — 9-Pass `stepSimulation` Classic Engine & Act 1 Levels (`src/sim/`)**
  - **Modules**: `stepSimulation.ts`, 9 explicit pass functions, Act 1 blueprints (`classic-01`–`classic-03` from `04` §4), `src/index.ts` headless exports (`01` §3–5).
  - **Acceptance Criteria**: Full Classic physics (sub-tile smooth corner-assist, swept 1D projectiles, 4 **Bounce Tiers**, blocked-push rules, **Dynamite** chains sparing **Jewels**, **Jewel Fusion**, **Drifters**/**PEARL**, all 4 **Enemy** state machines, per-slide `startMultiplier` combos, N/E/S/W BFS respawn) verified by comprehensive unit tests.
- **`M1c` — Canonical FNV-1a Hashing, `ReplayController` & `fast-check` Invariants**
  - **Modules**: `src/sim/hash.ts`, `src/controllers/replayController.ts`, `scripts/rehash-replays.ts` (`pnpm run replays:rehash`), `test/sim/properties.test.ts` (`05` §2–3).
  - **Acceptance Criteria**: Synchronous 64-bit FNV-1a hashing (`-0 → +0`, `DataView`), RLE **Replay** serialization/round-trip, and all 5 `fast-check` invariant families passing at `numRuns: 100`.
- **Verification (each PR)**: `pnpm run format:check && pnpm run lint && pnpm run typecheck && pnpm run test:coverage && pnpm run build`

---

### `M2` — Playable 1996 Retro Vertical Slice (2 PRs)

- **`M2a` — `SpriteAtlas`, `RetroRenderer` & Pure Visual Planners (`src/render/retro/`)**
  - **Modules**: `Renderer` **Seam**, `SpriteAtlas` **Seam** (`ProceduralSpriteAtlas` + Zod-validated `SheetSpriteAtlas`), `RetroRenderer` (`544 × 480` pixel-snapped canvas, `1×`/`2×`/`3×`/Fit scaling, scanline option, decrementing bounce pips, telegraphs), and pure palette/sprite/animation/hit-stop planners (`02` §1–2).
  - **Acceptance Criteria**: Pure planners hit `≥ 90%` coverage; `SheetSpriteAtlas` fixture override falls back gracefully per-`SpriteId`.
- **`M2b` — `WebAudioSink`/`RetroSoundBank`, `KeyboardController` & Classic Mac OS 7 Browser Slice (`src/audio/`, `src/controllers/`, `src/app/`)**
  - **Modules**: `AudioSink` **Seam** (`WebAudioSink`, `NullAudioSink`, `RetroSoundBank` SFX + Act 1 C-Major `116 BPM` motif + `ready`/`level_clear`/`run_won`/`game_over` stingers), `KeyboardController` (`InputController` **Seam**), and Classic Mac OS 7 window + right-hand HUD sidebar + `requestAnimationFrame` loop + `2`-**Frame** hit-stop (`02` §1–2, §4).
  - **Acceptance Criteria**: First playable end-to-end browser build across Act 1 (`classic-01`–`classic-03`) with `happy-dom` HUD/audio-planner tests green.
- **Verification**: `pnpm run format:check && pnpm run lint && pnpm run typecheck && pnpm run test:coverage && pnpm run build`

---

### `M3` — Full 12-Level Classic Campaign & Replay UX (1 PR)

- **Scope**:
  - Add `classic-04`–`classic-12` (`04` §4) and validate all 12 Classic **Levels** in Vitest.
  - Complete Act 2–4 palettes, remaining Classic sprites, and Act 2–4 procedural motifs in `RetroSoundBank`.
  - Add Classic Mac **Replay** drawer controls (`Export Replay`, `Load Replay`, `1×`/`2×`/`4×` speed with `> 2×` SFX suppression) using `ReplayController`.
  - Commit Classic golden regression fixtures in `test/fixtures/replays/` (fixtures 1–6 from `05` §2).
- **Acceptance Criteria**: All 12 Classic **Levels** playable from start to `run_won`; all Classic golden replays verify checkpoint hashes bit-identically.
- **Verification**: `pnpm run format:check && pnpm run lint && pnpm run typecheck && pnpm run test:coverage && pnpm run build`

---

### `M4` — OpenRouter Agent Run & Localhost BFF Proxy (2 PRs)

- **`M4a` — Pure Agent Controller, Snapshot Codec & Zod Schema (`src/controllers/`)**
  - **Modules**: `serializeArenaSnapshot`, `buildAgentMessages`, `AgentPlanSchema` (`z.toJSONSchema()`), `AgentTransport` **Seam** (`HttpAgentTransport`, `MockAgentTransport`), and `AgentRunAdapter` (`Tactical` + `Arcade Live`, zero hardcoded tactics) (`03` §1–3).
  - **Acceptance Criteria**: Unit and `fast-check` fuzz tests verify `LLM01`/`LLM10` schema safety, faithful **Plan** compilation, **Tactical** `waiting` pauses, and **Arcade Live** stale-response discard.
- **`M4b` — Localhost Vite BFF Proxy & Classic Mac Agent Run Palette (`src/server/`, `src/app/`)**
  - **Modules**: `src/server/agentProxy.ts` (`configureServer` & `configurePreviewServer`, `GET /api/agent/health`, `POST /api/agent/act`, `Host`/`Origin`/`Sec-Fetch-Site`, pinned 4-model allowlist, hardcoded upstream URL, `tools` omitted, `$0.25`/`$1.00` USD caps, `15 s` timeout, 5-strike breaker, metadata-only logs) and Classic Mac Agent Run drawer (Model Picker, Pacing toggle, `reasoning_effort`, editable **Strategy Prompt**, USD cap, **Pause/Step/Stop**, `textContent`-only telemetry, live **Take Over (Human)**) (`03` §4–5).
  - **Acceptance Criteria**: All Vitest OWASP §5 BFF (`fake fetch`) and HUD (`happy-dom`) tests pass; manual local test with macOS Keychain `OPENROUTER_API_KEY` completes a live **Agent Run** on `classic-01`.
- **Verification**: `pnpm run format:check && pnpm run lint && pnpm run typecheck && pnpm run test:coverage && pnpm run build`

---

### `M5` — Modern WebGPU 3D Renderer & 3 Showcase Levels (3 PRs)

- **`M5a` — Opt-In Showcase Mechanics & 3 Showcase Levels (`src/sim/`, `src/render/retro/`)**
  - **Modules**: Opt-in **Currents** + 3-phase **Abyssal Kraken** + ammo spawners + 8 additive `SimEvent`s in `src/sim/`, `showcase-01`–`showcase-03` blueprints (`01` §6, `04` §5), and `RetroRenderer` `96 × 96` **Abyssal Kraken** / **Current** / `showcase_biolum` / `showcase_volcanic` sprites.
  - **Acceptance Criteria**: All 3 **Showcase** **Levels** pass `validateLevel()` and are playable in `RetroRenderer` with zero impact on Classic **Level** replay hashes.
- **`M5b` — Three.js WebGPU 3D Pipeline, `ModelRegistry` & Diorama Camera (`src/render/modern/`)**
  - **Packages**: `pnpm add three` and `pnpm add -D @types/three`.
  - **Modules**: Lazy-loaded `ModernRenderer` (`three/webgpu` + `RenderPipeline` + WebGL2 fallback), `ModelRegistry` (`23`-ID procedural sculpts + Zod-validated `.glb` override loader), 4 shared TSL materials, `62°`/`85°` camera planner, `high`/`balanced` presets, full GPU `dispose()`, and pure camera/projection/VFX planner unit tests (`02` §3).
  - **Acceptance Criteria**: `Retro` ↔ `Modern` hot-swaps mid-**Run** without VRAM leaks or console errors; `Modern` bundle chunks stay lazy-loaded.
- **`M5c` — Modern Glassmorphic Shell, `ModernSoundBank` & Tiered Hit-Stop (`src/audio/`, `src/app/`)**
  - **Modules**: Full-bleed widescreen glassmorphic HUD shell, `ModernSoundBank` (stereo panning, procedural `ConvolverNode` reverb, 5 modern motifs + 3-phase Kraken track, `~300 ms` crossfade), and tiered host-side hit-stop (`2` / `4` **Frames**) (`02` §1, §4).
  - **Acceptance Criteria**: Audio cue/panning/ducking planners and hit-stop scheduler hit `≥ 90%` coverage; **Mode** × **Renderer** × **Human/Agent** combinations work seamlessly.
- **Verification (each PR)**: `pnpm run format:check && pnpm run lint && pnpm run typecheck && pnpm run test:coverage && pnpm run build`

---

### `M6` — Eval Bridge, Inspect AI Suite & Playwright CI Verification (2 PRs)

- **`M6a` — Node Eval Bridge & Inspect AI Suite (`src/eval/`, `evals/`, `.github/workflows/evals.yml`)**
  - **Modules**: `src/eval/bridge.ts` (`dist/eval/bridge.js` exposing `start`, `step`, `compile_snapshot`, `evaluate_plan`), `evals/tasks.py` + `evals/run.py` (`red_team` `1.0`, `golden` `0.9`, multi-turn `benchmark` with USD cap abort), and `.github/workflows/evals.yml` (`openrouter/deepseek/deepseek-v4.1-flash-1017` default, 4-model `workflow_dispatch`, PR `pnpm run build && uv run --locked evals/run.py --mock`) (`05` §5).
  - **Acceptance Criteria**: `pnpm run build && uv run --locked evals/run.py --mock` exercises the real `dist/eval/bridge.js` subprocess cleanly with exit code `0`.
- **`M6b` — Playwright Chromium Smoke & Final Golden Replay Fixtures (`test/e2e/`, `test/fixtures/replays/`, `.github/workflows/ci-local.yml`)**
  - **Packages**: `pnpm add -D @playwright/test`.
  - **Modules**: `test/e2e/smoke.spec.ts` (3 deterministic flows with mocked `/api/agent/*` and WebGL2 fallback), CI wiring in `.github/workflows/ci-local.yml`, and Showcase + Agent Run golden replay fixtures (fixtures 7–8 from `05` §2) (`05` §1–2).
  - **Acceptance Criteria**: `pnpm run test:e2e` and full `AGENTS.md` + `uvx pre-commit run --all-files` checks pass cleanly.
- **Verification**: `pnpm run format:check && pnpm run lint && pnpm run typecheck && pnpm run test:coverage && pnpm run build && pnpm run test:e2e && uv run --locked evals/run.py --mock && uvx pre-commit run --all-files`
