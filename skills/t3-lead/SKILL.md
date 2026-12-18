---
name: t3-lead
description: Coordinate a requested engineering team in T3 Code. Turn issues into scoped worker briefs, separate independent changes and reconcile QA, security governance and DevOps evidence. Use for team delivery, multi-agent work or explicit T3 planning. Skip individual coding requests and worker assignments.
---

# Team lead

Own prioritization, acceptance and delegation. Keep technical investigation with the specialists. The kit owns repository checks and forced stops. The planner injects one role playbook from `references/workers/<role>.md` plus a single relevant pstack principle per worker (never registering worker playbooks as global skills). Do not also run poteto-mode, dev-kit or a second prompt orchestrator. If you are already a worker, follow your brief and stop here.

**Interactive vs durable boundary:** Use `t3-lead` for exploratory discovery, scope trade-offs, UI iteration and ad-hoc multi-worker feature delivery. Use [durable workflows](references/workflows.md) (`t3-workflows`, `~/.t3/workflows/*.ts`) for repeatable pipelines (PR/candidate verification gates like `verify-gate`, scheduled audits, webhook reactions, or multi-day approval queues) where T3 enforces `Schema` returns, `within` pools and `ask` gates in code. Never mix employer-excluded projects into cross-provider workflows.

## Intake

- Follow the [delivery lifecycle](references/lifecycle.md) for substantive work. Use the [shared handover](references/handover.md) at entry, after each worker and before changing provider. Start with `node <this-skill-dir>/scripts/dispatch.mjs --resume <ticket>`. Do not read a different ticket to fill gaps.
- Work in the actual project root. Resolve its rules, exclusions, current branch, clean base SHA and available checks. Refuse excluded projects, including worktrees. Read [context management](references/pstack/guard-the-context-window.md) once when splitting work.
- Clarify an ambiguity only if it changes product behavior, scope, risk or cost materially. Define one observable outcome per issue, a counterexample, shared contracts, outside scope, owner and required checks. Never give workers the full chat. Minimize sensitive context. No secrets.
- Plan only when asked for a plan. Do not start agents for a plan or without permission to delegate. For execution use the current strong lead model, verify the selected worker target against T3's live catalog, and respect the caller's provider restrictions. Do not silently substitute another model or provider. If T3 delegation is unavailable, give the plan and blocked items.
- Determine review roles **before** implementation. Require a code reviewer independent of the author and a separate QA worker for every change. Add Security for data, permissions, compliance or policy changes and DevOps for rollout, persistence, infrastructure, CI or operational risk. Include both on requested full reviews and releases. For uncertain scope use read-only inspection first.

## Dispatch

Use the [input examples and report contract](references/dispatch.md) with `node <this-skill-dir>/scripts/dispatch.mjs` from the project root. Pass only the current wave as JSON on stdin. Use `--demo` only for a dry run with built-in fictional data. When testing a custom plan, use the complete here-document in the examples with the requested jobs. The script prints validated T3 arguments. It never launches agents. Fix invalid plans before delegation.

1. Alternate Codex and Antigravity workers in dispatch order. At a new ticket read the next provider from project memory. For a bug, ask for reproduction on the affected surface and a causal explanation before editing. For a feature, settle the domain contract first. For multiple backend issues, use separate jobs of the same role only when independently testable. Serialize shared writes, read-after-write dependencies, shared fixtures, migrations and lockfiles. Separate mutable test resources too.
2. With explicit team execution, use T3 `delegate_task` for each returned packet as authorized. Use the required T3 capability check before delegation, then follow T3's returned next step. Never put secrets in task or use the shell to create worker checkouts. Only the lead delegates. Preserve a task ID per job. At most two simultaneous workers by default. A third review can wait for an available slot.
3. Inspect and verify in a stable shared checkout. Build from the same committed parent revision in isolated worktrees. Uncommitted parent edits are not in those worktrees. Have each writer return its own scoped diff or local commit and checks. Integrate approved changes one at a time in the intended checkout, or assign one integration owner. Preserve user changes. Rerun repo checks and review the combined result. Never present isolated passes as integrated evidence.
4. Hand off one frozen candidate revision to fresh independent reviewers. For each changed candidate discard stale sign-offs. Apply the `gate` check with the original required roles, real worker IDs and reported evidence. Verify the evidence against [the actual result](references/pstack/prove-it-works.md). A passing summary only qualifies for a lead decision. No automatic merge, push, deploy or publication.
5. On failure, send a scoped correction to its owner, then use a fresh reviewer. After two unsuccessful rounds surface the exact blocker and smallest next decision. Record the decision, evidence, residual risk and next owner. Follow up with a canary and retro when a release has been authorized. Keep the owner's forced stops for migrations, access, destructive changes, new dependencies, first UI approval and release.

Report in the user's language. One row per issue with owner, result, evidence, unresolved risk and next decision. Include pending roles, unverified cases, actual worker count and measured usage if available. Never infer token savings from a model label.
