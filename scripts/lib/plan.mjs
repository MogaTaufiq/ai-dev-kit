import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { detectStack, hasTrackedSource, readPackage } from "./detect.mjs";

const KIT = fileURLToPath(new URL("../../", import.meta.url));
const src = (rel) => join(KIT, rel);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const PM_INSTALL = { npm: "npm ci", pnpm: "pnpm install --frozen-lockfile", yarn: "yarn install --frozen-lockfile" };

export function defaultChecks(stack, tier, env = { pm: "npm", tsRefs: false }) {
  const pm = env.pm ?? "npm";
  if (stack === "python") return { task: "ruff check . && pyright && { pytest -q || [ $? -eq 5 ]; }", merge: "pytest -q || [ $? -eq 5 ]", release: "pytest -q -m smoke", checkScript: null };
  const types = stack === "ts-vite" && env.tsRefs ? "tsc -b" : "tsc --noEmit";
  return {
    task: `${pm} run check`,
    merge: `${pm} run build && ${pm} run test:e2e`,
    release: `${pm} run lighthouse && ${pm} run test:smoke`,
    checkScript: tier === "T1" ? `eslint . && ${types} && ${pm} run build` : `eslint . && ${types} && vitest run --passWithNoTests`,
  };
}

function systemPlan(repo, d, opts) {
  const vars = {
    TIER: opts.tier, SINCE: opts.since, KIT_VERSION: opts.kitVersion, APP_NAME: slug(basename(repo)),
    SERVICES: d.children.map((c) => `- \`${c}/\`: see \`${c}/AGENTS.md\``).join("\n"),
  };
  const create = [];
  const merge = [];
  for (const [path, from] of [["AGENTS.md", "templates/AGENTS.system.md"], ["CLAUDE.md", "templates/CLAUDE.md"]]) {
    if (existsSync(join(repo, path))) merge.push(path);
    else create.push({ path, from: src(from) });
  }
  if (existsSync(join(repo, ".gitignore"))) merge.push(".gitignore");
  else create.push({ path: ".gitignore", content: "/*\n!/.gitignore\n!/AGENTS.md\n!/CLAUDE.md\n!/docs/\n!/.scratch/\n" });
  const notes = [];
  if (!d.git) notes.push("This system folder has no git repo: propose `git init` here (forced stop). The child repos stay separate and are ignored.");
  notes.push(`Then run adopt in each child: ${d.children.join(", ")}.`);
  return { create, merge, notes, vars };
}

