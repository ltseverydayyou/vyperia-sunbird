// @description Port to Discord Phoenix (Rust). Original by arHSM (https://discord.com/users/841509053422632990).
// @author Vyperia
// @version 0.1.0
// @enabled false

const opts = phoenix.settings.define({
  threshold: { type: "number", title: "Threshold in seconds", default: 2, onChange: () => badge.update?.() },
  showMillis: { type: "switch", title: "Show milliseconds", default: false, onChange: () => badge.update?.() },
  ignoreSelf: { type: "switch", title: "Ignore my own messages", default: false, onChange: () => badge.update?.() },
});
const idPattern = /^\d{17,20}$/;

function timestamp(id        ) {
  return Number(BigInt(id) >> 22n);
}

const badge = phoenix.ui.addMessageAccessory({
  placement: "header",
  render({ message, currentUserId }) {
    if (!message || message.author?.bot || (opts.ignoreSelf && message.author?.id === currentUserId)) return;
    const nonce = message.nonce;
    if (typeof nonce !== "string" || !idPattern.test(nonce) || !idPattern.test(message.id)) return;
    const delay = timestamp(message.id) - timestamp(nonce);
    if (delay < Math.max(0, opts.threshold) * 1000 || delay > 86_400_000) return;
    const seconds = opts.showMillis ? (delay / 1000).toFixed(3) : String(Math.floor(delay / 1000));
    return { text: `${seconds}s send delay`, color: 0xfff0b232 };
  },
});
phoenix.onUnload(badge);
