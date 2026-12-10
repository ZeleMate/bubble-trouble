# Service levels and operations

Bubble Trouble is a **local-only browser application** (not publicly deployed). Hosted service availability/latency SLOs, Sentry, and Grafana Cloud are **not applicable** unless public deployment is brought into scope later.

## Agent Run targets (local evals & cost guardrails)

| SLI | Target | Measured by |
|---|---|---|
| Agent **Level** clear rate | Report-only, no minimum. Baseline: 0 of 5 **Levels** (see below) | `benchmark` in `evals/` |
| Cost per **Run** (default cap) | `≤ $0.25` (HUD-adjustable up to `$1.00` session cap) | OpenRouter `usage.cost` + local BFF spend tracker (`docs/agent-policy.md`) |
| Cost per local BFF session | `≤ $1.00` (backed by `$5.00/day` OpenRouter key cap) | BFF session tracker + `GET /api/v1/key` `limit_remaining` |

### Level clear baseline (2026-12-08)

[Evals run 48002531117](https://github.com/ZeleMate/bubble-trouble/actions/runs/48002531117) on `main` with `deepseek/deepseek-v4.1-flash-1017`:

| Task | Result | Gate |
|---|---|---|
| `red_team` | 6 of 6 | `1.0` |
| `golden` | 10 of 10 | `0.9` |
| `benchmark` | 0 of 5 **Levels** cleared | `0.0` (report-only) |

The benchmark plays `classic-01`, `classic-04`, `classic-05`, `showcase-01` and `showcase-03` once each, with at most 40 model turns per **Level**. All three tasks together cost `$0.0662`. This is one run of one model. Raise the gate only after repeated runs clear **Levels** consistently. The baseline was measured on the old `15 × 13` **Levels**, before the `16 × 11` Arena ([ADR 0008](decisions/0008-sixteen-by-eleven-arena-and-bubble-mazes.md)); measure it again before comparing.

## Observability & spend controls

- Logs: structured local run traces without capturing secrets.
- Model calls: OpenTelemetry GenAI semantic conventions if exported locally. Prompt/response capture is **off** by default (`OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT=NO_CONTENT`); store any debugging I/O in retention-limited local logs only.
- Spend: enforce OpenRouter provider/key spend caps (`$5.00/day`) and BFF session/Run USD caps (`docs/agent-policy.md`), and treat auth/credit/spend-limit errors (`401`/`402`/`403`/spend-`429`) as non-retryable.

## Incidents

If an Agent Run security issue or secret leak occurs, record a blameless postmortem (what happened, impact, timeline, root cause, what we'll change) under `docs/runbooks/postmortems/`.
