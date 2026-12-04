// @description Port to Discord Phoenix (Rust). Original by King Fish (https://discord.com/users/499400512559382538), V (https://discord.com/users/343383572805058560), rad (https://discord.com/users/610945092504780823), lillith <3 (https://discord.com/users/799319081723232267).
// @author Vyperia
// @version 0.1.0
// @enabled false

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
