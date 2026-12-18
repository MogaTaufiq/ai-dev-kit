# 0004 · Worker PR handoff and task-verified lead auto-merge

Accepted locally on 2026-12-18 to refine [ADR 0002](0002-t3-team.md) and complement [ADR 0003](0003-t3-durable-workflows.md).

## Decision

1. **Every build worker delivers a PR.** Each `build` worker (`backend`, `frontend`, `database`) works in an isolated worktree on a worker branch (`worker/<ticket>-<jobId>` or `worker/<jobId>`), pushes its branch, and opens a pull request targeting the assigned integration branch (`feat/<ticket>`) or base branch. Read-only workers (`inspect`, `verify`) never open PRs. Repositories without a git remote fall back to local branch commits. Workers never push directly to `main` and never self-merge.
2. **Task-aligned PR and commit messages.** Every worker PR description (or merge/commit message) must explicitly record the assigned job ID, goal, acceptance criteria, changed paths, verification commands with observed results, and residual risk.
3. **Lead auto-merge for `normal` risk.** The lead may auto-merge a PR when all four conditions hold:
   - The worker's PR/merge message matches the assigned task and is confirmed against the actual diff (no scope creep or unverified claims).
   - Required tests pass and any configured CI/CD checks are green on the latest PR HEAD (rebased and re-tested if another PR merged first).
   - For merges into `main`, independent `review` and `qa` verifiers have passed on the frozen combined candidate revision.
   - No forced stop or elevated risk tier is triggered.
4. **Hard human gates stay intact.** Any PR touching forced stops (database migrations, auth/access changes, deleting data, new dependencies, `DESIGN.md` token/brand changes, T3 sensitive paths) or classified as `sensitive`, `operational`, or `release` requires explicit human approval before merge, push to release branches, or deploy.
5. **Avoid double-triggering durable PR workflows.** `verify-gate-pr-*` skips `origin/worker/*` sub-PRs targeting non-default integration branches so parallel worker PRs are reconciled by `t3-lead` without multiplying durable verification runs.

## Consequences

- Every unit of worker output gets a reviewable branch, PR audit trail, and real CI/CD execution when configured.
- Parallel workers integrate cleanly via `feat/<ticket>` before one combined candidate PR enters `main`, preserving integrated-evidence discipline.
- Auto-merge removes repetitive manual clicks on routine `normal`-risk work without weakening independent verification or release authority.
