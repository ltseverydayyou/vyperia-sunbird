// @description Port to Discord Phoenix (Rust). Original by sunnie (https://discord.com/users/406028027768733696), V (https://discord.com/users/343383572805058560), RyanCaoDev (https://discord.com/users/952235800110694471).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord-read

const links = /https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/channels\/(?:@me|\d{17,20})\/(\d{17,20})\/(\d{17,20})(?![\d/])/gi;
let stopped = false;
let busy = false;

function found(message                  ) {
  const results = new Map                                                      ();
  for (const match of message?.content?.matchAll(links) ?? []) {
    const [, channel, id] = match;
    results.set(id, { channel, id, url: match[0] });
  }
  return [...results.values()].slice(0, 8);
}

const remove = phoenix.ui.addMessageAction({
  label: "Preview message link",
  visible: ({ message }) => found(message).length > 0,
  async onPress({ message }) {
    if (busy) return;
    const items = found(message);
    if (!items.length) return;
    busy = true;
    try {
      const index = items.length === 1 ? 0 : await phoenix.ui.choose({
        title: "Preview message link",
        options: items.map((item, index) => `Link ${index + 1} · ${item.id}`),
      });
      const target = items[index];
      if (stopped || !target) return;
      const result = await phoenix.discord.get(`/channels/${target.channel}/messages/${target.id}`);
      if (stopped) return;
      if (!result.ok) {
        phoenix.ui.toast("The linked message is unavailable.");
        return;
      }
      const data = result.json                 ();
      const name = data.author?.global_name || data.author?.username || "Linked message";
      const when = new Date(data.timestamp);
      const text = [
        Number.isFinite(when.getTime()) ? when.toLocaleString() : "",
        data.content || "",
        ...(data.attachments ?? []).map(file => file.filename),
      ].filter(Boolean).join("\n\n");
      const action = await phoenix.ui.showSheet({ title: name, text, options: ["Copy message link"] });
      if (!stopped && action === 0) phoenix.ui.copy(target.url);
    } catch {
      if (!stopped) phoenix.ui.toast("Could not load the linked message.");
    } finally {
      busy = false;
    }
  },
});
phoenix.onUnload(() => {
  stopped = true;
  remove();
});
