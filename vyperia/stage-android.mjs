import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { buildNative } from "./native-port.mjs";
import { load } from "./source.mjs";

const [components, build, patcher, splits, output] = process.argv.slice(2);
if (!output) throw new Error("Usage: node vyperia/stage-android.mjs <components> <Android release dir> <patcher.exe> <splits> <new output dir>");
const out = resolve(output);
if (existsSync(out)) throw new Error("Choose a fresh output directory");
const dir = join(out, "plugins");
mkdirSync(dir, { recursive: true });
function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: "inherit" });
  if (result.status !== 0) throw new Error("Failed: " + cmd + " (" + (result.error ?? result.status) + ")");
}
run(process.execPath, ["vyperia/build.mjs", dir]);
const native = load("native-ports.json");
native["message-click-actions"] = { ...load("ports.json")["message-click-actions"], component: "taptap" };
const nativeBuild = buildNative(components, dir, native);
rmSync(join(dir, "vyperia-message-click-actions.js"));
const catalog = [...nativeBuild.rows];
for (const name of readdirSync(dir).filter(name => /^vyperia-.*\.js$/.test(name))) {
  const bundle = readFileSync(join(dir, name), "utf8");
  const description = bundle.match(/^\/\/ @description (.+)\r?$/m)?.[1]?.trim();
  if (!description) throw new Error("Missing plugin description: " + name);
  catalog.push({ name: name.slice(0, -3), description, format: "js" });
}
catalog.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(join(dir, "index.json"), JSON.stringify(catalog, null, 2) + "\n");
const files = readdirSync(dir).filter(name => /^vyperia-.*\.(js|wasm)$/.test(name)).sort();
const expected = new Set([...Object.keys(load("ports.json")), ...Object.keys(load("native-ports.json"))].map(name => "vyperia-" + name));
if (files.length !== expected.size || files.some(name => !expected.delete(name.replace(/\.(js|wasm)$/, ""))) || expected.size) throw new Error("Catalog mismatch");
const names = ["base", "config.arm64_v8a", "config.xxhdpi", "config.en"];
const pinned = JSON.parse(readFileSync("web/discord.json")).android;
const apk = join(out, "Vyperia-Sunbird-Android-arm64.apk");
const splitPaths = names.map(name => {
  const path = join(splits, name + ".apk");
  const actual = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (actual !== pinned.splits[name].sha256) throw new Error("Input APK hash mismatch: " + name);
  return path;
});
run(patcher, ["--check-host", splitPaths[0]]);
run(patcher, [
  "--merge", "--out", apk, "--package", "com.discord.phoenix", "--label", "Vyperia Sunbird",
  "--loader", join(build, "libphoenix.so"), "--lib", join(build, "libshadowhook_nothing.so"),
  ...files.flatMap(name => ["--plugin", join(dir, name)]), ...splitPaths,
]);
const signer = process.env.VYPERIA_APKSIGNER_JAR;
if (!signer || !existsSync(signer)) throw new Error("Set VYPERIA_APKSIGNER_JAR to the Android SDK apksigner.jar before packaging");
const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", "java.exe") : "java";
const signed = join(out, "verified.apk");
run(java, ["-jar", signer, "sign", "--key", "crates/patcher/keys/phoenix.pk8",
  "--cert", "crates/patcher/keys/phoenix.der", "--v1-signing-enabled", "false",
  "--v2-signing-enabled", "true", "--v3-signing-enabled", "true", "--out", signed, apk]);
run(java, ["-jar", signer, "verify", "--verbose", signed]);
rmSync(apk);
renameSync(signed, apk);
const report = {
  package: "com.discord.phoenix", label: "Vyperia Sunbird", architecture: "arm64-v8a",
  phoenixVersion: pinned.versionName, versionCode: pinned.versionCode, plugins: files,
  signing: "Phoenix test identity, apksigner v2/v3 without legacy rotation lineage",
  loaderSha256: createHash("sha256").update(readFileSync(join(build, "libphoenix.so"))).digest("hex"),
  sha256: createHash("sha256").update(readFileSync(apk)).digest("hex"),
};
writeFileSync(join(out, "build-info.json"), JSON.stringify(report, null, 2) + "\n");
console.log("Staged " + files.length + " plugins and APK: " + apk + "\nSHA-256 " + report.sha256);
