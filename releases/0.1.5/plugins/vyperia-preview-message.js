// @description Port to Discord Phoenix (Rust). Original by Syncxv (https://discord.com/users/549244932213309442).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord

async function preview(text        ) {
  if (!text.trim()) {
    phoenix.ui.toast("Write a draft to preview");
    return;
  }
  await phoenix.ui.showSheet({ title: "Message preview", text, options: ["Close"] });
}

const button = phoenix.ui.addComposerButton({
  icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 5c4.5 0 8.5 2.7 11 7-2.5 4.3-6.5 7-11 7S3.5 16.3 1 12c2.5-4.3 6.5-7 11-7zm0 2c-3.5 0-6.8 1.8-8.8 5 2 3.2 5.3 5 8.8 5s6.8-1.8 8.8-5c-2-3.2-5.3-5-8.8-5zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6z"/></svg>',
  label: "Preview message",
  async onPress({ channelId }) {
    if (!channelId) return;
    try {
      const draft = await phoenix.discord.command               ("get_draft", { channel_id: channelId });
      await preview(draft ?? "");
    } catch {
      phoenix.ui.toast("The composer draft is unavailable");
    }
  },
});

const command = phoenix.commands.register({
  name: "preview-message", description: "Preview text locally before sending",
  async execute(text) { await preview(text); },
});

phoenix.onUnload(() => {
  button();
  command();
});
