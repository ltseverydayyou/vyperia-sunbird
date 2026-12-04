// @description Port to Discord Phoenix (Rust). Original by AutumnVN (https://discord.com/users/393694671383166998), TheKodeToad (https://discord.com/users/706152404072267788).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions messages discord

                                                                                                        
                                                
let rules             = [];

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

function parse(input        , report         ) {
  try {
    const list          = JSON.parse(input);
    if (!Array.isArray(list) || list.length > 100) throw new Error();
    rules = list.map((raw      ) => {
      if (typeof raw?.find !== "string" || !raw.find || raw.find.length > 512 || typeof raw.replace !== "string") throw new Error();
      const flags = raw.flags ?? "g";
      if (raw.regex && !/^[gimsuy]*$/.test(flags)) throw new Error();
      return { raw, pattern: raw.regex ? new RegExp(raw.find, flags) : undefined };
    });
  } catch {
    if (report) phoenix.ui.toast("Invalid rules. Previous rules are still active.");
  }
}

function replace(text        ) {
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
  const body = request.json                      ();
  if (typeof body?.content !== "string") return;
  const next = replace(body.content);
  if (next !== body.content) return { body: { ...body, content: next } };
});

phoenix.onUnload(() => {
  send();
  edit();
});
