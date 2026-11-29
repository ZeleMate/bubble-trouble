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
