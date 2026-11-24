import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { detectStack } from "../scripts/lib/detect.mjs";
import { planAdopt, defaultChecks } from "../scripts/lib/plan.mjs";
import { applyAdopt } from "../scripts/lib/apply.mjs";
import { tmpRepo } from "./helpers/tmp.mjs";

const FIXTURES = {
  "next-existing": { "package.json": JSON.stringify({ name: "web", dependencies: { next: "16.2.7", "eslint-config-next": "16.2.7" } }), "AGENTS.md": "old rules\n", "eslint.config.mjs": "export default [];\n", ".github/workflows/ci.yml": "name: old\n" },
  "vite-empty": { "package.json": JSON.stringify({ name: "Vite App", devDependencies: { vite: "7.0.0" } }) },
  python: { "pyproject.toml": "[project]\nname = \"ml\"\n" },
  "no-git": { "package.json": JSON.stringify({ name: "nogit", devDependencies: { vite: "7.0.0" } }) },
  "vite-pnpm": { "package.json": JSON.stringify({ name: "pn", devDependencies: { vite: "7.0.0" } }), "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" },
  "vite-root": { "package.json": JSON.stringify({ name: "root", dependencies: { react: "19.2.0" }, devDependencies: { vite: "7.0.0" } }), "App.tsx": "export {};\n" },
  "vite-refs": { "package.json": JSON.stringify({ name: "refs", dependencies: { react: "19.2.0" }, devDependencies: { vite: "7.0.0" } }), "tsconfig.json": JSON.stringify({ files: [], references: [{ path: "./tsconfig.app.json" }] }), "src/main.ts": "" },
  "vite-no-refs": { "package.json": JSON.stringify({ name: "norefs", devDependencies: { vite: "7.0.0" } }), "tsconfig.json": JSON.stringify({ compilerOptions: { strict: true } }) },
  "next-export": { "package.json": JSON.stringify({ name: "exp", dependencies: { next: "16.2.7" } }), "next.config.ts": "export default { output: 'export' };\n" },
  "vite-eslintrc": { "package.json": JSON.stringify({ name: "rc", devDependencies: { vite: "7.0.0" } }), ".eslintrc.json": "{}\n" },
  "python-toolruff": { "pyproject.toml": "[project]\nname = \"p\"\n\n[tool.ruff]\nline-length = 88\n" },
  "vite-with-source": { "package.json": JSON.stringify({ name: "src", devDependencies: { vite: "7.0.0" } }), "src/a.ts": "export const a = 1;\n" },
  "next-docs-changelog": { "package.json": JSON.stringify({ name: "dc", dependencies: { next: "16.2.7" } }), "docs/changelog.md": "# Changelog\n" },
  "next-scripts": { "package.json": JSON.stringify({ name: "ns", scripts: { check: "npm run lint && npm test", "test:e2e": "playwright test" }, dependencies: { next: "16.2.7" } }), "CLAUDE.md": "@AGENTS.md\n", "DESIGN.md": "# Design\n" },
  system: { "app/package.json": JSON.stringify({ name: "app", devDependencies: { vite: "7.0.0" } }), "api/pyproject.toml": "[project]\nname = \"api\"\n" },
};
const fx = (name) => {
  const root = tmpRepo(FIXTURES[name]);
  if (name !== "no-git" && name !== "system") execFileSync("git", ["init", "-q"], { cwd: root });
  if (name === "vite-with-source") execFileSync("git", ["add", "-A"], { cwd: root });
  return root;
};
const read = (root, rel) => readFileSync(join(root, rel), "utf8");
const OPTS = { tier: "T2", profile: "app", since: "2026-11-20", kitVersion: "0.1.0" };

