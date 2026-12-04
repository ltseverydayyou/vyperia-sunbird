// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions messages discord

function trimFences(text        ) {
  return text.replace(/(^|\n)([ \t]*)(\x60{3,})([^\n\x60]*)\r?\n([\s\S]*?)\r?\n\2\3(?=\s|$)/g,
    (block, start        , pad        , fence        , lang        , code        ) => {
      const spaces = code.replace(/\t/g, "    ");
      const lines = spaces.split(/\r?\n/);
      const indent = lines.reduce((min, line) => line.trim()
        ? Math.min(min, /^ */.exec(line)?.[0].length ?? 0)
        : min, Infinity);
      if (!Number.isFinite(indent) || indent === 0) return block;
      const clean = lines.map(line => line.replace(new RegExp("^ {" + indent + "}"), "")).join("\n");
      return start + pad + fence + lang + "\n" + clean + "\n" + pad + fence;
    });
}

const send = phoenix.messages.onSend(text => {
  const out = trimFences(text);
  if (out !== text) return out;
});

const edit = phoenix.discord.onRequest({
  method: "PATCH", pathPrefix: "/channels/", pathIncludes: "/messages/",
}, req => {
  if (!/^\/channels\/\d{17,20}\/messages\/\d{17,20}(?:\?|$)/.test(req.path)) return;
  const body = req.json                      ();
  if (typeof body?.content !== "string") return;
  const content = trimFences(body.content);
  if (content !== body.content) return { body: { ...body, content } };
});

phoenix.onUnload(() => {
  send();
  edit();
});
