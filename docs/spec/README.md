# Tide Poppers — Game Design & Architecture Spec

Canonical, implementation-ready specification for ***Tide Poppers*** (`bubble-trouble`), a clean-room, retro-inspired 1996 *Bubble Trouble* arcade remake in TypeScript featuring a 12-**Level** Classic campaign, 3 modernized 3D **Showcase** **Levels**, and an OpenRouter-powered **Agent Run** mode.

> [!IMPORTANT]
> **Single Sources of Truth**: Domain terms are defined in [`GLOSSARY.md`](../../GLOSSARY.md). Architectural rationales live in MADR ADRs [`0001`–`0010`](../decisions/). Agent runtime constraints and threat mitigations live in [`docs/agent-policy.md`](../agent-policy.md), [`docs/THREAT_MODEL.md`](../THREAT_MODEL.md), [`docs/slo.md`](../slo.md), and [`docs/secrets.md`](../secrets.md). This spec consolidates the design without duplicating policy text.

---

## 1. Product Vision & Clean-Room IP Rules

*Tide Poppers* is a local-only TypeScript + Vite browser application engineered as a fundamentals-first game development codebase and a watchable LLM gameplay harness:

- **12-Level Classic Campaign**: 4 themed **Acts** (3 **Levels** each) delivering crisp, deterministic grid-pushing arcade puzzle action.
- **3 Showcase Levels**: Opt-in modernized **Arenas** featuring directional **Currents** and a 3-phase **Abyssal Kraken** boss encounter, playable under either renderer.
- **Dual Presentation & Audio**: Instant runtime switching between a borderless `640 × 480` 1996 pixel **Renderer** / chiptune **SoundBank** and a lazy-loaded Three.js WebGPU 3D **Renderer** (with WebGL2 fallback, a raised default camera and a low-angle 3rd-person camera) / modern procedural **SoundBank**.
- **OpenRouter Agent Run**: Prompt-driven LLM play behind a localhost-only Vite BFF proxy with **Tactical** (pause-on-think) and **Arcade Live** pacing, editable **Strategy Prompts**, USD spend caps, and seamless mid-**Run** **Take Over (Human)**.

### Clean-Room Copyright Hygiene

