# Agent runtime policy

How the agents **inside this application** are allowed to behave. (For coding agents working on the repo, see `AGENTS.md`.) Every change to this file needs a PR that also updates `THREAT_MODEL.md` §5.

## Models

All **Agent Run** inference uses OpenRouter (`POST https://openrouter.ai/api/v1/chat/completions`) with `stream: false`, `max_tokens: 8192`, `tools` omitted, `response_format: { type: "json_schema", json_schema: { ..., strict: true } }`, and `provider: providerRoutingFor(model)` (for the default model `{ order: ["particle-ai", "inference-net", "fireworks"], require_parameters: true, allow_fallbacks: false }`, for the others `{ sort: "latency", require_parameters: true, allow_fallbacks: true }`; see ADR 0006, amendment 2026-12-16). The local Vite BFF (`/api/agent/act`) enforces this exact allowlist and rejects unpinned model IDs with `400`.

| Purpose | Provider / model ID (pinned) | Fallback (allowlist-only) |
|---|---|---|
| Default **Agent Run** (fast, ultra-low-cost) | `openrouter` / `deepseek/deepseek-v4.1-flash-1017` | `z-ai/glm-5.3-flash` |
| Ultra-low-cost long-horizon Flash | `openrouter` / `z-ai/glm-5.3-flash` | `deepseek/deepseek-v4.1-flash-1017` |
| OpenAI fast small alternative | `openrouter` / `openai/gpt-6-luna` | `deepseek/deepseek-v4.1-flash-1017` |
| Anthropic fast small alternative | `openrouter` / `anthropic/claude-haiku-5.5` | `deepseek/deepseek-v4.1-flash-1017` |

Pin exact model IDs; changing one is a reviewed change with an eval run. `reasoning_effort` is user-selectable (`none`, shown as "off", `minimal`, `low`, `medium`; default `none`). `z-ai/glm-5.3-flash` cannot turn reasoning off, so the BFF sends `low` when `none` is selected. The evals use the same defaults.

## Tools

**None.** The **Agent Run** controller exposes zero function-calling tools and performs zero external side effects. The model emits only a closed, schema-validated declarative JSON **Plan** (`thought` + `actions: Array<{ action: "move" | "push" | "wait", dir: "up" | "down" | "left" | "right" | "none", amount: 1..30 }>`) validated via Zod `safeParse()` on both the BFF proxy and client before compiling into `src/sim/` `Intent`s.

Rules:

- Default deny: zero tools, zero shell/FS/network access, zero external side effects.
- Model output is untrusted input: validate against `AgentPlanSchema.safeParse()` before touching simulation state, and render `thought` strictly via `textContent` (never `innerHTML`).
- Model output is bounded: a raw **Plan** payload over `32 KiB` or a `thought` over `4,000` characters is rejected like any other invalid **Plan**. The BFF stops reading an OpenRouter response after `1 MiB` and halts the **Agent Run**, because the cost of that response is unknown.
- Arena telemetry is numeric/enum-only (`serializeArenaSnapshot`); never feed arbitrary web/file/HTML content into agent prompts.

## MCP servers

**None.** No MCP servers are connected to the runtime **Agent Run** controller.

## Budgets

Spend is controlled via **USD budget caps** (no artificial per-**Level** decision-count cap), counted from OpenRouter `usage.cost`. The local Vite BFF enforces the session cap and checks the key's `limit_remaining` via `GET /api/v1/key`. The per-**Run** cap is enforced in the browser by `AgentRunAdapter`: the BFF validates `maxRunUsd` but does not track **Runs**. The session total lives in memory, so restarting the dev server resets it, and only the OpenRouter key cap holds across restarts:

| Limit | Value |
|---|---|
| Max cost per **Run** (default, HUD-adjustable up to session cap) | `$0.25` |
| Max cost per local BFF session (configurable via server env) | `$1.00` |
| OpenRouter per-key spend cap (`limit` / `limit_reset`, see `docs/secrets.md`) | `$5.00/day` |
| Longest answer per request, reasoning included (`max_tokens`, same in the evals) | `8,192` tokens |
| Per-request HTTP timeout (`AbortController`) | `15 s` |
| Consecutive transport / parse failure circuit breaker | `5` strikes → pause & offer **Take Over (Human)** |

The BFF forwards **Plan** requests one at a time, so concurrent requests cannot all pass the session cap or the circuit breaker before the first one is counted. A single request can still exceed a cap by its own cost, because the cost is only known afterwards.

Only a reported `usage.cost` is counted. A request that times out, is aborted (pause, stop, takeover, **Level** change) or fails in transport reports no cost, so it adds nothing to the **Run** and session totals. OpenRouter [still bills it for the whole answer](https://openrouter.ai/docs/api/reference/streaming), because only streamed requests can be cancelled; `max_tokens` bounds that answer. The app does not guess a cost. Repeated timeouts and transport failures stop at the 5-strike breaker, and the OpenRouter per-key cap limits whatever remains. A response whose cost is missing or invalid is not retried and halts the **Agent Run**.

Non-retryable auth/billing/budget errors (`401`, `402`, `403`, spend-limit `429`, or USD cap reached) immediately halt the **Agent Run**, pause the simulation, and offer one-click **Take Over (Human)** or **Stop**.

## Sandbox for model-generated code

**Not applicable.** The application never generates, evaluates, or executes model-generated code.
