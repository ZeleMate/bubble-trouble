# Bubble Trouble (*Tide Poppers*)

Clean-room, retro-inspired remake of 1996 *Bubble Trouble* in TypeScript—featuring a 12-**Level** Classic campaign, 3 modernized **Showcase** **Levels**, hot-swappable Retro 2D and Modern WebGPU 3D renderers, deterministic **Replays**, and an OpenRouter **Agent Run** mode.

You play **Pip**, a pufferfish navigating `16 × 11` underwater **Arenas**, sliding **Bubbles** to crush sea creatures, triggering **Dynamite** chains and **Jewel Fusion**, and facing the **Abyssal Kraken**.

## Visual Showcase

Switch between **Retro** (borderless `640 × 480` 1996 pre-rendered pixel-arcade canvas) and **Modern** (lazy-loaded Three.js WebGPU 3D reef renderer with WebGL2 fallback, a raised `40°` default camera, and optional overhead and `18°` 3rd-person cameras) at any time mid-**Run** without resetting the **Arena**.

| Classic Campaign (`classic-01` — *Tidepool Warmup*) | Showcase Boss (`showcase-03` — *Caldera of the Abyssal Kraken*) |
|---|---|
| ![Retro Classic](docs/screenshots/retro-classic.jpg) | ![Retro Kraken](docs/screenshots/retro-kraken.jpg) |
| **Retro (2D `640 × 480` Arcade)** | **Retro (2D Showcase Boss)** |
| ![Modern Classic](docs/screenshots/modern-classic.jpg) | ![Modern Kraken](docs/screenshots/modern-kraken.jpg) |
| **Modern (3D Raised View)** | **Modern (3D Showcase Boss)** |

![A Dynamite blast in Modern: a fireball, a crushed Enemy and a score popup](docs/screenshots/modern-action.jpg)

<details>
<summary>Retro Acts & Showcase Gallery</summary>

| Act 2 (`classic-05`) | Act 3 (`classic-08`) | Act 4 (`classic-11`) |
|---|---|---|
| ![Retro Act 2, scarlet volcanic floor](docs/screenshots/retro-act2.jpg) | ![Retro Act 3, magenta stone floor](docs/screenshots/retro-act3.jpg) | ![Retro Act 4, cobalt sphere floor](docs/screenshots/retro-act4.jpg) |

| Showcase 1 (`showcase-01`) | Showcase 2 (`showcase-02`) |
|---|---|
| ![Retro Showcase 1, Currents on the Act 1 floor](docs/screenshots/retro-showcase-01.jpg) | ![Retro Showcase 2, dark sapphire floor](docs/screenshots/retro-showcase-02.jpg) |

</details>

<details>
<summary>Title Screens & Modern Camera Modes Gallery</summary>

| Retro Title Screen | Modern Title Screen |
|---|---|
| ![Retro Title Screen](docs/screenshots/retro-title-screen.jpg) | ![Modern Title Screen](docs/screenshots/modern-title-screen.jpg) |

![Modern Camera Views — Raised, 3rd-Person, and Overhead](docs/screenshots/modern-views-contact-sheet.jpg)

</details>

## Features

