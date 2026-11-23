import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const KIT_FILES = [
  "AGENTS.md", "CLAUDE.md", "CODING_STANDARDS.md", "CHANGELOG.md", "DESIGN.md",
  "eslint.config.mjs", "eslint.config.js", "eslint.config.ts", "eslint.config.cjs",
  ".eslintrc", ".eslintrc.json", ".eslintrc.js", ".eslintrc.cjs", "playwright.config.ts",
  ".github/workflows/ci.yml", ".githooks/pre-commit", "ruff.toml", "pyrightconfig.json",
];

export function readPackage(dir) {
  const file = join(dir, "package.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

export function stacksIn(dir) {
  const pkg = readPackage(dir);
  const deps = pkg ? { ...pkg.dependencies, ...pkg.devDependencies } : {};
  const stacks = [];
  if (deps.next) stacks.push("ts-next");
  else if (deps.vite) stacks.push("ts-vite");
  if (existsSync(join(dir, "pyproject.toml")) || existsSync(join(dir, "requirements.txt"))) stacks.push("python");
  return stacks;
}

export function hasTrackedSource(repo) {
  try {
    return execFileSync("git", ["ls-files"], { cwd: repo, stdio: ["ignore", "pipe", "ignore"] }).toString().split("\n").some((f) => /\.(ts|tsx|js|py)$/.test(f));
  } catch {
    return false;
  }
}

function gitRemotes(repo) {
  try {
    return execFileSync("git", ["remote", "-v"], { cwd: repo, stdio: ["ignore", "pipe", "ignore"] }).toString();
  } catch {
    return "";
  }
}

export function detectStack(repo) {
  const stacks = stacksIn(repo);
  const git = existsSync(join(repo, ".git"));
  const children = stacks.length
    ? []
    : readdirSync(repo, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules" && stacksIn(join(repo, e.name)).length)
        .map((e) => e.name);
  const read = (f) => (existsSync(join(repo, f)) ? readFileSync(join(repo, f), "utf8") : "");
  const nextConfig = ["next.config.ts", "next.config.mjs", "next.config.js"].map(read).join("\n");
  return {
    stacks,
    git,
    pm: existsSync(join(repo, "pnpm-lock.yaml")) ? "pnpm" : existsSync(join(repo, "yarn.lock")) ? "yarn" : "npm",
    tsRefs: /"references"\s*:\s*\[/.test(read("tsconfig.json")),
    nextExport: /output\s*:\s*['"]export['"]/.test(nextConfig),
    hasSrc: existsSync(join(repo, "src")) && statSync(join(repo, "src")).isDirectory(),
    github: git && gitRemotes(repo).includes("github.com"),
    existing: KIT_FILES.filter((f) => existsSync(join(repo, f))),
    children: children.length >= 2 ? children : [],
  };
}
