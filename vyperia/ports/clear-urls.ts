const keys = new Set(["fbclid", "gclid", "dclid", "gbraid", "wbraid", "msclkid", "twclid", "ttclid", "igshid", "mc_cid", "mc_eid", "rdt_cid", "mkt_tok", "vero_id", "oly_anon_id"]);
const signed = /^(?:signature|sig|token|key-pair-id|x-amz-|x-goog-)/i;
const re = /(`{3,}[\s\S]*?`{3,}|`[^`\n]*`)|(https?:\/\/[^\s<>"`\[\](){},]+)/gi;

function cleanUrl(url: string) {
  const match = /^(https?:\/\/([^/?#]+)[^?#]*)\?([^#]*)(#.*)?$/i.exec(url);
  if (!match) return url;
  const [, base, host, query, hash] = match;
  const domain = host.toLowerCase();
  const params = query.split("&");
  const names = params.map(part => part.slice(0, part.includes("=") ? part.indexOf("=") : part.length).toLowerCase());
  if (names.some(name => signed.test(name))) return url;
  const video = /^(?:(?:www|m)\.)?youtube\.com$|^youtu\.be$/.test(domain);
  const social = /^(?:www\.)?instagram\.com$/.test(domain);
  const kept = params.filter((_, index) => {
    const name = names[index];
    return !name.startsWith("utm_") && !keys.has(name) && !(name === "si" && video) && !(name === "igsh" && social);
  });
  if (kept.length === params.length) return url;
  return base + (kept.length ? `?${kept.join("&")}` : "") + (hash ?? "");
}

function clean(text: string) {
  return text.replace(re, (full, code: string | undefined, url: string | undefined) => {
    if (code || !url) return full;
    const punctuation = /[.!;:]+$/.exec(url)?.[0] ?? "";
    return cleanUrl(punctuation ? url.slice(0, -punctuation.length) : url) + punctuation;
  });
}

const remove = phoenix.messages.onSend(text => {
  const next = clean(text);
  if (next !== text) return next;
});

const edits = phoenix.discord.onRequest({ method: "PATCH", pathPrefix: "/channels/", pathIncludes: "/messages/" }, request => {
  if (!/^\/channels\/\d{17,20}\/messages\/\d{17,20}(?:\?|$)/.test(request.path)) return;
  const body = request.json<{ content?: string }>();
  if (typeof body?.content !== "string") return;
  const next = clean(body.content);
  if (next !== body.content) return { body: { ...body, content: next } };
});

phoenix.onUnload(() => {
  remove();
  edits();
});