- **12-Level Classic Campaign (4 Acts)**: Dense `16 × 11` **Bubble** mazes across 4 themed **Acts** (`act1_shallows`, `act2_coral`, `act3_kelp`, `act4_abyss`), 4 **Enemy** archetypes (**Drift Urchin**, **Pinch Crab**, **Ink Squid**, **Volt Jelly**), 4 **Bounce Tiers** (Clear `0`, Blue `1`, Purple `2`, Gold `3`), **Dynamite** (Standard and Super) cascades, **Jewel Fusion**, rising **Drifters** (Freeze, Invisibility, and **PEARL** 1-Up letters), and multi-kill **Bonus Multiplier** (`×1`–`×5`).
- **3 Showcase Levels**: Opt-in modernized **Arenas** adding directional **Currents** (drifting swimmers and deflecting perpendicular sliding **Bubbles**) and a 3-phase **Abyssal Kraken** boss encounter, playable under either renderer.
- **Dual Renderers & Frameless Editorial HUD**: Live **Retro** ↔ **Modern** switching. **Retro** pairs Ray Dream-style `40 × 40` supersampled sprites with seamless `256 × 256` seabed tiles, in-canvas rainbow marker HUD, and 1996 starburst/star-scatter VFX. **Modern** brings WebGPU/TSL sunlit water with traced caustics, sunken ruins in a dense coral reef that sways with every big hit, solid pearl **Bubbles**, sculpted bio-luminous actors animated with `AnimationMixer`, a raised `40°` default camera, a panoramic `18°` 3rd-person camera with `Q`/`E` orbit, kinetic shockwaves/scorch/cavitation VFX, a frameless editorial HUD, and an Astrolabe Reef Radar with viewport edge threat flares.
- **Made to Be Fun**: crushed **Enemies** go flat and tumble away, doomed ones panic, **Pip** hops and grins after a good hit, **Dynamite** rolls out real fireballs, and every cleared **Level** ends in a party. All of it is presentation, so **Replays** stay deterministic.
- **Dual Procedural Web Audio**: Swaps `RetroSoundBank` (chiptune motifs + SFX) ↔ `ModernSoundBank` (camera-relative stereo panning, procedural `ConvolverNode` reverb, reactive stingers, and `~300 ms` crossfades).
- **Deterministic Simulation & Replays**: Pure 60 Hz simulation core (`src/sim/`, zero DOM or Node imports), synchronous 64-bit FNV-1a state hashing, and exportable/importable RLE **Replays** with `1×` / `2×` / `4×` playback.
- **OpenRouter Agent Run**: Prompt-driven LLM gameplay behind a localhost-only Vite BFF proxy (`src/server/agentProxy.ts`), offering **Tactical** (pause-on-think) and **Arcade Live** pacing, editable **Strategy Prompts**, `reasoning_effort` selection, USD spend caps, and instant mid-**Run** **Take Over (Human)**.

## Quickstart & Controls

**Prerequisites:** Node.js 26 LTS (`>=26`) and `pnpm` (`12.22.0`). The game runs strictly locally on `127.0.0.1`.

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Open the `http://127.0.0.1` address printed by Vite.

| Key | Action |
|---|---|
| `Arrow keys` or `WASD` | Move **Pip** (remaps automatically to camera orientation during Modern `Q`/`E` orbit) |
| `Space`, `Z`, `J`, or `Enter` | Push an adjacent **Bubble** or trapped **Enemy** |
| `Q` / `E` | Orbit Modern 3rd-person camera `90°` left / right |
| `V` | Cycle Modern camera mode (`Raised` → `Overhead` → `3rd-Person`) |
| `P` or `Esc` | Pause / resume |
| `M` | Mute / unmute audio |

In the shell controls, choose **Classic** or **Showcase** under **Mode**, **Retro** or **Modern** under **Render**, adjust **Settings** (**Quality**, **Reef Radar**, **Scanlines**, **Scaling**), open **Replay** to export/import **Runs** at `1×`/`2×`/`4×` speed, or open **Agent Run** to let an LLM take the controls.

## Agent Run Setup & Cost Guardrails

