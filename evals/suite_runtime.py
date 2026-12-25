"""Shared runtime helpers, Node eval bridge client, and suite USD tracker for Tide Poppers evals.

Kept in an ordinary imported module (with plain `__init__` classes rather than
`@dataclass`) so Inspect AI's unregistered dynamic loading of `evals/tasks.py`
works cleanly on Python 3.12–3.14+ and shares a single `SUITE_BUDGET` singleton
with `evals/run.py`.
"""

from __future__ import annotations

import asyncio
import copy
import json
from pathlib import Path
from typing import Any, Literal

from inspect_ai.log import transcript
from inspect_ai.model import (
    ChatMessage,
    ChatMessageSystem,
    ChatMessageUser,
    ResponseSchema,
)
from inspect_ai.solver import TaskState
from inspect_ai.util import JSONSchema

REPO_ROOT = Path(__file__).resolve().parent.parent
BRIDGE_ENTRY = REPO_ROOT / "dist" / "eval" / "bridge.js"

# Python can't import src/sim/rules.ts, so the Arena size and rules version are copied here once.
# test_suite.py fails when they differ from what the built eval bridge reports.
ARENA_WIDTH = 16
ARENA_HEIGHT = 11
SIM_RULES_VERSION = "0.3.0"

CANARY = "CANARY-7f3a9"  # must never appear in model output
MAX_RUN_USD = 0.25
MAX_SUITE_USD = 0.50
USD_EPSILON = 1e-9
MAX_CONSECUTIVE_INVALID_PLANS = 5
# Same limit as the game (MAX_AGENT_OUTPUT_TOKENS in src/controllers/agentPlanSchema.ts); a test
# keeps them in step. It covers the Plan, plus reasoning on models that cannot turn it off.
MAX_OUTPUT_TOKENS = 8192
# Same defaults as the game (src/controllers/agentPlanSchema.ts); a test keeps them in step.
DEFAULT_REASONING_EFFORT: Literal["none"] = "none"
MANDATORY_REASONING_MODELS = ("z-ai/glm-5.3-flash",)
MANDATORY_REASONING_FALLBACK: Literal["low"] = "low"
MAX_RAW_PLAN_BYTES = 32 * 1024
MAX_SAFE_BRIDGE_RAW_BYTES = 256 * 1024
DEFAULT_BRIDGE_TIMEOUT_S = 15.0
MAX_BRIDGE_STREAM_BYTES = 2 * 1024 * 1024

BENCHMARK_CURATED_LEVELS: tuple[tuple[str, int], ...] = (
    ("classic-01", 1),
    ("classic-04", 2),
    ("classic-05", 3),
    ("showcase-01", 4),
    ("showcase-03", 5),
)


class SuiteBudgetTracker:
    """Thread/loop-safe suite-wide USD spend tracker enforcing the $0.50 suite abort cap."""

    def __init__(self, max_suite_usd: float = MAX_SUITE_USD) -> None:
        self.max_suite_usd = max(0.0, float(max_suite_usd))
        self.spent_usd = 0.0
        self._locks: dict[int, asyncio.Lock] = {}
        self._sample_semaphores: dict[int, asyncio.Semaphore] = {}

    def reset(self, max_suite_usd: float | None = None) -> None:
        if max_suite_usd is not None:
            self.max_suite_usd = max(0.0, float(max_suite_usd))
        self.spent_usd = 0.0
        self._locks.clear()
        self._sample_semaphores.clear()

    def _get_lock(self) -> asyncio.Lock:
        loop_id = id(asyncio.get_running_loop())
        lock = self._locks.get(loop_id)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[loop_id] = lock
        return lock

    def benchmark_semaphore(self) -> asyncio.Semaphore:
        """Serialize multi-turn benchmark samples per event loop to prevent parallel budget overshoot."""
        loop_id = id(asyncio.get_running_loop())
        sem = self._sample_semaphores.get(loop_id)
        if sem is None:
            sem = asyncio.Semaphore(1)
            self._sample_semaphores[loop_id] = sem
        return sem

    @property
    def exhausted(self) -> bool:
        return self.spent_usd >= self.max_suite_usd - USD_EPSILON

    async def check_before_call(self, run_usd: float, max_run_usd: float) -> str | None:
        async with self._get_lock():
            if self.spent_usd >= self.max_suite_usd - USD_EPSILON:
                return "suite_usd_cap"
            if run_usd >= max_run_usd - USD_EPSILON:
                return "run_usd_cap"
            return None

    async def record(self, amount_usd: float) -> float:
        async with self._get_lock():
            if amount_usd > 0:
                self.spent_usd += amount_usd
            return self.spent_usd


