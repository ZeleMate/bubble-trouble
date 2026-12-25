# 03 — OpenRouter Agent Run Controller & Security

Authoritative specification for `src/controllers/`, `src/server/agentProxy.ts`, and **Agent Run** HUD controls. See [ADR 0006](../decisions/0006-openrouter-agent-run-controller-and-bff-proxy.md), [`docs/agent-policy.md`](../agent-policy.md), [`docs/THREAT_MODEL.md`](../THREAT_MODEL.md), [`docs/slo.md`](../slo.md), and [`docs/secrets.md`](../secrets.md) for policy and threat details.

---

## 1. Pure Controller Modules & `AgentTransport` Seam (`src/controllers/`)

`src/controllers/` is pure and DOM-free, shared identically by the browser app, Vitest, and the Inspect AI Node eval bridge (`src/eval/bridge.ts`):

- **`AgentTransport` Seam**:

```typescript
export interface AgentPlanRequest {
  readonly model: PinnedAgentModel;
  readonly reasoningEffort: "none" | "minimal" | "low" | "medium";
  readonly strategyPrompt: string;
  readonly snapshot: ArenaSnapshot;
  readonly maxRunUsd: number;
}

export type AgentPlanResult =
  | { readonly ok: true; readonly plan: AgentPlan; readonly costUsd: number; readonly latencyMs: number }
  | { readonly ok: false; readonly retryable: boolean; readonly status?: number; readonly reason: string };

export interface AgentTransport {
  requestPlan(req: AgentPlanRequest, signal: AbortSignal): Promise<AgentPlanResult>;
}
```

- **Adapters**: `HttpAgentTransport` (calls same-origin `POST /api/agent/act`) and `MockAgentTransport` (deterministic Vitest/Playwright stub).
- **`AgentRunAdapter`**: Implements `InputController` (`pollIntent(state, tick)`) and notifies an optional `onTelemetry` observer for `src/app/` HUD updates.

---

## 2. Dual Pacing Modes & Prompt-Driven Faithful Execution

### Pacing Modes Behind `InputController`

1. **`Tactical` (pause-on-think, default)**: Animates the active **Plan** tick-by-tick at `60 Hz`, then returns `{ kind: "waiting" }` between LLM decisions so simulation **Ticks** pause cleanly with zero stale-observation drift and 100% deterministic **Replay**/eval parity. Supports **Single Decision Step** for frame-by-frame inspection.
2. **`Arcade Live` (optional toggle)**: Never pauses **Ticks**. Dispatches the next async plan request before the current queue drains, emits neutral `{ move: null, push: false }` if still waiting on completion, and discards stale responses if `phase` or `levelIndex` changes mid-flight.

### Flat Strict-JSON-Schema Output & Faithful Compilation

- **Single Source of Truth (`AgentPlanSchema`)**: Defined with Zod v4 and converted via `z.toJSONSchema()` for OpenRouter `response_format: { type: "json_schema", json_schema: { strict: true } }`. Flat object/array shape avoids `oneOf`/`anyOf` endpoint incompatibilities:

```typescript
// Flat strict-JSON-Schema shape (validated via AgentPlanSchema.safeParse())
{
  thought: string, // concise reasoning, at most 4,000 characters; rendered strictly via textContent
  actions: Array<{
    action: "move" | "push" | "wait",
    dir: "up" | "down" | "left" | "right" | "none",
    amount: number // integer 1..30 (tile steps or wait Ticks)
  }>
}
```

- **Zero Hardcoded Tactical Rulesets**: `AgentRunAdapter` compiles `actions` sequentially into 60 Hz `Intent`s until exhausted or `phase !== "playing"`—with zero hardcoded danger interrupts or A* pathfinding overrides. Factual outcomes and **Sim Events** from the prior **Plan** are fed back in the next `ArenaSnapshot` so strategy emerges purely from the base **System Prompt** + editable **Strategy Prompt**.

---

## 3. Text-Only Hybrid `ArenaSnapshot` (`serializeArenaSnapshot`)

`serializeArenaSnapshot(runState, recentEvents)` emits pure numeric/enum/ASCII telemetry (preventing `LLM01` prompt injection from arbitrary strings):

