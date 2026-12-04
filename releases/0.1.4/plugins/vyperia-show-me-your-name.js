// @description Port to Discord Phoenix (Rust). Original by Rini (https://discord.com/users/1079479184478441643), TheKodeToad (https://discord.com/users/706152404072267788), rae (https://discord.com/users/1398136199503282277).
// @author Vyperia
// @version 0.1.0
// @enabled false

const opts = phoenix.settings.define({
  bots: { type: "switch", title: "Show bot usernames", default: false, onChange: () => accessory.update?.() },
});

const accessory = phoenix.ui.addMessageAccessory({
  placement: "header",
  render({ message }) {
    const user = message?.author;
    if (!user?.username || (user.bot && !opts.bots)) return;
    const nick = (message                          ).member?.nick;
    const shown = nick ?? user.global_name;
    if (shown && shown !== user.username) return `@${user.username}`;
  },
});
phoenix.onUnload(accessory);
