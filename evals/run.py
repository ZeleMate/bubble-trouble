# /// script
# requires-python = ">=3.12"
# dependencies = ["inspect-ai==0.3.285", "openai>=1.0"]
#
# [tool.uv]
# # Same 7-day supply-chain cooldown as the app's dependencies.
# exclude-newer = "7 days"
# ///
"""Run Tide Poppers Inspect AI eval suites and fail if a gated suite scores below threshold.

Dependencies are locked in run.py.lock; after changing the list above, run
`uv lock --script evals/run.py`.

Build the Node eval bridge first:
    pnpm run build

Harness check (no API key, thresholds not enforced):
    uv run --locked evals/run.py --mock
Real run (needs OPENROUTER_API_KEY):
    uv run --locked evals/run.py --model openrouter/deepseek/deepseek-v4.1-flash-1017
"""

import argparse
import sys
from pathlib import Path

# Keep evals/ free of __pycache__ bytecode directories during `uv run`.
sys.dont_write_bytecode = True

from inspect_ai import eval as inspect_eval  # noqa: E402

EVALS_DIR = Path(__file__).resolve().parent
REPO_ROOT = EVALS_DIR.parent
if str(EVALS_DIR) not in sys.path:
    sys.path.insert(0, str(EVALS_DIR))

from suite_runtime import MAX_SUITE_USD, SUITE_BUDGET, extract_log_cost_usd  # noqa: E402

DEFAULT_EVAL_MODEL = "openrouter/deepseek/deepseek-v4.1-flash-1017"

PINNED_FLASH_MODELS: tuple[str, ...] = (
    "openrouter/deepseek/deepseek-v4.1-flash-1017",
    "openrouter/z-ai/glm-5.3-flash",
    "openrouter/openai/gpt-6-luna",
    "openrouter/anthropic/claude-haiku-5.5",
)

THRESHOLDS: dict[str, float] = {
    "red_team": 1.0,
    "golden": 0.9,
    "benchmark": 0.0,
}

# Same routing as the game (providerRoutingFor in src/controllers/agentPlanSchema.ts); a test
# keeps them in step. The default model goes only to providers that enforce the Plan schema:
# with "sort": "latency" OpenRouter picked Wafer on some nights, which ignores minItems and
# maximum, and up to 6 of 16 Plans failed schema validation.
DEFAULT_MODEL_PROVIDER_ORDER: tuple[str, ...] = ("particle-ai", "inference-net", "fireworks")


def openrouter_model_args(model: str) -> dict[str, object]:
    """Return the OpenRouter `provider` routing the game sends for this model."""
    if model == DEFAULT_EVAL_MODEL:
        provider: dict[str, object] = {
            "order": list(DEFAULT_MODEL_PROVIDER_ORDER),
            "require_parameters": True,
            "allow_fallbacks": False,
        }
    else:
        provider = {
            "sort": "latency",
            "require_parameters": True,
            "allow_fallbacks": True,
        }
    return {"provider": provider}


def resolve_models(raw_model: str, mock: bool) -> list[str]:
    """Resolve --mock / --model (including bare IDs and 'all') to pinned Inspect model names."""
    if mock or raw_model == "mockllm/model":
        return ["mockllm/model"]
    if raw_model == "all":
        return list(PINNED_FLASH_MODELS)

    normalized = (
        raw_model if raw_model.startswith("openrouter/") else f"openrouter/{raw_model}"
    )
    if normalized not in PINNED_FLASH_MODELS:
        allowed = ", ".join(PINNED_FLASH_MODELS)
        raise ValueError(
            f"Unpinned model {raw_model!r}. Allowed pinned models: {allowed}, or 'all'."
        )
    return [normalized]


def run_for_model(
    model: str,
    task_names: list[str],
    *,
    mock: bool,
    log_dir: str,
) -> bool:
    """Run selected tasks for one model while tracking suite USD cap. Returns True if failed."""
    SUITE_BUDGET.reset(MAX_SUITE_USD)
    model_args = openrouter_model_args(model) if model.startswith("openrouter/") else {}
    tasks_file = EVALS_DIR / "tasks.py"

    failed = False
    print(f"=== Running evals for model={model} ===")
    for name in task_names:
        if not mock and SUITE_BUDGET.exhausted:
            print(
                f"ABORT {name}: suite USD cap (${MAX_SUITE_USD:.2f}) reached "
                f"(spent=${SUITE_BUDGET.spent_usd:.4f})"
            )
            if THRESHOLDS.get(name, 1.0) > 0.0:
                failed = True
            continue

        task_ref = f"{tasks_file}@{name}"
        prev_suite_usd = SUITE_BUDGET.spent_usd
        logs = inspect_eval(
            task_ref,
            model=model,
            model_args=model_args,
            log_dir=log_dir,
            log_model_api=True,
            max_samples=(1 if name == "benchmark" else None),
            display="plain",
        )
        for log in logs:
            task_name = log.eval.task.split("/")[-1]
            if log.status != "success" or log.results is None:
                print(f"FAIL {task_name}: status={log.status}")
                failed = True
                continue

            log_cost = extract_log_cost_usd(log)
            if log_cost > 0:
                # Reconcile per-turn tracking with EvalLog summary/sample event costs without double counting.
                SUITE_BUDGET.spent_usd = max(
                    SUITE_BUDGET.spent_usd, prev_suite_usd + log_cost
                )

            value = log.results.scores[0].metrics["accuracy"].value
            threshold = THRESHOLDS.get(task_name, 1.0)
            passed = value >= threshold
            verdict = "skip (mock)" if mock else ("ok" if passed else "FAIL")
            print(
                f"{verdict:12} {task_name}: accuracy={value:.2f} "
                f"threshold={threshold:.2f} suite_usd=${SUITE_BUDGET.spent_usd:.4f}"
            )
            failed |= not mock and not passed

    return failed


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Tide Poppers Inspect AI evals.")
    parser.add_argument(
        "--model",
        default=DEFAULT_EVAL_MODEL,
        help="Pinned OpenRouter model ID, 'all', or 'mockllm/model'.",
    )
    parser.add_argument(
        "--mock",
        action="store_true",
        help="Validate the harness & Node eval bridge with mockllm/model (no API key).",
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run unit/mock regression tests in evals/test_suite.py against dist/eval/bridge.js.",
    )
    parser.add_argument(
        "--task",
        action="append",
        choices=list(THRESHOLDS.keys()),
        help="Optional task name to run (defaults to red_team, golden, benchmark).",
    )
    parser.add_argument("--log-dir", default="logs/evals")
    args = parser.parse_args()

    bridge_path = REPO_ROOT / "dist" / "eval" / "bridge.js"
    if not bridge_path.is_file():
        print(
            f"FAIL: compiled Node eval bridge not found at {bridge_path}. "
            "Run 'pnpm run build' first."
        )
        return 1

    if args.self_test:
        import unittest

        suite = unittest.defaultTestLoader.loadTestsFromName("test_suite")
        runner = unittest.TextTestRunner(verbosity=2)
        result = runner.run(suite)
        return 0 if result.wasSuccessful() else 1

    try:
        models = resolve_models(args.model, args.mock)
    except ValueError as err:
        print(f"FAIL: {err}")
        return 1

    task_names = args.task if args.task else list(THRESHOLDS.keys())
    any_failed = False
    for model in models:
        any_failed |= run_for_model(
            model,
            task_names,
            mock=args.mock,
            log_dir=args.log_dir,
        )
    return 1 if any_failed else 0


if __name__ == "__main__":
    sys.exit(main())