Resolved in [Analyze 1996 Bubble Trouble mechanics and clean-room IP boundaries](https://github.com/ZeleMate/bubble-trouble/issues/3): Ambrosia Software's 1996 *Bubble Trouble* source code was never open-sourced. All implementation work MUST uphold strict clean-room rules:

- **Unprotectable Rules Reused**: *Pengo*-descended grid-pushing, bounce-tier projectiles, **Dynamite** cascades, **Jewel Fusion**, **PEARL** 1-Up collectibles, and 4 abstract **Enemy** archetypes (17 U.S.C. § 102(b) / *scènes à faire*).
- **100% Original Expression**: Never copy, decompile, or extract original binaries, code, sprites, fonts, audio, level data, or trademarked names. All brand/cast names (*Tide Poppers*, **Pip**, **Drift Urchin**, **Pinch Crab**, **Ink Squid**, **Volt Jelly**, **Abyssal Kraken**, **PEARL**), visual assets, procedural audio, and all 15 **Level** layouts are 100% original.

---

## 2. System Architecture & Deep Module Seams

The codebase is a single pnpm package organized into coarse, deep **Modules** separated by narrow **Seams** (detailed in [ADR 0004](../decisions/0004-pure-simulation-architecture-and-seams.md), [ADR 0005](../decisions/0005-modern-webgpu-renderer-and-showcase-extensions.md), [ADR 0006](../decisions/0006-openrouter-agent-run-controller-and-bff-proxy.md), and [ADR 0007](../decisions/0007-testing-replay-harness-and-inspect-eval-bridge.md)):

```mermaid
flowchart LR
  app["Browser Host (src/app/)"] -->|"pollIntent()"| input["InputController Seam"]
  input --- kbd["KeyboardController"]
  input --- replay["ReplayController"]
  input --- agent["AgentRunAdapter (src/controllers/)"]

  app -->|"stepSimulation(state, intent)"| sim["Pure Simulation Core (src/sim/)"]
  sim -->|"SimEvent[] + RunState"| app

  app -->|"render(RenderFrame)"| ren["Renderer Seam (src/render/)"]
  ren --- retro["RetroRenderer + SpriteAtlas"]
  ren --- modern["ModernRenderer + ModelRegistry"]

  app -->|"sync(AudioSyncState, SimEvent[])"| aud["AudioSink Seam (src/audio/)"]
  aud --- webaudio["WebAudioSink + SoundBank"]
  aud --- nullaud["NullAudioSink"]

  agent -->|"requestPlan()"| transport["AgentTransport Seam"]
  transport --- http["HttpAgentTransport"]
  transport --- mockt["MockAgentTransport"]
  http -->|"POST /api/agent/act"| bff["Vite BFF Proxy (src/server/agentProxy.ts)"]
  bff -->|"HTTPS Bearer OPENROUTER_API_KEY"| openrouter[("OpenRouter API")]

  evalpy["Inspect AI (evals/)"] -->|"JSON-lines stdio"| bridge["Node Eval Bridge (src/eval/bridge.ts)"]
  bridge --> sim
  bridge --> agent
```

### Compile-Time & Lint-Time Purity Guardrails

- **`src/sim/` Isolation**: Compiled under `tsconfig.sim.json` (`"lib": ["es2024"]`, zero `"DOM"` or `"node"` types) and protected by ESLint `no-restricted-imports` forbidding imports from `controllers/`, `render/`, `audio/`, `server/`, `eval/`, or `app/`.
- **Headless Package Entry (`src/index.ts`)**: Exports pure `src/sim/` and `src/controllers/` contracts for Vitest, `ReplayController`, and `src/eval/bridge.ts`.
- **Browser Entry (`index.html` → `src/app/main.ts`)**: Owns `requestAnimationFrame`, host-side hit-stop, outer DOM/HUD, and dynamic `import()` of `ModernRenderer`.

---

## 3. Spec Chapters

| Chapter | Scope | Primary Source Tickets & ADRs |
|---|---|---|
| [01 — Simulation & Mechanics](01-simulation-and-mechanics.md) | `RunState`, 9-pass `stepSimulation`, locked `RulesConfig`, Classic & **Showcase** mechanics, **Enemy** AI, `SimEvent` union | [#5](https://github.com/ZeleMate/bubble-trouble/issues/5), [#6](https://github.com/ZeleMate/bubble-trouble/issues/6), [#8](https://github.com/ZeleMate/bubble-trouble/issues/8), [#10](https://github.com/ZeleMate/bubble-trouble/issues/10), [ADR 0004](../decisions/0004-pure-simulation-architecture-and-seams.md), [ADR 0005](../decisions/0005-modern-webgpu-renderer-and-showcase-extensions.md), [ADR 0008](../decisions/0008-sixteen-by-eleven-arena-and-bubble-mazes.md) |
| [02 — Presentation & Audio](02-presentation-and-audio.md) | `Renderer` & `AudioSink` **Seams**, Retro 2D `640 × 480` borderless frame & shell, `SpriteAtlas` (`56` IDs), Modern WebGPU/TSL 3D, `ModelRegistry` (`23` IDs), dual procedural `SoundBank`s | [#7](https://github.com/ZeleMate/bubble-trouble/issues/7), [#8](https://github.com/ZeleMate/bubble-trouble/issues/8), [#14](https://github.com/ZeleMate/bubble-trouble/issues/14), [#87](https://github.com/ZeleMate/bubble-trouble/issues/87), [ADR 0004](../decisions/0004-pure-simulation-architecture-and-seams.md), [ADR 0005](../decisions/0005-modern-webgpu-renderer-and-showcase-extensions.md), [ADR 0009](../decisions/0009-authentic-1996-retro-frame-and-visual-overhaul.md) |
| [03 — Agent Run & Security](03-agent-run-and-security.md) | `AgentRunAdapter`, **Tactical**/**Arcade Live** pacing, flat Zod `AgentPlanSchema`, `serializeArenaSnapshot`, Vite BFF proxy, HUD takeover | [#4](https://github.com/ZeleMate/bubble-trouble/issues/4), [#9](https://github.com/ZeleMate/bubble-trouble/issues/9), [ADR 0006](../decisions/0006-openrouter-agent-run-controller-and-bff-proxy.md), [`agent-policy.md`](../agent-policy.md), [`THREAT_MODEL.md`](../THREAT_MODEL.md) |
| [04 — Levels & Campaigns](04-levels-and-campaigns.md) | Discriminated `LevelDefinition` schema, `BossConfig`, `validateLevel()` invariants, all 12 Classic & 3 **Showcase** blueprints | [#6](https://github.com/ZeleMate/bubble-trouble/issues/6), [#8](https://github.com/ZeleMate/bubble-trouble/issues/8), [#13](https://github.com/ZeleMate/bubble-trouble/issues/13), [ADR 0008](../decisions/0008-sixteen-by-eleven-arena-and-bubble-mazes.md) |
| [05 — Testing, Replays & Evals](05-testing-replays-and-evals.md) | Vitest pure-planner ≥90% coverage split, FNV-1a RLE **Replays**, `fast-check` invariants, OWASP matrix, Inspect AI stdio bridge, Playwright smoke | [#15](https://github.com/ZeleMate/bubble-trouble/issues/15), [ADR 0003](../decisions/0003-openrouter-evals.md), [ADR 0007](../decisions/0007-testing-replay-harness-and-inspect-eval-bridge.md) |
| [06 — Implementation Milestones](06-milestones.md) | PR-sized vertical slices (`M0`–`M6`), lazy dependency staging, acceptance criteria, and verification gates | [#19](https://github.com/ZeleMate/bubble-trouble/issues/19), [`AGENTS.md`](../../AGENTS.md) |

---

## 4. Cross-Ticket Reconciliations Locked in Ticket #19

Resolved during [Assemble consolidated Game Design & Architecture Spec and vertical-slice implementation milestone plan](https://github.com/ZeleMate/bubble-trouble/issues/19):

| Item | Earlier Variance | Canonical Spec Lock |
|---|---|---|
| `playerDyingTicks` | `75` **Ticks** (`#6`) vs. `60` **Ticks** (`#10` prototype) | **`60` Ticks** (`1.0 s` at `60 Hz`) |
| Host-side `hitStopFrames` | `3–5` **Frames** in Modern (`#8`) vs. `2` **Frames** (`#10`) | **`2` Frames** on normal enemy crush / standard **Dynamite** detonation (Retro & Modern); **`4` Frames** in Modern on peak spectacle events (`3+` multi-kill, Super **Dynamite**, **Jewel Fusion**, **Abyssal Kraken** phase break); `0` under `prefers-reduced-motion` or fast-forward |
| **Showcase 2** theme | Reused `act4_abyss` in `#14` vs. `showcase_biolum` in `#13` | Canonical **6-theme union** (`act1_shallows`, `act2_coral`, `act3_kelp`, `act4_abyss`, `showcase_biolum`, `showcase_volcanic`), where `showcase_biolum` inherits `act4_abyss` base colors + `#38F2D6` cyan glints/caustics |
| `AudioSyncState` & `LevelDefinition.act` | `AudioSyncState` carried `{ act, mode }` (`#7`/`#14`) while `LevelDefinition` introduced explicit `musicTrack` (`#13`) | `AudioSyncState` uses `{ musicTrack: "act1" \| "act2" \| "act3" \| "act4" \| "kraken", bossPhase: 0 \| 1 \| 2 \| 3 }`; `LevelDefinition` is a discriminated union on `mode: "classic"` (required `act`) vs. `mode: "showcase"` (no `act`) |
