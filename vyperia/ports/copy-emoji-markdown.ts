function emojis(message?: Phoenix.Message) {
  return [...new Set(message?.content?.match(/<a?:[a-zA-Z0-9_]{2,32}:\d{17,20}>/g) ?? [])].slice(0, 25);
}

const remove = phoenix.ui.addMessageAction({
  label: "Copy emoji markdown",
  visible: ({ message }) => emojis(message).length > 0,
  async onPress({ message }) {
    const list = emojis(message);
    if (!list.length) return;
    const index = list.length === 1 ? 0 : await phoenix.ui.choose({
      title: "Copy emoji markdown",
      options: list.map(value => value.split(":")[1]),
    });
    const value = list[index];
    if (!value) return;
    phoenix.ui.copy(value);
    phoenix.ui.toast("Emoji markdown copied");
  },
});
phoenix.onUnload(remove);
