# Bubble Trouble (*Tide Poppers*)

A retro-inspired remake of the 1996 Mac arcade puzzle-action game *Bubble Trouble*, built from scratch in TypeScript. Play as **Pip**, a pufferfish darting through `16 × 11` underwater arenas, sliding bubbles to crush sea creatures, setting off dynamite chains, triggering jewel fusions, and taking on the Abyssal Kraken.

Switch live between a 1996-style **Retro** 2D renderer and a Three.js WebGPU **Modern** 3D reef renderer mid-run without resetting the arena, record deterministic replays, or hand the controls to an LLM through **Agent Run**.

![A dynamite blast in Modern 3D with a fireball, bounce bubbles, and score popup](docs/screenshots/modern-action.jpg)

## Quickstart

Requires **Node.js 26 LTS** (`>=26`) and **pnpm** (`12.22.0`). Everything runs locally on `127.0.0.1`.

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Open the local `http://127.0.0.1` URL printed by Vite.

### Controls

| Key | Action |
| --- | --- |
| `Arrow keys` / `WASD` | Move Pip (remaps to camera orientation when orbiting in Modern) |
| `Space`, `Z`, `J`, or `Enter` | Push an adjacent bubble or trapped enemy |
| `V` | Cycle Modern camera angle (`Raised` → `Overhead` → `3rd-Person`) |
| `Q` / `E` | Orbit the Modern 3rd-person camera `90°` left or right |
| `R` | Start the current Trick Shot again |
| `P` or `Esc` | Pause or resume |
| `M` | Mute or unmute audio |

Use the top bar to switch between the **Classic**, **Showcase**, **Daily** and **Tricks** modes, flip between **Retro** and **Modern** rendering on the fly, open **Settings** (quality, Reef Radar, scanlines, scaling, which ghost to race), export or play back a **Replay** at `1×` / `2×` / `4×` speed, or start an **Agent Run**.

## Ways to Play

- **Classic and Showcase:** the 12-level campaign, and three modern levels that end with the Abyssal Kraken.
- **Daily Reef:** three new levels every day, the same for everyone, with a best score for the day and a count of days in a row. It works without a server.
- **Trick Shots:** ten small puzzles where the enemies hold still and one to four pushes have to clear the level.
- **Level Board:** start at any level you have reached, and see your medals and best times.
- **Medals:** three per level, for clearing it with half of the time left, for losing no life, and for crushing two enemies at once.
- **Ghosts:** race a see-through Pip that swims your fastest clear, or the fastest one of the LLM agent.

| Level Board (Modern and Retro) | Trick Shots (Modern and Retro) |
| --- | --- |
| ![Level Board with a small map, medals and best time for each level](docs/screenshots/level-board.jpg) | ![Two Trick Shots with the pushes that are left in the HUD](docs/screenshots/trick-shots.jpg) |

<details>
<summary>More screenshots: Daily Reef, medals, ghosts &amp; bank shots</summary>

| Daily Reef | Medals |
| --- | --- |
| ![Title screen with the Daily Reef, and one of its levels](docs/screenshots/daily-reef.jpg) | ![Medals at the end and at the start of a level](docs/screenshots/medals.jpg) |

| Your ghost | The agent's ghost | Bank shot |
| --- | --- | --- |
| ![Pip racing a blue ghost](docs/screenshots/ghost-pip.jpg) | ![Pip racing the green ghost of the agent](docs/screenshots/agent-ghost.jpg) | ![A hit after a rebound with its bonus](docs/screenshots/bank-shot.jpg) |

</details>

## Retro & Modern Side by Side

Both renderers drive the same 60 Hz simulation, so toggling between Retro (`640 × 480` pre-rendered 2D arcade art) and Modern (lazy-loaded Three.js WebGPU with automatic WebGL2 fallback) keeps your run intact.

