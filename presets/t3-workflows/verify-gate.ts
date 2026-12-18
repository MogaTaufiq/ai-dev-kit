import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const {
  workflow,
  step,
  agent,
  ask,
  stop,
  title,
  tags,
  subject,
  within,
  invoke,
  pullRequests,
  store,
  PullRequest,
} = T3;

type ModelTarget = {
  instanceId: string;
  model: string;
  options?: Array<{ id: string; value: string | boolean | number }>;
};

type TeamModelConfig = {
  codexWorker: ModelTarget;
  codexEscalation: ModelTarget;
  antigravityWorker: ModelTarget;
  antigravityEscalation: ModelTarget;
};

const DEFAULT_MODELS: TeamModelConfig = {
  codexWorker: {
    instanceId: "codex",
    model: "gpt-6-luna",
    options: [{ id: "reasoningEffort", value: "medium" }],
  },
  codexEscalation: {
    instanceId: "codex",
    model: "gpt-6.3-astra",
    options: [{ id: "reasoningEffort", value: "high" }],
  },
  antigravityWorker: {
    instanceId: "antigravity",
    model: "gemini-4-hydrogen",
    options: [{ id: "thought_level", value: "high" }],
  },
  antigravityEscalation: {
    instanceId: "antigravity",
    model: "gemini-4-neon",
    options: [{ id: "thought_level", value: "high" }],
  },
};

const RiskTier = Schema.Literals(["normal", "sensitive", "operational", "release"]);
const RoleName = Schema.Literals(["review", "qa", "security", "devops"]);
const RoleStatus = Schema.Literals(["pass", "blocked", "failed"]);

const ModelOptionSchema = Schema.Struct({
  id: Schema.String,
  value: Schema.String,
});

const ModelTargetSchema = Schema.Struct({
  instanceId: Schema.String,
  model: Schema.String,
  options: Schema.optional(Schema.Array(ModelOptionSchema)),
});

const VerifyGateInput = Schema.Struct({
  project: Schema.String,
  baseRef: Schema.optional(Schema.String),
  candidateRef: Schema.optional(Schema.String),
  risk: Schema.optional(RiskTier),
  ticket: Schema.optional(Schema.String),
  requireClean: Schema.optional(Schema.Boolean),
  skipApproval: Schema.optional(Schema.Boolean),
});

const PreflightResult = Schema.Struct({
  ok: Schema.Boolean,
  reason: Schema.NullOr(Schema.String),
  projectPath: Schema.String,
  projectName: Schema.String,
  branch: Schema.String,
  baseRef: Schema.String,
  baseSha: Schema.String,
  candidateRef: Schema.String,
  candidateSha: Schema.String,
  clean: Schema.Boolean,
  changedFiles: Schema.Array(Schema.String),
  diffStat: Schema.String,
  playbooks: Schema.Record(Schema.String, Schema.String),
  models: Schema.Struct({
    codexWorker: ModelTargetSchema,
    codexEscalation: ModelTargetSchema,
    antigravityWorker: ModelTargetSchema,
    antigravityEscalation: ModelTargetSchema,
  }),
});

const WorkerVerdict = Schema.Struct({
  role: RoleName,
  revision: Schema.String,
  status: RoleStatus,
  summary: Schema.String,
  evidence: Schema.Array(Schema.String),
  findings: Schema.Array(Schema.String),
  residualRisk: Schema.String,
});

const RoleOutcome = Schema.Struct({
  role: RoleName,
  provider: Schema.String,
  model: Schema.String,
  escalated: Schema.Boolean,
  threadId: Schema.NullOr(Schema.String),
  outcome: Schema.Literals(["done", "failed"]),
  verdict: Schema.NullOr(WorkerVerdict),
  failureReason: Schema.NullOr(Schema.String),
});

