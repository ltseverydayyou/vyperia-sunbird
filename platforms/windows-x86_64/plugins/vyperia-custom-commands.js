// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560), Luny (https://discord.com/users/821472922140803112).
// @author Vyperia
// @version 0.1.0
// @enabled false

                                                                                    
const registrations                    = [];
const argsPattern = /\{\{\s*([a-z0-9_-]+)\s*(?:=([^}]*))?\}\}/gi;
const opts = phoenix.settings.define({
  commands: {
    type: "text",
    title: "Slash commands",
    description: 'JSON array such as [{"name":"greet","message":"Hello {{name=there}}","local":true}].',
    default: "[]",
    multiline: true,
    onChange: value => refresh(value, true),
  },
});

function response(tag     , raw        ) {
  const vars = new Map                ();
  const assign = /([a-z0-9_-]+)=("([^"]*)"|'([^']*)'|([^\s]+))/gi;
  for (const match of raw.matchAll(assign)) vars.set(match[1].toLowerCase(), match[3] ?? match[4] ?? match[5]);
  const names = new Set([...tag.message.matchAll(argsPattern)].map(match => match[1].toLowerCase()));
  if (!vars.size && names.size === 1 && raw.trim()) {
    const first = names.values().next().value;
    if (first) vars.set(first, raw.trim());
  }

  let required                    ;
  const result = tag.message.replace(argsPattern, (full, key        , value                    ) => {
    const content = vars.get(key.toLowerCase()) ?? value?.trim();
    if (content !== undefined) return content;
    required ??= key;
    return full;
  }).replace(/\\n/g, "\n");

  if (required) phoenix.ui.toast(`Provide ${required}=value.`);
  else if (result.length > 2000) phoenix.ui.toast("The command output is over 2000 characters.");
  else return result;
}

function refresh(raw        , report         ) {
  let tags       ;
  try {
    tags = JSON.parse(raw);
    if (!Array.isArray(tags) || tags.length > 40 || tags.some(tag =>
      typeof tag?.name !== "string" || !/^[a-z0-9_-]{1,32}$/.test(tag.name) ||
      typeof tag.message !== "string" || !tag.message || tag.message.length > 2000)) throw new Error();
  } catch {
    if (report) phoenix.ui.toast("Invalid commands. Previous commands are still active.");
    return;
  }
  for (const remove of registrations.splice(0)) remove();
  const used = new Set(phoenix.commands.list().map(command => command.name));
  for (const tag of tags) {
    if (used.has(tag.name)) {
      if (report) phoenix.ui.toast(`/${tag.name} already exists.`);
      continue;
    }
    used.add(tag.name);
    registrations.push(phoenix.commands.register({
      name: tag.name,
      description: typeof tag.description === "string" ? tag.description.slice(0, 100) : `Run /${tag.name}`,
      execute(args, ctx) {
        const text = response(tag, args);
        if (!text) return;
        if (tag.local) ctx.reply(text);
        else return text;
      },
    }));
  }
}

refresh(opts.commands, false);
phoenix.onUnload(() => {
  for (const remove of registrations.splice(0)) remove();
});
