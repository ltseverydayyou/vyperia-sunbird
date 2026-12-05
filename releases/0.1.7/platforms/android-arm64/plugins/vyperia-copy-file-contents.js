// @description Port to Discord Phoenix (Rust). Original by Obsidian (https://discord.com/users/683171006717755446), Nuckyz (https://discord.com/users/235834946571337729).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions http

const max = 128 * 1024;
const allowed = /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\/\d+\/\d+\//i;
const types = /^(?:text\/|application\/(?:json|xml|javascript|x-yaml)(?:\s*;|$))/i;
const extensions = /\.(?:txt|md|log|csv|tsv|json|jsonl|xml|yaml|yml|html?|css|js|ts|lua[u]?|rs|py|c|h|cpp|ps1|toml|ini)$/i;
let unloaded = false;

function files(message                  ) {
  return (message?.attachments ?? []).filter(file =>
    file.size <= max && file.size >= 0 && allowed.test(file.url) &&
    (types.test(file.content_type ?? "") || extensions.test(file.filename)),
  ).slice(0, 12);
}

const remove = phoenix.ui.addMessageAction({
  label: "Copy file contents",
  visible: ({ message }) => files(message).length > 0,
  async onPress({ message }) {
    try {
      const list = files(message);
      if (!list.length) return;
      const index = list.length === 1 ? 0 : await phoenix.ui.choose({
        title: "Copy file contents",
        options: list.map(file => file.filename),
      });
      const file = list[index];
      if (!file || unloaded) return;
      const result = await phoenix.fetch(file.url);
      if (unloaded) return;
      if (!result.ok) throw new Error();
      const contents = result.text();
      if (contents.length > max || contents.includes("\0")) {
        phoenix.ui.toast("This attachment is too large or contains binary data.");
        return;
      }
      phoenix.ui.copy(contents);
      phoenix.ui.toast("File contents copied");
    } catch {
      if (!unloaded) phoenix.ui.toast("Could not read the text attachment.");
    }
  },
});

phoenix.onUnload(() => {
  unloaded = true;
  remove();
});
