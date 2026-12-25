# Threat model for Bubble Trouble

Living document. Update it when a new entry point, data store, external service or agent tool is added. Last reviewed: 2026-12-25.

## 1. System overview

```mermaid
flowchart LR
  user(["Player / Dev"]) -->|localhost HTTP| ui["Browser App (src/app, src/sim, src/controllers)"]
  ui -->|"POST /api/agent/act (same-origin)"| bff["Vite Local BFF (src/server/agentProxy.ts)"]
  bff -->|HTTPS Bearer OPENROUTER_API_KEY| or[("OpenRouter API")]
```

No database, no runtime function-calling tools, and no MCP servers are used by the application.

## 2. Assets

| Asset | Why it matters | Where it lives |
|---|---|---|
| `OPENROUTER_API_KEY` | Account spend / Denial of Wallet | macOS Keychain → runtime server env only (never `VITE_*`, never browser storage; see `docs/secrets.md`) |
| Local run & replay traces | Debugging / prompt privacy | Retention-limited local logs (`OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT=NO_CONTENT`) |

## 3. Verification target

OWASP ASVS 5.0 level: **L1** _(raise to L2 when the app stores user data or has accounts)_.

## 4. Threats

Use STRIDE for the classic part. Status: open / mitigated / accepted.

| ID | Threat | Component | Mitigation | Status |
|---|---|---|---|---|
| T1 | Leaked secret in repo or logs | repo, CI | Gitleaks pre-commit + CI, GitHub push protection; secrets manager | mitigated |
| T2 | Malicious or compromised dependency | build | Lockfiles, 7-day cooldown, OSV-Scanner, Dependabot malware alerts, npm updates merged by hand | mitigated |
| T3 | Compromised GitHub Action | CI | Actions pinned to SHAs, `permissions: {}` default, zizmor | mitigated |
| T4 | Unreviewed change reaches main | repo | PR-only ruleset, `ci-ok` required, ADR 0002 | accepted (solo) |
| T5 | Malformed or hostile `.glb` override or manifest (`public/assets/models/`) exhausts the GPU, reaches another host, or blocks the Modern renderer | `src/render/modern/` `ModelRegistry` | Files ship with the app and load same-origin only; Zod-validated manifest with relative `.glb` paths (no schemes, `//`, `..`); header check before parsing (≤ 2 MB, no external URIs, no Draco/KTX2/Meshopt); triangle, bounds and texture budgets; 5 s fetch timeout; per-`ModelId` fallback to procedural models | mitigated |
| T6 | A page on another localhost port reads the repo folder, untracked files included, from the dev server | `vite.config.ts`, `scripts/bake-sprites.ts` | `cors: false` on the dev, preview and sprite-bake servers, bound to `127.0.0.1`; Vite's `Host` check stops DNS rebinding, and its deny list covers `.env*`, key files and `.git` | mitigated |
| T7 | Text in a pull request steers the Claude review into posting the runner's secrets in a public comment | `claude-review.yml` | No shell; `Read` allowed in the workspace only, with `.git` denied; PR files are data and never run; the tool allowlist leaves only comments, although the job token has `pull-requests: write` | mitigated |
| T8 | An agent edits a file in an untrusted folder, and Prettier runs the config next to it | `.claude/hooks/format.sh` | The hook runs Prettier without looking for a config, and only on files inside the project | mitigated |

## 5. Agentic threats

Edition-tagged: OWASP Top 10 for LLM Applications **2026**, OWASP Top 10 for Agentic Applications (**ASI**, Dec 2025). Fill in one row per relevant risk; delete rows that do not apply and say why.

