# Durable T3 workflows

Use durable TypeScript workflows (`~/.t3/workflows/*.ts`) alongside `t3-lead` when a multi-step pipeline is repeatable and must enforce gates in code rather than relying on prompt compliance. Requires T3 Code Labs → Workflows enabled by the user.

## Choosing the right mechanism

| Need | Use | Why |
|---|---|---|
| Discovery, scope negotiation, UI reference iteration, ad-hoc feature build | **`t3-lead`** | Flexible interactive reasoning and adaptive task breakdown. |
| Repeatable multi-stage gate (PR/candidate verify, scheduled audit, issue triage, multi-day approval) | **`t3-workflows`** | Durable replay across restarts, typed `Schema` verdicts, `within` server-wide pools and mandatory `ask` stops. |
| Single prompt on a schedule | **Scheduled task** | No workflow versioning or replay overhead. |

## Standard preset: `verify-gate`

The kit ships a generic, repository-agnostic verification gate at `presets/t3-workflows/verify-gate.ts`.

- **Install:** copy or symlink `presets/t3-workflows/verify-gate.ts` into `~/.t3/workflows/verify-gate.ts` (never edit a live workflow's step order or schemas without bumping `version` while runs are unfinished).
- **Risk tiers:** mirrors [lifecycle.md](lifecycle.md):
  - `normal` → Wave 1: Code Review (Codex) + QA (Antigravity) in parallel.
  - `sensitive` → adds Wave 2 Security (Antigravity).
  - `operational` → adds Wave 2 DevOps (Codex).
  - `release` → adds Wave 2 Security + DevOps in parallel.
- **Model configuration:** reads optional `~/.config/ai-dev-kit/team.json` (`worker`, `antigravity`, `codexEscalation`, `antigravityEscalation`) with defaults `codex/gpt-6-luna` → `gpt-6.3-astra` and `antigravity/gemini-4-hydrogen` → `gemini-4-neon`.
- **Shared role playbooks:** loads `skills/t3-lead/references/workers/<role>.md` inside `preflight` (same source of truth as `dispatch.mjs`) and strips the `GitHub references` footer to keep worker prompts lean.
- **Employer isolation:** preflight checks `~/.config/ai-dev-kit/exclude` (including linked worktree `gitdir`) and stops before starting any agent.
- **Optional PR trigger:** list opted-in personal repository paths under `{"prProjects": ["/abs/path"]}` in `~/.config/ai-dev-kit/workflows.json`. Excluded paths are ignored automatically. Worker sub-PRs (`origin/worker/*`) targeting non-default integration branches (`feat/*`) are skipped automatically so `t3-lead` reconciles them without double-running the durable gate.

```sh
t3 workflow start verify-gate \
  --input '{"project":"/abs/path/to/repo","baseRef":"origin/main","candidateRef":"HEAD","risk":"normal","ticket":"PROJ-1"}' \
  --key proj-1-candidate
```

## Non-negotiable workflow authoring rules

1. **Replay determinism:** the body replays from the top after every wait or restart. Put all I/O, Git commands, clock reads (`new Date()`), randomness and `store` access inside `step` or `agent` (wrapped in `Effect.sync` / `Effect.gen`, never evaluated eagerly as step arguments).
2. **Unique journal keys:** every `step`, `agent`, `ask`, `wait`, `sleep`, `invoke` and `pullRequests.wait` needs a unique name across the whole run. Never name a body step `"onEnd"`.
3. **Version live edits:** when changing steps or schemas on a workflow with unfinished runs, add a new higher `version` and keep the old version until its runs end.
4. **No `effect` imports, erasable TS only:** `T3`, `Effect`, `Schema`, `Option`, `Duration` and `Schedule` are injected globals. Destructure needed helpers from `T3`. Avoid `enum`, `namespace` and parameter properties.
5. **Typed contracts:** all payloads, step returns and `agent` returns must fit their `Schema`. Check `Option.isNone(...)` on `ask`, `wait` and `pullRequests.wait` before reading `.value`.
6. **Idempotent external writes:** keep one PR/issue comment or mutation per `step` and use `store.transaction` / `entry.update` for dependent state writes.
