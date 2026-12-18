import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const workflowSrc = () => read("presets/t3-workflows/verify-gate.ts");

test("verify-gate preset follows T3 workflow runtime rules (no effect import, erasable TS, no hardcoded user paths)", () => {
  const src = workflowSrc();
  assert.doesNotMatch(src, /from\s+["']effect(?:\/|["'])/, "must not import from effect");
  assert.doesNotMatch(src, /\b(?:enum|namespace)\s+\w+/, "must use erasable TypeScript only");
  assert.doesNotMatch(src, /\/Users\/|barber-pos/i, "must remain repository- and user-agnostic");
  const destructure = src.match(/const\s*\{([^}]+)\}\s*=\s*T3\b/);
  assert.ok(destructure, "must destructure primitives from global T3");
  for (const name of ["workflow", "step", "agent", "ask", "within", "store"]) {
    assert.match(destructure[1], new RegExp(`\\b${name}\\b`), `must take ${name} from T3`);
  }
  assert.ok(stripTypeScriptTypes(src).length > 0, "must pass Node erasable TypeScript stripping");
});

test("verify-gate preset enforces employer exclusions, team.json models, concurrency pools, escalation and human approval", () => {
  const src = workflowSrc();
  assert.match(src, /"exclude"/);
  assert.match(src, /gitdir:/);
  assert.match(src, /"team\.json"/);
  assert.match(src, /"workflows\.json"/);
  assert.match(src, /within\(\s*"verify-workers",\s*\{\s*limit:\s*2\s*\}/);
  assert.match(src, /agent\.try\(/);
  assert.match(src, /ask\("decision"/);
  assert.match(src, /Option\.isNone\(answer\)/);
  assert.match(src, /residualRisk/);
  assert.match(src, /read the full definition of every referenced schema, helper, or callee/i);
  assert.match(src, /loadWorkerPlaybooks/);
  assert.match(src, /skills\/t3-lead\/references\/workers|references", "workers/);
  assert.match(src, /Effect\.gen\(function\*\s*\(\)\s*\{\s*const recordedAt = new Date\(\)\.toISOString\(\)/);
});

test("durable workflow best practices are documented across ADR, README and t3-lead references", () => {
  const adr = read("docs/adr/0003-t3-durable-workflows.md");
  const ref = read("skills/t3-lead/references/workflows.md");
  const skill = read("skills/t3-lead/SKILL.md");
  const readme = read("README.md");

  assert.match(adr, /Interactive layer.*t3-lead/i);
  assert.match(adr, /Durable layer.*t3-workflows/i);
  assert.match(adr, /exclude/);
  assert.match(ref, /presets\/t3-workflows\/verify-gate\.ts/);
  assert.match(ref, /Replay determinism/i);
  assert.match(skill, /references\/workflows\.md/);
  assert.match(readme, /docs\/adr\/0003-t3-durable-workflows\.md/);
});

test("verify-gate PR trigger skips worker sub-PRs targeting non-default integration branches", () => {
  const src = workflowSrc();
  assert.match(src, /isWorkerIntegrationPr/);
  assert.match(src, /origin\/worker\//);
});