export function planAdopt(repo, opts) {
  const d = detectStack(repo);
  if (d.children.length) return systemPlan(repo, d, opts);
  if (!d.stacks.length) throw new Error(`no stack detected in ${repo}: expected package.json with next or vite, or pyproject.toml / requirements.txt`);
  const stack = d.stacks[0];
  const checks = defaultChecks(stack, opts.tier, d);
  const pkg = readPackage(repo);
  const react = Boolean({ ...pkg?.dependencies, ...pkg?.devDependencies }.react);
  const appName = slug(pkg?.name ?? basename(repo));
  const vars = {
    TIER: opts.tier, SINCE: opts.since, KIT_VERSION: opts.kitVersion, PROFILE: opts.profile, STACK: stack, APP_NAME: appName,
    CHECK_TASK: checks.task, CHECK_MERGE: checks.merge, CHECK_RELEASE: checks.release,
    DEV_PORT: stack === "ts-vite" ? "5173" : "3000",
    PM_INSTALL: PM_INSTALL[d.pm],
    STATES_URL: stack === "ts-vite" && !react ? "/states.html" : "/states",
    LHCI_COLLECT: stack === "ts-vite" ? 'staticDistDir: "./dist"' : d.nextExport ? 'staticDistDir: "./out"' : 'startServerCommand: "npm run start", url: ["http://localhost:3000/"]',
  };
  const t2 = opts.tier !== "T1";
  const history = ["CHANGELOG.md", "docs/changelog.md", "docs/CHANGELOG.md", "HISTORY.md"].find((f) => existsSync(join(repo, f)));
  const files = [
    ["AGENTS.md", "templates/AGENTS.md"],
    ["CLAUDE.md", "templates/CLAUDE.md"],
    ["CODING_STANDARDS.md", "templates/CODING_STANDARDS.md"],
    ...(history && history !== "CHANGELOG.md" ? [] : [["CHANGELOG.md", "templates/CHANGELOG.md"]]),
    ["scripts/kit/check-agents.mjs", "presets/common/check-agents.mjs"],
    ["scripts/kit/check-spec.mjs", "presets/common/check-spec.mjs"],
    [".githooks/pre-commit", "presets/common/pre-commit"],
  ];
  const ts = stack !== "python";
  const pyMerge = [];
  const statesPath = d.hasSrc ? "src/dev/States.tsx" : "dev/States.tsx";
  if (ts) {
    const appDir = existsSync(join(repo, "src", "app")) ? "src/app" : "app";
    files.push(
      ["eslint.kit.mjs", "presets/ts-web/eslint.kit.mjs"],
      ["tsconfig.kit.json", "presets/ts-web/tsconfig.kit.json"],
      [".github/workflows/ci.yml", t2 ? "presets/ts-web/ci.t2.yml" : "presets/ts-web/ci.t1.yml"],
      ["playwright.config.ts", "presets/ts-web/playwright.config.ts"],
      ...(existsSync(join(repo, "lighthouserc.json")) ? [["lighthouserc.json", "presets/ts-web/lighthouserc.cjs"]] : [["lighthouserc.cjs", "presets/ts-web/lighthouserc.cjs"]]),
      ["e2e/states.spec.ts", "presets/ts-web/e2e/states.spec.ts"],
      ["e2e/smoke.spec.ts", "presets/ts-web/e2e/smoke.spec.ts"],
      stack === "ts-next" ? [`${appDir}/(dev)/states/page.dev.tsx`, "templates/states/next-page.tsx"] : react ? [statesPath, "templates/states/vite-states.tsx"] : ["states.html", "templates/states/vanilla-states.html"],
    );
  } else {
    const pyproject = existsSync(join(repo, "pyproject.toml")) ? readFileSync(join(repo, "pyproject.toml"), "utf8") : "";
    for (const [tool, path, from] of [["ruff", "ruff.toml", "presets/python/ruff.toml"], ["pyright", "pyrightconfig.json", "presets/python/pyrightconfig.json"]]) {
      if (new RegExp(`^\\[tool\\.${tool}`, "m").test(pyproject)) pyMerge.push(`pyproject.toml#tool.${tool}`);
      else files.push([path, from]);
    }
    files.push([".github/workflows/ci.yml", "presets/python/ci.yml"]);
    if (opts.tier === "T3") files.push(["docs/experiments/TEMPLATE.md", "presets/python/EXPERIMENT.md"]);
  }
  if (t2) files.push([`.claude/skills/verify-${appName}/SKILL.md`, "templates/verify-app/SKILL.md"], [`.claude/skills/verify-${appName}/features/README.md`, "templates/verify-app/features/README.md"]);

  const create = [];
  const merge = [];
  const same = (path, from) => readFileSync(join(repo, path), "utf8").trimEnd() === readFileSync(src(from), "utf8").trimEnd();
  for (const [path, from] of files) {
    if (!existsSync(join(repo, path))) create.push({ path, from: src(from) });
    else if (!same(path, from)) merge.push(path);
  }
  merge.push(...pyMerge);
  const eslintConfig = d.existing.find((f) => f.startsWith("eslint.config.") || f.startsWith(".eslintrc"));
  if (ts && eslintConfig) merge.push(eslintConfig);
  else if (ts) create.push({ path: "eslint.config.mjs", from: src("presets/ts-web/eslint.config.mjs") });

  const notes = [];
  if (!d.git) notes.push("No git repo: propose `git init` (forced stop). Pre-commit and CI need git.");
  notes.push("Enable the pre-commit hook: `git config core.hooksPath .githooks`.");
  if (ts) {
    const scripts = { check: checks.checkScript, "test:e2e": "playwright test e2e/states.spec.ts", "test:smoke": "playwright test e2e/smoke.spec.ts", lighthouse: "lhci autorun" };
    const absent = Object.entries(scripts).filter(([k]) => !pkg?.scripts?.[k]);
    const differ = Object.entries(scripts).filter(([k, v]) => pkg?.scripts?.[k] && pkg.scripts[k] !== v);
    if (absent.length || differ.length) merge.push("package.json#scripts");
    if (absent.length) notes.push(`Add to package.json scripts: ${absent.map(([k, v]) => `"${k}": "${v}"`).join(", ")}.`);
    if (differ.length) notes.push(`Keep the existing ${differ.map(([k]) => `"${k}"`).join(", ")} scripts when they cover the kit's (${differ.map(([k, v]) => `${k}: \`${v}\``).join("; ")}): reuse them in the Definition of Done, and add the states spec to an existing e2e suite instead of replacing it.`);
    const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
    const need = ["@playwright/test", "@axe-core/playwright", "@lhci/cli", ...(t2 ? ["vitest"] : []), ...(deps["eslint-config-next"] || deps["typescript-eslint"] ? [] : ["eslint", "typescript-eslint"])].filter((p) => !deps[p]);
    if (need.length) notes.push(`Dev dependencies to propose (forced stop: new dependencies): ${need.join(" ")}.`);
    notes.push(deps["eslint-config-next"]
      ? 'In eslint.config.mjs add `import { rulesOnly } from "./eslint.kit.mjs";` and spread `...rulesOnly` after the Next config (it already registers typescript-eslint). To merge with the repo\'s own no-restricted-syntax, use one rule entry `["error", ...yours, ...hexSelectors, ...arbitrarySelectors]` (both exported from eslint.kit.mjs): flat config replaces rule options instead of merging them. Leave out `arbitrarySelectors` when DESIGN.md prescribes arbitrary Tailwind values.'
      : 'In eslint.config.mjs add `import kit from "./eslint.kit.mjs";` and spread `...kit`.');
    notes.push('Extend tsconfig.json with tsconfig.kit.json ("extends": "./tsconfig.kit.json") only if `tsc --noEmit` stays green. Otherwise leave tsconfig.json as it is and open one ratchet ticket per failing option, with its error count (type errors cannot be baselined).');
    if (stack === "ts-vite" && !react) notes.push("states.html is served by the Vite dev server only (the build ships index.html). Point its stylesheet link at the app's real CSS and add the app's own components in each state.");
    if (stack === "ts-vite" && react) notes.push(`Mount \`States\` from ${statesPath} in the app entry when \`showStates\` is true.`);
    if (stack === "ts-next") notes.push('Add to next.config `pageExtensions: process.env.NODE_ENV === "production" ? ["tsx", "ts", "jsx", "js"] : ["dev.tsx", "tsx", "ts", "jsx", "js"]` (keep any extensions it already lists), so /states (page.dev.tsx) exists in `next dev` only and the build never ships it.');
    notes.push(existsSync(join(repo, "DESIGN.md")) ? "DESIGN.md exists: run the design session to map it to the kit sections and add only what is missing (no token changes)." : "Before the first UI ticket, run the design session to write DESIGN.md.");
  } else {
    notes.push("Dev dependencies to propose (forced stop: new dependencies): ruff pyright pytest.");
  }
  if (d.existing.length || hasTrackedSource(repo)) notes.push(ts ? "Ratchet baseline after installing dependencies: `npx eslint . --suppress-all`." : "Ratchet baseline after installing dependencies: `ruff check . --add-noqa`.");
  if (history && history !== "CHANGELOG.md") notes.push(`History already lives in \`${history}\`: point the AGENTS.md History line there instead of creating CHANGELOG.md.`);
  if (t2) notes.push("Add `/.verify/` to .gitignore: the verify skill writes per-run evidence there.");
  notes.push("Tell the user to run `/setup-matt-pocock-skills` once in this repo (issue tracker: local markdown in `.scratch/` is the default for solo repos).");
  if (d.github) notes.push("Branch protection (the user applies it in GitHub settings): require the `ci` check on main and block merging red PRs.");
  return { create, merge, notes, vars };
}
