import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { symlinkSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpRepo } from "./helpers/tmp.mjs";

const path = fileURLToPath(new URL("../skills/t3-lead/scripts/dispatch.mjs", import.meta.url));
const base = "a".repeat(40);
const task = (id, role = "backend") => ({
  id, role, goal: "Correct " + id, read: ["docs/api.md"], write: ["src/" + id + ".ts"],
  accept: "one confirmed result for " + id, check: "npm test -- " + id
});
const input = { phase:"build", revision:base, jobs:[task("slots"), task("receipt")] };
function run(data, cwd=tmpRepo({}), home=cwd) {
  const p=spawnSync(process.execPath,[path],{cwd,env:{...process.env,HOME:home},input:JSON.stringify(data),encoding:"utf8"});
  assert.equal(p.status,0,p.stderr);
  return JSON.parse(p.stdout);
}

test("two backend writers get private context, identical base and separate worktrees",()=>{
  const result=run(input);
  assert.equal(result.length,2);
  const [a,b]=result;
  assert.equal(a.isolation,"worktree");
  assert.equal(b.isolation,"worktree");
  assert.equal(a.role,"implementation");
  assert.match(a.task,/slots/);
  assert.match(a.task,/Model the Domain/);
  assert.ok(a.task.includes(base));
  assert.doesNotMatch(a.task,/receipt|unslop|Test Behavior/i);
  assert.doesNotMatch(b.task,/slots/);
  assert.equal(a.target.model,"gpt-6-luna");
  assert.equal(a.mode,"async");
});

test("a reader is scoped to evidence and its own role card, no inherited design stack",()=>{
  const jobs=["qa","security","devops"].map(r=>({...task(r,r),write:[]}));
  const responses=run({...input,phase:"verify",jobs});
  assert.deepEqual(responses.map(r=>r.role),["test","review","review"]);
  for(const r of responses){
    assert.equal(r.isolation,"shared");
    assert.match(r.task,/read-only/i);
    assert.doesNotMatch(r.task,/unslop|Model the Domain/i);
  }
  assert.match(responses[0].task,/Test Behavior/i);
  assert.match(responses[1].task,/control evidence/i);
  assert.match(responses[2].task,/rollback/i);
});

test("explicit UI polish alone receives heydamir, other UI tasks keep project defaults",()=>{
  const job=task("card","frontend");
  const generate=(j)=>run({...input,jobs:[j]})[0].task;
  assert.doesNotMatch(generate(job),/unslop/i);
  assert.match(generate({...job,polish:true}),/heydamir\/unslop/);
  assert.throws(()=>generate({...task("cron"),polish:true}),/polish/);
  const design=readFileSync(new URL("../skills/design-session/SKILL.md",import.meta.url),"utf8");
  assert.match(design,/heydamir\/unslop/);
  assert.doesNotMatch(design,/AntiSlopUI/i);
});

test("inspection uses bug evidence, local model preferences apply, and job data cannot change model",()=>{
  const dir=tmpRepo({".config/ai-dev-kit/team.json":JSON.stringify({worker:{driverKind:"codex",model:"test-small"}})});
  const jobs=[{...task("api"),write:[],bug:true}];
  const [a]=run({...input,phase:"inspect",jobs},dir);
  assert.match(a.task,/Fix Root Causes/);
  assert.equal(a.target.model,"test-small");
  assert.equal(a.isolation,"shared");
  assert.match(a.task,/read-only/i);
  assert.throws(()=>run({...input,jobs:[{...task("api"),target:{model:"injected"}}]}),/target/);
});

