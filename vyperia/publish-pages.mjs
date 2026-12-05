import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { crc32 } from "node:zlib";
import { PLATFORMS, verifyPlatformFeed } from "./platform-feed.mjs";

const [version, stage] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? "") || !stage) throw new Error("Usage: node vyperia/publish-pages.mjs <version> <stage>");
const src = resolve(stage);
const manifest = JSON.parse(readFileSync(join(src, "version.json")));
const index = JSON.parse(readFileSync(join(src, "plugins/index.json")));
for (const target of PLATFORMS) verifyPlatformFeed(join(src, "platforms", target), target, version);
const names = new Set();
for (const row of index) {
  if (!/^[a-zA-Z0-9_-]+$/.test(row.name) || names.has(row.name) || !row.description) throw new Error("Invalid index row: " + row.name);
  names.add(row.name);
  const map = row.format === "wasm" ? manifest.wasm_plugins : manifest.plugins;
  if (!Object.hasOwn(map, row.name)) throw new Error("Missing checksum: " + row.name);
}
for (const [map, ext] of [[manifest.plugins, ".js"], [manifest.wasm_plugins, ".wasm"], [manifest.loader_crcs, ""], [manifest.launcher_crcs, ""]]) {
  for (const [name, crc] of Object.entries(map)) {
    if (!/^[a-zA-Z0-9_.-]+$/.test(name) || name.includes("..")) throw new Error("Invalid asset name");
    if (crc32(readFileSync(join(src, "plugins", name + ext))) !== crc) throw new Error("CRC mismatch: " + name);
    if (ext && !["PinDMs", "valid-user"].includes(name) && !names.has(name)) throw new Error("Unlisted plugin: " + name);
  }
}
const remote = "https://gitlab.com/ltseverydayyou/vyperia-sunbird.git";
const tmp = mkdtempSync(join(tmpdir(), "sunbird-pages-"));
const git = (...args) => execFileSync("git", args, { cwd: tmp, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
try {
  const branch = "catalog-pages";
  if (git("ls-remote", "--heads", remote, branch)) {
    git("-c", "core.autocrlf=false", "clone", "--depth", "1", "--single-branch", "--branch", branch, remote, ".");
  } else {
    git("init", "-b", branch);
    git("remote", "add", "origin", remote);
  }
  git("config", "core.autocrlf", "false");
  const dest = join(tmp, "releases", version);
  if (existsSync(dest)) {
    if (readFileSync(join(tmp, "current"), "utf8").trim() !== version) throw new Error("Cannot replace a historical release: " + version);
    for (const entry of readdirSync(src, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())) {
      const file = join(entry.parentPath, entry.name);
      const target = join(dest, file.slice(src.length + 1));
      if (!existsSync(target) || !readFileSync(file).equals(readFileSync(target))) throw new Error("Pages version already exists with different assets: " + version);
    }
    console.log("Pages branch already contains " + version);
  } else {
  mkdirSync(dest, { recursive: true });
  cpSync(src, dest, { recursive: true });
  const discord = join(process.cwd(), "web", "discord.json");
  cpSync(discord, join(dest, "discord.json"));
  writeFileSync(join(tmp, "current"), version + "\n");
  writeFileSync(join(tmp, ".gitlab-ci.yml"), `deploy-pages:
  image: alpine:3.20
  script:
    - mkdir -p public
    - cp -R releases public/
    - cp -R "releases/$(cat current)/." public/
    - printf '<!doctype html><meta charset="utf-8"><title>Vyperia Sunbird</title><a href="plugins/index.json">Plugin catalog</a> | <a href="plugins/sunbird-windows-x86_64.exe">Windows launcher</a>' > public/index.html
    - test -s public/platforms/windows-x86_64/version.json
    - test -s public/platforms/android-arm64/version.json
    - test -s public/plugins/index.json
  pages: true
  artifacts:
    expire_in: never
    paths: [public]
  rules:
    - if: '$CI_COMMIT_BRANCH == "catalog-pages"'
`);
  writeFileSync(join(tmp, ".gitattributes"), "* -text\n");
  git("add", "--all");
  git("commit", "-m", "pages: publish " + version);
  git("push", "origin", branch);
  console.log("Published Pages branch " + version + " (" + index.length + " listed plugins), commit " + git("rev-parse", "HEAD"));
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
