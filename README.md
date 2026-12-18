# ai-dev-kit

Tier-based guardrails for solo work and scoped T3 engineering teams.

## T3 team mode

Link `skills/t3-lead` into your agent skills directory. Run from the intended repository. Open T3 with a strong lead model and ask `$t3-lead` to plan or execute an explicitly delegated task. A worker gets one job, an assigned scope, one role playbook from `skills/t3-lead/references/workers/` and one selected pstack principle. Independent writers use isolated T3 worktrees. Inspectors, code reviewers, QA, Security and DevOps report separately.

The lead alternates Codex and Antigravity workers, subject to live availability and project permission. See [dispatch](skills/t3-lead/references/dispatch.md), [handover](skills/t3-lead/references/handover.md), [delivery lifecycle](skills/t3-lead/references/lifecycle.md), [durable workflows](skills/t3-lead/references/workflows.md) and [worker PR & lead merge policy](docs/adr/0004-worker-pr-and-lead-merge.md). Build workers open scoped PRs with task-aligned PR/commit messages; the lead may auto-merge verified `normal`-risk PRs once tests, CI/CD (if present) and required independent checks pass, while elevated risk tiers, forced stops and releases keep human approval.

For repeatable candidate or PR verification enforced in code (`Schema` verdicts, `within` server-wide pools, model escalation and `ask` approval gates), copy `presets/t3-workflows/verify-gate.ts` into `~/.t3/workflows/` after enabling T3 Labs → Workflows. See [ADR 0003](docs/adr/0003-t3-durable-workflows.md).

Run `node skills/t3-lead/scripts/dispatch.mjs --demo` for an offline example with synthetic inputs. Local shared memory remains outside the tracked tree. For UI polish use [heydamir/unslop](https://github.com/heydamir/unslop) with owner-provided references.

## Claude Code plugin

- `adopt` (type `/ai-dev-kit:adopt`): installs AGENTS.md, CODING_STANDARDS.md, check presets, pre-commit and CI into a repo, never overwriting a file.
- `dev-kit`: runs every coding task at the depth its tier and size need, with forced stops and a verification gate.
- `design-session`: settles a project's design system (DESIGN.md) and user flows before any UI code.
- A Stop/SubagentStop hook blocks "done" while the repo's per-task check is red. It checks the session's working directory, so open the Claude Code session in the repo you work on.

Install locally:

```bash
claude plugin marketplace add ~/Active/Projects/ai-dev-kit
claude plugin install ai-dev-kit@ai-dev-kit
```

To keep adopt away from some repos (for example an employer's), list their path prefixes, one per line, in `~/.config/ai-dev-kit/exclude`; adopt refuses them.

Requires Node 22.