test("path collisions, shared mutable files, escaping paths and duplicate jobs are rejected",()=>{
  const bad=(other)=>run({...input,jobs:[task("slots"),{...task("two"),...other}]});
  for(const write of [["src/slots.ts"],["src"],["src/SLOTS.ts"],["../lib"],["/tmp/x"],["a/../bad"],["*"],[".git/config"],["a\\b"]]){
    assert.throws(()=>bad({write}),/path|overlap/);
  }
  assert.throws(()=>bad({read:["src/slots.ts"]}),/overlap/);
  assert.throws(()=>bad({id:"slots"}),/duplicate/);
  const dir=tmpRepo({});
  symlinkSync(tmpRepo({}),join(dir,"src"));
  assert.throws(()=>run(input,dir),/symlink/);
});

test("blocks employer exclusions including symlinks and linked worktrees",()=>{
  const root=tmpRepo({"company/demo/a":"test"});
  const home=tmpRepo({".config/ai-dev-kit/exclude":join(root,"company")});
  symlinkSync(join(root,"company/demo"),join(root,"alias"));
  assert.throws(()=>run(input,join(root,"alias"),home),/excluded/);
  const wt=tmpRepo({".git":"gitdir: "+join(root,"company/demo/.git/worktrees/wt")+"\n"});
  assert.throws(()=>run(input,wt,home),/excluded/);
});

test("validates scope, role, maximum fan-out and review-only duties",()=>{
  for(const change of [
    {phase:"inspect"}, {phase:"deploy"}, {revision:"latest"}, {jobs:[]},
    {jobs:[task("a"),task("b"),task("c")]}, {jobs:[task("a","unknown")]},
    {jobs:[task("id","security")]}, {jobs:[task("id","qa")]},
    {jobs:[{...task("a"),accept:" "}]}, {jobs:[{...task("a"),goal:"x".repeat(2000)}]},
    {jobs:[{...task("a"),write:[]}]}
  ])assert.throws(()=>run({...input,...change}),/Invalid/);
});

test("gate requires independent reports for the reviewed revision and explicit residual risk",()=>{
  const {cwd,revision}=repository();
  const gateRun=(data)=>run(data,cwd);
  const report=role=>({role,revision,status:"pass",evidence:"test log "+role,risk:"none observed",worker:role+"-1"});
  const gate={phase:"gate",revision,authors:["engineer"],risk:"release",required:[],reports:[report("qa"),report("security"),report("devops"),report("review")]};
  assert.deepEqual(gateRun(gate),{readyForLead:true,blocked:[]});
  for(const update of [{status:"blocked"},{status:"failed"},{revision:"b".repeat(40)},{evidence:""},{risk:""},{worker:"qa-1"}]){
    const result=gateRun({...gate,reports:[report("qa"),{...report("security"),...update},report("devops"),report("review")]});
    assert.equal(result.readyForLead,false);
    assert.ok(result.blocked.length);
  }
  for (const role of ["qa","review","security","devops"]) {
    assert.deepEqual(gateRun({...gate,reports:gate.reports.filter(r=>r.role!==role)}).blocked,[role+" missing"]);
  }
  assert.equal(gateRun({...gate,authors:["qa-1"]}).readyForLead,false);
  assert.throws(()=>gateRun({...gate,required:["bogus"]}),/Invalid/);
  assert.throws(()=>gateRun({...gate,reports:[...gate.reports,report("qa")]}),/duplicate/);
  assert.throws(()=>run(gate),/Git/);
  writeFileSync(join(cwd,"untracked.js"),"new logic");
  assert.throws(()=>gateRun(gate),/clean/);
});

test("demo is runnable without stdin and emits two separate backend arguments without writing",()=>{
  const cwd=tmpRepo({});
  const cmd = spawnSync(process.execPath,[path,"--demo"],{cwd,encoding:"utf8",input:""});
  assert.equal(cmd.status,0,cmd.stderr);
  assert.deepEqual(JSON.parse(cmd.stdout).map(v=>v.title),["backend / slot","backend / receipt"]);
  const empty=spawnSync(process.execPath,[path],{cwd,encoding:"utf8",input:""});
  assert.notEqual(empty.status,0);
  assert.match(empty.stderr,/stdin.*--demo/);
});

