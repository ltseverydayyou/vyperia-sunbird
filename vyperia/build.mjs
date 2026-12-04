import { mkdirSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
import { description, load, read } from "./source.mjs";

const ports = load("ports.json");
const out = resolve(process.argv[2] ?? "vyperia/dist");
const selected = process.argv.slice(3);

for (const name of selected) {
  if (!Object.hasOwn(ports, name)) throw new Error(`Unknown port ${name}`);
}

mkdirSync(out, { recursive: true });

for (const [name, port] of Object.entries(ports)) {
  if (selected.length && !selected.includes(name)) continue;
  const metadata = [
    `// @description ${description(name, port)}`,
    "// @author Vyperia",
    `// @version ${port.version ?? "0.1.0"}`,
    "// @enabled false",
    ...(port.permissions?.length ? [`// @permissions ${port.permissions.join(" ")}`] : []),
  ];
  const code = stripTypeScriptTypes(read(`ports/${name}.ts`), { mode: "strip" });
  const bundle = `${metadata.join("\n")}\n\n${code.trimEnd()}\n`;
  writeFileSync(resolve(out, `vyperia-${name}.js`), bundle.replace(/\r?\n/g, "\r\n"), "utf8");
}
