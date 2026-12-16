---
status: accepted
---

# OpenRouter Agent Run controller, prompt-driven execution, and local BFF proxy

## Context and problem statement

*Tide Poppers* includes a local watchable **Agent Run** mode powered by OpenRouter alongside human play on both Classic and **Showcase** **Levels** (and under both `Retro` and `Modern` renderers). We need an architecture that bridges ~300–1,500 ms cloud LLM latency with our 60 Hz deterministic simulation core (`src/sim/`), keeps `OPENROUTER_API_KEY` out of browser bundles and storage, enforces dollar-based spend caps and strict output validation (`docs/agent-policy.md`, `docs/THREAT_MODEL.md` §5), lets the agent's behavior be steered through prompts rather than hardcoded gameplay heuristics, and shares identical serialization/validation logic with headless Vitest and Inspect AI `evals/`.

## Considered options

- **Credential & network boundary**:
  1. **Localhost-only Vite `configureServer` / `configurePreviewServer` BFF proxy (`/api/agent/*`)** reading server-side `process.env.OPENROUTER_API_KEY` (injected from macOS Keychain per `docs/secrets.md`).
  2. Browser-side BYOK key input or OpenRouter OAuth PKCE.
- **Agent execution & alignment philosophy**:
  1. **Prompt-driven faithful execution**: `AgentRunAdapter` executes the model's flat, schema-validated `Plan` (`move` / `push` / `wait` primitives) faithfully tick-by-tick without hardcoded tactical interrupts or pathfinding; strategy and caution are controlled via the base **System Prompt** plus an editable **Strategy Prompt** and factual recent **Sim Event** feedback.
  2. Code-enforced deterministic tactical rulesets (hardcoded danger-interrupt radii, blocked-move branching, rigid step-count caps) or local A\* pathfinding.
- **Budget & model selection**:
  1. **USD-only budget caps** (`$0.25` default per **Run**, `$1.00` BFF session cap, `$5.00/day` OpenRouter key cap) paired with pinned late-2026 small/fast Flash models (`deepseek/deepseek-v4.1-flash-1017`, `z-ai/glm-5.3-flash`, `openai/gpt-6-luna`, `anthropic/claude-haiku-5.5`).
  2. Rigid per-**Level** decision-count and tight output-token caps on legacy models.

## Decision outcome

