// @description Port to Discord Phoenix (Rust). Original by Kyuuhachi (https://discord.com/users/236588665420251137), Sqaaakoi (https://discord.com/users/259558259491340288).
// @author Vyperia
// @version 0.1.0
// @enabled false

function image(message                  ) {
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
