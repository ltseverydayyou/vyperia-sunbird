// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560).
// @author Vyperia
// @version 0.2.0
// @enabled false

const opts = phoenix.settings.define({
  edit: { type: "switch", title: "Double-click your messages to edit", default: true },
  reply: { type: "switch", title: "Double-click other messages to reply", default: true },
});

const remove = phoenix.ui.onEvent("rowDoubleTap", event => {
  const msg = event.message;
  if (!event.press || !msg?.author?.id || !event.currentUserId) return false;
  if ((msg.flags ?? 0) & 64) return false;
  if (msg.author.id === event.currentUserId) {
    if (!opts.edit || ![0, 19, 20].includes(msg.type ?? 0)) return false;
    event.press("message.actions.edit");
  } else {
    if (!opts.reply || ![0, 19, 20, 21, 23].includes(msg.type ?? 0)) return false;
    event.press("message.actions.reply");
  }
}, { intercept: true });

phoenix.onUnload(remove);