Chosen option: **Localhost Vite BFF proxy, prompt-driven faithful `AgentRunAdapter` behind `InputController` + `AgentTransport` seams, text-only ASCII + telemetry snapshots, USD-only spend caps, and pinned late-2026 Flash models** (resolving [issue #9](https://github.com/ZeleMate/bubble-trouble/issues/9)):

1. **Dual Pacing Modes Behind `InputController` Seam**:
   - **Tactical (pause-on-think, default)**: `AgentRunAdapter` animates **Pip**'s chosen **Plan** at 60 Hz and returns `{ kind: "waiting" }` between decisions (pausing simulation **Ticks** with a subtle "Thinking…" indicator while ambient visuals stay alive), eliminating stale-observation drift and preserving 100% deterministic replay/eval parity.
   - **Arcade Live (optional toggle)**: Never pauses **Ticks**; dispatches async requests on a horizon, emits neutral `{ move: null, push: false }` if the queue drains while waiting, and drops stale responses if the **Arena** phase or **Level** changes mid-flight.
2. **Prompt-Driven Faithful Execution (Zero Hardcoded Tactical Rulesets)**:
   - Model responses use a flat, strict-JSON-Schema-compatible structure (avoiding `oneOf`/`anyOf` which some OpenRouter endpoints reject under `strict: true`): `{ thought: string, actions: Array<{ action: "move" | "push" | "wait", dir: "up" | "down" | "left" | "right" | "none", amount: integer (1..30) }> }`, validated at runtime via Zod `safeParse()` (generating JSON Schema from a single source of truth via Zod v4 `z.toJSONSchema()`).
   - `AgentRunAdapter` compiles `actions` sequentially into 60 Hz `Intent`s until finished or `phase !== "playing"` (death/**Level** clear)—with zero hardcoded tactical interrupts or pathfinding heuristics. Actual outcomes and **Sim Events** since the prior decision are included in the next snapshot so the model adapts on its own.
   - Alignment and play style are controlled through a versioned base **System Prompt** (rules, ASCII legend, schema) plus a first-class editable **Strategy Prompt** (presets or custom text in the local HUD).
3. **Text-Only Hybrid State Serialization**:
   - `serializeArenaSnapshot(runState, recentHistory)` produces a compact `15 × 13` ASCII **Arena** grid (walls, **Pip**, **Bubbles** by **Bounce Tier**, **Dynamite**, **Jewels**, **Enemies**, plus **Currents**/**Abyssal Kraken** on **Showcase** **Levels**) paired with concise numeric/enum JSON telemetry (positions, facings, moving projectiles/bubbles, active timers, **Drifters**, **PEARL** progress, and recent factual outcomes)—low token cost, zero visual ambiguity, and strict `LLM01` telemetry-only prompt hygiene.
4. **Localhost-Only Vite BFF Proxy & Module Seams**:
   - `src/controllers/` (pure, DOM-free) owns `serializeArenaSnapshot`, `buildAgentMessages`, `AgentPlanSchema`, the 1-method `AgentTransport` **Seam** (`requestPlan(req, signal) -> Promise<AgentPlanResult>`), and `AgentRunAdapter` (implementing `InputController` with an optional `onTelemetry` observer for `src/app/` HUD). Headless Vitest tests and Inspect AI `evals/` reuse `src/controllers/` directly without Vite.
   - `src/server/agentProxy.ts` (mounted in Vite's `configureServer` and `configurePreviewServer`, bound to `127.0.0.1`/`localhost`) exposes `GET /api/agent/health` and `POST /api/agent/act`. It reads server-side `process.env.OPENROUTER_API_KEY`, validates `Host`/`Origin`/`Sec-Fetch-Site`, validates `{ model, reasoningEffort, strategyPrompt?, snapshot }` via Zod, composes OpenRouter messages server-side, enforces the pinned model allowlist and USD spend caps, calls hardcoded `https://openrouter.ai/api/v1/chat/completions` (`stream: false`, `tools` omitted, `provider: { sort: "latency", require_parameters: true, allow_fallbacks: true }`), validates the response with `AgentPlanSchema.safeParse()`, and logs metadata-only telemetry (`OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT=NO_CONTENT`).
   - Browser UI has zero API keys and zero OAuth PKCE flow.
5. **Pinned Late-2026 Small/Fast Roster & USD-Only Budgets**:
   - Pinned models in `docs/agent-policy.md`: `deepseek/deepseek-v4.1-flash-1017` (default), `z-ai/glm-5.3-flash`, `openai/gpt-6-luna`, and `anthropic/claude-haiku-5.5`, with HUD-selectable `reasoning_effort` (`minimal` / `low` / `medium`, default `low`).
   - Pure USD caps: **`$0.25`** default per **Run** (HUD-adjustable up to session cap), **`$1.00`** BFF session cap (tracked from OpenRouter `usage.cost` + startup `GET /api/v1/key` `limit_remaining`), backed by a **`$5.00/day`** OpenRouter per-key cap (`docs/secrets.md`). No artificial decision-count caps.
   - Minimal transport safety: `15 s` HTTP timeout (`AbortController`), non-retryable halt + pause + **Take Over (Human)** on `401`/`402`/`403`/spend-`429`/USD-cap, neutral `wait` fallback on malformed output, and pause after 5 consecutive transport/parse failures.
   - *ADR note*: `docs/decisions/0003-openrouter-evals.md` has been amended (via ADR `0007`) to align `.github/workflows/evals.yml` to `openrouter/deepseek/deepseek-v4.1-flash-1017` across the 4-model pinned Flash roster when implementing the eval suite.
6. **Watchable Live HUD & Human Takeover (`src/app/`)**:
   - Provides Model Picker (pinned allowlist only), Pacing toggle (`Tactical` / `Arcade Live`), `reasoning_effort` selector, editable **Strategy Prompt**, per-**Run** USD cap, **Pause / Resume**, **Single Decision Step** (Tactical), **Stop**, and seamless mid-**Run** **Take Over (Human)** swapping `InputController` to keyboard without resetting the **Arena**. All model strings (`thought`) render strictly via `textContent`.

## Consequences

- Good: Genuine prompt-steerable agentic behavior with zero hidden code heuristics, ultra-low cost (`~$0.00003`/decision on DeepSeek V4.1 Flash / GLM 5.3 Flash), zero browser credential exposure, and 100% shared codec/adapter code between browser play and headless Inspect AI evals.
- Good: Flat strict JSON Schema maximizes provider compatibility across OpenRouter's multi-endpoint routing while Zod `safeParse()` protects `src/sim/` at both proxy and client trust boundaries.
- Neutral/trade-off: Because `AgentRunAdapter` does not inject hardcoded dodge reflexes, weak prompts will visibly walk **Pip** into hazards—by design, putting strategy quality squarely in prompt iteration and evals.
- Bad: `configureServer` / `configurePreviewServer` is localhost-only; if public web hosting is ever brought into scope, `/api/agent/*` must move to a real backend/edge service.

## Amendment (2026-12-07): reasoning off by default

The default `reasoning_effort` changes from `low` to `none`, in the game and in the evals. This replaces the default in decision 5.

- On `deepseek/deepseek-v4.1-flash-1017`, providers apply `low` very differently. In a live eval run with an 8,192-token output cap, 30 of 39 recorded calls took longer than the game's `15 s` timeout, and two `golden` samples used the whole cap on reasoning and returned no **Plan**.
- With reasoning off, 1 of 200 calls took longer than `15 s`, and `red_team` and `golden` both scored `1.0`.
- `z-ai/glm-5.3-flash` cannot turn reasoning off. It gets `low` when `none` is selected.
- Trade-off: the model may plan less carefully. With `low` it cleared `classic-01` in 8 turns; with reasoning off it did not clear it in 40. Each result is a single run. Players can still select `minimal`, `low` or `medium`.

## Amendment (2026-12-16): pinned providers for the default model

Requests for `deepseek/deepseek-v4.1-flash-1017` now send `provider: { order: ["particle-ai", "inference-net", "fireworks"], require_parameters: true, allow_fallbacks: false }`, in the game and in the evals. The other pinned models keep `provider: { sort: "latency", require_parameters: true, allow_fallbacks: true }`. `providerRoutingFor` in `src/controllers/agentPlanSchema.ts` holds the rule.

- With `sort: "latency"`, OpenRouter picked a different provider each night from about 60 endpoints. Every endpoint accepts `response_format` json_schema strict, but some do not enforce all of it. Wafer returned `"actions": []` and wait amounts above 30 in 13 of 53 eval samples. Those **Plans** fail `AgentPlanSchema` and the game discards them.
- From 2026-12-08 to 2026-12-15, Particle AI, InferenceNet and Fireworks served 78 eval samples with no schema error, and all 46 `golden` samples they served passed.
- Trade-off: no fallback. If all three providers are down, an Agent Run decision fails with an upstream error instead of reaching another provider.
