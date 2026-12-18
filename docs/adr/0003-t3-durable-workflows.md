# 0003 · Two-layer T3 orchestration: interactive lead and durable workflows

Accepted locally on 2026-12-18 to complement [ADR 0002](0002-t3-team.md).

Use two distinct orchestration layers in T3 Code rather than forcing one mechanism onto every job:

- **Interactive layer (`t3-lead`):** AI-as-Orchestrator for product discovery, scope trade-offs, UI reference iteration and ad-hoc multi-worker feature implementation. Decisions remain conversational and handover checkpoints stay in local Git common memory.
- **Durable layer (`t3-workflows`):** Code-as-Orchestrator (`~/.t3/workflows/*.ts`, powered by T3 Code's Effect v4 workflow engine) for repeatable pipelines where deterministic enforcement matters more than conversational flexibility: candidate and PR verification gates, scheduled dependency/health audits, issue triage and multi-day approval queues.

Do not use durable workflows for one-off tasks or single-prompt timers (use `t3-lead` or scheduled tasks instead). Keep `t3-workflows` optional while it remains a T3 Labs feature.

Every workflow preset shipped by this kit must enforce five invariants in code:

1. **Employer isolation before any agent runs:** check `~/.config/ai-dev-kit/exclude` against the real repository path and any linked worktree `gitdir` inside the initial `preflight` step.
2. **Server-wide concurrency bounds:** wrap parallel workers in `within(..., { limit: 2 })` so concurrent runs across projects cannot silently explode token usage or contend on shared resources.
3. **Structured verdicts and escalation:** require typed `Schema` outputs (`revision`, `status`, `evidence`, `residualRisk`) and use `agent.try` to escalate from cost-efficient Codex/Antigravity workers to stronger models only on failure.
4. **Hard human approval gates:** pause on `ask(...)` for candidate acceptance, merges or releases; never push, merge or deploy without explicit human choice.
5. **Replay safety:** keep I/O, clock reads and `store` mutations strictly inside `step` or `agent`, use unique journal keys, avoid importing `effect`, and bump `version` before altering a workflow with unfinished runs.

Reference: official [T3 Code `t3-workflows` skill](https://github.com/pingdotgg/t3code/blob/7eb91c3ad81ad7d7499eff1f8d04cd5ca6a4f0eb/skills/t3-workflows/SKILL.md) (inspected 2026-12-18).
