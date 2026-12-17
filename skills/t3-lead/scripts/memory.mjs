import { execFileSync } from "node:child_process";
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { excludeFile, isExcluded, readExcludes } from "./exclude.mjs";

const git = (...args) => execFileSync("git", args, {encoding:"utf8"}).trim();
const id = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const providers = ["codex","antigravity"];

function location() {
  const common = git("rev-parse","--path-format=absolute","--git-common-dir");
  if (isExcluded(common,readExcludes(excludeFile()))) throw Error("Repository excluded");
  const dir = join(common,"ai-dev-kit-handover");
  if (lstatSync(dir,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error("Unexpected memory symlink");
  return dir;
}

export function checkHead(revision,phase) {
  if (phase==="gate" && !existsSync(".git")) throw Error("A Git candidate is required");
  if (existsSync(".git") && ["build","verify","gate"].includes(phase) &&
      git("status","--porcelain","--untracked-files=normal","--",".",":(exclude)**/.DS_Store")) {
    throw Error("Use a clean committed candidate for "+phase);
  }
  if (existsSync(".git") && git("rev-parse","HEAD")!==revision) throw Error("Revision does not match HEAD");
}

export function resume(ticket) {
  if (typeof ticket!=="string" || !id.test(ticket)) throw Error("Invalid ticket");
  const dir = location();
  const files = existsSync(dir) ? readdirSync(dir).filter(f=>/^\d{10}\.json$/.test(f)).sort().reverse() : [];
  let last = null, nextProvider = "codex";
  for (const file of files) {
    const path = join(dir,file);
    if (!lstatSync(path).isFile()) throw Error("Unexpected handover file");
    const entry = JSON.parse(readFileSync(path,"utf8"));
    if (file===files[0]) nextProvider = entry.provider==="codex" ? "antigravity" : "codex";
    if (entry.ticket===ticket) {
      last=entry;
      break;
    }
  }
  return {version:files.length ? Number(files[0].slice(0,10)) : 0,nextProvider,last,stale:!!last && last.revision!==git("rev-parse","HEAD")};
}

export function record(entry) {
  const state = resume(entry.ticket);
  if (state.version!==entry.version) throw Error("Stale handover version. Resume again.");
  if (!providers.includes(entry.provider)) throw Error("Unknown provider");
  for (const key of ["model","decision","evidence","risk","next"]) {
    const value = entry[key];
    if (typeof value!=="string" || !value.trim() || value.length>500) throw Error("Invalid handover "+key);
  }
  const dir = location();
  mkdirSync(dir,{recursive:true,mode:0o700});
  const version = entry.version + 1;
  const dest = join(dir,String(version).padStart(10,"0")+".json");
  const tmp = join(dir,randomUUID()+".tmp");
  const data = {...entry,version,recordedAt:new Date().toISOString()};
  writeFileSync(tmp,JSON.stringify(data)+"\n",{mode:0o600,flag:"wx"});
  try {
    linkSync(tmp,dest);
  } finally {
    unlinkSync(tmp);
  }
  return {version,nextProvider:entry.provider==="codex"?"antigravity":"codex"};
}
