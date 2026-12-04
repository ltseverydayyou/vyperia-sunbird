type Rule = { find: string; replace: string; onlyIfIncludes?: string; regex?: boolean; flags?: string };
type Compiled = { raw: Rule; pattern?: RegExp };
let rules: Compiled[] = [];

const opts = phoenix.settings.define({
  rules: {
    type: "text",
    title: "Replacement rules",
    description: 'JSON array such as [{"find":"brb","replace":"be right back"}]. Set "regex":true for a regex rule.',
    multiline: true,
    default: "[]",
    onChange: raw => parse(raw, true),
  },
});

function parse(input: string, report: boolean) {
  try {
    const list: unknown = JSON.parse(input);
    if (!Array.isArray(list) || list.length > 100) throw new Error();
    rules = list.map((raw: Rule) => {
      if (typeof raw?.find !== "string" || !raw.find || raw.find.length > 512 || typeof raw.replace !== "string") throw new Error();
      const flags = raw.flags ?? "g";
      if (raw.regex && !/^[gimsuy]*$/.test(flags)) throw new Error();
      return { raw, pattern: raw.regex ? new RegExp(raw.find, flags) : undefined };
    });
  } catch {
    if (report) phoenix.ui.toast("Invalid rules. Previous rules are still active.");
  }
}

function replace(text: string) {
  let next = text;
  for (const { raw, pattern } of rules) {
    if (raw.onlyIfIncludes && !next.includes(raw.onlyIfIncludes)) continue;
    next = pattern ? next.replace(pattern, raw.replace) : next.split(raw.find).join(raw.replace);
    if (next.length > 4000) return text;
  }
  return next;
}

parse(opts.rules, false);
const send = phoenix.messages.onSend(text => {
  const next = replace(text);
  if (next !== text) return next;
});

const edit = phoenix.discord.onRequest({ method: "PATCH", pathPrefix: "/channels/", pathIncludes: "/messages/" }, request => {
  if (!/^\/channels\/\d{17,20}\/messages\/\d{17,20}(?:\?|$)/.test(request.path)) return;
  const body = request.json<{ content?: string }>();
  if (typeof body?.content !== "string") return;
  const next = replace(body.content);
  if (next !== body.content) return { body: { ...body, content: next } };
});

phoenix.onUnload(() => {
  send();
  edit();
});