const GateSummary = Schema.Struct({
  projectName: Schema.String,
  branch: Schema.String,
  baseSha: Schema.String,
  candidateSha: Schema.String,
  risk: RiskTier,
  requiredRoles: Schema.Array(RoleName),
  readyForApproval: Schema.Boolean,
  blockers: Schema.Array(Schema.String),
  results: Schema.Array(RoleOutcome),
  decision: Schema.Literals([
    "approved",
    "changes-requested",
    "deferred",
    "skipped-for-caller",
    "timed-out",
  ]),
  decisionReason: Schema.NullOr(Schema.String),
});

const LastGateRecord = Schema.Struct({
  candidateSha: Schema.String,
  baseSha: Schema.String,
  risk: RiskTier,
  readyForApproval: Schema.Boolean,
  decision: Schema.String,
  blockers: Schema.Array(Schema.String),
  recordedAt: Schema.String,
});

const configDir = (): string => join(homedir(), ".config", "ai-dev-kit");

const realPathSafe = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};

const readExcludePrefixes = (): Array<string> => {
  const file = join(configDir(), "exclude");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .map((line) => resolve(line.startsWith("~") ? join(homedir(), line.slice(1)) : line));
};

const pathMatchesExcludes = (targetPath: string, prefixes: ReadonlyArray<string>): boolean => {
  const target = realPathSafe(targetPath);
  return prefixes.some((prefix) => {
    const resolvedPrefix = realPathSafe(prefix);
    return target === resolvedPrefix || target.startsWith(resolvedPrefix + sep);
  });
};

const isExcludedProject = (projectPath: string): boolean => {
  const prefixes = readExcludePrefixes();
  if (prefixes.length === 0) return false;
  if (pathMatchesExcludes(projectPath, prefixes)) return true;

  const gitMarker = join(projectPath, ".git");
  if (existsSync(gitMarker) && lstatSync(gitMarker).isFile()) {
    const match = readFileSync(gitMarker, "utf8").trim().match(/^gitdir: (.+)$/);
    if (match?.[1]) {
      let gitdir = resolve(projectPath, match[1]);
      while (!existsSync(gitdir) && dirname(gitdir) !== gitdir) {
        gitdir = dirname(gitdir);
      }
      if (pathMatchesExcludes(gitdir, prefixes)) return true;
    }
  }

  return false;
};

const pickTarget = (raw: unknown, fallback: ModelTarget): ModelTarget => {
  if (!raw || typeof raw !== "object") return fallback;
  const obj = raw as Record<string, unknown>;
  const instanceId =
    typeof obj.providerInstanceId === "string" && obj.providerInstanceId.trim()
      ? obj.providerInstanceId.trim()
      : typeof obj.instanceId === "string" && obj.instanceId.trim()
        ? obj.instanceId.trim()
        : typeof obj.driverKind === "string" && obj.driverKind.trim()
          ? obj.driverKind.trim()
          : fallback.instanceId;
  const model =
    typeof obj.model === "string" && obj.model.trim() ? obj.model.trim() : fallback.model;
  return { instanceId, model, options: fallback.options };
};

const loadTeamModels = (): TeamModelConfig => {
  const file = join(configDir(), "team.json");
  if (!existsSync(file)) return DEFAULT_MODELS;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    return {
      codexWorker: pickTarget(parsed.worker, DEFAULT_MODELS.codexWorker),
      codexEscalation: pickTarget(parsed.codexEscalation, DEFAULT_MODELS.codexEscalation),
      antigravityWorker: pickTarget(parsed.antigravity, DEFAULT_MODELS.antigravityWorker),
      antigravityEscalation: pickTarget(
        parsed.antigravityEscalation,
        DEFAULT_MODELS.antigravityEscalation,
      ),
    };
  } catch {
    return DEFAULT_MODELS;
  }
};

const loadPrProjects = (): Array<string> => {
  const file = join(configDir(), "workflows.json");
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { prProjects?: unknown };
    if (!Array.isArray(parsed.prProjects)) return [];
    return parsed.prProjects
      .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      .map((entry) => resolve(entry.startsWith("~") ? join(homedir(), entry.slice(1)) : entry))
      .filter((projectPath) => existsSync(projectPath) && !isExcludedProject(projectPath));
  } catch {
    return [];
  }
};