**Agent Run** uses [OpenRouter](https://openrouter.ai/) and spends real credits. Store `OPENROUTER_API_KEY` in macOS Keychain (never in `.env*` files or browser storage) and inject it into the server process environment at launch:

```bash
# Store or update OPENROUTER_API_KEY in macOS Keychain once
security add-generic-password -U -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w

# Launch Vite with the key in the local BFF server environment only
OPENROUTER_API_KEY="$(security find-generic-password -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w)" pnpm run dev
```

Open **Agent Run** in the HUD, select a model, and click **Start Agent**. Click **Take Over (Human)** at any moment to reclaim keyboard control without resetting the **Arena**.

### Pinned Model Allowlist & Budgets

The local BFF (`POST /api/agent/act`) enforces a strict 4-model allowlist and rejects unpinned model IDs with `400`:

| Role | Model ID (Pinned) | Default `reasoning_effort` |
|---|---|---|
| Default **Agent Run** | `deepseek/deepseek-v4.1-flash-1017` | `none` |
| Ultra-low-cost Flash alternative | `z-ai/glm-5.3-flash` | `low` (mandatory fallback when `none` is selected) |
| OpenAI fast small alternative | `openai/gpt-6-luna` | `none` |
| Anthropic fast small alternative | `anthropic/claude-haiku-5.5` | `none` |

- **Spend caps**: `$0.25` default per **Run** (HUD-adjustable up to the `$1.00` local BFF session cap, configurable via `AGENT_SESSION_CAP_USD`), backed by a recommended `$5.00/day` OpenRouter per-key cap (`GET /api/v1/key` pre-flight check).
- **Resilience**: `15 s` HTTP `AbortController` timeout, serialized upstream requests, non-retryable halt on `401`/`402`/`403`/spend-`429`/missing cost metadata, and a 5-strike consecutive failure circuit breaker.
- **Current capability baseline**: Don't expect the agent to clear full **Levels** reliably yet—the default model cleared `1` of `5` **Levels** (`classic-05`) in the [latest green `16 × 11` benchmark](docs/slo.md) (`0`–`1` of `5` across five recent nightly runs, at `~$0.04` per full eval suite).

See [docs/agent-policy.md](docs/agent-policy.md) and [docs/secrets.md](docs/secrets.md) for the full runtime policy and key-rotation details.

## Architecture & Repository Layout

The codebase separates pure deterministic simulation from controllers, presentation, audio, the localhost BFF, and Inspect AI evals through narrow interfaces:

| Path | Purpose |
|---|---|
| `src/sim/` | Pure 60 Hz 9-pass simulation engine, PRNG, `16 × 11` **Level** blueprints, `validateLevel()`, FNV-1a hashing (`tsconfig.sim.json`, zero DOM/Node imports) |
| `src/controllers/` | `KeyboardController` (with camera-yaw input remapping), `ReplayController`, `AgentRunAdapter`, `serializeArenaSnapshot`, `promptBuilder`, Zod `AgentPlanSchema` |
| `src/render/` | `Renderer` interface, 2D `RetroRenderer` + procedural/sheet `SpriteAtlas` + title screen art (`retro/`), lazy-loaded 3D Three.js WebGPU/WebGL2 `ModernRenderer` + `ModelRegistry` (`modern/`), posable 3D creatures shared by both (`cast/`) |
| `src/audio/` | `AudioSink` interface, `WebAudioSink`, `NullAudioSink`, `RetroSoundBank`, `ModernSoundBank` |
| `src/server/` | Localhost-only Vite dev/preview BFF proxy (`agentProxy.ts`) for `/api/agent/health` and `/api/agent/act` |
| `src/app/` | Browser host loop, hit-stop scheduler, Astrolabe Reef Radar (`reefRadar.ts`), borderless 1996 Retro shell, and frameless editorial Modern HUD |
| `src/eval/` | Headless Node JSON-lines stdio eval bridge (`dist/eval/bridge.js`) |
| `evals/` | [Inspect AI](https://inspect.aisi.org.uk/) `red_team`, `golden`, and `benchmark` eval suite (`run.py`, `tasks.py`, `suite_runtime.py`) |
| `test/` | Vitest unit/property (`fast-check`)/DOM (`happy-dom`) tests, golden **Replay** fixtures, and Playwright Chromium E2E smoke suite (`test/e2e/`) |
| `scripts/` | Golden **Replay** recorder/rehasher (`record-replays.ts`, `rehash-replays.ts`), Retro sprite & seabed bakes (`bake-sprites.ts`, `bake-seabeds.ts`), and GitHub repo/template checks (`bootstrap-github.sh`, `template-update-check.sh`) |
| `docs/` | Canonical spec (`docs/spec/`), MADR ADRs (`docs/decisions/`), threat model, agent policy, secrets, SLOs, and setup checklist |

## Development, Testing & Evals

Toolchains: Node.js 26 LTS (`pnpm`), plus [uv](https://docs.astral.sh/uv/) for git hooks and Python evals.

```bash
# Install git hooks (Prettier, Gitleaks, actionlint, zizmor, workflow schemas)
uvx pre-commit install

# Full verification suite (same checks enforced in CI)
pnpm run format:check
pnpm run lint
pnpm run typecheck
pnpm run test:coverage      # Vitest (node + happy-dom projects; >= 90% lines & branches)
pnpm run build              # Builds dist/ (eval bridge + library) and dist/web/ (Vite app)
pnpm run test:e2e           # Playwright Chromium smoke suite (run `pnpm exec playwright install chromium` once)
uvx pre-commit run --all-files
```

### Retro Sprites

```bash
# Re-bake the Retro sprite sheets after changing a model in src/render/cast/
pnpm run sprites:bake       # add `--contact-sheet FILE` for an enlarged overview
pnpm run seabeds:bake       # redraw all six Retro seabeds
```

### Modern Frame Budget

```bash
# Then open http://127.0.0.1:5173/scripts/bench/modernFrame.html in a browser with a real GPU
pnpm run dev                # target: 8 ms median at High on an Apple M5
```

### Golden Replays & Inspect AI Evals

```bash
# Re-record or rehash golden Replays after Level or rules changes
pnpm run replays:record     # or target specific fixtures: `pnpm run replays:record 01 05`
pnpm run replays:rehash     # when only SIM_RULES_VERSION changes

# Offline eval bridge self-test and mock suite (free, no API key needed)
pnpm run build
uv run --locked evals/run.py --self-test
uv run --locked evals/run.py --mock

# Live OpenRouter eval suite (requires OPENROUTER_API_KEY; capped at $0.50/suite)
OPENROUTER_API_KEY="$(security find-generic-password -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w)" \
  uv run --locked evals/run.py --model openrouter/deepseek/deepseek-v4.1-flash-1017
```

## Security

- **Localhost-only BFF**: Vite dev/preview servers bind to `127.0.0.1` and reject non-loopback `remoteAddress`, invalid `Host`/`Origin`, and non-`same-origin` `Sec-Fetch-Site` headers (`ASI03`).
- **Zero tools & zero browser secrets**: `OPENROUTER_API_KEY` stays strictly in server `process.env`; OpenRouter calls omit `tools` and use strict `json_schema` structured outputs (`LLM03`, `ASI02`).
- **Prompt & output hygiene**: **Arena** telemetry is numeric/enum-only, **Strategy Prompts** strip control characters and XML delimiter tags, and model **Plans** are bounded (`32 KiB` raw / `4,000`-char `thought`), Zod-validated on both BFF and client, and rendered strictly via `textContent` (`LLM01`, `LLM10`).
- **Metadata-only logging & supply-chain controls**: Proxy logs record `captureContent: "NO_CONTENT"` with redacted error strings (`LLM08`); `pnpm-workspace.yaml` enforces a 7-day release cooldown (`minimumReleaseAge: 10080`), `trustPolicy: no-downgrade`, and blocked install scripts; CI pins all GitHub Actions to full commit SHAs and runs OSV-Scanner, Semgrep, and Gitleaks.

See [SECURITY.md](SECURITY.md) for vulnerability reporting and [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for the complete OWASP ASVS / LLM / ASI analysis.

## Documentation

- [Game Design & Architecture Spec](docs/spec/README.md)
- [Domain Glossary](GLOSSARY.md)
- [Architecture Decisions (MADR)](docs/decisions/)
- [Agent Runtime Policy](docs/agent-policy.md)
- [Threat Model](docs/THREAT_MODEL.md)
- [Secrets Management](docs/secrets.md)
- [Service Levels & Eval Baseline](docs/slo.md)
- [Setup Checklist](docs/SETUP.md)
- [Dependency Policy](docs/dependencies.md)
- [Runbooks](docs/runbooks/README.md)
- [Security Policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Changelog](CHANGELOG.md)
- [Agent Coding Guide](AGENTS.md)
- [License (MIT)](LICENSE)

## Clean-Room IP & License

All source code, visual assets, procedural audio, character names (*Tide Poppers*, **Pip**, **Drift Urchin**, **Pinch Crab**, **Ink Squid**, **Volt Jelly**, **Abyssal Kraken**, **PEARL**), and all 15 **Level** layouts are 100% original clean-room implementations; no original 1996 assets, binaries, or layouts are used.

Licensed under the [MIT License](LICENSE). Bundled fonts (**Pixelify Sans** and **Silkscreen** in `public/fonts/`) are licensed under the SIL Open Font License 1.1.
