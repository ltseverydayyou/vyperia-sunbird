// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560), Nuckyz (https://discord.com/users/235834946571337729).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions http

const engines = [
  ["Google Lens", "https://lens.google.com/uploadbyurl?url="],
  ["Bing", "https://www.bing.com/images/search?view=detailv2&iss=sbi&q=imgurl:"],
  ["TinEye", "https://www.tineye.com/search?url="],
  ["Yandex", "https://yandex.com/images/search?rpt=imageview&url="],
  ["SauceNAO", "https://saucenao.com/search.php?url="],
];
let stopped = false;

function images(message                  ) {
  const found = new Map                ();
  for (const file of message?.attachments ?? []) {
    if (/^image\//i.test(file.content_type ?? "") || /\.(?:png|webp|gif|jpe?g|avif)$/i.test(file.filename)) {
      found.set(file.url, file.filename);
    }
  }
  for (const embed of message?.embeds ?? []) {
    const url = embed.image?.url ?? (embed.type === "image" ? embed.url : undefined);
    if (url) found.set(url, embed.title || "Embedded image");
  }
  return [...found].filter(([url]) => /^https:\/\/[^\s/]+\//i.test(url)).slice(0, 12);
}

const remove = phoenix.ui.addMessageAction({
  label: "Search image",
  visible: ({ message }) => Boolean(phoenix.ui.openUrl && images(message).length),
  async onPress({ message }) {
    const list = images(message);
    if (!list.length) return;
    const choice = list.length === 1 ? 0 : await phoenix.ui.choose({ title: "Choose an image", options: list.map(([, name]) => name) });
    const image = list[choice];
    if (stopped || !image) return;
    const engine = await phoenix.ui.choose({ title: "Search this image with", options: engines.map(([name]) => name) });
    if (!stopped && engines[engine]) phoenix.ui.openUrl?.(engines[engine][1] + encodeURIComponent(image[0]));
  },
});
phoenix.onUnload(() => {
  stopped = true;
  remove();
});