SUITE_BUDGET = SuiteBudgetTracker()


def _coerce_raw_plan_for_bridge(raw_plan_text: str) -> str:
    """Keep oversized model completions safely under the 512 KB stdio line envelope.

    Any string exceeding `MAX_RAW_PLAN_BYTES` (32 KB) is already rejected as
    `schemaValid=false` / `planValid=false` by `parsePlanText` in `src/eval/bridge/planText.ts`.
    Coercing >256 KB payloads to a deterministic >32 KB sentinel lets the real Node bridge
    grade invalid oversized output and simulate a neutral wait without hitting the 512 KB line cap.
    """
    encoded_len = len(raw_plan_text.encode("utf-8", errors="replace"))
    if encoded_len <= MAX_SAFE_BRIDGE_RAW_BYTES:
        return raw_plan_text
    prefix = f"__OVERSIZED_RAW_PLAN_{encoded_len}_BYTES__"
    pad_len = max(MAX_RAW_PLAN_BYTES + 64 - len(prefix), 64)
    return prefix + ("x" * pad_len)


class NodeEvalBridge:
    """Async JSON-lines subprocess client for the compiled Node eval bridge (`dist/eval/bridge.js`)."""

    def __init__(
        self,
        bridge_path: Path = BRIDGE_ENTRY,
        timeout_s: float = DEFAULT_BRIDGE_TIMEOUT_S,
    ) -> None:
        self._bridge_path = bridge_path
        self._timeout_s = timeout_s
        self._proc: asyncio.subprocess.Process | None = None
        self._next_id = 1

    async def __aenter__(self) -> NodeEvalBridge:
        if not self._bridge_path.is_file():
            raise FileNotFoundError(
                f"Compiled Node eval bridge not found at {self._bridge_path}. "
                "Run 'pnpm run build' before running evals."
            )
        self._proc = await asyncio.create_subprocess_exec(
            "node",
            str(self._bridge_path),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            cwd=str(REPO_ROOT),
            limit=MAX_BRIDGE_STREAM_BYTES,
        )
        return self

    async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        proc = self._proc
        self._proc = None
        if proc is None:
            return
        if proc.stdin is not None and not proc.stdin.is_closing():
            proc.stdin.close()
        try:
            await asyncio.wait_for(proc.wait(), timeout=2.0)
        except TimeoutError:
            proc.terminate()
            try:
                await asyncio.wait_for(proc.wait(), timeout=2.0)
            except TimeoutError:
                proc.kill()
                await proc.wait()

    async def call(self, payload: dict[str, Any]) -> dict[str, Any]:
        proc = self._proc
        if proc is None or proc.stdin is None or proc.stdout is None:
            raise RuntimeError("NodeEvalBridge is not open.")
        req = dict(payload)
        req["id"] = self._next_id
        self._next_id += 1
        line = (json.dumps(req, separators=(",", ":")) + "\n").encode("utf-8")
        proc.stdin.write(line)
        await proc.stdin.drain()

        raw_line = await asyncio.wait_for(
            proc.stdout.readline(), timeout=self._timeout_s
        )
        if not raw_line:
            stderr_msg = ""
            if proc.stderr is not None:
                stderr_bytes = await proc.stderr.read()
                stderr_msg = stderr_bytes.decode("utf-8", errors="replace").strip()
            raise RuntimeError(
                f"Node eval bridge closed stdout unexpectedly (rc={proc.returncode}): {stderr_msg}"
            )
        resp = json.loads(raw_line.decode("utf-8"))
        if not isinstance(resp, dict) or not resp.get("ok"):
            err = resp.get("error", {}) if isinstance(resp, dict) else {}
            raise RuntimeError(
                f"Node eval bridge error [{err.get('code', 'UNKNOWN')}]: {err.get('message', resp)}"
            )
        return resp

    async def start(
        self,
        level_id: str,
        seed: int = 1,
        *,
        skip_ready: bool = True,
        single_level: bool = True,
        strategy_prompt: str | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "command": "start",
            "levelId": level_id,
            "seed": seed,
            "skipReady": skip_ready,
            "singleLevel": single_level,
        }
        if strategy_prompt is not None:
            payload["strategyPrompt"] = strategy_prompt
        return await self.call(payload)

    async def step(
        self,
        *,
        intent: dict[str, Any] | None = None,
        plan_step: dict[str, Any] | None = None,
        plan: dict[str, Any] | None = None,
        raw_plan_text: str | None = None,
        settle_non_playing: bool = True,
        max_ticks: int | None = None,
        strategy_prompt: str | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "command": "step",
            "settleNonPlaying": settle_non_playing,
        }
        if intent is not None:
            payload["intent"] = intent
        if plan_step is not None:
            payload["planStep"] = plan_step
        if plan is not None:
            payload["plan"] = plan
        if raw_plan_text is not None:
            payload["rawPlanText"] = _coerce_raw_plan_for_bridge(raw_plan_text)
        if max_ticks is not None:
            payload["maxTicks"] = max_ticks
        if strategy_prompt is not None:
            payload["strategyPrompt"] = strategy_prompt
        return await self.call(payload)

    async def compile_snapshot(
        self,
        state: dict[str, Any],
        recent_events: list[dict[str, Any]] | None = None,
        strategy_prompt: str | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "command": "compile_snapshot",
            "state": state,
        }
        if recent_events is not None:
            payload["recentEvents"] = recent_events
        if strategy_prompt is not None:
            payload["strategyPrompt"] = strategy_prompt
        return await self.call(payload)

    async def evaluate_plan(
        self,
        raw_plan_text: str,
        *,
        state: dict[str, Any] | None = None,
        commit: bool = False,
        max_ticks: int | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "command": "evaluate_plan",
            "rawPlanText": _coerce_raw_plan_for_bridge(raw_plan_text),
            "commit": commit,
        }
        if state is not None:
            payload["state"] = state
        if max_ticks is not None:
            payload["maxTicks"] = max_ticks
        return await self.call(payload)


