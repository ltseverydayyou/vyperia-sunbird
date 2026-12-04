const snowflake = /^\d{17,20}$/;
const remove = phoenix.ui.addMessageAction({
  label: "Quick Mention",
  visible: ({ message }) => snowflake.test(message?.author?.id ?? ""),
  onPress({ message }) {
    const id = message?.author?.id;
    if (!id || !snowflake.test(id)) return;
    phoenix.ui.copy("<@" + id + "> ");
    phoenix.ui.toast("Mention copied");
  },
});
phoenix.onUnload(remove);
