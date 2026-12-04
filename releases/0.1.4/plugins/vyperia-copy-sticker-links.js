// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560), byeoon (https://discord.com/users/1167275288036655133).
// @author Vyperia
// @version 0.1.0
// @enabled false

                                                                   
                                                           
const exts = ["", "png", "png", "json", "gif"];

function stickers(message      ) {
  return (message?.sticker_items ?? []).filter(sticker =>
    /^\d{17,20}$/.test(sticker.id) && Boolean(exts[sticker.format_type ?? 0]),
  );
}

function link(sticker         ) {
  const host = sticker.format_type === 4 ? "media.discordapp.net" : "cdn.discordapp.com";
  return "https://" + host + "/stickers/" + sticker.id + "." + exts[sticker.format_type ?? 0]
    + "?size=512&lossless=true";
}

const remove = phoenix.ui.addMessageAction({
  label: "Sticker links",
  visible: ({ message }) => stickers(message).length > 0,
  async onPress({ message }) {
    const list = stickers(message);
    if (!list.length) return;
    const sticker = list.length === 1 ? list[0] : list[await phoenix.ui.choose({
      title: "Sticker links", options: list.map(sticker => sticker.name ?? "Sticker"),
    })];
    if (!sticker) return;
    const action = await phoenix.ui.choose({
      title: sticker.name ?? "Sticker", options: ["Copy link", "Open link"],
    });
    if (action === 0) {
      phoenix.ui.copy(link(sticker));
      phoenix.ui.toast("Link copied");
    } else if (action === 1) {
      phoenix.ui.openUrl?.(link(sticker));
    }
  },
});
phoenix.onUnload(remove);
