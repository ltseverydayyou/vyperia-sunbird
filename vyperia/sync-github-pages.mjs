import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLATFORMS, verifyPlatformFeed } from "./platform-feed.mjs";

export function syncPages(catalog) {
  const version = readFileSync(join(catalog, "current"), "utf8").trim();
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Invalid current version");
  const source = join(catalog, "releases", version);
  for (const target of PLATFORMS) verifyPlatformFeed(join(source, "platforms", target), target, version);
  const remote = "https://github.com/ltseverydayyou/vyperia-sunbird.git";
  const dest = mkdtempSync(join(tmpdir(), "sunbird-github-"));
  const git = (...args) => execFileSync("git", ["-c", "core.autocrlf=false", ...args],
    { cwd: dest, encoding: "utf8", stdio: ["ignore","pipe","inherit"] }).trim();
  try {
    git("clone", "--depth", "1", "--single-branch", "--branch", "gh-pages", remote, ".");
    const sha = execFileSync("git", ["-C", catalog, "rev-parse", "HEAD"], { encoding:"utf8" }).trim();
    if (git("ls-remote", remote, "refs/heads/catalog-pages").split(/\s+/)[0] !== sha)
      throw new Error("Remote catalog changed during publication");
    for (const part of ["plugins","platforms","discord.json","version.json"]) {
      rmSync(join(dest, part), { recursive:true, force:true });
      cpSync(join(source, part), join(dest, part), { recursive:true });
    }
    cpSync(source, join(dest, "releases", version), { recursive:true });
    writeFileSync(join(dest, ".nojekyll"), "");
    writeFileSync(join(dest, "_pages-deployment.json"), JSON.stringify({
      project:"ltseverydayyou/vyperia-sunbird", ref:"catalog-pages", commit:sha, publisher:"github", deployed_at:new Date().toISOString()
    }, null, 2)+"\n");
    git("add", "--all");
    git("commit", "-m", "Publish Sunbird " + version + " on GitHub Pages");
    git("push", "origin", "HEAD:gh-pages");
  } finally { rmSync(dest, {recursive:true, force:true}); }
}
