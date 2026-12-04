import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { createHash } from "node:crypto";

const [folder, base] = process.argv.slice(2);
if (!folder || !base?.startsWith("https://")) throw new Error("Usage: node vyperia/verify-pages.mjs <stage> <https URL>");
const root = resolve(folder);
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < files.length) {
    const file = files[next++];
    const path = relative(root, file).split("\\").join("/").split("/").map(encodeURIComponent).join("/");
    const res = await fetch(base.replace(/\/$/, "") + "/" + path, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(path + ": HTTP " + res.status);
    if (sha(Buffer.from(await res.arrayBuffer())) !== sha(readFileSync(file))) throw new Error("SHA-256 mismatch: " + path);
  }
}));
console.log("Verified " + files.length + " assets at " + base);
