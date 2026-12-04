// @description Port to Discord Phoenix (Rust). Original by puv (https://discord.com/users/469441552251355137).
// @author Vyperia
// @version 0.1.0
// @enabled false

function voiceFiles(message                  ) {
  return (message?.attachments ?? []).filter(file =>
    (typeof file.duration_secs === "number" || Boolean(file.waveform)) &&
    /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\/\d+\/\d+\//i.test(file.url),
  );
}

const remove = phoenix.ui.addMessageAction({
  label: "Download voice message",
  visible: ({ message }) => voiceFiles(message).length > 0,
  async onPress({ message }) {
    const files = voiceFiles(message);
    if (!files.length) return;
    const index = files.length === 1 ? 0 : await phoenix.ui.choose({
      title: "Download voice message",
      options: files.map(file => file.filename),
    });
    const file = files[index];
    if (!file) return;
    try {
      if (phoenix.ui.openUrl) {
        phoenix.ui.openUrl(file.url);
        return;
      }
      phoenix.ui.copy(file.url);
      phoenix.ui.toast("Voice message URL copied");
    } catch {
      phoenix.ui.toast("Could not open the voice message");
    }
  },
});
phoenix.onUnload(remove);