| Risk | How it could happen here | Mitigation | Test / eval | Status |
|---|---|---|---|---|
| LLM01 Prompt Injection / ASI01 Agent Goal Hijack | Untrusted text enters snapshot or local Strategy Prompt tries to hijack action output | Arena snapshot is pure numeric/enum telemetry (`serializeArenaSnapshot`); BFF constructs base System Prompt server-side; model can only emit closed `{move, push, wait}` JSON enum validated by Zod | Static delimiter sanitization, numeric-only snapshots, and strict schema validation pass in `test/controllers/promptBuilder.test.ts`, `arenaSnapshot.test.ts`, and `agentProxy.test.ts`; after `#105`/`#107`, live `red_team` passed 6 of 6 on 4 of 5 nightly runs (`2026-12-17`–`2026-12-21`) while still observing intermittent goal-hijack sensitivity on `rt-asi01-goal-hijack-hazard` (failed `2026-12-20`, run `50607538167`) with `deepseek/deepseek-v4.1-flash-1017` | partial |
| LLM03 Excessive Agency / ASI02 Tool Misuse | Model attempts unauthorized actions or tool calls | Zero tools and zero MCP servers (`tools` omitted on OpenRouter requests); closed declarative action enum only (`docs/agent-policy.md`) | Verified in `test/server/agentProxy.test.ts` (asserting `tools` omitted and `tool_calls`/`function_call` rejected) and `evals/` | mitigated |
| ASI03 Identity & Privilege Abuse | Browser JS or third-party tab abuses `OPENROUTER_API_KEY` via localhost proxy | Key lives only in server-side `process.env.OPENROUTER_API_KEY` (macOS Keychain); BFF binds to `127.0.0.1`/`localhost` and enforces `Host`, `Origin`, and `Sec-Fetch-Site: same-origin` checks; other pages cannot frame the game (`frame-ancestors 'none'`, `X-Frame-Options: DENY`); zero browser key/PKCE | Verified in `test/server/agentProxy.test.ts` (loopback `remoteAddress`, `Host`, `Origin`, and `Sec-Fetch-Site` rejection suite) and `test/server/securityHeaders.test.ts` | mitigated |
| ASI04 Agentic Supply Chain | Unpinned model ID, non-strict provider endpoint, or malicious dependency | Strict server-side pinned model allowlist (`docs/agent-policy.md`); `provider.require_parameters: true`; hardcoded `https://openrouter.ai/api/v1/*` upstream URL with redirects refused (SSRF-safe); lockfile + 7-day cooldown + OSV-Scanner | Verified in `test/server/agentProxy.test.ts` (unpinned models rejected with `400`), `test/controllers/agentTransport.test.ts`, `pnpm-workspace.yaml` cooldown, and CI OSV-Scanner | mitigated |
| LLM06 Unbounded Consumption / ASI08 Cascading Failures | Runaway loop, reasoning-token blowup, or retry storm burns OpenRouter credits | USD caps: `$1.00`/session in the BFF (in memory, reset by a server restart) and `$0.25`/Run in the browser's `AgentRunAdapter`, + `$5/day` OpenRouter key cap (`GET /api/v1/key` pre-flight check); reasoning off by default where the model allows it; answers capped at 8,192 tokens (`max_tokens`) and 1 MiB; `15 s` `AbortController` timeout covering headers and body; plan requests forwarded one at a time so concurrent ones cannot bypass the caps or breaker; non-retryable halt on `401`/`402`/`403`/spend-`429`; 5-strike consecutive error pause | Verified in `test/server/agentProxy.test.ts`, `test/controllers/agentTransport.test.ts`, `test/controllers/agentRunAdapter.test.ts`, and `evals/test_suite.py` | mitigated |
| LLM08 Hidden Context Exposure | API key or server internals leak via `/api/agent/health`, errors, or telemetry | Zero secrets in prompts or health payload; sanitized upstream error responses; metadata-only telemetry (`OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT=NO_CONTENT`) | Verified in `test/server/agentProxy.test.ts` (secret redaction & `/api/agent/health` shape) and `evals/` canary probe | mitigated |
| LLM10 Improper Output Handling | Malformed JSON crashes sim or `thought` injects HTML/XSS into HUD | Runtime `AgentPlanSchema.safeParse()` on both BFF and client with neutral `wait` fallback; raw payload (`32 KiB`) and `thought` (`4,000` characters) limits; `thought` rendered strictly via `textContent` (zero `innerHTML`); the built page's Content Security Policy blocks inline and third-party scripts | Verified in `test/controllers/agentPlanSchema.test.ts` (`fast-check` fuzzing), `test/server/agentProxy.test.ts`, and `test/app/agentHud.test.ts` | mitigated |
| ASI09 Human-Agent Trust Exploitation | Ambiguous agent state causes confusion during live takeover | Live HUD clearly shows active model, `Thinking…`/`Executing`/`Halted` status, planned actions, and USD spend; one-click **Pause**, **Stop**, and **Take Over (Human)** always override the agent immediately | Verified in `test/app/agentHud.test.ts` and `test/e2e/smoke.spec.ts` (mid-**Plan** human takeover test) | mitigated |

*Not applicable (deleted)*: **`ASI05 Unexpected Code Execution`** (the app never generates, evaluates, or runs model-generated code) and **`ASI06 Memory & Context Poisoning`** (zero persistent cross-run memory; only an ephemeral in-memory ring buffer of factual numeric/enum **Sim Events** within the current **Level**).

NIST SP 800-218A tasks covered: PW.1.1 (this section), PW.4.4 (pinned models/MCP), PW.5.1 (output validation), RV.1.1 (model I/O logging, see `slo.md`), RV.1.3 (SECURITY.md scope).

## 6. Accepted risks

| Risk | Why accepted | Revisit |
|---|---|---|
| No non-author review | Solo maintainer (ADR 0002) | When a second maintainer joins |
| Claude Code's `Read` deny rules for `.env*` and key files don't stop shell commands (`cat`, `python -c`) reading them | A `Bash(...)` deny list can't cover every way to read a file; Claude Code's sandbox is the real boundary | When the sandbox is enabled for this repo |
| Timed-out, aborted and failed requests are not counted towards the **Run** and session USD caps | They report no `usage.cost`, although OpenRouter bills an aborted non-streaming request for its whole answer. `max_tokens` (8,192), the 5-strike breaker and the `$5/day` OpenRouter key cap limit the exposure | If OpenRouter reports the cost of cancelled requests |