| Classic (`classic-01` — *Tidepool Warmup*) | Showcase (`showcase-03` — *Caldera of the Abyssal Kraken*) |
| --- | --- |
| ![Retro Classic](docs/screenshots/retro-classic.jpg) | ![Retro Abyssal Kraken](docs/screenshots/retro-kraken.jpg) |
| *Retro 2D* | *Retro 2D (Abyssal Kraken)* |
| ![Modern Classic](docs/screenshots/modern-classic.jpg) | ![Modern Abyssal Kraken](docs/screenshots/modern-kraken.jpg) |
| *Modern 3D (Raised Camera)* | *Modern 3D (Abyssal Kraken)* |

<details>
<summary>More screenshots: Retro Acts, Showcase levels, Title Screens &amp; Modern cameras</summary>

| Act 2 (`classic-05`) | Act 3 (`classic-08`) | Act 4 (`classic-11`) |
| --- | --- | --- |
| ![Retro Act 2, scarlet volcanic floor](docs/screenshots/retro-act2.jpg) | ![Retro Act 3, magenta stone floor](docs/screenshots/retro-act3.jpg) | ![Retro Act 4, cobalt sphere floor](docs/screenshots/retro-act4.jpg) |

| Showcase 1 (`showcase-01`) | Showcase 2 (`showcase-02`) |
| --- | --- |
| ![Retro Showcase 1, Currents on the Act 1 floor](docs/screenshots/retro-showcase-01.jpg) | ![Retro Showcase 2, dark sapphire floor](docs/screenshots/retro-showcase-02.jpg) |

| Retro Title Screen | Modern Title Screen |
| --- | --- |
| ![Retro Title Screen](docs/screenshots/retro-title-screen.jpg) | ![Modern Title Screen](docs/screenshots/modern-title-screen.jpg) |

![Modern Camera Views — Raised, 3rd-Person, and Overhead](docs/screenshots/modern-views-contact-sheet.jpg)

</details>

## What's Included

- **12-level Classic campaign (4 acts):** Tight `16 × 11` bubble mazes spanning four themed acts, four enemy archetypes (Drift Urchin, Pinch Crab, Ink Squid, and Volt Jelly), four bounce tiers (Clear, Blue, Purple, Gold), standard and super dynamite cascades, jewel fusion, rising drifters (Freeze, Invisibility, and `P-E-A-R-L` 1-Up letters), multi-kill bonus multipliers up to `×5`, and bank shots that score more for every rebound before the hit.
- **3 Showcase levels:** Opt-in modernized arenas introducing directional underwater currents (which drift swimmers and deflect sliding bubbles) and a three-phase Abyssal Kraken encounter, playable in either renderer.
- **Dual renderers and procedural audio:** Retro pairs supersampled `40 × 40` sprites and seamless `256 × 256` seabed tiles with chiptune audio and classic starburst VFX. Modern renders sunlit caustics, swaying coral reefs, pearl bubbles, sculpted 3D creatures, kinetic shockwaves, a frameless HUD with Reef Radar, and stereo-panned procedural audio with smooth crossfades.
- **Lively reactions, deterministic core:** Crushed enemies flatten and tumble away, doomed ones panic, Pip hops and grins after a big hit, dynamite rolls out fireballs, close calls get a cheer, and the music builds up with the multiplier. Modern shows where a pushed bubble will go, and replays the best hit of a cleared level in slow motion. All of it lives in the presentation layer so replays never drift.
- **Pure simulation and deterministic replays:** The 60 Hz simulation in `src/sim/` has zero DOM or Node imports, hashes every state with 64-bit FNV-1a, and records compact RLE replays you can export, import, and play back at `1×`, `2×`, or `4×` speed.
- **Agent Run (OpenRouter):** Hand the controls to an LLM through a localhost-only Vite proxy, choose **Tactical** (pause while thinking) or **Arcade Live** pacing, edit the strategy prompt or reasoning effort, and click **Take Over (Human)** at any time without resetting the arena.

## Agent Run Setup

