// @description Port to Discord Phoenix (Rust). Original by amia (https://discord.com/users/142007603549962240).
// @author Vyperia
// @version 0.1.0
// @enabled false

const items = [
  { value: "friendRequests", label: "Friend requests" },
  { value: "messageRequests", label: "Message requests" },
]         ;
                                           
const mounted = new Map                        ();
const opts = phoenix.settings.define({
  hidden: {
    type: "multiselect",
    title: "Hide counts for",
    options: items,
    default: ["friendRequests", "messageRequests"],
    onChange: value => sync(value),
  },
});

function sync(values                   ) {
  for (const { value } of items) {
    if (values.includes(value)) {
      if (mounted.has(value)) continue;
      const remove = phoenix.ui.hideCount?.(value);
      if (remove) mounted.set(value, remove);
    } else {
      mounted.get(value)?.();
      mounted.delete(value);
    }
  }
}

sync(opts.hidden);
phoenix.onUnload(() => {
  for (const remove of mounted.values()) remove();
  mounted.clear();
});
