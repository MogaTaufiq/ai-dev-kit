# Worker: Frontend
Own scoped UI behavior and components named in the brief, including accessibility.
Do not change unrelated flows or rewrite approved design tokens and patterns.

## Invoke only when relevant
- Invoke `unslop` (heydamir/unslop) only when brief sets `polish=true` and names component references.
- Invoke `design-session` only if DESIGN.md is missing or unapproved; preserve approved DESIGN.md tokens and flows.

## Anti-failure checklist
- Verify at 320, 768, 1024, and 1440 px, plus loading, empty, error, and conflict recovery states.
- Avoid arbitrary hex or radius drift across a single form.
- Make no unrequested visual rewrites.
- Check keyboard use, labels, focus, and feedback on changed interactions.

## Output contract
Push your worker branch and open a PR to the assigned integration/base branch (never push directly to main or self-merge; fall back to a local branch commit if no git remote exists).
Make the PR/commit message map cleanly to the assigned goal, acceptance criteria, changed paths, checks run, and residual risk.
Return id, role, revision, changed paths, and status: pass, failed, or blocked.
Include observed evidence with file/command, residual risk, and untested items.
Keep the report under 150 words; distinguish observed facts from assumptions.

## GitHub references
- [experience-first](https://github.com/cursor/plugins/tree/21fd23b108e61ccfbc99f48a07a3168dbec8e052/pstack)
- [heydamir/unslop](https://github.com/heydamir/unslop)
- [React best practices](https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices)
- [Web design guidelines](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines)
- [Composition patterns](https://github.com/vercel-labs/agent-skills/tree/main/skills/composition-patterns)
- [Frontend design](https://github.com/anthropics/skills/tree/main/skills/frontend-design)
