import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { crc32 } from "node:zlib";

export const PLATFORMS = ["windows-x86_64", "android-arm64"];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const safe = name => /^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(name);
const read = file => JSON.parse(readFileSync(file, "utf8"));
const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + "\n");

export function manifest(target, release, root, catalog, loaderAsset, launcherAsset, legacy = {}) {
  if (!PLATFORMS.includes(target) || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(release)) {
    throw new Error("Invalid target or release");
  }
  const bytes = asset => {
    if (!safe(asset)) throw new Error("Invalid asset name: " + asset);
    return readFileSync(join(root, "plugins", asset));
  };
  const loaderBytes = bytes(loaderAsset);
  const loader = loaderBytes.toString("latin1").match(/phoenix-version:([\w.-]+);/)?.[1];
  if (!loader) throw new Error("No embedded runtime version for " + target);
  if (target === "android-arm64") {
    if (loaderBytes.subarray(0, 4).toString("hex") !== "7f454c46"
        || loaderBytes[4] !== 2 || loaderBytes[5] !== 1 || loaderBytes.readUInt16LE(18) !== 183) {
      throw new Error("Android feed requires an ARM64 ELF loader");
    }
  } else if (loaderBytes.subarray(0, 2).toString() !== "MZ") {
    throw new Error("Windows feed requires a PE loader");
  }
  const result = {
    target, release, loader,
    loader_crcs: { [loaderAsset]: crc32(loaderBytes) },
    launcher_crcs: {},
    plugins: {},
    wasm_plugins: {},
    min_runtime: {},
    sha256: { [loaderAsset]: sha(loaderBytes) },
    catalog,
  };
  const add = (name, ext) => {
    if (Object.hasOwn(result.min_runtime, name)) throw new Error("Duplicate plugin " + name);
    const file = name + "." + ext;
    const bundle = bytes(file);
    const wasm = bundle.subarray(0, 8).toString("hex") === "0061736d0d000100";
    if (wasm !== (ext === "wasm")) throw new Error("Unexpected bundle format: " + file);
    result[wasm ? "wasm_plugins" : "plugins"][name] = crc32(bundle);
    result.min_runtime[name] = loader;
    result.sha256[file] = sha(bundle);
  };
  for (const row of catalog) {
    if (!row.description || !["js", "wasm", undefined].includes(row.format)) {
      throw new Error("Invalid catalog row: " + row.name);
    }
    add(row.name, row.format ?? "js");
  }
  for (const [name, ext] of Object.entries(legacy)) add(name, ext);
  if (launcherAsset) {
    const launcher = bytes(launcherAsset);
    if (launcher.subarray(0, 2).toString() !== "MZ") throw new Error("Invalid Windows launcher");
    result.launcher_crcs[launcherAsset] = crc32(launcher);
    result.sha256[launcherAsset] = sha(launcher);
  }
  return result;
}

export function verifyPlatformFeed(root, target, release) {
  const data = read(join(root, "version.json"));
  if (data.target !== target || data.release !== release || !data.catalog.length) {
    throw new Error("Invalid staged platform manifest for " + target);
  }
  const list = read(join(root, "plugins/index.json"));
  if (JSON.stringify(list) !== JSON.stringify(data.catalog)) throw new Error("Catalog mismatch: " + target);
  const windows = target === "windows-x86_64";
  const expectedLoader = windows ? "phoenix-windows-x86_64.dll" : "libphoenix-android-arm64.so";
  const legacy = windows ? { PinDMs: "wasm", "valid-user": "wasm" } : {};
  const expected = manifest(target, release, root, list, expectedLoader,
    windows ? "sunbird-windows-x86_64.exe" : undefined, legacy);
  if (JSON.stringify(data) !== JSON.stringify(expected)) throw new Error("Platform checksums or requirements differ: " + target);
}

function androidCatalog(android) {
  const report = read(join(android, "build-info.json"));
  if (report.package !== "com.discord.phoenix" || report.architecture !== "arm64-v8a") {
    throw new Error("Unexpected Android build");
  }
  const limits = read(new URL("./android-limits.json", import.meta.url));
  const ports = read(join(android, "plugins/index.json"));
  const files = ports.map(row => row.name + "." + (row.format ?? "js")).sort();
  if (JSON.stringify(files) !== JSON.stringify([...report.plugins].sort())) {
    throw new Error("Android catalog differs from APK bundle inventory");
  }
  return ports.filter(row => !Object.hasOwn(limits, row.name));
}

function stage(release, windows, android, androidBuild, folder) {
  if (![release, windows, android, androidBuild, folder].every(Boolean)) {
    throw new Error("Usage: node vyperia/platform-feed.mjs <release> <Windows stage> <Android stage> <Android build dir> <new output dir>");
  }
  const root = resolve(folder);
  if (existsSync(root)) throw new Error("Choose a fresh Pages stage");
  const windowsTarget = "windows-x86_64";
  const androidTarget = "android-arm64";
  const win = join(root, "platforms", windowsTarget);
  const phone = join(root, "platforms", androidTarget);
  const phoneAssets = join(phone, "plugins");
  const phoneList = androidCatalog(android);
  const winList = read(join(windows, "plugins/index.json"));
  mkdirSync(phoneAssets, { recursive: true });
  cpSync(join(windows, "plugins"), join(win, "plugins"), { recursive: true });
  for (const row of phoneList) {
    const file = row.name + "." + (row.format ?? "js");
    if (!safe(file)) throw new Error("Invalid plugin filename");
    copyFileSync(join(android, "plugins", file), join(phoneAssets, file));
  }
  const androidLoader = join(androidBuild, "libphoenix.so");
  if (sha(readFileSync(androidLoader)) !== read(join(android, "build-info.json")).loaderSha256) {
    throw new Error("Android loader differs from the verified APK build");
  }
  copyFileSync(androidLoader, join(phoneAssets, "libphoenix-android-arm64.so"));
  write(join(phoneAssets, "index.json"), phoneList);
  write(join(win, "version.json"), manifest(windowsTarget, release, win, winList,
    "phoenix-windows-x86_64.dll", "sunbird-windows-x86_64.exe", { PinDMs: "wasm", "valid-user": "wasm" }));
  write(join(phone, "version.json"), manifest(androidTarget, release, phone, phoneList,
    "libphoenix-android-arm64.so"));
  for (const target of PLATFORMS) verifyPlatformFeed(join(root, "platforms", target), target, release);

  cpSync(join(windows, "plugins"), join(root, "plugins"), { recursive: true });
  const old = read(join(windows, "version.json"));
  old.sha256 = read(join(win, "version.json")).sha256;
  write(join(root, "version.json"), old);
  console.log("Verified " + winList.length + " Windows and " + phoneList.length + " Android catalog entries");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  stage(...process.argv.slice(2));
}