test("verification has a single named reviewer per role",()=>{
  const job={...task("one","qa"),write:[]};
  assert.throws(()=>run({...input,phase:"verify",jobs:[job,{...job,id:"two"}]}),/duplicate/);
});

test("standalone installed skill can plan outside the plugin directory",async()=>{
  const {cpSync}=await import("node:fs");
  const cwd=tmpRepo({});
  const scoped=join(cwd,"t3-lead");
  cpSync(join(path,"../.."),scoped,{recursive:true});
  const p=spawnSync(process.execPath,[join(scoped,"scripts/dispatch.mjs")],{cwd,encoding:"utf8",env:{...process.env,HOME:cwd},input:JSON.stringify(input)});
  assert.equal(p.status,0,p.stderr);
  assert.match(JSON.parse(p.stdout)[0].task,/slots/);
});

function repository(){
  const cwd = tmpRepo({});
  const git=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8",env:{...process.env,HOME:cwd,GIT_CONFIG_NOSYSTEM:"1"}}).trim();
  git("init","-q");
  const commit=()=>git("-c","user.name=Test","-c","user.email=test@example.invalid","commit","--allow-empty","-qm","fixture");
  commit();
  return {cwd,git,commit,revision:git("rev-parse","HEAD")};
}
function resume(cwd,ticket) {
  return JSON.parse(execFileSync(process.execPath,[path,"--resume",ticket],{cwd,encoding:"utf8",env:{...process.env,HOME:cwd}}));
}
const record=(revision)=>({phase:"handover",ticket:"booking-1",version:0,revision,provider:"codex",model:"gpt-6-luna",
  decision:"One owner per file",evidence:"Fixture test A",risk:"No mobile test",next:"Check receipt"});

test("alternate providers across parallel jobs, sessions and tickets without sharing another ticket's context",()=>{
  const {cwd,revision,git}=repository();
  const wave={...input,revision};
  assert.deepEqual(run(wave,cwd).map(x=>x.target.driverKind),["codex","antigravity"]);
  assert.equal(resume(cwd,"booking-1").version,0);
  run(record(revision),cwd);
  const state=resume(cwd,"booking-1");
  assert.equal(state.version,1);
  assert.equal(state.last.decision,"One owner per file");
  assert.equal(state.stale,false);
  const next=run(wave,cwd);
  assert.deepEqual(next.map(x=>x.target.driverKind),["antigravity","codex"]);
  assert.equal(next[0].target.model,"gemini-4-hydrogen");
  assert.doesNotMatch(JSON.stringify(next),/Fixture test A/);
  assert.equal(resume(cwd,"different").last,null);
  assert.throws(()=>run(record(revision),cwd),/version/);
  run({...record(revision),ticket:"different",version:1,provider:"antigravity",model:"gemini-4-hydrogen"},cwd);
  assert.equal(resume(cwd,"booking-1").last.evidence,"Fixture test A");
  assert.equal(run(wave,cwd)[0].target.driverKind,"codex");
  assert.equal(git("status","--porcelain"),"");
});

test("resume flags superseded evidence and refuses a mismatched revision or unrelated handover fields",()=>{
  const {cwd,revision,commit}=repository();
  assert.throws(()=>run({...record(revision),rawChat:"unrelated"},cwd),/rawChat/);
  assert.throws(()=>run({...record(revision),ticket:"../else"},cwd),/ticket/);
  run(record(revision),cwd);
  commit();
  assert.equal(resume(cwd,"booking-1").stale,true);
  assert.throws(()=>run({...input,revision},cwd),/HEAD/);
  assert.throws(()=>run({...record(revision),version:1},cwd),/HEAD/);
});


test("new tasks use reference-led UI polish and do not pull or activate extra kit dependencies by default",()=>{
  const doc=rel=>readFileSync(new URL("../"+rel,import.meta.url),"utf8");
  assert.doesNotMatch(doc("templates/AGENTS.md"),/and pull/);
  assert.doesNotMatch(doc("skills/dev-kit/SKILL.md"),/and pull/);
  assert.doesNotMatch(doc("skills/adopt/SKILL.md"),/ponytail/);
  assert.match(doc("skills/adopt/SKILL.md"),/unslop/);
});

