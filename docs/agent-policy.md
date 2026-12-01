# Agent runtime policy

How the agents **inside this application** are allowed to behave. (For coding agents working on the repo, see `AGENTS.md`.) Every change to this file needs a PR that also updates `THREAT_MODEL.md` §5.

## Models

All **Agent Run** inference uses OpenRouter (`POST https://openrouter.ai/api/v1/chat/completions`) with `stream: false`, `tools` omitted, `response_format: { type: "json_schema", json_schema: { ..., strict: true } }`, and `provider: { sort: "latency", require_parameters: true, allow_fallbacks: true }`. The local Vite BFF (`/api/agent/act`) enforces this exact allowlist and rejects unpinned model IDs with `400`.

| Purpose | Provider / model ID (pinned) | Fallback (allowlist-only) |
|---|---|---|
| Default **Agent Run** (fast, ultra-low-cost) | `openrouter` / `deepseek/deepseek-v4.1-flash-1017` | `z-ai/glm-5.3-flash` |
| Ultra-low-cost long-horizon Flash | `openrouter` / `z-ai/glm-5.3-flash` | `deepseek/deepseek-v4.1-flash-1017` |
| OpenAI fast small alternative | `openrouter` / `openai/gpt-6-luna` | `deepseek/deepseek-v4.1-flash-1017` |
| Anthropic fast small alternative | `openrouter` / `anthropic/claude-haiku-5.5` | `deepseek/deepseek-v4.1-flash-1017` |

Pin exact model IDs; changing one is a reviewed change with an eval run. `reasoning_effort` is user-selectable (`minimal`, `low`, `medium`; default `low`).

## Tools

**None.** The **Agent Run** controller exposes zero function-calling tools and performs zero external side effects. The model emits only a closed, schema-validated declarative JSON **Plan** (`thought` + `actions: Array<{ action: "move" | "push" | "wait", dir: "up" | "down" | "left" | "right" | "none", amount: 1..30 }>`) validated via Zod `safeParse()` on both the BFF proxy and client before compiling into `src/sim/` `Intent`s.

Rules:

- Default deny: zero tools, zero shell/FS/network access, zero external side effects.
- Model output is untrusted input: validate against `AgentPlanSchema.safeParse()` before touching simulation state, and render `thought` strictly via `textContent` (never `innerHTML`).
- Arena telemetry is numeric/enum-only (`serializeArenaSnapshot`); never feed arbitrary web/file/HTML content into agent prompts.

## MCP servers

**None.** No MCP servers are connected to the runtime **Agent Run** controller.

## Budgets

Spend is controlled via **USD budget caps** (no artificial per-**Level** decision-count cap), enforced server-side in the local Vite BFF from OpenRouter `usage.cost` and verified on startup via `GET /api/v1/key` (`limit_remaining`):

| Limit | Value |
|---|---|
| Max cost per **Run** (default, HUD-adjustable up to session cap) | `$0.25` |
| Max cost per local BFF session (configurable via server env) | `$1.00` |
| OpenRouter per-key spend cap (`limit` / `limit_reset`, see `docs/secrets.md`) | `$5.00/day` |
| Per-request HTTP timeout (`AbortController`) | `15 s` |
| Consecutive transport / parse failure circuit breaker | `5` strikes → pause & offer **Take Over (Human)** |

Non-retryable auth/billing/budget errors (`401`, `402`, `403`, spend-limit `429`, or USD cap reached) immediately halt the **Agent Run**, pause the simulation, and offer one-click **Take Over (Human)** or **Stop**.

## Sandbox for model-generated code

**Not applicable.** The application never generates, evaluates, or executes model-generated code.
