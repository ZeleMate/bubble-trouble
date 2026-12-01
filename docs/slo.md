# Service levels and operations

Bubble Trouble is a **local-only browser application** (not publicly deployed). Hosted service availability/latency SLOs, Sentry, and Grafana Cloud are **not applicable** unless public deployment is brought into scope later.

## Agent Run targets (local evals & cost guardrails)

| SLI | Target | Measured by |
|---|---|---|
| Agent task success rate | _set after first evals_ | `evals/` + local Agent Run logs |
| Cost per **Run** (default cap) | `≤ $0.25` (HUD-adjustable up to `$1.00` session cap) | OpenRouter `usage.cost` + local BFF spend tracker (`docs/agent-policy.md`) |
| Cost per local BFF session | `≤ $1.00` (backed by `$5.00/day` OpenRouter key cap) | BFF session tracker + `GET /api/v1/key` `limit_remaining` |

## Observability & spend controls

- Logs: structured local run traces without capturing secrets.
- Model calls: OpenTelemetry GenAI semantic conventions if exported locally. Prompt/response capture is **off** by default (`OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT=NO_CONTENT`); store any debugging I/O in retention-limited local logs only.
- Spend: enforce OpenRouter provider/key spend caps (`$5.00/day`) and BFF session/Run USD caps (`docs/agent-policy.md`), and treat auth/credit/spend-limit errors (`401`/`402`/`403`/spend-`429`) as non-retryable.

## Incidents

If an Agent Run security issue or secret leak occurs, record a blameless postmortem (what happened, impact, timeline, root cause, what we'll change) under `docs/runbooks/postmortems/`.
