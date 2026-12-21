// @description Port to Discord Phoenix (Rust). Original by Nuckyz (https://discord.com/users/235834946571337729), CatNoir (https://discord.com/users/260371016348336128).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord

let armed = false;
let channel                = null;
const opts = phoenix.settings.define({
  persist: { type: "switch", title: "Keep enabled when changing channels", default: false },
  autoOff: { type: "switch", title: "Turn off after sending", default: true },
});

const button = phoenix.ui.addComposerButton({
  icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M10 20h4a2 2 0 0 1-4 0zm2-18a6 6 0 0 1 6 6v5l2 4v1H4v-1l2-4V8a6 6 0 0 1 6-6z"/></svg>',
  label: "Enable silent sending",
  onPress(ctx) {
    if (!ctx.channelId) return;
    armed = !(armed && (opts.persist || channel === ctx.channelId));
    channel = armed ? ctx.channelId : null;
    sync();
    phoenix.ui.toast(armed ? "Silent sending on" : "Silent sending off");
  },
});

function sync() {
  button.update({
    label: armed ? "Disable silent sending" : "Enable silent sending",
    tint: armed ? 0xff807aff : null,
  });
}

const remove = phoenix.discord.onRequest({
  method: "POST",
  pathPrefix: "/channels/",
  pathSuffix: "/messages",
}, request => {
  if (!armed) return;
  const target = /^\/channels\/(\d{17,20})\/messages(?:\?|$)/.exec(request.path)?.[1];
  if (!target) return;
  if (!opts.persist && target !== channel) {
    armed = false;
    channel = null;
    sync();
    return;
  }
  const body = request.json                                                               ();
  if (!body || (typeof body.content !== "string" && !Array.isArray(body.attachments))) return;
  if (opts.autoOff) {
    armed = false;
    channel = null;
    sync();
  }
  return { body: { ...body, flags: (Number(body.flags) || 0) | 4096 } };
});

phoenix.onUnload(() => {
  remove();
  button();
});
