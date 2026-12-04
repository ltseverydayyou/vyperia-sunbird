import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";

const root = new URL("./", import.meta.url);
const read = file => readFileSync(new URL(file, root), "utf8");
const upstream = new Map(JSON.parse(read("upstream-plugins.json")).map(plugin => [plugin.id, plugin]));
const ports = JSON.parse(read("ports.json"));
const out = resolve(process.argv[2] ?? "vyperia/dist");
const selected = process.argv.slice(3);

for (const name of selected) {
  if (!Object.hasOwn(ports, name)) throw new Error(`Unknown port ${name}`);
}

mkdirSync(out, { recursive: true });

for (const [name, port] of Object.entries(ports)) {
  if (selected.length && !selected.includes(name)) continue;
  const original = upstream.get(port.upstream);
  if (!original?.authors.length || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error(`Invalid attribution or name for ${name}`);
  }

  const source = `https://github.com/Vendicated/Vencord/blob/4a96887e7ce14119a5f48b5cf13819fc1908ba3b/${original.source}`;
  const credits = original.authors.map(author => {
    const url = /^\d{17,20}$/.test(author.id)
      ? `https://discord.com/users/${author.id}`
      : (port.authorLinks?.[author.name] ?? source);
    return `${author.name} (${url})`;
  });
  const metadata = [
    `// @description Port to Discord Phoenix (Rust). Original by ${credits.join(", ")}.`,
    "// @author Vyperia",
    `// @version ${port.version ?? "0.1.0"}`,
    "// @enabled false",
    ...(port.permissions?.length ? [`// @permissions ${port.permissions.join(" ")}`] : []),
  ];
  const code = stripTypeScriptTypes(read(`ports/${name}.ts`), { mode: "strip" });
  const bundle = `${metadata.join("\n")}\n\n${code.trimEnd()}\n`;
  writeFileSync(resolve(out, `vyperia-${name}.js`), bundle.replace(/\r?\n/g, "\r\n"), "utf8");
}
