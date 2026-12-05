// @description Port to Discord Phoenix (Rust). Original by Nuckyz (https://discord.com/users/235834946571337729).
// @author Vyperia
// @version 0.1.0
// @enabled false

let dm                             ;
let guild                             ;
const opts = phoenix.settings.define({
  dm: { type: "switch", title: "Keep solo DM calls connected", default: true, onChange: () => sync() },
  guild: { type: "switch", title: "Stay in your server voice channel when idle", default: true, onChange: () => sync() },
});

function sync() {
  if (opts.dm) dm ??= phoenix.ui.disableCallIdle?.("dmCall");
  else {
    dm?.();
    dm = undefined;
  }
  if (opts.guild) guild ??= phoenix.ui.disableCallIdle?.("guildAfk");
  else {
    guild?.();
    guild = undefined;
  }
}

sync();
phoenix.onUnload(() => {
  dm?.();
  guild?.();
});
