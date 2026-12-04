const snowflake = /^\d{17,20}$/;
const remove = phoenix.ui.addMessageAction({
  label: "Quick Mention",
  visible: ({ message }) => snowflake.test(message?.author?.id ?? ""),
  async onPress({ message, channelId }) {
    const id = message?.author?.id;
    if (!id || !snowflake.test(id)) return;
    const mention = "<@" + id + "> ";
    const channel = message?.channel_id ?? channelId;
    if (channel && phoenix.discord?.command && snowflake.test(channel)) {
      try {
        const draft = await phoenix.discord.command<string | null>("get_draft", { channel_id: channel });
        if (typeof draft === "string" || draft === null) {
          const text = draft ?? "";
          await phoenix.discord.command("set_draft", {
            channel_id: channel,
            draft: text + (text && !/\s$/.test(text) ? " " : "") + mention,
          });
          return;
        }
      } catch {}
    }
    phoenix.ui.copy(mention);
    phoenix.ui.toast("Mention copied");
  },
});
phoenix.onUnload(remove);
