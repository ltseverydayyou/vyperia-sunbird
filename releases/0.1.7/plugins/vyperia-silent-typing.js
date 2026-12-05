// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560), Rini (https://discord.com/users/1079479184478441643), Im_Banana (https://discord.com/users/635250116688871425).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord

const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm1 3v2h2V8zm4 0v2h2V8zm4 0v2h2V8zm4 0v2h2V8zM7 14v2h10v-2z" fill-rule="evenodd"/></svg>';
const modes = [{ value: "private", label: "Hide typing" }, { value: "visible", label: "Show typing" }];
let button                                   ;
let exceptions = new Set        ();

const opts = phoenix.settings.define({
  mode: { type: "select", title: "Typing visibility", options: modes, default: "private", onChange: () => repaint() },
  showIcon: { type: "switch", title: "Show a composer toggle", default: false, onChange: () => syncButton() },
  showTypingIn: { type: "text", title: "Always show typing in these channel IDs", default: "", onChange: readExceptions },
});

function readExceptions(value        ) {
  exceptions = new Set(value.split(/[\s,]+/).filter(id => /^\d{17,20}$/.test(id)));
}

function repaint() {
  button?.update({
    label: opts.mode === "private" ? "Show typing" : "Hide typing",
    tint: opts.mode === "private" ? 0xff807aff : null,
  });
}

function syncButton() {
  if (!opts.showIcon) {
    button?.();
    button = undefined;
    return;
  }
  button ??= phoenix.ui.addComposerButton({
    label: "Typing visibility",
    icon,
    onPress() {
      opts.mode = opts.mode === "private" ? "visible" : "private";
      repaint();
    },
  });
  repaint();
}

readExceptions(opts.showTypingIn);
syncButton();

const remove = phoenix.discord.onRequest({
  method: "POST",
  pathPrefix: "/channels/",
  pathSuffix: "/typing",
}, request => {
  const channel = /^\/channels\/(\d{17,20})\/typing(?:\?|$)/.exec(request.path)?.[1];
  if (channel && opts.mode === "private" && !exceptions.has(channel)) return false;
});

phoenix.onUnload(() => {
  button?.();
  remove();
});
