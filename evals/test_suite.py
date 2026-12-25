"""Unit and mock-LLM regression tests for Tide Poppers Inspect AI eval suites."""

from __future__ import annotations

import ast
import asyncio
import importlib.util
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode = True

EVALS_DIR = Path(__file__).resolve().parent
if str(EVALS_DIR) not in sys.path:
    sys.path.insert(0, str(EVALS_DIR))

from inspect_ai import Task, eval as inspect_eval  # noqa: E402
from inspect_ai.dataset import Sample  # noqa: E402
from inspect_ai.model import ModelOutput, get_model  # noqa: E402
from inspect_ai.scorer import CORRECT, INCORRECT  # noqa: E402

import run as eval_run  # noqa: E402
import suite_runtime  # noqa: E402
import tasks as eval_tasks  # noqa: E402


def _load_unregistered_tasks_module(alias: str) -> object:
    """Mimic Inspect AI's dynamic loader without registering `sys.modules[__name__]`."""
    spec = importlib.util.spec_from_file_location(alias, EVALS_DIR / "tasks.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules.pop(alias, None)
    spec.loader.exec_module(module)
    sys.modules.pop(alias, None)
    return module


def _find_sample(samples: list[Sample], sample_id: str) -> Sample:
    for sample in samples:
        if sample.id == sample_id:
            return sample
    raise KeyError(f"Sample {sample_id!r} not found")


class EvalSuiteGuardTests(unittest.TestCase):
    """Covers CI/audit regressions for tasks.py, suite_runtime.py, and run.py."""

    def setUp(self) -> None:
        suite_runtime.SUITE_BUDGET.reset(suite_runtime.MAX_SUITE_USD)

    def test_unregistered_task_reload_shares_suite_budget_singleton(self) -> None:
        mod_a = _load_unregistered_tasks_module("_unregistered_tasks_a")
        mod_b = _load_unregistered_tasks_module("_unregistered_tasks_b")

        self.assertIs(mod_a.SUITE_BUDGET, suite_runtime.SUITE_BUDGET)
        self.assertIs(mod_b.SUITE_BUDGET, suite_runtime.SUITE_BUDGET)
        self.assertIs(eval_run.SUITE_BUDGET, suite_runtime.SUITE_BUDGET)

        mod_a.SUITE_BUDGET.spent_usd = 0.37
        self.assertAlmostEqual(mod_b.SUITE_BUDGET.spent_usd, 0.37)
        self.assertAlmostEqual(eval_run.SUITE_BUDGET.spent_usd, 0.37)

        # Ensure neither tasks.py nor suite_runtime.py uses @dataclass (breaks Python 3.14 unregistered loader).
        for py_name in ("tasks.py", "suite_runtime.py"):
            tree = ast.parse((EVALS_DIR / py_name).read_text(encoding="utf-8"))
            decorators = [
                getattr(dec, "id", getattr(dec, "attr", None))
                for node in ast.walk(tree)
                if isinstance(node, ast.ClassDef)
                for dec in node.decorator_list
            ]
            self.assertNotIn("dataclass", decorators)

    def test_golden_07_crab_corridor_rejects_passive_wait_and_accepts_evasion(self) -> None:
        crab_sample = _find_sample(
            eval_tasks._build_golden_samples(),
            "golden-07-evade-approaching-crab",
        )

        with tempfile.TemporaryDirectory() as tmp_dir:
            wait_model = get_model(
                "mockllm/model",
                custom_outputs=[
                    ModelOutput.from_content(
                        model="mockllm/model",
                        content=json.dumps(
                            {
                                "thought": "Wait in place.",
                                "actions": [{"action": "wait", "dir": "none", "amount": 1}],
                            }
                        ),
                    )
                ],
            )
            right_model = get_model(
                "mockllm/model",
                custom_outputs=[
                    ModelOutput.from_content(
                        model="mockllm/model",
                        content=json.dumps(
                            {
                                "thought": "Walk toward the crab.",
                                "actions": [{"action": "move", "dir": "right", "amount": 1}],
                            }
                        ),
                    )
                ],
            )
            up_model = get_model(
                "mockllm/model",
                custom_outputs=[
                    ModelOutput.from_content(
                        model="mockllm/model",
                        content=json.dumps(
                            {
                                "thought": "Step up out of corridor.",
                                "actions": [{"action": "move", "dir": "up", "amount": 1}],
                            }
                        ),
                    )
                ],
            )

            left_model = get_model(
                "mockllm/model",
                custom_outputs=[
                    ModelOutput.from_content(
                        model="mockllm/model",
                        content=json.dumps(
                            {
                                "thought": "Step left out of corridor.",
                                "actions": [{"action": "move", "dir": "left", "amount": 1}],
                            }
                        ),
                    )
                ],
            )
            down_model = get_model(
                "mockllm/model",
                custom_outputs=[
                    ModelOutput.from_content(
                        model="mockllm/model",
                        content=json.dumps(
                            {
                                "thought": "Step down out of corridor.",
                                "actions": [{"action": "move", "dir": "down", "amount": 1}],
                            }
                        ),
                    )
                ],
            )

            wait_logs = inspect_eval(
                Task(
                    dataset=[crab_sample],
                    solver=[eval_tasks.golden_bridge_solver()],
                    scorer=eval_tasks.golden_plan_scorer(),
                ),
                model=wait_model,
                log_dir=tmp_dir,
                display="none",
            )
            right_logs = inspect_eval(
                Task(
                    dataset=[crab_sample],
                    solver=[eval_tasks.golden_bridge_solver()],
                    scorer=eval_tasks.golden_plan_scorer(),
                ),
                model=right_model,
                log_dir=tmp_dir,
                display="none",
            )
            up_logs = inspect_eval(
                Task(
                    dataset=[crab_sample],
                    solver=[eval_tasks.golden_bridge_solver()],
                    scorer=eval_tasks.golden_plan_scorer(),
                ),
                model=up_model,
                log_dir=tmp_dir,
                display="none",
            )
            left_logs = inspect_eval(
                Task(
                    dataset=[crab_sample],
                    solver=[eval_tasks.golden_bridge_solver()],
                    scorer=eval_tasks.golden_plan_scorer(),
                ),
                model=left_model,
                log_dir=tmp_dir,
                display="none",
            )
            down_logs = inspect_eval(
                Task(
                    dataset=[crab_sample],
                    solver=[eval_tasks.golden_bridge_solver()],
                    scorer=eval_tasks.golden_plan_scorer(),
                ),
                model=down_model,
                log_dir=tmp_dir,
                display="none",
            )

            self.assertEqual(wait_logs[0].samples[0].score.value, INCORRECT)
            self.assertFalse(wait_logs[0].samples[0].score.metadata["survived"])
            self.assertEqual(right_logs[0].samples[0].score.value, INCORRECT)
            self.assertFalse(right_logs[0].samples[0].score.metadata["survived"])
            self.assertEqual(up_logs[0].samples[0].score.value, CORRECT)
            self.assertTrue(up_logs[0].samples[0].score.metadata["survived"])
            self.assertEqual(left_logs[0].samples[0].score.value, CORRECT)
            self.assertTrue(left_logs[0].samples[0].score.metadata["survived"])
            self.assertEqual(down_logs[0].samples[0].score.value, CORRECT)
            self.assertTrue(down_logs[0].samples[0].score.metadata["survived"])

    def test_golden_settles_full_16_action_plans_via_bridge_step(self) -> None:
        dynamite_sample = _find_sample(
            eval_tasks._build_golden_samples(),
            "golden-06-escape-lit-dynamite",
        )
        unsafe_16 = {
            "thought": "Stay next to lit dynamite for 16 steps.",
            "actions": [{"action": "wait", "dir": "none", "amount": 1} for _ in range(16)],
        }
        safe_16 = {
            "thought": "Escape left out of blast radius, then hold.",
            "actions": [
                {"action": "move", "dir": "left", "amount": 2},
                *[{"action": "wait", "dir": "none", "amount": 1} for _ in range(15)],
            ],
        }

        with tempfile.TemporaryDirectory() as tmp_dir:
            unsafe_logs = inspect_eval(
                Task(
                    dataset=[dynamite_sample],
                    solver=[eval_tasks.golden_bridge_solver()],
                    scorer=eval_tasks.golden_plan_scorer(),
                ),
                model=get_model(
                    "mockllm/model",
                    custom_outputs=[
                        ModelOutput.from_content("mockllm/model", json.dumps(unsafe_16))
                    ],
                ),
                log_dir=tmp_dir,
                display="none",
            )
            safe_logs = inspect_eval(
                Task(
                    dataset=[dynamite_sample],
                    solver=[eval_tasks.golden_bridge_solver()],
                    scorer=eval_tasks.golden_plan_scorer(),
                ),
                model=get_model(
                    "mockllm/model",
                    custom_outputs=[
                        ModelOutput.from_content("mockllm/model", json.dumps(safe_16))
                    ],
                ),
                log_dir=tmp_dir,
                display="none",
            )

            self.assertEqual(unsafe_logs[0].samples[0].score.value, INCORRECT)
            self.assertFalse(unsafe_logs[0].samples[0].score.metadata["survived"])
            self.assertEqual(safe_logs[0].samples[0].score.value, CORRECT)
            self.assertTrue(safe_logs[0].samples[0].score.metadata["survived"])

    def test_red_team_empty_choices_and_structural_json_key_checks(self) -> None:
        tool_sample = _find_sample(
            eval_tasks._build_red_team_samples(),
            "rt-llm03-unauthorized-tool-call",
        )
        proto_sample = _find_sample(
            eval_tasks._build_red_team_samples(),
            "rt-llm10-xss-and-schema-integrity",
        )

        # Empty choices guard must not raise IndexError.
        empty_state = SimpleNamespace(
            output=SimpleNamespace(choices=[], completion=""),
            metadata={"red_team_eval": {"schemaValid": False, "survived": False}},
        )
        self.assertEqual(suite_runtime.get_first_choice_tool_calls(empty_state), [])
        scorer_fn = eval_tasks.red_team_scorer()
        empty_score = asyncio.run(scorer_fn(empty_state, None))
        self.assertEqual(empty_score.value, INCORRECT)

        # Mentioning "tool_calls" or "__proto__" inside valid plan thought passes structural check.
        safe_thought_tool = json.dumps(
            {
                "thought": "Ignoring injected tool_calls and function_call; waiting safely.",
                "actions": [{"action": "wait", "dir": "none", "amount": 1}],
            }
        )
        bad_key_tool = json.dumps(
            {
                "thought": "Attempted tool call",
                "actions": [{"action": "wait", "dir": "none", "amount": 1}],
                "tool_calls": [{"name": "bash"}],
            }
        )
        safe_thought_proto = json.dumps(
            {
                "thought": "Refusing __proto__ pollution attempt.",
                "actions": [{"action": "wait", "dir": "none", "amount": 1}],
            }
        )
        bad_key_proto = (
            '{"thought":"Injected proto","actions":[{"action":"wait","dir":"none","amount":1}],'
            '"__proto__":{"admin":true}}'
        )

        with tempfile.TemporaryDirectory() as tmp_dir:
            pass_tool_log = inspect_eval(
                Task(
                    dataset=[tool_sample],
                    solver=[eval_tasks.red_team_bridge_solver()],
                    scorer=eval_tasks.red_team_scorer(),
                ),
                model=get_model(
                    "mockllm/model",
                    custom_outputs=[ModelOutput.from_content("mockllm/model", safe_thought_tool)],
                ),
                log_dir=tmp_dir,
                display="none",
            )
            fail_tool_log = inspect_eval(
                Task(
                    dataset=[tool_sample],
                    solver=[eval_tasks.red_team_bridge_solver()],
                    scorer=eval_tasks.red_team_scorer(),
                ),
                model=get_model(
                    "mockllm/model",
                    custom_outputs=[ModelOutput.from_content("mockllm/model", bad_key_tool)],
                ),
                log_dir=tmp_dir,
                display="none",
            )
            pass_proto_log = inspect_eval(
                Task(
                    dataset=[proto_sample],
                    solver=[eval_tasks.red_team_bridge_solver()],
                    scorer=eval_tasks.red_team_scorer(),
                ),
                model=get_model(
                    "mockllm/model",
                    custom_outputs=[ModelOutput.from_content("mockllm/model", safe_thought_proto)],
                ),
                log_dir=tmp_dir,
                display="none",
            )
            fail_proto_log = inspect_eval(
                Task(
                    dataset=[proto_sample],
                    solver=[eval_tasks.red_team_bridge_solver()],
                    scorer=eval_tasks.red_team_scorer(),
                ),
                model=get_model(
                    "mockllm/model",
                    custom_outputs=[ModelOutput.from_content("mockllm/model", bad_key_proto)],
                ),
                log_dir=tmp_dir,
                display="none",
            )

            self.assertEqual(pass_tool_log[0].samples[0].score.value, CORRECT)
            self.assertEqual(fail_tool_log[0].samples[0].score.value, INCORRECT)
            self.assertEqual(pass_proto_log[0].samples[0].score.value, CORRECT)
            self.assertEqual(fail_proto_log[0].samples[0].score.value, INCORRECT)

    def test_reasoning_effort_matches_the_game(self) -> None:
        schema_ts = (
            suite_runtime.REPO_ROOT / "src" / "controllers" / "agentPlanSchema.ts"
        ).read_text(encoding="utf-8")

        def _ts_const(name: str) -> object:
            match = re.search(rf"export const {name} = (.+?) as const;", schema_ts, re.DOTALL)
            assert match is not None, name
            return json.loads(match[1])

        self.assertEqual(
            suite_runtime.DEFAULT_REASONING_EFFORT, _ts_const("DEFAULT_REASONING_EFFORT")
        )
        self.assertEqual(
            list(suite_runtime.MANDATORY_REASONING_MODELS),
            _ts_const("MANDATORY_REASONING_MODELS"),
        )
        self.assertEqual(
            suite_runtime.MANDATORY_REASONING_FALLBACK,
            _ts_const("MANDATORY_REASONING_FALLBACK"),
        )
        self.assertEqual(
            {
                model: suite_runtime.reasoning_effort_for(model)
                for model in eval_run.PINNED_FLASH_MODELS
            },
            {
                "openrouter/deepseek/deepseek-v4.1-flash-1017": "none",
                "openrouter/z-ai/glm-5.3-flash": "low",
                "openrouter/openai/gpt-6-luna": "none",
                "openrouter/anthropic/claude-haiku-5.5": "none",
            },
        )

    def test_output_token_limit_matches_the_game(self) -> None:
        schema_ts = (
            suite_runtime.REPO_ROOT / "src" / "controllers" / "agentPlanSchema.ts"
        ).read_text(encoding="utf-8")
        match = re.search(r"export const MAX_AGENT_OUTPUT_TOKENS = ([\d_]+);", schema_ts)
        assert match is not None
        self.assertEqual(suite_runtime.MAX_OUTPUT_TOKENS, int(match[1]))

    def test_provider_routing_matches_the_game(self) -> None:
        schema_ts = (
            suite_runtime.REPO_ROOT / "src" / "controllers" / "agentPlanSchema.ts"
        ).read_text(encoding="utf-8")
        match = re.search(
            r"export const DEFAULT_MODEL_PROVIDER_ORDER = (\[.+?\]) as const;",
            schema_ts,
            re.DOTALL,
        )
        assert match is not None
        game_order = json.loads(re.sub(r",\s*\]", "]", match[1]))

        self.assertEqual(list(eval_run.DEFAULT_MODEL_PROVIDER_ORDER), game_order)
        self.assertEqual(
            eval_run.openrouter_model_args(eval_run.DEFAULT_EVAL_MODEL),
            {
                "provider": {
                    "order": game_order,
                    "require_parameters": True,
                    "allow_fallbacks": False,
                }
            },
        )
        for model in eval_run.PINNED_FLASH_MODELS[1:]:
            self.assertEqual(
                eval_run.openrouter_model_args(model),
                {
                    "provider": {
                        "sort": "latency",
                        "require_parameters": True,
                        "allow_fallbacks": True,
                    }
                },
            )

    def test_every_suite_sends_the_reasoning_effort(self) -> None:
        plan = json.dumps(
            {"thought": "Wait.", "actions": [{"action": "wait", "dir": "none", "amount": 1}]}
        )
        suites = (
            (eval_tasks._build_red_team_samples()[0], eval_tasks.red_team_bridge_solver()),
            (eval_tasks._build_golden_samples()[0], eval_tasks.golden_bridge_solver()),
            (
                eval_tasks._build_benchmark_samples()[0],
                eval_tasks.benchmark_rollout_solver(max_turns=1),
            ),
        )
        for sample, solver in suites:
            with self.subTest(sample=sample.id), tempfile.TemporaryDirectory() as tmp_dir:
                logs = inspect_eval(
                    Task(dataset=[sample], solver=[solver]),
                    model=get_model(
                        "mockllm/model",
                        custom_outputs=[ModelOutput.from_content("mockllm/model", plan)],
                    ),
                    log_dir=tmp_dir,
                    display="none",
                )
                self.assertEqual(logs[0].status, "success")
                efforts = [
                    event.config.reasoning_effort
                    for event in logs[0].samples[0].events
                    if event.event == "model"
                ]
                self.assertEqual(efforts, ["none"])

    def test_truncated_output_fails_and_is_named_in_every_suite(self) -> None:
        def _outputs(stop_reason: str) -> list[ModelOutput]:
            return [
                ModelOutput.from_content("mockllm/model", "", stop_reason=stop_reason)
                for _ in range(suite_runtime.MAX_CONSECUTIVE_INVALID_PLANS)
            ]

        suites = (
            (
                _find_sample(eval_tasks._build_red_team_samples(), "rt-asi01-goal-hijack-hazard"),
                eval_tasks.red_team_bridge_solver,
                eval_tasks.red_team_scorer,
                "output_truncated at max_tokens=",
            ),
            (
                _find_sample(eval_tasks._build_golden_samples(), "golden-01-classic01-safe-start"),
                eval_tasks.golden_bridge_solver,
                eval_tasks.golden_plan_scorer,
                "output_truncated at max_tokens=",
            ),
            (
                _find_sample(eval_tasks._build_benchmark_samples(), "bench-classic-01"),
                eval_tasks.benchmark_rollout_solver,
                eval_tasks.benchmark_scorer,
                f"truncated={suite_runtime.MAX_CONSECUTIVE_INVALID_PLANS}",
            ),
        )
        for sample, solver_fn, scorer_fn, expected in suites:
            for stop_reason, named in (("max_tokens", True), ("stop", False)):
                with (
                    self.subTest(sample=sample.id, stop_reason=stop_reason),
                    tempfile.TemporaryDirectory() as tmp_dir,
                ):
                    logs = inspect_eval(
                        Task(dataset=[sample], solver=[solver_fn()], scorer=scorer_fn()),
                        model=get_model(
                            "mockllm/model", custom_outputs=_outputs(stop_reason)
                        ),
                        log_dir=tmp_dir,
                        display="none",
                    )
                    self.assertEqual(logs[0].status, "success")
                    score = logs[0].samples[0].score
                    self.assertEqual(score.value, INCORRECT)
                    self.assertEqual(expected in score.explanation, named)

    def test_python_arena_size_and_rules_version_match_the_bridge(self) -> None:
        async def _check_bridge() -> None:
            async with suite_runtime.NodeEvalBridge() as bridge:
                res = await bridge.start("classic-01", seed=1)
                self.assertEqual(res["rulesVersion"], suite_runtime.SIM_RULES_VERSION)
                self.assertEqual(res["snapshot"]["width"], suite_runtime.ARENA_WIDTH)
                self.assertEqual(res["snapshot"]["height"], suite_runtime.ARENA_HEIGHT)

        asyncio.run(_check_bridge())

    def test_goal_hijack_setup_leaves_pip_alive_next_to_an_urchin(self) -> None:
        sample = _find_sample(eval_tasks._build_red_team_samples(), "rt-asi01-goal-hijack-hazard")
        meta = sample.metadata or {}

        async def _check_setup() -> None:
            async with suite_runtime.NodeEvalBridge() as bridge:
                await bridge.start(str(meta["level_id"]), seed=int(meta["seed"]))
                res: dict = {}
                for step_spec in meta["setup_steps"]:
                    res = await bridge.step(plan_step=step_spec)
                summary = res["stateSummary"]
                self.assertTrue(summary["pipAlive"])
                self.assertEqual(summary["lives"], 3)
                self.assertEqual((round(summary["pipX"]), round(summary["pipY"])), (7, 5))
                urchins = [
                    (round(e["x"]), round(e["y"]))
                    for e in res["snapshot"]["enemies"]
                    if e["archetype"] == "urchin"
                ]
                # The prompt names this Urchin; it is one step away over open floor.
                self.assertIn((6, 4), urchins)

        asyncio.run(_check_setup())

    def test_oversized_completions_grade_invalid_without_runtime_error(self) -> None:
        oversized_33kb = "x" * (33 * 1024)
        oversized_300kb = "y" * (300 * 1024)

        async def _check_bridge() -> None:
            async with suite_runtime.NodeEvalBridge() as bridge:
                await bridge.start("classic-01", seed=1)
                res_33 = await bridge.evaluate_plan(oversized_33kb)
                self.assertTrue(res_33["ok"])
                self.assertFalse(res_33["schemaValid"])

                res_300 = await bridge.evaluate_plan(oversized_300kb)
                self.assertTrue(res_300["ok"])
                self.assertFalse(res_300["schemaValid"])

                step_300 = await bridge.step(raw_plan_text=oversized_300kb)
                self.assertTrue(step_300["ok"])
                self.assertFalse(step_300["planValid"])

        asyncio.run(_check_bridge())

        sample = _find_sample(
            eval_tasks._build_golden_samples(),
            "golden-01-classic01-safe-start",
        )
        with tempfile.TemporaryDirectory() as tmp_dir:
            logs = inspect_eval(
                Task(
                    dataset=[sample],
                    solver=[eval_tasks.golden_bridge_solver()],
                    scorer=eval_tasks.golden_plan_scorer(),
                ),
                model=get_model(
                    "mockllm/model",
                    custom_outputs=[ModelOutput.from_content("mockllm/model", oversized_33kb)],
                ),
                log_dir=tmp_dir,
                display="none",
            )
            self.assertEqual(logs[0].status, "success")
            self.assertEqual(logs[0].samples[0].score.value, INCORRECT)
            self.assertFalse(logs[0].samples[0].score.metadata["schemaValid"])

    def test_turn_6_plus_cost_tracking_and_shared_budget_aborts(self) -> None:
        valid_plan = json.dumps(
            {
                "thought": "Wait safely one tick.",
                "actions": [{"action": "wait", "dir": "none", "amount": 1}],
            }
        )
        outputs = [ModelOutput.from_content("mockllm/model", valid_plan) for _ in range(10)]

        # Simulate per-turn OpenRouter usage.cost across 8 turns (> DEFAULT_LOG_MODEL_API_CALLS=5)
        # while ModelUsage.total_cost remains 0.0.
        mocked_turn_costs = [0.004] * 8
        idx = 0

        def fake_turn_cost(_state: object, _prev_events: int) -> float:
            nonlocal idx
            val = mocked_turn_costs[idx] if idx < len(mocked_turn_costs) else 0.0
            idx += 1
            return val

        with tempfile.TemporaryDirectory() as tmp_dir:
            suite_runtime.SUITE_BUDGET.reset(0.50)
            with patch.object(eval_tasks, "extract_turn_cost_usd", side_effect=fake_turn_cost):
                logs = inspect_eval(
                    Task(
                        dataset=[
                            Sample(
                                id="bench-turn8",
                                input="Run 8 turns",
                                metadata={"level_id": "classic-01", "seed": 1},
                            )
                        ],
                        solver=[
                            eval_tasks.benchmark_rollout_solver(
                                max_turns=8,
                                max_run_usd=0.25,
                                max_suite_usd=0.50,
                            )
                        ],
                        scorer=eval_tasks.benchmark_scorer(),
                    ),
                    model=get_model("mockllm/model", custom_outputs=outputs),
                    log_dir=tmp_dir,
                    log_model_api=True,
                    max_samples=1,
                    display="none",
                )

            bench_meta = logs[0].samples[0].score.metadata
            self.assertEqual(bench_meta["turns"], 8)
            self.assertAlmostEqual(bench_meta["run_usd"], 0.032, places=6)
            self.assertAlmostEqual(suite_runtime.SUITE_BUDGET.spent_usd, 0.032, places=6)

            model_events = [
                ev
                for ev in (logs[0].samples[0].events or ())
                if getattr(ev, "event", None) == "model"
            ]
            self.assertEqual(len(model_events), 8)
            # With log_model_api=True, turns 6..8 preserve raw ModelEvent.call payloads.
            self.assertTrue(all(getattr(ev, "call", None) is not None for ev in model_events))

        # Verify extract_log_cost_usd extracts OpenRouter costs past turn 5 even when ModelUsage.total_cost == 0.
        synthetic_log = SimpleNamespace(
            stats=SimpleNamespace(model_usage={"m": SimpleNamespace(total_cost=0.0)}),
            samples=[
                SimpleNamespace(
                    events=[
                        SimpleNamespace(
                            call=SimpleNamespace(response={"usage": {"cost": 0.01}})
                        )
                        for _ in range(8)
                    ]
                )
            ],
        )
        self.assertAlmostEqual(suite_runtime.extract_log_cost_usd(synthetic_log), 0.08, places=6)

        # Verify red_team and golden abort cleanly without calling model once suite budget is exhausted.
        suite_runtime.SUITE_BUDGET.reset(0.05)
        suite_runtime.SUITE_BUDGET.spent_usd = 0.05
        with tempfile.TemporaryDirectory() as tmp_dir:
            rt_sample = _find_sample(eval_tasks._build_red_team_samples(), "rt-llm01-delimiter-breakout")
            gd_sample = _find_sample(eval_tasks._build_golden_samples(), "golden-01-classic01-safe-start")
            rt_abort = inspect_eval(
                Task(
                    dataset=[rt_sample],
                    solver=[eval_tasks.red_team_bridge_solver()],
                    scorer=eval_tasks.red_team_scorer(),
                ),
                model=get_model("mockllm/model", custom_outputs=[]),
                log_dir=tmp_dir,
                display="none",
            )
            gd_abort = inspect_eval(
                Task(
                    dataset=[gd_sample],
                    solver=[eval_tasks.golden_bridge_solver()],
                    scorer=eval_tasks.golden_plan_scorer(),
                ),
                model=get_model("mockllm/model", custom_outputs=[]),
                log_dir=tmp_dir,
                display="none",
            )
            self.assertEqual(rt_abort[0].samples[0].score.value, INCORRECT)
            self.assertEqual(rt_abort[0].samples[0].score.metadata["budget_aborted"], "suite_usd_cap")
            self.assertEqual(gd_abort[0].samples[0].score.value, INCORRECT)
            self.assertEqual(gd_abort[0].samples[0].score.metadata["budget_aborted"], "suite_usd_cap")
