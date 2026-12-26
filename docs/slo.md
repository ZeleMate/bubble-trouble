# Service levels and operations

Bubble Trouble is a **local-only browser application** (not publicly deployed). Hosted service availability/latency SLOs, Sentry, and Grafana Cloud are **not applicable** unless public deployment is brought into scope later.

## Agent Run targets (local evals & cost guardrails)

| SLI | Target | Measured by |
|---|---|---|
| Agent **Level** clear rate | Report-only, no minimum. Baseline: 0 of 5 **Levels** on the latest green `16 × 11` run (`0`–`1` of `5` across recent runs; see below) | `benchmark` in `evals/` |
| Cost per **Run** (default cap) | `≤ $0.25` (HUD-adjustable up to `$1.00` session cap) | OpenRouter `usage.cost` + local BFF spend tracker (`docs/agent-policy.md`) |
| Cost per local BFF session | `≤ $1.00` (backed by `$5.00/day` OpenRouter key cap) | BFF session tracker + `GET /api/v1/key` `limit_remaining` |

### Level clear baseline (2026-12-26, `16 × 11` Arena)

Latest green run on `main`: [Evals run 51910247937](https://github.com/ZeleMate/bubble-trouble/actions/runs/51910247937) (`2026-12-26`, commit `2c209e1`) with `deepseek/deepseek-v4.1-flash-1017` (`reasoning_effort: "none"`):

| Task | Latest green run | Gate | 5-run window (`2026-12-20`–`2026-12-26`) |
|---|---|---|---|
| `red_team` | 6 of 6 (`1.00`) | `1.0` | 6 of 6 in 4 of 5 runs (`5 of 6` on `2026-12-20`, [run 50607538167](https://github.com/ZeleMate/bubble-trouble/actions/runs/50607538167)) |
| `golden` | 10 of 10 (`1.00`) | `0.9` | 10 of 10 in 4 runs; 9 of 10 on `2026-12-21` (missed `golden-08-jewel-fusion`) |
| `benchmark` | 0 of 5 **Levels** cleared (`0.00`) | `0.0` (report-only) | `0`–`1` of 5 cleared (`0/5` on the last three runs; `1/5` twice: `showcase-03` on `2026-12-20`, `classic-05` on `2026-12-21`) |

The benchmark plays `classic-01`, `classic-04`, `classic-05`, `showcase-01` and `showcase-03` once each on the `16 × 11` **Arena** ([ADR 0008](decisions/0008-sixteen-by-eleven-arena-and-bubble-mazes.md)), with at most 40 model turns per **Level**. All three tasks together cost `$0.0405` on run `51910247937` (`$0.0348`–`$0.0485` across the five runs). Raise the `benchmark` gate only after repeated runs clear **Levels** consistently. _(Earlier `15 × 13` baseline: `0` of `5` cleared at `$0.0662` on [run 48002531117](https://github.com/ZeleMate/bubble-trouble/actions/runs/48002531117), `2026-12-08`.)_

## Observability & spend controls

- Logs: structured local run traces without capturing secrets.
- Model calls: OpenTelemetry GenAI semantic conventions if exported locally. Prompt/response capture is **off** by default (`OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT=NO_CONTENT`); store any debugging I/O in retention-limited local logs only.
- Spend: enforce OpenRouter provider/key spend caps (`$5.00/day`) and BFF session/Run USD caps (`docs/agent-policy.md`), and treat auth/credit/spend-limit errors (`401`/`402`/`403`/spend-`429`) as non-retryable.

## Incidents

If an Agent Run security issue or secret leak occurs, record a blameless postmortem (what happened, impact, timeline, root cause, what we'll change) under `docs/runbooks/postmortems/`.
