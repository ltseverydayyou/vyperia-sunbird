// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560).
// @author Vyperia
// @version 0.1.0
// @enabled false

const opts = phoenix.settings.define({
  showUrl: { type: "switch", title: "Show image URL instead of filename", default: false, onChange: () => accessory.update?.() },
});

const accessory = phoenix.ui.addMessageAccessory({
  placement: "content",
  render({ message }) {
    if (!message) return;
    const images = (message.attachments ?? []).filter(file => /^image\//i.test(file.content_type ?? "") ||
      (typeof file.width === "number" && typeof file.height === "number" && !file.content_type?.startsWith("video/")));
    const labels = images.map(file => opts.showUrl ? file.url : file.filename);
    for (const embed of message.embeds ?? []) {
      if (embed.type === "gifv" && embed.url) labels.push(embed.url);
    }
    return labels.length ? labels.slice(0, 8).join("\n") : null;
  },
});
phoenix.onUnload(accessory);