- **Compact `16 × 11` ASCII Arena** (`x` from `0` to `15`, `y` from `0` to `10`): `#` walls, `.` floor, `P` **Pip**, `c/1/2/3` **Bubbles** by **Bounce Tier**, `d/D` **Dynamite**, `J` **Jewel**, `U/C/S/V` **Enemies** (lowercase/suffix when trapped/incubating), plus `^ v < >` **Currents** and `K` **Abyssal Kraken** on **Showcase** **Levels**.
- **Structured Telemetry**: Exact sub-tile positions, facings, moving **Bubbles** & **Ink Traps** with direction and `remainingBounces`, active fuse/telegraph/trapped/invuln/invis timers, **Drifters**, **PEARL** progress, **Bonus Multiplier**, score/lives, and recent factual **Sim Events** (`bubblePushBlocked`, `enemyCrushed`, `pipDied`, etc.).

---

## 4. Localhost Vite BFF Proxy (`src/server/agentProxy.ts`)

Mounted in both Vite `configureServer` and `configurePreviewServer`, bound strictly to `127.0.0.1` / `localhost`:

- **Endpoints**:
  - `GET /api/agent/health`: Reports `{ configured: boolean, allowlistedModels, sessionSpendUsd, sessionCapUsd, keyRemainingUsd? }` with zero secret values (`LLM08`).
  - `POST /api/agent/act`: Validates `Host`, `Origin`, and `Sec-Fetch-Site: same-origin` (`ASI03`), validates `{ model, reasoningEffort, strategyPrompt?, snapshot }` via Zod, enforces the pinned 4-model allowlist (`400` reject otherwise, `ASI04`), enforces USD spend caps before calling upstream, constructs the OpenRouter system + user messages server-side (`LLM01`), calls hardcoded `https://openrouter.ai/api/v1/chat/completions` with `stream: false`, `max_tokens: 8192`, `tools` omitted (`LLM03`/`ASI02`), and `provider: providerRoutingFor(model)` (for the default model `{ order: ["particle-ai", "inference-net", "fireworks"], require_parameters: true, allow_fallbacks: false }`, for the others `{ sort: "latency", require_parameters: true, allow_fallbacks: true }`; see ADR 0006, amendment 2026-12-16), validates upstream output with `AgentPlanSchema.safeParse()` (`LLM10`), tracks `usage.cost`, and logs metadata-only telemetry (`OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT=NO_CONTENT`).
- **Credentials & Spend Caps** (authoritative values in [`docs/agent-policy.md`](../agent-policy.md) and [`docs/secrets.md`](../secrets.md)):
  - `OPENROUTER_API_KEY` injected via macOS Keychain (`process.env` only; never `VITE_*`, never browser storage).
  - Default `$0.25`/Run (HUD-adjustable up to `$1.00`/session), backed by `$5.00/day` OpenRouter key cap checked via `GET /api/v1/key` (`limit_remaining`).
  - `15 s` `AbortController` timeout; non-retryable immediate halt + **Take Over (Human)** prompt on `401`/`402`/`403`/spend-`429`/USD cap; neutral `wait` fallback on malformed output with automatic pause after `5` consecutive transport/parse failures (`LLM06`/`ASI08`).

---

## 5. Watchable Live HUD & Takeover Controls (`src/app/`)

- **Controls**: Pinned Model Picker (`deepseek/deepseek-v4.1-flash-1017` default, `z-ai/glm-5.3-flash`, `openai/gpt-6-luna`, `anthropic/claude-haiku-5.5`), Pacing toggle (`Tactical` / `Arcade Live`), `reasoning_effort` (off / `minimal` / `low` / `medium`, default off; off is disabled for `z-ai/glm-5.3-flash`, which gets `low`), editable **Strategy Prompt** (presets + custom text), per-**Run** USD cap slider/input, **Pause / Resume**, **Single Decision Step**, **Stop**, and one-click **Take Over (Human)** (`ASI09`).
- **Live Takeover Invariant**: Clicking **Take Over (Human)** swaps `InputController` back to `KeyboardController` immediately mid-**Run** without resetting the **Arena**, score, **PEARL** progress, or **Bonus Multiplier**.
- **XSS Safety (`LLM10`)**: `thought`, active **Plan** steps, latency, and USD spend render strictly via `textContent` (never `innerHTML`).
