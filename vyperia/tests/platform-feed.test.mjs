import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { manifest, verifyPlatformFeed } from "../platform-feed.mjs";

const component = Buffer.from([0, 97, 115, 109, 13, 0, 1, 0, 2]);
const runtime = "2026.12.05.1600-abc1234";
const windowLoader = "phoenix-windows-x86_64.dll";
const androidLoader = "libphoenix-android-arm64.so";
const launcher = "sunbird-windows-x86_64.exe";
const release = "0.1.7";
const name = "vyperia-example";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("scoped platform stages require the right loader and plugin format", () => {
  const temp = mkdtempSync(join(tmpdir(), "vyperia-platform-test-"));
  try {
    const win = join(temp, "windows");
    const android = join(temp, "android");
    mkdirSync(join(win, "plugins"), { recursive: true });
    mkdirSync(join(android, "plugins"), { recursive: true });
    const asset = (dir, file, bytes) => writeFileSync(join(dir, "plugins", file), bytes);
    const androidElf = Buffer.alloc(20);
    Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1]).copy(androidElf);
    androidElf.writeUInt16LE(183, 18);
    asset(win, windowLoader, "MZ phoenix-version:" + runtime + ";");
    asset(win, launcher, "MZ");
    asset(win, name + ".js", "// Windows");
    asset(android, androidLoader, Buffer.concat([androidElf, Buffer.from("phoenix-version:" + runtime + ";")]));
    asset(android, name + ".wasm", component);
    const winIndex = [{ name, description: "Port", format: "js" }];
    const androidIndex = [{ name, description: "Port", format: "wasm" }];
    const w = manifest("windows-x86_64", release, win, winIndex, windowLoader, launcher);
    const a = manifest("android-arm64", release, android, androidIndex, androidLoader);
    assert.deepEqual(Object.keys(w.plugins), [name]);
    assert.deepEqual(Object.keys(a.wasm_plugins), [name]);
    assert.equal(a.sha256[name + ".js"], undefined);
    assert.equal(a.sha256[launcher], undefined);
    assert.equal(a.sha256[name + ".wasm"], sha(component));
    assert.equal(a.min_runtime[name], runtime);
    assert.throws(() => manifest("android-arm64", release, win, winIndex, windowLoader), /ARM64 ELF/);
    assert.throws(() => manifest("android-arm64", "0.1.7/../0.1.6", android, androidIndex, androidLoader));
    assert.throws(() => manifest("android-arm64", release, android, [...androidIndex, ...androidIndex], androidLoader), /Duplicate/);

    asset(android, "index.json", JSON.stringify(androidIndex));
    writeFileSync(join(android, "version.json"), JSON.stringify(a));
    verifyPlatformFeed(android, "android-arm64", release);
    asset(android, name + ".wasm", Buffer.concat([component, Buffer.from("wrong")]));
    assert.throws(() => verifyPlatformFeed(android, "android-arm64", release), /checksums/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
