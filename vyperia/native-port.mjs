import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { description, load } from "./source.mjs";

const magic = Buffer.from([0, 97, 115, 109, 13, 0, 1, 0]);
const coreMagic = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
const sectionName = "sunbird:manifest";

function readSize(bytes, at, end = bytes.length) {
  let value = 0;
  for (let shift = 0; shift < 35 && at < end; shift += 7) {
    const byte = bytes[at++];
    value += (byte & 127) * 2 ** shift;
    if (!(byte & 128) && value <= 0xffffffff) return { value, at };
  }
  throw new Error("Invalid WebAssembly size");
}

function size(value) {
  const bytes = [];
  while (value > 127) {
    bytes.push((value & 127) | 128);
    value = Math.floor(value / 128);
  }
  bytes.push(value);
  return Buffer.from(bytes);
}

function manifest(bytes) {
  const component = bytes.subarray(0, 8).equals(magic);
  if (!component && !bytes.subarray(0, 8).equals(coreMagic)) return;
  for (let at = 8; at < bytes.length;) {
    const kind = bytes[at++];
    const length = readSize(bytes, at);
    at = length.at;
    const end = at + length.value;
    if (end > bytes.length) throw new Error("Truncated WebAssembly section");
    if (kind === 0) {
      const name = readSize(bytes, at, end);
      if (name.at + name.value > end) throw new Error("Truncated WebAssembly section name");
      if (bytes.toString("utf8", name.at, name.at + name.value) === sectionName) {
        return JSON.parse(bytes.toString("utf8", name.at + name.value, end));
      }
    } else if (component && (kind === 1 || kind === 4)) {
      const nested = manifest(bytes.subarray(at, end));
      if (nested) return nested;
    }
    at = end;
  }
}

function brand(bytes, header) {
  const name = Buffer.from(sectionName);
  const payload = Buffer.concat([size(name.length), name, Buffer.from(JSON.stringify(header))]);
  return Buffer.concat([magic, Buffer.from([0]), size(payload.length), payload, bytes.subarray(8)]);
}

export function buildNative(componentDir, out, ports = load("native-ports.json")) {
  const plugins = {};
  const rows = [];
  for (const [slug, port] of Object.entries(ports)) {
    const name = "vyperia-" + slug;
    const bytes = readFileSync(join(componentDir, port.component + ".wasm"));
    if (!bytes.subarray(0, 8).equals(magic)) throw new Error("Expected a component for " + name);
    const prior = manifest(bytes);
    if (!prior?.version || !prior.author) throw new Error("Missing native manifest for " + name);
    const text = description(slug, port);
    const bundle = brand(bytes, { ...prior, description: text, enabled: false });
    writeFileSync(join(out, name + ".wasm"), bundle);
    plugins[name] = crc32(bundle);
    rows.push({ name, description: text, format: "wasm", ...(prior.warning ? { warning: prior.warning } : {}) });
  }
  return { plugins, rows };
}