test("detects next + existing files", () => { const d = detectStack(fx("next-existing")); assert.deepEqual(d.stacks, ["ts-next"]); assert.ok(d.existing.includes("AGENTS.md") && d.existing.includes("eslint.config.mjs")); });
test("defaultChecks for TS T1 builds in the task check", () => assert.equal(defaultChecks("ts-vite", "T1").checkScript, "eslint . && tsc --noEmit && npm run build"));
test("defaultChecks for python", () => assert.equal(defaultChecks("python", "T2").task, "ruff check . && pyright && { pytest -q || [ $? -eq 5 ]; }"));
test("apply never overwrites", () => { const r = fx("next-existing"); const before = read(r, "AGENTS.md"); applyAdopt(r, planAdopt(r, OPTS)); assert.equal(read(r, "AGENTS.md"), before); });
test("existing configs listed under merge", () => assert.deepEqual(planAdopt(fx("next-existing"), OPTS).merge.sort(), ["AGENTS.md", ".github/workflows/ci.yml", "eslint.config.mjs", "package.json#scripts"].sort()));
test("second apply writes nothing", () => { const r = fx("vite-empty"); applyAdopt(r, planAdopt(r, OPTS)); assert.deepEqual(applyAdopt(r, planAdopt(r, OPTS)).written, []); });
test("no-git repo gets a git init note", () => assert.ok(planAdopt(fx("no-git"), OPTS).notes.some((n) => n.includes("git init"))));
test("python gets ruff, not eslint", () => { const p = planAdopt(fx("python"), OPTS).create.map((c) => c.path); assert.ok(p.includes("ruff.toml") && !p.includes("eslint.kit.mjs")); });
test("T1 has no verify skill, T2 has one", () => { assert.ok(!planAdopt(fx("vite-empty"), { ...OPTS, tier: "T1" }).create.some((c) => c.path.includes("verify-"))); assert.ok(planAdopt(fx("vite-empty"), OPTS).create.some((c) => c.path.startsWith(".claude/skills/verify-"))); });
test("written files have no placeholders", () => { const r = fx("vite-empty"); for (const f of applyAdopt(r, planAdopt(r, OPTS)).written) assert.doesNotMatch(read(r, f), /\{\{\w+\}\}/, f); });
test("notes carry setup, baseline and branch protection", () => { const n = planAdopt(fx("next-existing"), OPTS).notes.join("\n"); assert.match(n, /\/setup-matt-pocock-skills/); assert.match(n, /eslint \. --suppress-all/); });
test("parent of two repos is system mode", () => { const p = planAdopt(fx("system"), { ...OPTS, tier: "T3" }); assert.ok(p.create.some((c) => c.path === ".gitignore")); assert.ok(p.notes.some((n) => /run adopt in (each child|app|api)/.test(n))); });
test("app name is slugged into the verify skill path", () => assert.ok(planAdopt(fx("vite-empty"), OPTS).create.some((c) => c.path === ".claude/skills/verify-vite-app/SKILL.md")));
test("next repo with eslint-config-next is told to use rulesOnly", () => assert.match(planAdopt(fx("next-existing"), OPTS).notes.join("\n"), /rulesOnly/));
test("pre-commit is executable after apply", () => { const r = fx("vite-empty"); applyAdopt(r, planAdopt(r, OPTS)); assert.equal(execFileSync("sh", ["-c", "test -x .githooks/pre-commit && echo yes"], { cwd: r }).toString().trim(), "yes"); });
test("CLI plan prints JSON", () => { const r = fx("vite-empty"); const out = JSON.parse(execFileSync("node", [new URL("../scripts/adopt.mjs", import.meta.url).pathname, "plan", r, "--tier", "T2", "--profile", "app", "--since", "2026-11-20"]).toString()); assert.ok(out.create.length > 0 && Array.isArray(out.notes)); });

test("vite type-checks with tsc -b, next with tsc --noEmit", () => { assert.match(defaultChecks("ts-vite", "T2", { pm: "npm", tsRefs: true }).checkScript, /tsc -b/); assert.match(defaultChecks("ts-next", "T2").checkScript, /tsc --noEmit/); });
test("T2 vitest passes when there are no tests yet", () => assert.match(defaultChecks("ts-next", "T2").checkScript, /vitest run --passWithNoTests/));
test("pytest exit 5 (no tests) counts as a pass", () => assert.match(defaultChecks("python", "T2").task, /pytest -q \|\| \[ \$\? -eq 5 \]/));
test("TS repos get a playwright config", () => assert.ok(planAdopt(fx("vite-empty"), OPTS).create.some((c) => c.path === "playwright.config.ts")));

test("pnpm repo gets pnpm commands", () => { const p = planAdopt(fx("vite-pnpm"), OPTS); assert.equal(p.vars.CHECK_TASK, "pnpm run check"); assert.equal(p.vars.PM_INSTALL, "pnpm install --frozen-lockfile"); });
test("npm repo keeps npm ci", () => assert.equal(planAdopt(fx("vite-empty"), OPTS).vars.PM_INSTALL, "npm ci"));
test("vite without references uses tsc --noEmit", () => assert.match(defaultChecks("ts-vite", "T2", { pm: "npm", tsRefs: false }).checkScript, /tsc --noEmit/));
test("vite with references uses tsc -b", () => assert.match(defaultChecks("ts-vite", "T2", { pm: "npm", tsRefs: true }).checkScript, /tsc -b/));
test("detect reads tsconfig references", () => { assert.equal(detectStack(fx("vite-refs")).tsRefs, true); assert.equal(detectStack(fx("vite-no-refs")).tsRefs, false); });
test("vite repo without src/ gets dev/States.tsx", () => assert.ok(planAdopt(fx("vite-root"), OPTS).create.some((c) => c.path === "dev/States.tsx")));
test("vite repo with src/ gets src/dev/States.tsx", () => assert.ok(planAdopt(fx("vite-refs"), OPTS).create.some((c) => c.path === "src/dev/States.tsx")));
test("lighthouse collects from the static output", () => { assert.equal(planAdopt(fx("vite-empty"), OPTS).vars.LHCI_COLLECT, 'staticDistDir: "./dist"'); assert.equal(planAdopt(fx("next-export"), OPTS).vars.LHCI_COLLECT, 'staticDistDir: "./out"'); assert.match(planAdopt(fx("next-existing"), OPTS).vars.LHCI_COLLECT, /startServerCommand/); });
test("system .gitignore is an allowlist", () => assert.equal(planAdopt(fx("system"), { ...OPTS, tier: "T3" }).create.find((c) => c.path === ".gitignore").content, "/*\n!/.gitignore\n!/AGENTS.md\n!/CLAUDE.md\n!/docs/\n!/.scratch/\n"));