test("verification of release candidates needs the current clean tree",()=>{
  const {cwd,revision}=repository();
  writeFileSync(join(cwd,"outstanding.ts"),"change");
  const verify={revision,phase:"verify",jobs:[{...task("code","review"),write:[]}]};
  assert.throws(()=>run(verify,cwd),/clean/);
});

test("every worker role has a compact GitHub-referenced playbook injected without bloating briefs",()=>{
  const roles=["backend","database","frontend","review","qa","security","devops"];
  for(const role of roles){
    const raw=readFileSync(new URL(`../skills/t3-lead/references/workers/${role}.md`,import.meta.url),"utf8");
    const lines=raw.trimEnd().split("\n").length;
    assert.doesNotMatch(raw,/^---\n/,`${role}.md must not be a registered skill with frontmatter`);
    assert.ok(lines>=25 && lines<=45,`${role}.md is ${lines} lines, expected 25-45`);
    for(const heading of ["## Invoke only when relevant","## Anti-failure checklist","## Output contract","## GitHub references"]){
      assert.ok(raw.includes(heading),`${role}.md missing ${heading}`);
    }
    assert.match(raw,/https:\/\/github\.com\//,`${role}.md must cite verified GitHub references`);
  }
  const [backendPacket]=run({...input,jobs:[task("slots","backend")]});
  assert.match(backendPacket.task,/Role playbook:/);
  assert.match(backendPacket.task,/## Anti-failure checklist/);
  assert.doesNotMatch(backendPacket.task,/## GitHub references/);
  const [reviewPacket]=run({...input,phase:"verify",jobs:[{...task("code","review"),write:[]}]});
  assert.match(reviewPacket.task,/full definition of every referenced schema, helper, or callee/i);
  assert.doesNotMatch(reviewPacket.task,/## GitHub references/);
});

test("build workers must open a PR with task-aligned message and never self-merge; readers stay read-only",()=>{
  const [buildPacket]=run({...input,baseBranch:"feat/prj-21",jobs:[task("slots","backend")]});
  assert.match(buildPacket.task,/PR/i);
  assert.match(buildPacket.task,/feat\/prj-21/);
  assert.match(buildPacket.task,/never push directly to main|never self-merge/i);
  assert.match(buildPacket.task,/PR\/commit message/i);
  assert.match(buildPacket.task,/no git remote/i);
  assert.throws(()=>run({...input,baseBranch:"../bad",jobs:[task("slots","backend")]}),/baseBranch/);
  assert.throws(()=>run({...input,baseBranch:"-bad",jobs:[task("slots","backend")]}),/baseBranch/);
  assert.throws(()=>run({...input,phase:"verify",baseBranch:"feat/x",jobs:[{...task("qa","qa"),write:[]}]}),/baseBranch/);
  const [readPacket]=run({...input,phase:"inspect",jobs:[{...task("slots","backend"),write:[]}]});
  assert.doesNotMatch(readPacket.task,/open a PR/i);
  for(const role of ["backend","frontend","database"]){
    const raw=readFileSync(new URL(`../skills/t3-lead/references/workers/${role}.md`,import.meta.url),"utf8");
    assert.match(raw,/PR/i,`${role}.md must specify PR handoff`);
    assert.match(raw,/self-merge|merge your own/i,`${role}.md must forbid self-merge`);
  }
  const skill=readFileSync(new URL("../skills/t3-lead/SKILL.md",import.meta.url),"utf8");
  assert.match(skill,/auto-merge/i);
  assert.match(skill,/forced stop/i);
  const adr=readFileSync(new URL("../docs/adr/0004-worker-pr-and-lead-merge.md",import.meta.url),"utf8");
  assert.match(adr,/auto-merge/i);
  assert.match(adr,/CI\/CD/i);
});