const threadIdOf = (thread: unknown): string | null => {
  if (typeof thread === "string") return thread;
  if (
    thread &&
    typeof thread === "object" &&
    "threadId" in thread &&
    typeof (thread as { threadId?: unknown }).threadId === "string"
  ) {
    return (thread as { threadId: string }).threadId;
  }
  return null;
};

const loadWorkerPlaybooks = (
  roles: ReadonlyArray<"review" | "qa" | "security" | "devops">,
): Record<string, string> => {
  const candidates: Array<string> = [];
  try {
    const selfPath = realPathSafe(fileURLToPath(import.meta.url));
    candidates.push(resolve(dirname(selfPath), "../../skills/t3-lead/references/workers"));
  } catch {
    // Ignore when executed in a synthetic loader without a file URL.
  }
  candidates.push(join(homedir(), ".agents", "skills", "t3-lead", "references", "workers"));

  const out: Record<string, string> = {};
  for (const role of roles) {
    for (const dir of candidates) {
      const file = join(dir, `${role}.md`);
      if (existsSync(file)) {
        out[role] = readFileSync(file, "utf8").split(/\n## GitHub references\b/)[0].trim();
        break;
      }
    }
  }
  return out;
};

const runGit = (cwd: string, args: ReadonlyArray<string>): string =>
  execFileSync("git", [...args], { cwd, encoding: "utf8" }).trim();

const requiredRolesFor = (risk: "normal" | "sensitive" | "operational" | "release") => {
  if (risk === "release") return ["review", "qa", "security", "devops"] as const;
  if (risk === "sensitive") return ["review", "qa", "security"] as const;
  if (risk === "operational") return ["review", "qa", "devops"] as const;
  return ["review", "qa"] as const;
};

const buildRoleBrief = (
  role: "review" | "qa" | "security" | "devops",
  info: {
    projectName: string;
    branch: string;
    baseRef: string;
    baseSha: string;
    candidateSha: string;
    changedFiles: ReadonlyArray<string>;
    diffStat: string;
    ticket?: string;
    playbook?: string;
  },
): string => {
  const fileList =
    info.changedFiles.length > 0
      ? info.changedFiles.slice(0, 60).map((f) => `- ${f}`).join("\n")
      : "- (no file diff between base and candidate)";

  const header = [
    `You are the independent **${role.toUpperCase()}** verifier for **${info.projectName}**.`,
    `Strict rules:`,
    `- READ-ONLY verification. Do NOT modify, create, delete, commit, stash, or push any file.`,
    `- Verify ONLY candidate commit \`${info.candidateSha}\` compared against base \`${info.baseSha}\` (\`${info.baseRef}\`).`,
    `- Report ONLY what you directly observed by reading code or running checks. Never invent results or claim passing checks you did not run.`,
    `- Set \`revision\` in your JSON output to the exact 40-char SHA \`${info.candidateSha}\`.`,
    `- Always state explicit \`residualRisk\` (what was NOT covered or remains risky, even when \`status\` is \`pass\`).`,
    info.ticket ? `- Ticket / scope tag: ${info.ticket}` : null,
    ``,
    `Branch: \`${info.branch}\``,
    `Diff stat (${info.baseSha.slice(0, 7)}..${info.candidateSha.slice(0, 7)}):`,
    "```text",
    info.diffStat || "(empty diff)",
    "```",
    `Changed files (up to 60):`,
    fileList,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  const duties: Record<typeof role, string> = {
    review: [
      `Your focus (Code Review):`,
      `1. Inspect \`git diff ${info.baseSha}..${info.candidateSha}\` and touched modules.`,
      `2. Check correctness, domain invariants, error handling, unintended regressions, edge cases, and adherence to repository rules (AGENTS.md / CODING_STANDARDS.md / DESIGN.md if present).`,
      `3. Before reporting ANY defect or \`status: "failed"\`, open and read the full definition of every referenced schema, helper, or callee (never assume a schema rejects an optional field or a callee throws without reading its implementation). Quote the exact contradicting file path and line number in \`evidence\`.`,
      `4. Flag concrete, verified defects, contract breaks, or missing tests with file path and line number.`,
      `5. Return \`status: "failed"\` only on verified blocking defects, \`"blocked"\` if inspection could not complete, or \`"pass"\` if ready.`,
    ].join("\n"),
    qa: [
      `Your focus (QA Verification):`,
      `1. Run the repository's relevant automated checks (per-task / typecheck / unit tests and targeted tests for changed areas) without editing files or touching shared/production data.`,
      `2. Verify user-visible acceptance behavior, edge cases, and failure/recovery paths.`,
      `3. Include exact commands run and observed pass/fail counts in \`evidence\`.`,
      `4. State everything not verified (for example browser E2E, live DB migration, mobile viewport) in \`residualRisk\`.`,
    ].join("\n"),
    security: [
      `Your focus (Security & Data Governance):`,
      `1. Review \`git diff ${info.baseSha}..${info.candidateSha}\` for auth/authz, tenant or scope isolation, input validation, secret exposure, and PII handling.`,
      `2. Check whether sensitive paths have explicit tests and safe defaults (OWASP ASVS / NIST SSDF discipline).`,
      `3. Never claim "secure" broadly; scope evidence to reviewed files/checks and state remaining risks in \`residualRisk\`.`,
    ].join("\n"),
    devops: [
      `Your focus (DevOps & Release Readiness):`,
      `1. Check build/CI impact, schema or migration compatibility, environment variables, config/container changes, and rollback feasibility for \`${info.baseSha}..${info.candidateSha}\`.`,
      `2. Verify backward compatibility with existing data and whether rollback is safe.`,
      `3. Record rollout prerequisites and monitoring signals in \`residualRisk\`.`,
    ].join("\n"),
  };

  const playbookBlock = info.playbook ? `\n\nRole playbook (ai-dev-kit):\n${info.playbook}` : "";
  return `${header}\n\n${duties[role]}${playbookBlock}`;
};

const runRoleWithEscalation = (
  role: "review" | "qa" | "security" | "devops",
  project: string,
  brief: string,
  candidateSha: string,
  models: TeamModelConfig,
) => {
  const isCodex = role === "review" || role === "devops";
  const primary = isCodex ? models.codexWorker : models.antigravityWorker;
  const fallback = isCodex ? models.codexEscalation : models.antigravityEscalation;
  const shortSha = candidateSha.slice(0, 7);

  return within(
    "verify-workers",
    { limit: 2 },
    Effect.gen(function* () {
      const first = yield* agent.try(`role-${role}`, {
        project,
        brief,
        returns: WorkerVerdict,
        model: primary,
        runtimeMode: "auto",
        title: `verify-gate: ${role} (${shortSha})`,
        timeout: "25 minutes",
      });

      if (first.outcome === "done") {
        return {
          role,
          provider: primary.instanceId,
          model: primary.model,
          escalated: false,
          threadId: threadIdOf(first.thread),
          outcome: "done" as const,
          verdict: first.value,
          failureReason: null,
        };
      }

      const second = yield* agent.try(`role-${role}-escalated`, {
        project,
        brief: `${brief}\n\nNote: the initial worker attempt failed (${first.reason}). Complete the read-only verification cleanly and submit valid JSON.`,
        returns: WorkerVerdict,
        model: fallback,
        runtimeMode: "auto",
        title: `verify-gate: ${role} escalated (${shortSha})`,
        timeout: "35 minutes",
      });

      if (second.outcome === "done") {
        return {
          role,
          provider: fallback.instanceId,
          model: fallback.model,
          escalated: true,
          threadId: threadIdOf(second.thread),
          outcome: "done" as const,
          verdict: second.value,
          failureReason: null,
        };
      }

      return {
        role,
        provider: fallback.instanceId,
        model: fallback.model,
        escalated: true,
        threadId: threadIdOf(second.thread) ?? threadIdOf(first.thread),
        outcome: "failed" as const,
        verdict: null,
        failureReason: `${first.reason} | escalated: ${second.reason}`,
      };
    }),
  );
};

const evaluateGate = (
  requiredRoles: ReadonlyArray<"review" | "qa" | "security" | "devops">,
  candidateSha: string,
  results: ReadonlyArray<{
    role: "review" | "qa" | "security" | "devops";
    outcome: "done" | "failed";
    verdict: {
      role: string;
      revision: string;
      status: "pass" | "blocked" | "failed";
      evidence: ReadonlyArray<string>;
      residualRisk: string;
    } | null;
    failureReason: string | null;
  }>,
): { readyForApproval: boolean; blockers: Array<string> } => {
  const blockers: Array<string> = [];
  const byRole = new Map(results.map((r) => [r.role, r]));

  for (const role of requiredRoles) {
    const item = byRole.get(role);
    if (!item) {
      blockers.push(`${role}: missing report`);
      continue;
    }
    if (item.outcome !== "done" || !item.verdict) {
      blockers.push(`${role}: worker failed (${item.failureReason ?? "unknown"})`);
      continue;
    }
    if (item.verdict.role !== role) {
      blockers.push(`${role}: mismatched verdict role (${item.verdict.role})`);
    }
    if (item.verdict.revision.trim() !== candidateSha) {
      blockers.push(
        `${role}: stale or mismatched revision (${item.verdict.revision} != ${candidateSha})`,
      );
    }
    if (item.verdict.status !== "pass") {
      blockers.push(`${role}: status is ${item.verdict.status}`);
    }
    if (item.verdict.evidence.length === 0) {
      blockers.push(`${role}: missing concrete evidence`);
    }
    if (item.verdict.residualRisk.trim().length === 0) {
      blockers.push(`${role}: missing explicit residualRisk`);
    }
  }

  return { readyForApproval: blockers.length === 0, blockers };
};

export const verifyGate = workflow(
  "verify-gate",
  {
    version: 1,
    payload: VerifyGateInput,
    returns: GateSummary,
    concurrency: 2,
    asks: {
      "gate-approval": "Approve verified candidate?",
    },
  },
  Effect.fn(function* (input) {
    const risk = input.risk ?? "normal";
    const baseRef = input.baseRef ?? "origin/main";
    const candidateRef = input.candidateRef ?? "HEAD";
    const requireClean = input.requireClean ?? true;

    const preflight = yield* step(
      "preflight",
      { returns: PreflightResult },
      Effect.sync(() => {
        const projectPath = resolve(input.project);
        const projectName = basename(projectPath);
        const models = loadTeamModels();

        if (!existsSync(projectPath)) {
          return {
            ok: false,
            reason: `Project path does not exist: ${projectPath}`,
            projectPath,
            projectName,
            branch: "",
            baseRef,
            baseSha: "",
            candidateRef,
            candidateSha: "",
            clean: false,
            changedFiles: [],
            diffStat: "",
            playbooks: {},
            models,
          };
        }

        if (isExcludedProject(projectPath)) {
          return {
            ok: false,
            reason: `Refused: ${projectPath} matches ~/.config/ai-dev-kit/exclude (employer isolation guard).`,
            projectPath,
            projectName,
            branch: "",
            baseRef,
            baseSha: "",
            candidateRef,
            candidateSha: "",
            clean: false,
            changedFiles: [],
            diffStat: "",
            playbooks: {},
            models,
          };
        }

        const branch = runGit(projectPath, ["rev-parse", "--abbrev-ref", "HEAD"]);
        const baseSha = runGit(projectPath, ["rev-parse", `${baseRef}^{commit}`]);
        const candidateSha = runGit(projectPath, ["rev-parse", `${candidateRef}^{commit}`]);
        const porcelain = runGit(projectPath, ["status", "--porcelain"]);
        const clean = porcelain.length === 0;

        if (requireClean && !clean) {
          return {
            ok: false,
            reason:
              "Working tree is not clean. Commit or stash changes before running verify-gate (or pass requireClean: false for an exploratory check).",
            projectPath,
            projectName,
            branch,
            baseRef,
            baseSha,
            candidateRef,
            candidateSha,
            clean,
            changedFiles: [],
            diffStat: "",
            playbooks: {},
            models,
          };
        }

        const filesRaw = runGit(projectPath, [
          "diff",
          "--name-only",
          `${baseSha}..${candidateSha}`,
        ]);
        const changedFiles = filesRaw
          .split("\n")
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
        const diffStat = runGit(projectPath, ["diff", "--stat", `${baseSha}..${candidateSha}`]);
        const playbooks = loadWorkerPlaybooks(requiredRolesFor(risk));

        return {
          ok: true,
          reason: null,
          projectPath,
          projectName,
          branch,
          baseRef,
          baseSha,
          candidateRef,
          candidateSha,
          clean,
          changedFiles,
          diffStat,
          playbooks,
          models,
        };
      }),
    );

    if (!preflight.ok) {
      return yield* stop(preflight.reason ?? "preflight failed");
    }

    const shortSha = preflight.candidateSha.slice(0, 7);
    yield* title(
      `Verify ${preflight.projectName} @ ${shortSha} (${risk}${input.ticket ? ` · ${input.ticket}` : ""})`,
    );
    yield* tags(
      ["verify-gate", preflight.projectName, risk, ...(input.ticket ? [input.ticket] : [])],
    );

    const requiredRoles = requiredRolesFor(risk);
    const context = {
      projectName: preflight.projectName,
      branch: preflight.branch,
      baseRef: preflight.baseRef,
      baseSha: preflight.baseSha,
      candidateSha: preflight.candidateSha,
      changedFiles: preflight.changedFiles,
      diffStat: preflight.diffStat,
      ticket: input.ticket,
    };

    // Wave 1: mandatory independent Code Review (Codex) + QA (Antigravity) in parallel.
    const wave1 = yield* Effect.all(
      [
        runRoleWithEscalation(
          "review",
          preflight.projectPath,
          buildRoleBrief("review", { ...context, playbook: preflight.playbooks.review }),
          preflight.candidateSha,
          preflight.models,
        ),
        runRoleWithEscalation(
          "qa",
          preflight.projectPath,
          buildRoleBrief("qa", { ...context, playbook: preflight.playbooks.qa }),
          preflight.candidateSha,
          preflight.models,
        ),
      ],
      { concurrency: 2 },
    );

    // Wave 2: risk-gated Security (Antigravity) and/or DevOps (Codex).
    const wave2Tasks = [];
    if (risk === "sensitive" || risk === "release") {
      wave2Tasks.push(
        runRoleWithEscalation(
          "security",
          preflight.projectPath,
          buildRoleBrief("security", { ...context, playbook: preflight.playbooks.security }),
          preflight.candidateSha,
          preflight.models,
        ),
      );
    }
    if (risk === "operational" || risk === "release") {
      wave2Tasks.push(
        runRoleWithEscalation(
          "devops",
          preflight.projectPath,
          buildRoleBrief("devops", { ...context, playbook: preflight.playbooks.devops }),
          preflight.candidateSha,
          preflight.models,
        ),
      );
    }

    const wave2 =
      wave2Tasks.length > 0 ? yield* Effect.all(wave2Tasks, { concurrency: 2 }) : [];

    const results = [...wave1, ...wave2];
    const gate = evaluateGate(requiredRoles, preflight.candidateSha, results);

    let decision:
      | "approved"
      | "changes-requested"
      | "deferred"
      | "skipped-for-caller"
      | "timed-out" = "skipped-for-caller";
    let decisionReason: string | null = null;

    if (!input.skipApproval) {
      const answer = yield* ask("decision", {
        kind: "gate-approval",
        title: gate.readyForApproval
          ? `PASS · ${preflight.projectName} @ ${shortSha} (${risk}) — approve candidate?`
          : `BLOCKED (${gate.blockers.length}) · ${preflight.projectName} @ ${shortSha} (${risk})`,
        choices: gate.readyForApproval
          ? ["approve", "request-changes", "defer"]
          : ["request-changes", "defer", "override-approve"],
        data: {
          project: preflight.projectName,
          branch: preflight.branch,
          baseSha: preflight.baseSha,
          candidateSha: preflight.candidateSha,
          risk,
          readyForApproval: gate.readyForApproval,
          blockers: gate.blockers,
          reports: results.map((r) => ({
            role: r.role,
            provider: r.provider,
            model: r.model,
            escalated: r.escalated,
            status: r.verdict?.status ?? "failed",
            summary: r.verdict?.summary ?? r.failureReason,
            findings: r.verdict?.findings ?? [],
            evidence: r.verdict?.evidence ?? [],
            residualRisk: r.verdict?.residualRisk ?? "worker failed",
          })),
        },
        timeout: "3 days",
      });

      if (Option.isNone(answer)) {
        decision = "timed-out";
        decisionReason = "Approval question timed out after 3 days.";
      } else {
        decisionReason = answer.value.reason ?? null;
        if (answer.value.choice === "approve" || answer.value.choice === "override-approve") {
          decision = "approved";
        } else if (answer.value.choice === "request-changes") {
          decision = "changes-requested";
        } else {
          decision = "deferred";
        }
      }
    }

    const storeKey = `verify-gate/last/${preflight.projectName}`;
    const lastEntry = store.entry(storeKey, LastGateRecord);
    yield* step(
      "record-store",
      { returns: Schema.Void },
      Effect.gen(function* () {
        const recordedAt = new Date().toISOString();
        yield* lastEntry.set({
          candidateSha: preflight.candidateSha,
          baseSha: preflight.baseSha,
          risk,
          readyForApproval: gate.readyForApproval,
          decision,
          blockers: gate.blockers,
          recordedAt,
        });
      }),
    );

    return {
      projectName: preflight.projectName,
      branch: preflight.branch,
      baseSha: preflight.baseSha,
      candidateSha: preflight.candidateSha,
      risk,
      requiredRoles: [...requiredRoles],
      readyForApproval: gate.readyForApproval,
      blockers: gate.blockers,
      results,
      decision,
      decisionReason,
    };
  }),
);

const formatPrComment = (
  prNumber: string,
  summary: {
    candidateSha: string;
    risk: string;
    readyForApproval: boolean;
    blockers: ReadonlyArray<string>;
    results: ReadonlyArray<{
      role: string;
      provider: string;
      model: string;
      escalated: boolean;
      verdict: {
        status: string;
        summary: string;
        findings: ReadonlyArray<string>;
        residualRisk: string;
      } | null;
      failureReason: string | null;
    }>;
  },
): string => {
  const rows = summary.results.map((r) => {
    const status = r.verdict?.status ?? "failed";
    const note = r.verdict?.summary ?? r.failureReason ?? "no detail";
    const risk = r.verdict?.residualRisk ?? "worker failed";
    return `| ${r.role} | ${r.provider}/${r.model}${r.escalated ? " (escalated)" : ""} | **${status}** | ${note.replaceAll("|", "\\|")} | ${risk.replaceAll("|", "\\|")} |`;
  });

  const blockersBlock =
    summary.blockers.length > 0
      ? `\n### Blockers\n${summary.blockers.map((b) => `- ${b}`).join("\n")}\n`
      : "";

  return [
    `## T3 Verify Gate — ${prNumber} (\`${summary.candidateSha.slice(0, 7)}\`)`,
    ``,
    `- **Risk tier:** \`${summary.risk}\``,
    `- **Gate status:** ${summary.readyForApproval ? "READY FOR HUMAN APPROVAL" : "BLOCKED"}`,
    blockersBlock,
    `| Role | Model | Status | Summary | Residual risk |`,
    `|---|---|---|---|---|`,
    ...rows,
  ].join("\n");
};

const isWorkerIntegrationPr = (baseRef: string, candidateRef: string): boolean => {
  const isDefaultBase = baseRef === "origin/main" || baseRef === "origin/master";
  return !isDefaultBase && candidateRef.startsWith("origin/worker/");
};

const prProjects = loadPrProjects();

if (prProjects.length > 0) {
  for (const projectPath of prProjects) {
    const slug = basename(projectPath)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");

    workflow(
      `verify-gate-pr-${slug}`,
      {
        version: 1,
        payload: PullRequest,
        triggers: [pullRequests.opened({ project: projectPath })],
        concurrency: 2,
        asks: {
          "pr-merge": `Merge verified ${basename(projectPath)} PR?`,
        },
      },
      Effect.fn(function* (pr) {
        yield* subject(pr);
        yield* title(`PR ${pr.displayKey} · ${pr.title}`);
        yield* tags(["pr", "verify-gate", slug]);

        const fetched = yield* step(
          "fetch-pr-refs",
          { returns: Schema.Struct({ baseRef: Schema.String, candidateRef: Schema.String }) },
          Effect.sync(() => {
            runGit(projectPath, ["fetch", "origin"]);
            const raw = pr as Record<string, unknown>;
            const directBase =
              typeof raw.baseBranch === "string"
                ? raw.baseBranch
                : typeof raw.baseRef === "string"
                  ? raw.baseRef
                  : null;
            const directHead =
              typeof raw.headBranch === "string"
                ? raw.headBranch
                : typeof raw.headRef === "string"
                  ? raw.headRef
                  : null;
            if (directBase && directHead) {
              return {
                baseRef: `origin/${directBase}`,
                candidateRef: `origin/${directHead}`,
              };
            }
            const json = execFileSync(
              "gh",
              ["pr", "view", pr.url, "--json", "baseRefName,headRefName"],
              { cwd: projectPath, encoding: "utf8" },
            );
            const parsed = JSON.parse(json) as { baseRefName: string; headRefName: string };
            return {
              baseRef: `origin/${parsed.baseRefName}`,
              candidateRef: `origin/${parsed.headRefName}`,
            };
          }),
        );

        if (isWorkerIntegrationPr(fetched.baseRef, fetched.candidateRef)) {
          return yield* stop(
            `Skipped worker integration PR (${fetched.candidateRef} -> ${fetched.baseRef}); reconciled by t3-lead.`,
          );
        }

        const gateRun = yield* invoke(
          "run-verify-gate",
          verifyGate,
          {
            project: projectPath,
            baseRef: fetched.baseRef,
            candidateRef: fetched.candidateRef,
            risk: "normal",
            ticket: pr.displayKey,
            requireClean: false,
            skipApproval: true,
          },
          { key: `${slug}-pr-${pr.displayKey}` },
        );

        if (gateRun.outcome !== "completed") {
          return yield* stop(`verify-gate ${gateRun.outcome}: ${gateRun.reason}`);
        }

        const summary = gateRun.value;

        yield* step(
          "comment-pr",
          { returns: Schema.Void },
          pullRequests.comment(pr, formatPrComment(pr.displayKey, summary)),
        );

        if (!summary.readyForApproval) {
          return yield* stop(`PR gate blocked: ${summary.blockers.join("; ")}`);
        }

        const standing = yield* pullRequests.wait("wait-checks", pr, {
          until: "checks",
          timeout: "2 hours",
        });

        if (
          Option.isNone(standing) ||
          standing.value.state !== "open" ||
          (standing.value.checks !== "passing" && standing.value.checks !== "none")
        ) {
          return yield* stop("PR checks did not settle cleanly");
        }

        const answer = yield* ask("approve-merge", {
          kind: "pr-merge",
          title: `Merge ${pr.displayKey}: ${pr.title}?`,
          choices: ["merge", "keep-open"],
          data: {
            url: pr.url,
            candidateSha: summary.candidateSha,
            checks: standing.value.checks,
            mergeability: standing.value.mergeability,
            results: summary.results.map((r) => ({
              role: r.role,
              model: `${r.provider}/${r.model}`,
              status: r.verdict?.status ?? "failed",
              residualRisk: r.verdict?.residualRisk ?? "",
            })),
          },
          timeout: "3 days",
        });

        if (Option.isNone(answer) || answer.value.choice !== "merge") {
          return yield* stop("not approved for merge");
        }

        yield* step(
          "merge-pr",
          { returns: Schema.Void },
          pullRequests.act(pr, "merge", { mergeMethod: "squash" }),
        );
      }),
    );
  }
}
