const opts = phoenix.settings.define({
  anonymiseByDefault: {
    type: "switch", title: "Anonymise filenames by default", default: true,
    onChange: () => { overrides.clear(); },
  },
  method: {
    type: "select", title: "Naming method", default: "random",
    options: [
      { value: "random", label: "Random characters" },
      { value: "consistent", label: "Consistent name" },
      { value: "timestamp", label: "Timestamp" },
    ],
  },
  randomisedLength: { type: "number", title: "Random filename length", default: 7 },
  consistent: { type: "text", title: "Consistent filename", default: "image" },
});

type File = { filename?: string; uploaded_filename?: string };
const overrides = new Set<string>();
const aliases = new Set<string>();
const chars = "0123456789bdfhjkmnpqrstvwxz";

function active(channel: string) {
  return overrides.has(channel) !== opts.anonymiseByDefault;
}

function uniqueKey(channel: string, alias: string) {
  return channel + "/" + alias;
}

function rename(filename: string) {
  const spoiler = filename.startsWith("SPOILER_") ? "SPOILER_" : "";
  const base = filename.slice(spoiler.length);
  const ext = base.match(/(?:\.tar)?\.[a-z\d]{1,16}$/i);
  const suffix = ext?.index ? ext[0] : "";
  if (opts.method === "timestamp") return spoiler + Date.now() + suffix;
  if (opts.method === "consistent") {
    const name = opts.consistent.trim().replace(/[^a-z\d_-]+/gi, "-").slice(0, 40);
    return spoiler + (name || "image") + suffix;
  }
  const count = Math.max(1, Math.min(40, Math.trunc(opts.randomisedLength) || 7));
  const name = Array.from({ length: count }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  return spoiler + name + suffix;
}

const button = phoenix.ui.addComposerButton({
  icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 2h8l5 5v15H6zm2 2v16h9V8h-4V4zm2 9h5v2h-5z"/></svg>',
  label: "Toggle anonymous filenames in this channel",
  onPress({ channelId }) {
    if (!channelId) return;
    if (overrides.has(channelId)) overrides.delete(channelId);
    else {
      if (overrides.size >= 100) overrides.delete(overrides.values().next().value!);
      overrides.add(channelId);
    }
    phoenix.ui.toast(active(channelId) ? "Anonymous filenames on" : "Anonymous filenames off");
  },
});

const uploads = phoenix.discord.onRequest({
  method: "POST", pathPrefix: "/channels/", pathSuffix: "/attachments",
}, req => {
  const channel = /^\/channels\/(\d{17,20})\/attachments(?:\?|$)/.exec(req.path)?.[1];
  if (!channel || !active(channel)) return;
  const body = req.json<{ files?: File[] }>();
  if (!Array.isArray(body?.files)) return;
  let changed = false;
  const files = body.files.map(file => {
    if (typeof file?.filename !== "string" || !file.filename) return file;
    const filename = rename(file.filename);
    if (aliases.size >= 500) aliases.delete(aliases.values().next().value!);
    aliases.add(uniqueKey(channel, filename));
    changed = true;
    return { ...file, filename };
  });
  if (changed) return { body: { ...body, files } };
});

const messages = phoenix.discord.onRequest({
  method: "POST", pathPrefix: "/channels/", pathSuffix: "/messages",
}, req => {
  const channel = /^\/channels\/(\d{17,20})\/messages(?:\?|$)/.exec(req.path)?.[1];
  if (!channel) return;
  const body = req.json<{ attachments?: File[] }>();
  if (!Array.isArray(body?.attachments)) return;
  let changed = false;
  const attachments = body.attachments.map(file => {
    if (typeof file?.uploaded_filename !== "string" || typeof file.filename !== "string") return file;
    const alias = file.uploaded_filename.split("/").pop();
    if (!alias || alias === file.filename || !aliases.has(uniqueKey(channel, alias))) return file;
    changed = true;
    return { ...file, filename: alias };
  });
  if (changed) return { body: { ...body, attachments } };
});

phoenix.onUnload(() => {
  button();
  uploads();
  messages();
});
