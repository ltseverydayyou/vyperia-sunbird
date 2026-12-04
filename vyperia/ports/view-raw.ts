const remove = phoenix.ui.addMessageAction({
  label: "View raw message",
  visible: ({ message }) => Boolean(message),
  async onPress({ message }) {
    if (!message) return;
    const raw = JSON.stringify(message, null, 2);
    const index = await phoenix.ui.showSheet({
      title: "Raw message",
      text: raw,
      monospace: true,
      highlight: true,
      options: ["Copy JSON", "Copy text"],
    });
    if (index === 0) phoenix.ui.copy(raw);
    else if (index === 1) phoenix.ui.copy(message.content ?? "");
  },
});
phoenix.onUnload(remove);
