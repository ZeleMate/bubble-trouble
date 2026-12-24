---
status: accepted
---

# Use OpenRouter for Inspect AI evals

## Context and problem statement

The repo template defaults nightly Inspect AI evals to Anthropic (`EVAL_ANTHROPIC_API_KEY`, `anthropic/claude-sonnet-5-5`, and the `anthropic` Python package in `evals/run.py`). Bubble Trouble's Agent Run mode uses OpenRouter as its single LLM provider, so keeping Anthropic for evals would require managing a second provider account, API key, and spend cap.

## Decision outcome

Use OpenRouter for nightly Inspect AI evals (`EVAL_OPENROUTER_API_KEY`, `openai>=1.0` in `evals/run.py`, and pinned model `openrouter/openai/gpt-4.1-mini` in `.github/workflows/evals.yml`) so the repository uses one LLM provider and spend cap across both runtime and evals.

### Consequences

- Good: single provider, billing cap, and rotation policy; evals exercise the same OpenRouter routing stack as the app.
- Neutral/trade-off: intentional deviation from `ZeleMate/repo-template`. Future `copier update` runs may report merge conflicts in `.github/workflows/evals.yml`, `.github/secret-requirements.json`, and `evals/run.py`, where the OpenRouter configuration should be retained.

## Amendment (2026-12-04 — ADR 0006 / ADR 0007)

Aligned the default nightly Inspect AI model in `.github/workflows/evals.yml` from `openrouter/openai/gpt-4.1-mini` to `openrouter/deepseek/deepseek-v4.1-flash-1017`, matching the pinned late-2026 Flash roster in `docs/agent-policy.md` and ADR `0006`, with `workflow_dispatch` model selection across all four pinned models (`deepseek/deepseek-v4.1-flash-1017`, `z-ai/glm-5.3-flash`, `openai/gpt-6-luna`, `anthropic/claude-haiku-5.5`, or `all`).

## Amendment (2026-12-24: live evals on demand)

Live evals no longer run every night. Start them by hand (`gh workflow run evals.yml`) after changing the prompt, the plan schema, the proxy or the model list. The game is finished, so a nightly run mostly measured the model: one wrong answer in `red_team` was enough for a red run on `main` (2026-12-20) with no change in this repository. Pull requests that touch the agent still run the mock suite.

- Good: no nightly cost, and no failure without a change behind it.
- Bad: a model that changes or disappears at the provider is noticed only at the next live run or **Agent Run**.
