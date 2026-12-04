// @description Port to Discord Phoenix (Rust). Original by Kyuuhachi (https://discord.com/users/236588665420251137).
// @author Vyperia
// @version 0.1.0
// @enabled false

const accessory = phoenix.ui.addMessageAccessory({
  placement: "content",
  render({ message }) {
    const reply = message?.referenced_message;
    if (message?.type !== 19 || !reply?.timestamp) return;
    const sent = new Date(reply.timestamp);
    if (!Number.isFinite(sent.getTime())) return;
    const at = sent.toLocaleTimeString().replace(/(\d{1,2}:\d{2}):\d{2}/, "$1");
    const day = sent.toLocaleDateString();
    const ownDay = new Date(message.timestamp).toLocaleDateString();
    return `Reply sent ${day === ownDay ? at : `${day} ${at}`}`;
  },
});
phoenix.onUnload(accessory);
