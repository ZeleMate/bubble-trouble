# Bubble Trouble (*Tide Poppers*)

A clean-room remake of the 1996 Mac arcade game *Bubble Trouble*, written in TypeScript. You play Pip, a pufferfish who pushes bubbles through underwater mazes to crush sea creatures, set off dynamite and fuse jewels.

The game has a 2D **Retro** renderer and a 3D **Modern** renderer, and you can switch between them during a run. In **Agent Run**, a large language model plays instead of you.

![A dynamite blast in Modern 3D with a fireball, bounce bubbles, and score popup](docs/screenshots/modern-action.jpg)

## Quickstart

You need Node.js 26 or later and pnpm 12.22.0.

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Open the `http://127.0.0.1` address that Vite prints. The game runs locally and needs no account or API key, except for Agent Run.

### Controls

| Key | Action |
| --- | --- |
| Arrow keys or `WASD` | Move Pip |
| `Space`, `Z`, `J` or `Enter` | Push an adjacent bubble or trapped enemy |
| `R` | Restart the current Trick Shot |
| `P` | Pause or resume |
| `Esc` | Open or close the menu |
| `M` | Mute or unmute |
| `V` | Change the Modern camera: raised, overhead or third-person |
| `Q` / `E` | Turn the third-person camera 90° left or right |

The menu pauses the run. It restarts or leaves it, switches between Retro and Modern, and opens the levels, settings, replays and Agent Run.

## Game modes

- **Classic.** A campaign of 12 levels in four acts.
- **Showcase.** Three levels with water currents, ending in a three-phase fight against the Abyssal Kraken.
- **Daily Reef.** Three new levels every day, the same for everyone. It works without a server.
- **Trick Shots.** Ten puzzles with stationary enemies, each to be solved in one to four pushes.

The Level Board lists your medals and best times, and starts a run at any level you have reached. Each level has three medals: finish with half of the time left, lose no life, and crush two enemies at once. You can also race a ghost of your own fastest clear or the agent's.

Runs can be exported as replays and played back at 1×, 2× or 4× speed.

| Level Board (Modern and Retro) | Trick Shots (Modern and Retro) |
| --- | --- |
| ![Level Board with a small map, medals and best time for each level](docs/screenshots/level-board.jpg) | ![Two Trick Shots with the pushes that are left in the HUD](docs/screenshots/trick-shots.jpg) |

<details>
<summary>More screenshots: Daily Reef, medals, ghosts and bank shots</summary>

| Daily Reef | Medals |
| --- | --- |
| ![Title screen with the Daily Reef, and one of its levels](docs/screenshots/daily-reef.jpg) | ![Medals at the end and at the start of a level](docs/screenshots/medals.jpg) |

| Your ghost | The agent's ghost | Bank shot |
| --- | --- | --- |
| ![Pip racing a blue ghost](docs/screenshots/ghost-pip.jpg) | ![Pip racing the green ghost of the agent](docs/screenshots/agent-ghost.jpg) | ![A hit after a rebound with its bonus](docs/screenshots/bank-shot.jpg) |

</details>

## Renderers

Both renderers draw the same 60 Hz simulation, so switching does not affect the run. Retro draws pre-rendered sprites at 640 × 480. Modern uses Three.js with WebGPU and falls back to WebGL2. Each has its own procedural audio.

| | Classic (`classic-01`) | Showcase (`showcase-03`) |
| --- | --- | --- |
| **Retro** | ![Retro Classic](docs/screenshots/retro-classic.jpg) | ![Retro Abyssal Kraken](docs/screenshots/retro-kraken.jpg) |
| **Modern** | ![Modern Classic](docs/screenshots/modern-classic.jpg) | ![Modern Abyssal Kraken](docs/screenshots/modern-kraken.jpg) |

<details>
<summary>More screenshots: other levels, title screens and Modern cameras</summary>

| Act 2 (`classic-05`) | Act 3 (`classic-08`) | Act 4 (`classic-11`) |
| --- | --- | --- |
| ![Retro Act 2, scarlet volcanic floor](docs/screenshots/retro-act2.jpg) | ![Retro Act 3, magenta stone floor](docs/screenshots/retro-act3.jpg) | ![Retro Act 4, cobalt sphere floor](docs/screenshots/retro-act4.jpg) |

| Showcase 1 (`showcase-01`) | Showcase 2 (`showcase-02`) |
| --- | --- |
| ![Retro Showcase 1, Currents on the Act 1 floor](docs/screenshots/retro-showcase-01.jpg) | ![Retro Showcase 2, dark sapphire floor](docs/screenshots/retro-showcase-02.jpg) |

| Retro title screen | Modern title screen |
| --- | --- |
| ![Retro title screen](docs/screenshots/retro-title-screen.jpg) | ![Modern title screen](docs/screenshots/modern-title-screen.jpg) |

![Modern camera views: raised, third-person and overhead](docs/screenshots/modern-views-contact-sheet.jpg)

</details>

## Agent Run

