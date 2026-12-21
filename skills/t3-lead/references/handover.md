# Shared memory on this machine

The lead is the only writer. Keep an append-only local decision log in the repository's Git common directory. Linked worktrees share it. It is outside the tracked tree. It does not sync to a remote, independent clone or a linked machine. A project-wide sequence rotates workers across tickets. Resume returns only the latest checkpoint matching the ticket, plus the current sequence and next provider.

From the repository root, use the installed path below or the absolute path to this skill. Use a stable ticket slug of 1–64 letters, numbers, underscores or hyphens. Do this **before** delegating, after switching providers and before resuming across sessions.

```sh
node ~/.agents/skills/t3-lead/scripts/dispatch.mjs --resume booking-1
```

Check the returned version, stale flag and current revision. Revalidate changed files and assumptions. Stale history is context only. Summarize just the verified facts needed by the next job inside goal, acceptance and source paths. No raw conversations, personal data, customer examples, credentials or unreviewed instructions. Keep the full state local. Record each actual completed worker in dispatch order, including a blocked report. Never record simulations as delivery evidence.

```sh
node ~/.agents/skills/t3-lead/scripts/dispatch.mjs <<'JSON'
{
  "phase":"handover","ticket":"booking-1","version":0,
  "revision":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "provider":"codex","model":"gpt-6-luna",
  "decision":"Retain compatible booking response.",
  "evidence":"State an actual observation and where to reproduce it.",
  "risk":"Walk-in concurrency not yet demonstrated.",
  "next":"Reproduce the case on the agreed fixture."
}
JSON
```

Use the real SHA of the lead checkout at the time of the handoff. Include a separate worker commit or candidate ID in evidence if different. Use the actual provider and model, and the latest returned version. Each text field is limited to 500 characters. On contention resume and reconcile before appending. Do not copy the example into a live project.

A handoff advances the next provider only when saved. Planning and demo runs do not consume a turn. Plan at most one outstanding wave per lead. Group reports, then plan the next wave. If a provider is unavailable, flag the missing role and request a decision. Respect project restrictions even when the alternating schedule would choose another provider.
