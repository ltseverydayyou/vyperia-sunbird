function image(message?: Phoenix.Message) {
  const url = message?.content?.trim();
  if (!url || !/^https?:\/\/[^\s<>]+$/i.test(url)) return;
  if (/\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]|$)/i.test(url)
    || message.embeds?.some(embed => embed.type === "image")) return url;
}

const row = phoenix.ui.addMessageAccessory({
  render({ message }) { return image(message); },
});
const menu = phoenix.ui.addMessageAction({
  label: "Copy image source link",
  visible: ({ message }) => Boolean(image(message)),
  onPress({ message }) {
    const url = image(message);
    if (url) phoenix.ui.copy(url);
  },
});
phoenix.onUnload(() => {
  row();
  menu();
});