Agent Run calls [OpenRouter](https://openrouter.ai/) through the local Vite BFF proxy and spends real API credits. Keep `OPENROUTER_API_KEY` out of `.env*` files and browser storage, and inject it only into the dev server environment at launch:

```bash
# macOS Keychain (recommended) — store once:
security add-generic-password -U -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w

# Launch with the key in the local server process only:
OPENROUTER_API_KEY="$(security find-generic-password -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w)" pnpm run dev
```

On Linux or Windows, pass `OPENROUTER_API_KEY` directly in your shell environment when starting `pnpm run dev` (never commit it or save it in a `.env*` file).

Open **Agent Run** in the HUD, pick a model, and click **Start Agent**.

### Allowed Models & Spend Caps

The local BFF (`POST /api/agent/act`) only accepts these four pinned models and rejects everything else with `400`:

| Role | Model ID | Default `reasoning_effort` |
| --- | --- | --- |
| Default | `deepseek/deepseek-v4.1-flash-1017` | `none` |
| Low-cost Flash alternative | `z-ai/glm-5.3-flash` | `low` (fallback when `none` is selected) |
| OpenAI fast alternative | `openai/gpt-6-luna` | `none` |
| Anthropic fast alternative | `anthropic/claude-haiku-5.5` | `none` |

- **Spend guardrails:** `$0.25` default cap per run (adjustable in the HUD up to the `$1.00` local BFF session cap, configurable via `AGENT_SESSION_CAP_USD`), backed by a recommended `$5.00/day` OpenRouter per-key cap, serialized upstream requests, `15 s` timeouts, and a 5-strike failure breaker.
- **Current capability:** Don't expect models to clear full levels reliably yet. The default model cleared `1` of `5` benchmark levels (`classic-05`) in the [latest green `16 × 11` eval run](docs/slo.md) (`0`–`1` of `5` across five recent runs, at `~$0.04` per suite).

See [docs/agent-policy.md](docs/agent-policy.md) and [docs/secrets.md](docs/secrets.md) for the full runtime policy and key-rotation details.

## Architecture

The codebase separates pure deterministic simulation from input controllers, rendering, audio, the localhost proxy, and evals behind narrow interfaces:

| Path | Responsibility |
| --- | --- |
| `src/sim/` | Pure 60 Hz 9-pass simulation engine, seeded PRNG, `16 × 11` level layouts, validator, and FNV-1a state hashing (zero DOM or Node imports) |
| `src/controllers/` | Keyboard input (with camera-yaw remapping), replay playback, Agent Run adapter, snapshot serialization, and Zod plan validation |
| `src/render/` | Shared `Renderer` interface, Retro 2D renderer and sprite atlas (`retro/`), lazy-loaded Three.js WebGPU/WebGL2 Modern renderer (`modern/`), and shared posable 3D cast (`cast/`) |
| `src/audio/` | Procedural Web Audio engine with hot-swappable Retro and Modern sound banks |
| `src/server/` | Localhost-only Vite BFF proxy (`agentProxy.ts`) for `/api/agent/health` and `/api/agent/act` |
| `src/app/` | Browser host loop, hit-stop timing, Reef Radar, Retro shell, and Modern HUD |
| `src/eval/` | Headless Node JSON-lines stdio bridge for offline and live evals |
| `evals/` | [Inspect AI](https://inspect.aisi.org.uk/) `red_team`, `golden`, and `benchmark` suites |
| `test/` | Vitest unit, property (`fast-check`), and DOM tests, golden replay fixtures, and Playwright Chromium smoke tests |
| `scripts/` | Golden replay recorder/rehasher, Retro sprite and seabed bakes, and repo tooling |
| `docs/` | Game design & architecture spec, MADR decision records, threat model, agent policy, SLOs, and runbooks |

Imports only point towards `src/sim/`, and each layer names what it offers in its `index.ts`. ESLint checks both. [ADR 0014](docs/decisions/0014-deep-modules-inside-layers.md) explains how the modules inside a layer are cut: a small interface in front, and the files behind it in a folder of the same subject.

## Development

Toolchains: **Node.js 26 LTS** (`pnpm`), plus [uv](https://docs.astral.sh/uv/) for git hooks and Python evals.

```bash
# Install repo git hooks once
uvx pre-commit install

# Full verification suite (matches CI)
pnpm run format:check
pnpm run lint
pnpm run typecheck
pnpm run test:coverage      # Vitest (>= 90% lines & branches)
pnpm run build              # Builds library/eval bridge (dist/) and web app (dist/web/)
pnpm run test:e2e           # Playwright Chromium smoke tests (run `pnpm exec playwright install chromium` once)
uvx pre-commit run --all-files
```

<details>
<summary>Asset bakes, golden replays, benchmarks &amp; eval commands</summary>

```bash
# Re-bake Retro sprite sheets (after changing src/render/cast/) or seabeds
pnpm run sprites:bake       # add `--contact-sheet FILE` for an overview sheet
pnpm run seabeds:bake

# Re-record or rehash golden replays after level or simulation changes
pnpm run replays:record     # or target specific levels: `pnpm run replays:record 01 05`
pnpm run replays:rehash     # when only SIM_RULES_VERSION changes

# Modern GPU frame-budget benchmark
# Run `pnpm run dev`, then open http://127.0.0.1:5173/scripts/bench/modernFrame.html

# Offline eval bridge self-test and mock suite (free, no API key needed)
pnpm run build
uv run --locked evals/run.py --self-test
uv run --locked evals/run.py --mock

# Live OpenRouter eval suite (requires OPENROUTER_API_KEY; capped at $0.50/suite)
OPENROUTER_API_KEY="$(security find-generic-password -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w)" \
  uv run --locked evals/run.py --model openrouter/deepseek/deepseek-v4.1-flash-1017
```

</details>

## Security

- **Localhost-only proxy:** Dev and preview servers bind to `127.0.0.1`, reject non-loopback requests or cross-origin headers, and cannot be framed by other pages. The built page carries a same-origin Content Security Policy.
- **No browser secrets and no agent tools:** `OPENROUTER_API_KEY` stays strictly in server `process.env`. OpenRouter requests omit function-calling tools and require strict JSON schema plans validated with Zod on both server and client.
- **Prompt and output hygiene:** Arena snapshots are numeric/enum-only, strategy prompts strip control characters and XML delimiters, plans are size-bounded, and model thoughts render strictly via `textContent`.
- **Supply-chain and logging hygiene:** Proxy logs omit prompt/response payloads by default, pnpm enforces a 7-day release cooldown and blocks install scripts, and CI pins all GitHub Actions by commit SHA alongside OSV-Scanner, CodeQL, and Gitleaks.

See [SECURITY.md](SECURITY.md) to report vulnerabilities and [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for the full OWASP ASVS / LLM / ASI analysis.

## Documentation

| Document | Contents |
| --- | --- |
| [Game Design & Architecture Spec](docs/spec/README.md) | Canonical rules, visual/audio spec, and milestone docs |
| [Domain Glossary](GLOSSARY.md) & [ADRs](docs/decisions/) | Shared vocabulary and architecture decision records |
| [Agent Policy](docs/agent-policy.md) & [Eval Baseline](docs/slo.md) | Model allowlist, USD budgets, and benchmark results |
| [Threat Model](docs/THREAT_MODEL.md) & [Secrets](docs/secrets.md) | Security analysis, Keychain workflow, and key rotation |
| [Setup Checklist](docs/SETUP.md) & [Dependencies](docs/dependencies.md) | Repo setup checklist and supply-chain policy |
| [Contributing](CONTRIBUTING.md), [Code of Conduct](CODE_OF_CONDUCT.md) & [Agent Guide](AGENTS.md) | Workflow, conventions, and verification commands |
| [Changelog](CHANGELOG.md) & [Runbooks](docs/runbooks/README.md) | Release history and operational playbooks |

## Clean-Room Notice & License

All code, art, procedural audio, character names (*Tide Poppers*, Pip, Drift Urchin, Pinch Crab, Ink Squid, Volt Jelly, Abyssal Kraken, PEARL), and all level layouts are original clean-room work—no original 1996 assets, binaries, or layouts are used.

Licensed under the [MIT License](LICENSE). Bundled fonts (Pixelify Sans and Silkscreen in `public/fonts/`) are licensed under the SIL Open Font License 1.1.
