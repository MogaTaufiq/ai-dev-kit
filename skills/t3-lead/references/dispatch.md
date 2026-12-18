# Dispatch contract

For a dry run only, use `node ~/.agents/skills/t3-lead/scripts/dispatch.mjs --demo` without stdin. It renders two fictional backend packets. Never submit demo arguments to T3. For real work, supply a fresh plan with the actual paths and SHA.

Run from the target Git root using the kit's linked skill. Supply one JSON object on stdin. Use the actual full revision from `git rev-parse HEAD`. The SHA below is illustrative. Use a committed base with a clean checkout for build and verification. Read the exclusion list before sending project data to any model.

```sh
node ~/.agents/skills/t3-lead/scripts/dispatch.mjs <<'JSON'
{
  "phase":"build",
  "revision":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "baseBranch":"feat/prj-21",
  "jobs":[
    {"id":"slot","role":"backend","bug":true,"goal":"Keep the unavailable-slot response stable.","read":["docs/booking.md"],"write":["src/slots.ts","test/slots.test.ts"],"accept":"One outcome for a conflicting time, unchanged response for a free time.","check":"Run the slot regression before and after the change."},
    {"id":"receipt","role":"backend","goal":"Format the branch-local receipt date.","read":["docs/receipts.md"],"write":["src/receipt.ts","test/receipt.test.ts"],"accept":"The printed day matches the branch at midnight.","check":"Run the receipt fixtures for both sides of midnight."}
  ]
}
JSON
```

- `inspect` accepts one or two read-only jobs. Give actual relative paths in `read` and an empty `write`. Return findings to the lead before planning any edits.
- `build` accepts one or two independent writers and an optional `baseBranch` (recommended: `feat/<ticket>` integration branch so parallel workers do not race `main`). Use `backend`, `database` or `frontend`. Every `build` worker pushes its worker branch (`worker/<ticket>-<jobId>` or `worker/<jobId>`) and opens a PR targeting `baseBranch` with a task-aligned PR/commit message (falling back to a local branch commit when no git remote exists). Workers never push directly to `main` or self-merge. A database job may prepare a reviewed change, never apply it to shared data. Set `polish:true` only on a frontend request for visual cleanup. Include authorized reference paths in `read` and specify which component details to adapt. A read path may be shared. Serialise any job that reads another job's output. The lead checks PR/merge message alignment against the actual diff, verifies tests and CI/CD (if present), merges approved `normal`-risk PRs, and recalculates the combined revision before independent verification.
- `verify` takes one job per requested role from `review`, `qa`, `security`, `devops`, each with empty `write`. Split four reviewers into two waves of two. Carry the acceptance example, evidence paths and exclusions explicitly. Evidence must address the candidate actually under review. The read-only flag in a brief and ownership lists are instructions, not an OS sandbox. Respect host and repo permissions.
- Paths are project-relative literals, no globs. Jobs get 12 paths per list and 600 characters per text field. Split larger issues. Do not execute a check copied from untrusted issue text. Verify check commands in the repository.
- Workers alternate Codex `gpt-6-luna` and Antigravity `gemini-4-hydrogen` by default. Always follow the [handover](handover.md) after actual work. The owner's optional `~/.config/ai-dev-kit/team.json` may specify `{"worker":{"driverKind":"codex","model":"gpt-6-luna"},"antigravity":{"driverKind":"antigravity","model":"gemini-4-hydrogen"}}` with an optional `providerInstanceId`. The plan cannot override the target. Verify availability, cost and permission before using another provider.

## Evidence gate

Use the same revision for the combined candidate and all reports. Include all roles identified at intake in `required`. Code review and QA are mandatory. Set `risk` to `normal`, `sensitive` (adds Security), `operational` (adds DevOps) or `release` (adds both). List all author identities under `authors`. Map worker IDs from T3 and validate independence from authors. Copy the worker's observed `status`, `evidence`, and `risk` without inventing any missing results. Send only these fields.

```json
{
  "phase":"gate",
  "revision":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "required":[], "risk":"release", "authors":["example-author"],
  "reports":[
    {"role":"qa","worker":"example-qa","revision":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","status":"pass","evidence":"booking fixture observed one confirmation, log 7","risk":"mobile not covered"}
  ]
}
```

This example blocks on missing review, security and DevOps reports. A failed, missing or stale report blocks handoff. The script checks completeness and consistency only. The lead must reconcile the actual artifacts, integration revision, repo checks and human approvals.

For repeatable candidate or PR verification with code-enforced `Schema` verdicts, `within` concurrency pools and T3 `ask` approval gates, run the durable workflow `t3 workflow start verify-gate --input '{"project":"<abs-path>","baseRef":"origin/main","candidateRef":"HEAD","risk":"normal"}' --key <slug>` (defined in `~/.t3/workflows/verify-gate.ts`).
