import { syncPages } from "./sync-github-pages.mjs";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative } from "node:path";
import { createHash } from "node:crypto";
import { manifest, verifyPlatformFeed } from "./platform-feed.mjs";
const [version, stage] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? "") || !stage) throw new Error("Usage: node vyperia/publish-windows-hotfix.mjs <current release> <Windows stage>");
const src = resolve(stage);
const target = "windows-x86_64";
const loader = "phoenix-windows-x86_64.dll", launcher = "sunbird-windows-x86_64.exe";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const read = p => JSON.parse(readFileSync(p, "utf8"));
const write = (p, obj) => writeFileSync(p, JSON.stringify(obj, null, 2) + "\n");
const tmp = mkdtempSync(join(tmpdir(), "sunbird-windows-hotfix-"));
const git = (...args) => execFileSync("git", args, {cwd:tmp, encoding:"utf8", stdio:["ignore","pipe","inherit"]}).trim();
try {
  git("-c", "core.autocrlf=false", "clone", "--depth", "1", "--single-branch", "--branch", "catalog-pages", "https://github.com/ltseverydayyou/vyperia-sunbird.git", ".");
  git("config","core.autocrlf","false");
  if (readFileSync(join(tmp,"current"),"utf8").trim() !== version) throw new Error("Only the current release may be replaced");
  const dest = join(tmp,"releases",version);
  const win = join(dest,"platforms",target);
  const android = join(dest,"platforms","android-arm64");
  verifyPlatformFeed(win,target,version);
  verifyPlatformFeed(android,"android-arm64",version);
  const before = read(join(win,"version.json"));
  const catalog = read(join(win,"plugins","index.json"));
  const stagedCatalog = read(join(src,"plugins","index.json"));
  if (JSON.stringify(catalog) !== JSON.stringify(stagedCatalog)) throw new Error("Windows catalog differs; use a full release");
  for (const asset of Object.keys(before.sha256)) {
    if ([loader,launcher].includes(asset)) continue;
    if (sha(readFileSync(join(src,"plugins",asset))) !== before.sha256[asset]) throw new Error("Unexpected changed plugin "+asset);
  }
  for (const asset of [loader,launcher]) {
    const file = join(src,"plugins",asset);
    if (readFileSync(file).subarray(0,2).toString() !== "MZ") throw new Error("Invalid PE "+asset);
    copyFileSync(file,join(win,"plugins",asset));
    copyFileSync(file,join(dest,"plugins",asset));
  }
  const next = manifest(target,version,win,catalog,loader,launcher,{PinDMs:"wasm","valid-user":"wasm"});
  if (next.loader <= before.loader) throw new Error("New runtime version must advance: "+next.loader+" <= "+before.loader);
  write(join(win,"version.json"),next);
  const legacy = read(join(dest,"version.json"));
  legacy.loader = next.loader;
  legacy.loader_crcs = next.loader_crcs;
  legacy.launcher_crcs = next.launcher_crcs;
  legacy.sha256 = next.sha256;
  write(join(dest,"version.json"),legacy);
  verifyPlatformFeed(win,target,version);
  verifyPlatformFeed(android,"android-arm64",version);
  const changed = git("diff","--name-only").split(/\r?\n/).filter(Boolean);
  const allowed = ["plugins/"+loader,"plugins/"+launcher,"version.json","platforms/"+target+"/plugins/"+loader,"platforms/"+target+"/plugins/"+launcher,"platforms/"+target+"/version.json"].map(p=>"releases/"+version+"/"+p);
  if (!changed.length || changed.some(p=>!allowed.includes(p))) throw new Error("Unexpected Pages changes: "+changed.join(", "));
  git("add","--all");
  git("commit","-m","pages: refresh Windows "+version+" launcher/runtime update");
  git("push","origin","catalog-pages");
  console.log(JSON.stringify({commit:git("rev-parse","HEAD"),loader:next.loader,sha256:next.sha256[loader],launcherSha256:next.sha256[launcher],changed}));
  syncPages(tmp);
} finally { rmSync(tmp,{recursive:true,force:true}); }
