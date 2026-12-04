import { readFileSync } from "node:fs";

export const commit = "392d76fe6fb49f95edf5493cbcb687693338c541";
export const folder = new URL("./", import.meta.url);
export const read = name => readFileSync(new URL(name, folder), "utf8");
export const load = name => JSON.parse(read(name));
export const upstream = new Map(load("upstream-plugins.json").map(plugin => [plugin.id, plugin]));

export function source(plugin) {
  return "https://github.com/Vendicated/Vencord/blob/" + commit + "/" + plugin.source;
}

export function description(name, port) {
  const original = upstream.get(port.upstream);
  if (!original?.authors.length || original.localOnly || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error("Missing publishable source or authors for " + name);
  }
  const credits = original.authors.map(author => {
    const url = /^\d{17,20}$/.test(author.id)
      ? "https://discord.com/users/" + author.id
      : (port.authorLinks?.[author.name] ?? source(original));
    return author.name + " (" + url + ")";
  });
  return "Port to Discord Phoenix (Rust). Original by " + credits.join(", ") + ".";
}