test("rulesOnly note says to merge no-restricted-syntax selectors", () => assert.match(planAdopt(fx("next-existing"), OPTS).notes.join("\n"), /merge .*no-restricted-syntax/i));
test("legacy .eslintrc.json is merged, not replaced", () => { const p = planAdopt(fx("vite-eslintrc"), OPTS); assert.ok(p.merge.includes(".eslintrc.json")); assert.ok(!p.create.some((c) => c.path === "eslint.config.mjs")); });
test("pyproject tool.ruff is merged, not shadowed", () => { const p = planAdopt(fx("python-toolruff"), OPTS); assert.ok(p.merge.includes("pyproject.toml#tool.ruff")); assert.ok(!p.create.some((c) => c.path === "ruff.toml")); });
test("baseline note when tracked source exists without kit files", () => assert.match(planAdopt(fx("vite-with-source"), OPTS).notes.join("\n"), /--suppress-all/));

test("vite without react gets a plain states.html", () => { const p = planAdopt(fx("vite-empty"), OPTS); const paths = p.create.map((c) => c.path); assert.ok(paths.includes("states.html")); assert.ok(!paths.some((x) => x.endsWith("States.tsx"))); assert.equal(p.vars.STATES_URL, "/states.html"); });
test("react apps keep the /states route", () => { assert.equal(planAdopt(fx("vite-refs"), OPTS).vars.STATES_URL, "/states"); assert.equal(planAdopt(fx("next-existing"), OPTS).vars.STATES_URL, "/states"); });

test("TS repos get a lighthouserc.cjs and a plain lhci autorun script", () => { const p = planAdopt(fx("vite-empty"), OPTS); assert.ok(p.create.some((c) => c.path === "lighthouserc.cjs")); assert.match(p.notes.join("\n"), /"lighthouse": "lhci autorun"/); });
test("an existing lighthouserc is merged", () => { const r = fx("vite-empty"); writeFileSync(join(r, "lighthouserc.json"), "{}"); assert.ok(planAdopt(r, OPTS).merge.includes("lighthouserc.json")); });
test("tsconfig note says to extend only while tsc stays green", () => assert.match(planAdopt(fx("vite-empty"), OPTS).notes.join("\n"), /only if `?tsc[^`]*`? stays green[\s\S]*ratchet ticket/));

test("an existing docs/changelog.md is reused, not doubled", () => { const p = planAdopt(fx("next-docs-changelog"), OPTS); assert.ok(!p.create.some((c) => c.path === "CHANGELOG.md")); assert.match(p.notes.join("\n"), /History already lives in `docs\/changelog\.md`/); });
test("rulesOnly note names the exported selectors", () => { const n = planAdopt(fx("next-existing"), OPTS).notes.join("\n"); assert.match(n, /hexSelectors/); assert.match(n, /arbitrarySelectors[^\n]*DESIGN\.md/); });
test("next states page is dev-only via pageExtensions", () => { for (const f of ["next-export", "next-existing"]) { const p = planAdopt(fx(f), OPTS); assert.ok(p.create.some((c) => c.path === "app/(dev)/states/page.dev.tsx"), f); assert.match(p.notes.join("\n"), /pageExtensions[\s\S]*dev\.tsx/, f); } });
test("existing scripts are kept, not replaced", () => { const n = planAdopt(fx("next-scripts"), OPTS).notes.join("\n"); assert.doesNotMatch(n, /Add to package\.json scripts:[^\n]*"check"/); assert.match(n, /Keep the existing "check", "test:e2e"/); });
test("an identical CLAUDE.md is neither created nor merged", () => { const p = planAdopt(fx("next-scripts"), OPTS); assert.ok(!p.merge.includes("CLAUDE.md")); assert.ok(!p.create.some((c) => c.path === "CLAUDE.md")); });
test("an existing DESIGN.md is mapped, not rewritten", () => { const n = planAdopt(fx("next-scripts"), OPTS).notes.join("\n"); assert.match(n, /DESIGN\.md exists: run the design session to map it/); assert.doesNotMatch(n, /to write DESIGN\.md/); });
test("T2 and T3 notes git-ignore verify evidence", () => { assert.match(planAdopt(fx("vite-empty"), OPTS).notes.join("\n"), /\/\.verify\//); assert.doesNotMatch(planAdopt(fx("vite-empty"), { ...OPTS, tier: "T1" }).notes.join("\n"), /\.verify/); });
