# Risk-based delivery

Use this as the professional review checklist. The codebase's controls, responsible people and observable outcomes determine acceptance. The two upstream toolkits are practical examples. A successful agent run alone does not demonstrate compliance.

## Before the work

- **Small change** — identify user impact, non-goal and a check. Keep this in the brief. For a defect capture the original failing case on the relevant surface. For incidents assign one owner for containment and recovery before improvements.
- **Feature** — challenge the problem, smallest useful outcome, target metric and scope. Include an example that must work and a counterexample. Ask for a component reference and preserved details for each visual iteration. Pause for first UI approval before broad implementation.
- **Engineering review** — map dependencies, data contracts, failure behavior, test layers, rollback and observable signals. Ask a specialist to validate contested assumptions. For a change to data, privacy or access, include the Security role early for approved data handling and sign-off. For schema or runtime changes involve DevOps before implementation.
- **Decision** — set risk and required roles before work. Use normal for routine changes, sensitive for data/access, operational for changes to CI, persistence or runtime, release for a release candidate. Combine overlapping risks by adding explicit required reviewers. When working in an employer environment follow local policy. Never forward restricted material across providers.

## During and after

1. Split by invariant, not by number of agents. Settle one owner's shared contract before splitting. Keep a ticket reproducible from one baseline, permitted inputs and a verification command. Have implementers write regression tests, prove they detect the failure, deliver small reviewable PRs against the integration branch (`feat/<ticket>`) with task-aligned PR/commit messages, and never push directly to `main` or self-merge.
2. Integrate deliberately. Verify each worker PR's message against the actual diff, tests and CI/CD (if present); rebase and re-test if another PR landed first. Freeze the combined candidate. Run the project's own checks for the tier. Require a fresh diff review and a separate QA journey against the combined result. QA must report the observed behavior and recovery case. For UI, include the reference, narrow and wide screenshots and interaction state. For data or ML changes freeze the evaluation set and compare with the baseline. For `normal` risk with no forced stops, the lead may auto-merge once task alignment, independent review + QA, tests and CI/CD (if present) all pass.
3. Require Security control evidence and DevOps readiness on releases. Both report to the lead. Reconcile disagreements with evidence. A code change invalidates old reports. Return missing proof as blocked.
4. Name the release owner, artifact revision, human approval, rollout scope, stop threshold, monitoring window and rollback procedure. Never deploy as a side effect of a passing gate. After an authorized rollout, compare the canary to the baseline and verify the critical flow. Escalate or roll back through the approved process on failure.
5. Record the outcome, unresolved risk, owner and next action. Turn a repeated defect into a test or deterministic guard. Compare accepted tasks, elapsed time, rework, escaped defects and total usage across both providers for comparable tasks.

## Sources consulted 2026-12-17

- [pstack](https://github.com/cursor/plugins/tree/21fd23b108e61ccfbc99f48a07a3168dbec8e052/pstack) supplies nine verbatim, narrowly selected principle files under references/pstack. Original copies are named after the corresponding principle skills. See [Lauren Tan's MIT notice](pstack/LICENSE).
- [gstack](https://github.com/garrytan/gstack/tree/dd73a71ae594fe65c82af1eef75059d47766714e) informed problem framing, engineering plan review, separate diff review, QA-only reporting, release evidence, canary and retrospective. This is an adaptation of its process, with no gstack executable or automatic shipping installed.
- [Aha! IT functions](https://www.aha.io/roadmapping/guide/it-teams-roles-collaboration-value), [NIST SSDF](https://csrc.nist.gov/pubs/sp/800/218/final) and [Google SRE release engineering](https://sre.google/sre-book/release-engineering/) inform division of responsibility, secure development governance and reproducible releases.
- [T3 Code `t3-workflows`](https://github.com/pingdotgg/t3code/blob/7eb91c3ad81ad7d7499eff1f8d04cd5ca6a4f0eb/skills/t3-workflows/SKILL.md) (inspected 2026-12-18) informs the durable automation layer for repeatable verification gates, concurrency pools and human `ask` approvals. See [workflows.md](workflows.md).