Agent Run sends the state of the game to a model on [OpenRouter](https://openrouter.ai/) and plays the moves it returns. **It spends real API credits.** You can pause the game while the model thinks or let it play in real time, edit the strategy prompt, and take over at any point.

Pass the API key to the dev server when you start it. Do not store it in a `.env*` file or in the browser. On macOS, use the Keychain:

```bash
# Store the key once
security add-generic-password -U -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w

# Start the server with the key
OPENROUTER_API_KEY="$(security find-generic-password -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w)" pnpm run dev
```

On Linux or Windows, set `OPENROUTER_API_KEY` in the environment of `pnpm run dev`. Then open **Agent Run**, pick a model and click **Start Agent**.

### Models and spending limits

The local proxy accepts only these models:

| Model | Default reasoning effort |
| --- | --- |
| `deepseek/deepseek-v4.1-flash-1017` (default) | `none` |
| `z-ai/glm-5.3-flash` | `low` (it cannot be turned off) |
| `openai/gpt-6-luna` | `none` |
| `anthropic/claude-haiku-5.5` | `none` |

A run stops at $0.25 by default, which you can change in the game. The proxy stops at $1.00 per session, which you can change with `AGENT_SESSION_CAP_USD`. The session total resets when the server restarts, so also set a daily limit on the OpenRouter key. We recommend $5.

Models do not clear levels reliably yet. The default model cleared none of five levels in the [latest benchmark](docs/slo.md), and one in some earlier runs.

The [agent policy](docs/agent-policy.md) describes all limits, and [docs/secrets.md](docs/secrets.md) covers key rotation.

## Architecture

The simulation is deterministic and does not depend on the DOM or Node. Input, rendering, audio and the agent are separate layers around it.

| Path | Contents |
| --- | --- |
| `src/sim/` | Simulation, level layouts, level validation and state hashing |
| `src/controllers/` | Keyboard input, replay playback, and the agent's input and plan validation |
| `src/render/` | Retro and Modern renderers, and the 3D character models they share |
| `src/audio/` | Procedural audio with Retro and Modern sound banks |
| `src/server/` | Local proxy to OpenRouter |
| `src/app/` | Game loop, menus and HUD |
| `src/eval/` | Command-line bridge between the simulation and the evals |
| `evals/` | [Inspect AI](https://inspect.aisi.org.uk/) suites for the agent |
| `test/` | Unit, property, DOM and browser tests, and golden replays |
| `scripts/` | Replay recording, sprite and seabed generation, and repository tools |

Imports only point towards `src/sim/`, and each layer exports its public interface from `index.ts`. ESLint enforces both rules. [ADR 0014](docs/decisions/0014-deep-modules-inside-layers.md) explains the module structure.

## Development

The git hooks and the Python evals also need [uv](https://docs.astral.sh/uv/). Set up once:

```bash
uvx --exclude-newer "7 days" pre-commit install
pnpm exec playwright install chromium
```

Run these checks before you open a pull request. CI runs them too.

```bash
pnpm run format:check
pnpm run lint
pnpm run typecheck
pnpm run test:coverage
pnpm run build
pnpm run test:e2e
uvx --exclude-newer "7 days" pre-commit run --all-files
```

<details>
<summary>Generated assets, golden replays, benchmark and evals</summary>

```bash
# Regenerate the Retro sprites (after changing src/render/cast/) or seabeds
pnpm run sprites:bake       # add `--contact-sheet FILE` for an overview sheet
pnpm run seabeds:bake

# Update the golden replays after changing a level or the simulation
pnpm run replays:record     # or only some levels: `pnpm run replays:record 01 05`
pnpm run replays:rehash     # if only SIM_RULES_VERSION changed

# Modern frame-time benchmark: run `pnpm run dev`, then open
# http://127.0.0.1:5173/scripts/bench/modernFrame.html

# Offline evals (free, no API key)
pnpm run build
uv run --locked evals/run.py --self-test
uv run --locked evals/run.py --mock

# Live evals (at most $0.50 per suite)
OPENROUTER_API_KEY="$(security find-generic-password -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w)" \
  uv run --locked evals/run.py --model openrouter/deepseek/deepseek-v4.1-flash-1017
```

</details>

## Security

- The dev and preview servers listen only on `127.0.0.1`, reject cross-origin requests to the proxy, and cannot be framed by other pages.
- The OpenRouter key stays in the server process and is never sent to the browser.
- The model has no tools. Its replies are validated against a schema and shown as plain text.

Report vulnerabilities as described in [SECURITY.md](SECURITY.md). The [threat model](docs/THREAT_MODEL.md) lists the known risks and mitigations.

## Documentation

| Topic | Documents |
| --- | --- |
| Game rules and design | [Specification](docs/spec/README.md), [glossary](GLOSSARY.md), [decision records](docs/decisions/) |
| Agent | [Policy](docs/agent-policy.md), [benchmark results](docs/slo.md) |
| Security | [Threat model](docs/THREAT_MODEL.md), [secrets](docs/secrets.md), [dependencies](docs/dependencies.md) |
| Contributing | [Guide](CONTRIBUTING.md), [code of conduct](CODE_OF_CONDUCT.md), [instructions for coding agents](AGENTS.md) |
| Maintenance | [Changelog](CHANGELOG.md), [setup checklist](docs/SETUP.md), [runbooks](docs/runbooks/README.md) |

## License

The code is available under the [MIT License](LICENSE). The bundled fonts, Marcellus, Cinzel (and Tide Pixel, made from it), Pixelify Sans and Silkscreen, use the SIL Open Font License 1.1.

All code, art, audio, character names and level layouts are original. The project contains no assets, binaries or layouts from the 1996 game.