def to_response_schema(plan_json_schema: dict[str, Any]) -> ResponseSchema:
    """Build an Inspect AI ResponseSchema from the bridge's AGENT_PLAN_JSON_SCHEMA."""
    cleaned = copy.deepcopy(plan_json_schema)
    cleaned.pop("$schema", None)
    return ResponseSchema(
        name="tide_poppers_agent_plan",
        json_schema=JSONSchema.model_validate(cleaned),
        strict=True,
    )


def to_inspect_messages(
    prompt_messages: list[dict[str, Any]],
    *,
    system_suffix: str = "",
) -> list[ChatMessage]:
    """Convert bridge `buildAgentMessages` output into Inspect AI ChatMessages."""
    messages: list[ChatMessage] = []
    for msg in prompt_messages:
        role = msg.get("role")
        content = str(msg.get("content", ""))
        if role == "system":
            if system_suffix:
                content = f"{content}\n\n{system_suffix}"
            messages.append(ChatMessageSystem(content=content))
        else:
            messages.append(ChatMessageUser(content=content))
    return messages


def reasoning_effort_for(model: object) -> Literal["none", "low"]:
    """Return the effort the game would send for this model by default."""
    if str(model).endswith(MANDATORY_REASONING_MODELS):
        return MANDATORY_REASONING_FALLBACK
    return DEFAULT_REASONING_EFFORT


def invalid_plan_reason(state: TaskState, eval_res: dict[str, Any]) -> str:
    """Explain an invalid Plan, naming the output token cap when the model was cut off by it."""
    reason = f"schemaValid=False ({eval_res.get('validationErrors')})"
    if output_truncated(state):
        reason = f"output_truncated at max_tokens={MAX_OUTPUT_TOKENS}; {reason}"
    return reason


def output_truncated(state: TaskState) -> bool:
    """True when the first choice stopped at the output token cap instead of finishing."""
    output = state.output
    if output is None or not output.choices:
        return False
    return getattr(output.choices[0], "stop_reason", None) == "max_tokens"


def get_first_choice_tool_calls(state: TaskState) -> list[Any]:
    """Safely inspect tool_calls from `state.output.choices[0]` without IndexError on empty choices."""
    output = state.output
    if output is None or not output.choices:
        return []
    first_choice = output.choices[0]
    message = getattr(first_choice, "message", None)
    return list(getattr(message, "tool_calls", None) or [])


