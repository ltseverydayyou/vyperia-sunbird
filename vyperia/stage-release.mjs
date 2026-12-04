import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { crc32 } from "node:zlib";
import { spawnSync } from "node:child_process";
import { buildNative } from "./native-port.mjs";

const [build, components, output = "vyperia/dist/release"] = process.argv.slice(2);
if (!build || !components) {
  throw new Error("Usage: node vyperia/stage-release.mjs <Rust release dir> <components dir> [output dir]");
}
const out = resolve(output);
const dir = join(out, "plugins");
const dll = readFileSync(join(build, "phoenix.dll"));
const exe = readFileSync(join(build, "phoenix-inject.exe"));
const pin = readFileSync(join(components, "pin-dms.wasm"));
const loader = dll.toString("latin1").match(/phoenix-version:([\w.-]+);/)?.[1];
const magic = Buffer.from([0, 97, 115, 109, 13, 0, 1, 0]);
if (!loader || dll.subarray(0, 2).toString() !== "MZ" || exe.subarray(0, 2).toString() !== "MZ"
  || !pin.subarray(0, 8).equals(magic)) {
  throw new Error("Invalid runtime, launcher or PinDMs component");
}
if (existsSync(out)) throw new Error("Release output already exists; choose a fresh directory");
mkdirSync(dir, { recursive: true });

const bin = "phoenix-windows-x86_64.dll", launcher = "sunbird-windows-x86_64.exe";
writeFileSync(join(dir, bin), dll);
writeFileSync(join(dir, launcher), exe);
writeFileSync(join(dir, "PinDMs.wasm"), pin);
const valid = readFileSync(join(components, "valid-user.wasm"));
if (!valid.subarray(0, 8).equals(magic)) throw new Error("Invalid ValidUser component");
writeFileSync(join(dir, "valid-user.wasm"), valid);
const art = new URL("./platform-art/", import.meta.url);
const artOut = join(dir, "platform-art");
mkdirSync(artOut);
for (const name of readdirSync(art).filter(name => name.endsWith(".png"))) {
  copyFileSync(new URL(name, art), join(artOut, name));
}

const built = spawnSync(process.execPath, ["vyperia/build.mjs", dir], { stdio: "inherit" });
if (built.status !== 0) throw new Error("Plugin build failed");
const native = buildNative(components, dir);
const plugins = {}, index = [...native.rows];
for (const file of readdirSync(dir).filter(name => /^vyperia-.*\.js$/.test(name))) {
  const name = file.slice(0, -3);
  if (Object.hasOwn(native.plugins, name)) throw new Error("Duplicate port " + name);
  const bytes = readFileSync(join(dir, file));
  const description = bytes.toString("utf8").match(/^\/\/ @description (.+)\r?$/m)?.[1]?.trim();
  if (!description) throw new Error("Missing plugin description: " + name);
  plugins[name] = crc32(bytes);
  index.push({ name, description });
}
index.sort((a, b) => a.name.localeCompare(b.name));

const manifest = {
  loader,
  loader_crcs: { [bin]: crc32(dll) },
  launcher_crcs: { [launcher]: crc32(exe) },
  plugins,
  wasm_plugins: { PinDMs: crc32(pin), "valid-user": crc32(valid), ...native.plugins },
};
writeFileSync(join(dir, "index.json"), JSON.stringify(index, null, 2) + "\n");
writeFileSync(join(out, "version.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("Staged " + loader + " with " + index.length + " plugins at " + out);
