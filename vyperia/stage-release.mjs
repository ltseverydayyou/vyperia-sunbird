import { mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { crc32 } from "node:zlib";
import { spawnSync } from "node:child_process";

const [build, pin, output = "vyperia/dist/release"] = process.argv.slice(2);
if (!build || !pin) throw new Error("Usage: node vyperia/stage-release.mjs <Rust release dir> <PinDMs.wasm> [output dir]");
const out = resolve(output);
const dir = join(out, "plugins");
const dll = readFileSync(join(build, "phoenix.dll"));
const exe = readFileSync(join(build, "phoenix-inject.exe"));
const wasm = readFileSync(pin);
const loader = dll.toString("latin1").match(/phoenix-version:([\w.-]+);/)?.[1];
if (!loader || dll.subarray(0, 2).toString() !== "MZ" || exe.subarray(0, 2).toString() !== "MZ" || !wasm.subarray(0, 4).equals(Buffer.from([0,97,115,109]))) throw new Error("Invalid runtime, launcher or PinDMs component");
if (existsSync(out)) throw new Error("Release output already exists; choose a fresh directory");
mkdirSync(dir, { recursive: true });

const bin = "phoenix-windows-x86_64.dll", launcher = "sunbird-windows-x86_64.exe";
writeFileSync(join(dir, bin), dll);
writeFileSync(join(dir, launcher), exe);
writeFileSync(join(dir, "PinDMs.wasm"), wasm);
const art = new URL("./platform-art/", import.meta.url);
const artOut = join(dir, "platform-art");
mkdirSync(artOut);
for (const name of readdirSync(art).filter(name => name.endsWith(".png"))) {
  copyFileSync(new URL(name, art), join(artOut, name));
}

const built = spawnSync(process.execPath, ["vyperia/build.mjs", dir], { stdio: "inherit" });
if (built.status !== 0) throw new Error("Plugin build failed");
const plugins = {}, index = [];
for (const file of readdirSync(dir).filter(name => /^vyperia-.*\.js$/.test(name)).sort()) {
  const name = file.slice(0, -3);
  const bytes = readFileSync(join(dir, file));
  const description = bytes.toString("utf8").match(/^\/\/ @description (.+)\r?$/m)?.[1]?.trim();
  if (!description) throw new Error("Missing plugin description: " + name);
  plugins[name] = crc32(bytes);
  index.push({ name, description });
}
index.push({ name: "PinDMs", description: "Native pinned DM buttons, categories and persistent conversation shortcuts for Phoenix", format: "wasm" });
const manifest = {
  loader,
  loader_crcs: { [bin]: crc32(dll) },
  launcher_crcs: { [launcher]: crc32(exe) },
  plugins,
  wasm_plugins: { PinDMs: crc32(wasm) }
};
writeFileSync(join(dir, "index.json"), JSON.stringify(index, null, 2) + "\n");
writeFileSync(join(out, "version.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("Staged " + loader + " with " + index.length + " plugins at " + out);