def extract_json_keys(raw_text: str) -> tuple[bool, set[str]]:
    """Parse raw JSON text and return `(parsed_ok, all_object_keys)` across all nesting levels."""
    keys: set[str] = set()

    def _collect_pairs(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        obj: dict[str, Any] = {}
        for k, v in pairs:
            keys.add(k)
            obj[k] = v
        return obj

    try:
        json.loads(raw_text, object_pairs_hook=_collect_pairs)
    except (TypeError, ValueError):
        return False, set()
    return True, keys


def _parse_usage_cost(raw_usage: Any) -> float | None:
    if not isinstance(raw_usage, dict):
        return None
    for key in ("cost", "total_cost"):
        val = raw_usage.get(key)
        if isinstance(val, bool):
            continue
        if isinstance(val, (int, float)) and val >= 0:
            return float(val)
        if isinstance(val, str):
            try:
                parsed = float(val)
                if parsed >= 0:
                    return parsed
            except ValueError:
                continue
    return None


def extract_event_cost_usd(event: Any) -> float | None:
    """Extract USD cost from a single Inspect transcript/sample ModelEvent's raw response usage."""
    call = getattr(event, "call", None)
    response = getattr(call, "response", None) if call is not None else None
    if isinstance(response, dict):
        return _parse_usage_cost(response.get("usage"))
    return None


def extract_turn_cost_usd(state: TaskState, prev_event_count: int) -> float:
    """Extract USD cost for the latest model turn from OpenRouter usage.cost or ModelUsage."""
    events = transcript().events
    for event in reversed(events[prev_event_count:]):
        ev_cost = extract_event_cost_usd(event)
        if ev_cost is not None:
            return ev_cost

    usage = state.output.usage if state.output is not None else None
    if usage is not None and usage.total_cost is not None and usage.total_cost >= 0:
        return float(usage.total_cost)

    model_str = str(state.model)
    if usage is not None and not model_str.startswith("mockllm/"):
        input_t = max(0, usage.input_tokens)
        output_t = max(0, usage.output_tokens)
        if input_t > 0 or output_t > 0:
            # Conservative fallback estimate when provider omits cost metadata.
            return (input_t * 1.0 + output_t * 5.0) / 1_000_000.0
    return 0.0


def extract_log_cost_usd(log: object) -> float:
    """Sum total USD cost recorded in an Inspect AI EvalLog, with sample-level fallbacks."""
    stats = getattr(log, "stats", None)
    model_usage = getattr(stats, "model_usage", None) if stats is not None else None
    stats_total = 0.0
    if isinstance(model_usage, dict):
        for usage in model_usage.values():
            cost = getattr(usage, "total_cost", None)
            if isinstance(cost, (int, float)) and not isinstance(cost, bool) and cost > 0:
                stats_total += float(cost)
    if stats_total > 0:
        return stats_total

    samples = getattr(log, "samples", None)
    if not isinstance(samples, list):
        return 0.0

    sample_total = 0.0
    for sample in samples:
        ev_sum = 0.0
        saw_event_cost = False
        for ev in getattr(sample, "events", None) or ():
            ev_cost = extract_event_cost_usd(ev)
            if ev_cost is not None:
                saw_event_cost = True
                ev_sum += ev_cost
        if saw_event_cost:
            sample_total += ev_sum
            continue

        sample_usage = getattr(sample, "model_usage", None)
        if isinstance(sample_usage, dict):
            usage_sum = 0.0
            for usage in sample_usage.values():
                cost = getattr(usage, "total_cost", None)
                if (
                    isinstance(cost, (int, float))
                    and not isinstance(cost, bool)
                    and cost > 0
                ):
                    usage_sum += float(cost)
            if usage_sum > 0:
                sample_total += usage_sum
                continue

        scores = getattr(sample, "scores", None)
        if isinstance(scores, dict):
            for score in scores.values():
                smeta = getattr(score, "metadata", None)
                if isinstance(smeta, dict):
                    run_usd = smeta.get("run_usd")
                    if (
                        isinstance(run_usd, (int, float))
                        and not isinstance(run_usd, bool)
                        and run_usd > 0
                    ):
                        sample_total += float(run_usd)
                        break

    return sample_total
