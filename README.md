# Bubble Trouble

Retro-inspired arcade remake of 1996 Bubble Trouble with modernized showcase levels and an OpenRouter agentic player mode

The game itself is called *Tide Poppers*. You play Pip, who pushes Bubbles into sea creatures to clear each Level. There are 12 Classic Levels and 3 Showcase Levels, and you can switch between the Retro (2D) and Modern (3D) renderers during a Run.

## Play

You need Node.js 26 and pnpm. The game runs only on your own machine.

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Open the `http://127.0.0.1` address that Vite prints.

| Key | Action |
|---|---|
| Arrow keys or WASD | Move |
| Space, Z, J or Enter | Push a Bubble |
| P or Esc | Pause |
| M | Mute |
| V | Change the camera (Modern renderer) |

Choose Classic or Showcase under **Mode**, and Retro or Modern under **Render**. **Replay** exports a Run or plays one back.

### Let a model play (Agent Run)

Agent Run needs an [OpenRouter](https://openrouter.ai/) API key and spends real money: at most $0.25 per Run by default. Store the key in macOS Keychain once (it asks for the key):

```bash
security add-generic-password -U -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w
```

Then start the game with the key in its environment:

```bash
OPENROUTER_API_KEY="$(security find-generic-password -a "$USER" -s "bubble-trouble/OPENROUTER_API_KEY" -w)" pnpm run dev
```

Click **Agent Run**, pick a model, and click **Start Agent**. **Take Over (Human)** gives you the controls mid-Run. Don't expect it to win yet: the default model cleared none of the 5 Levels in the [first benchmark](docs/slo.md). See [docs/secrets.md](docs/secrets.md) for how keys are handled.

## Development

Toolchains: Node.js 26 LTS with pnpm, plus [uv](https://docs.astral.sh/uv/) (hooks, evals).

```bash
uvx pre-commit install        # git hooks: formatting, gitleaks, workflow linting
```

See [AGENTS.md](AGENTS.md) for the build, lint and test commands.

## Docs

- [Game Design & Architecture Spec](docs/spec/README.md)
- [Domain Glossary](GLOSSARY.md)
- [Setup checklist](docs/SETUP.md)
- [Architecture decisions](docs/decisions/)
- [Threat model](docs/THREAT_MODEL.md)
- [Security policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

## Licence

Proprietary. All rights reserved.
