import { existsSync, lstatSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { excludeFile, isExcluded, readExcludes } from "./exclude.mjs";

import { checkHead, record, resume } from "./memory.mjs";

const cards = {
  review: ["prove-it-works", "Independently review the integrated diff against the brief, expected failure behavior, API compatibility and maintainability. Name blocking issues with supporting path and observation. Distinguish optional cleanup."],
  backend: ["model-the-domain", "Own domain behavior and API contracts. Show an input, the observable result and the failure path."],
  database: ["sequence-verifiable-units", "Own schema and persistence invariants. Show compatibility, ordering and rollback on a disposable fixture. Never apply migrations to shared data."],
  frontend: ["experience-first", "Follow the approved component reference and DESIGN.md. Show the interaction, narrow and wide layouts, and recovery state. Flag missing references before changing direction."],
  qa: ["test-behavior-not-implementation", "Independently verify user-visible acceptance, regression and recovery. Give expected vs observed results. Never change the baseline to make a test pass."],
  security: ["boundary-discipline", "Review documented data handling, approved access scope, control evidence and sign-off owners. Report missing approvals and residual risk. No probing, attack simulation or live data."],
  devops: ["make-operations-idempotent", "Review build reproducibility, CI results, rollout checks, monitoring and rollback readiness. No deployments, infrastructure changes or external writes."]
};
const reviewers = ["review","qa", "security", "devops"];
const requireValid = (ok, reason) => {
  if (!ok) throw new Error("Invalid " + reason);
};
function fields(obj, allowed) {
  requireValid(obj && typeof obj === "object" && !Array.isArray(obj), "record");
  for (const key of Object.keys(obj)) requireValid(allowed.includes(key), "field " + key);
}
const text = (s, max = 600) => typeof s === "string" && s.trim() && s.length <= max;

function checkProject() {
  const exclude = readExcludes(excludeFile());
  let dir = process.cwd();
  for (;;) {
    requireValid(!isExcluded(dir, exclude), "project (excluded)");
    const git = join(dir, ".git");
    if (existsSync(git)) {
      if (lstatSync(git).isFile()) {
        const path = readFileSync(git,"utf8").trim().match(/^gitdir: (.+)$/)?.[1];
        requireValid(path, "worktree metadata");
        let gitdir = resolve(dir,path);
        while (!existsSync(gitdir) && dirname(gitdir)!==gitdir) gitdir=dirname(gitdir);
        requireValid(!isExcluded(gitdir,exclude), "worktree (excluded)");
      }
      requireValid(dir === process.cwd(), "working directory, run from the repository root");
      break;
    }
    if (dirname(dir) === dir) break;
    dir = dirname(dir);
  }
}

function workers(first) {
  const config = join(homedir(), ".config", "ai-dev-kit", "team.json");
  const preferences = existsSync(config) ? JSON.parse(readFileSync(config, "utf8")) : {};
  const rotation = [
    preferences.worker ?? {driverKind:"codex", model:"gpt-6-luna"},
    preferences.antigravity ?? {driverKind:"antigravity", model:"gemini-4-hydrogen"}
  ];
  for (const [i,target] of rotation.entries()) {
    fields(target, ["driverKind","providerInstanceId","model"]);
    requireValid(target.driverKind===["codex","antigravity"][i] && text(target.model,120), "worker profile");
    if (target.providerInstanceId!==undefined) requireValid(text(target.providerInstanceId,120),"provider instance");
  }
  return first==="antigravity" ? rotation.reverse() : rotation;
}

function scope(path) {
  requireValid(text(path,240) && !/[\\*?\[\]:\x00-\x1f]/.test(path), "path");
  let part = ".";
  for (const name of path.split("/")) {
    requireValid(name.trim() && ![".", "..", ".git"].includes(name.toLowerCase()), "path " + path);
    part = join(part, name);
    requireValid(!lstatSync(part,{throwIfNoEntry:false})?.isSymbolicLink(), "symlink in scope");
  }
  return path.normalize("NFC").toLowerCase();
}
const overlaps = (a,b) => a===b || a.startsWith(b+"/") || b.startsWith(a+"/");

function branchName(ref) {
  requireValid(
    text(ref, 120) &&
      /^[A-Za-z0-9._/-]+$/.test(ref) &&
      !ref.startsWith("-") &&
      !ref.startsWith("/") &&
      !ref.endsWith("/") &&
      !ref.endsWith(".lock") &&
      !ref.includes("..") &&
      !ref.includes("//"),
    "baseBranch"
  );
  return ref;
}

function validateWave({phase, jobs, baseBranch}) {
  const build = phase==="build";
  if (baseBranch !== undefined) {
    requireValid(build, "baseBranch");
    branchName(baseBranch);
  }
  const max = phase==="verify" ? 3 : 2;
  requireValid(Array.isArray(jobs) && jobs.length && jobs.length<=max, "wave size");
  const ids = new Set();
  const assigned = new Set();
  const owners = [];
  for (const j of jobs) {
    fields(j, ["id","role","goal","read","write","accept","check","polish","bug"]);
    requireValid(text(j.id,48) && /^[a-z0-9-]+$/.test(j.id) && !ids.has(j.id), "or duplicate job id");
    ids.add(j.id);
    requireValid(typeof j.role==="string" && Object.hasOwn(cards,j.role), "role");
    requireValid([j.goal,j.accept,j.check].every(v=>text(v)), "goal, acceptance or check");
    requireValid([j.read,j.write].every(v=>Array.isArray(v) && v.length<=12) && j.read.length+j.write.length>0, "scope");
    requireValid(build ? j.write.length>0 && !reviewers.includes(j.role) : !j.write.length, "write scope");
    requireValid(phase!=="verify" || reviewers.includes(j.role), "review role");
    requireValid(j.polish===undefined || (j.role==="frontend" && typeof j.polish==="boolean"), "polish");
    requireValid(j.bug===undefined || typeof j.bug==="boolean", "bug");
    if (phase==="verify") {
      requireValid(!assigned.has(j.role), "duplicate review role");
      assigned.add(j.role);
    }
    for (const key of ["read","write"]) for (const path of j[key]) {
      const name = scope(path);
      for (const prev of owners) {
        if (prev.id!==j.id && (prev.key==="write" || key==="write") && overlaps(name,prev.name)) {
          throw new Error("Invalid scope overlap between "+prev.id+" and "+j.id+" at "+name);
        }
      }
      owners.push({id:j.id,key,name});
    }
  }
}

function rolePlaybook(role, polish, build) {
  const raw = readFileSync(new URL("../references/workers/" + role + ".md", import.meta.url), "utf8");
  const withoutRefs = raw.split(/\n## GitHub references\b/)[0].trim();
  let lines = withoutRefs.split("\n");
  if (role === "frontend" && !polish) {
    lines = lines.filter((line) => !/unslop/i.test(line));
  }
  if (!build) {
    lines = lines.filter((line) => !/\bPR\b|self-merge/i.test(line));
  }
  return lines.join("\n").trim();
}

function packet(j, plan, target) {
  const build = plan.phase==="build";
  const [rule, duty] = cards[j.role];
  const principle = j.bug && !reviewers.includes(j.role) ? "fix-root-causes" : rule;
  const guide = readFileSync(new URL("../references/pstack/"+principle+".md",import.meta.url),"utf8").split("\n---\n")[1].trim();
  const playbook = rolePlaybook(j.role, Boolean(j.polish), build);
  const targetBranch = plan.baseBranch ? "`" + plan.baseBranch + "`" : "the assigned integration/base branch";
  const task = [
    "ai-dev-kit worker "+j.id+" ("+j.role+"). "+duty,
    "Start at "+plan.revision+". Check HEAD and local changes first. Stop on a mismatched base or unrelated edits in scope.",
    build
      ? "Follow mandatory repo rules and forced stops. Use only this role brief, the role playbook and the supplied principle. No delegation, installation, releases, live data or external writes outside your worker branch PR."
      : "Follow mandatory repo rules and forced stops. Use only this role brief, the role playbook and the supplied principle. No delegation, installation, external writes, releases or live data.",
    "Goal: "+j.goal,
    "Context: "+j.read.join(", "),
    build
      ? "Write only: "+j.write.join(", ")+". Reproduce or add the failing test first where applicable. Keep changes in your assigned checkout. Push your worker branch and open a PR into "+targetBranch+" (never push directly to main or self-merge); if the repo has no git remote, return a clean local branch commit instead."
      : "Strictly read-only. Do not edit files. Use existing artifacts or disposable test output only.",
    build
      ? "PR/commit message must map directly to job "+j.id+": goal, acceptance criteria, changed paths, verification commands with observed results and residual risk so the lead can verify task match before merging."
      : "",
    "Acceptance: "+j.accept,
    "Verification: "+j.check,
    j.polish ? "For UI polish only use heydamir/unslop with the supplied component references. Preserve approved flow and tokens." : "",
    build
      ? "Return at most 150 words. Include id, role, actual revision, PR URL or branch, changed paths, status (pass/failed/blocked), observed evidence with location, residual risk and untested items. Mark missing evidence blocked."
      : "Return at most 150 words. Include id, role, actual revision, changed paths, status (pass/failed/blocked), observed evidence with location, residual risk and untested items. Mark missing evidence blocked.",
    "Role playbook:\n"+playbook,
    "pstack · Lauren Tan (MIT)\n"+guide
  ].filter(Boolean).join("\n");
  return {title:j.role+" / "+j.id,role:build?"implementation":j.role==="qa"?"test":plan.phase==="inspect"?"research":"review",
    isolation:build?"worktree":"shared",mode:"async",target,task};
}

function gate({reports,required,revision,risk,authors}) {
  requireValid(["normal","sensitive","operational","release"].includes(risk), "risk");
  requireValid(Array.isArray(authors) && authors.length>0 && authors.every(a=>text(a,120)), "authors");
  requireValid(Array.isArray(required) && required.every(v=>reviewers.includes(v)) && Array.isArray(reports), "review requirements");
  const missing = new Set(["review","qa",...required]);
  if (risk==="sensitive" || risk==="release") missing.add("security");
  if (risk==="operational" || risk==="release") missing.add("devops");
  const seen = new Set(), workers = new Set(authors), blocked=[];
  for (const r of reports) {
    fields(r, ["role","revision","worker","status","evidence","risk"]);
    requireValid(reviewers.includes(r.role) && !seen.has(r.role),"or duplicate review role");
    seen.add(r.role);
    missing.delete(r.role);
    if (!text(r.worker,120) || workers.has(r.worker)) blocked.push(r.role+" needs an independent worker");
    workers.add(r.worker);
    if (r.revision!==revision) blocked.push(r.role+" stale revision");
    if (r.status!=="pass" || !text(r.evidence,1200) || !text(r.risk)) blocked.push(r.role+" needs passing evidence and risk");
  }
  for (const role of missing) blocked.push(role+" missing");
  return {readyForLead:blocked.length===0,blocked};
}

function dispatch(plan, demo) {
  const allowed = plan?.phase==="gate" ? ["reports","required","risk","authors"]
    : plan?.phase==="handover" ? ["ticket","version","provider","model","decision","evidence","risk","next"]
    : plan?.phase==="build" ? ["jobs","baseBranch"] : ["jobs"];
  fields(plan, ["phase","revision",...allowed]);
  requireValid(typeof plan.revision==="string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(plan.revision),"revision");
  if (!demo) checkHead(plan.revision,plan.phase);
  if (plan.phase==="handover") return record(plan);
  if (plan.phase==="gate") return gate(plan);
  requireValid(["inspect","build","verify"].includes(plan.phase),"phase");
  validateWave(plan);
  const first = !demo && existsSync(".git") ? resume("rotation").nextProvider : "codex";
  const rotation = workers(first);
  return plan.jobs.map((j,i)=>packet(j,plan,rotation[i%rotation.length]));
}

try {
  checkProject();
  const flag = process.argv[2];
  if (flag==="--resume" && process.argv.length===4) {
    console.log(JSON.stringify(resume(process.argv[3]),null,2));
    process.exit(0);
  }
  requireValid(process.argv.length<=3 && (!flag || flag==="--demo"), "arguments, supply JSON via stdin or use --demo");
  const source = flag ? readFileSync(new URL("../references/demo.json",import.meta.url),"utf8") :
    process.stdin.isTTY ? "" : readFileSync(0,"utf8");
  requireValid(source.trim(), "input, supply JSON via stdin or use --demo");
  console.log(JSON.stringify(dispatch(JSON.parse(source),flag==="--demo"),null,2));
} catch (err) {
  console.error(err.message);
  process.exitCode=1;
}
