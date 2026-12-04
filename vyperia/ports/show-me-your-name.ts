const opts = phoenix.settings.define({
  bots: { type: "switch", title: "Show bot usernames", default: false, onChange: () => accessory.update?.() },
});

const accessory = phoenix.ui.addMessageAccessory({
  placement: "header",
  render({ message }) {
    const user = message?.author;
    if (!user?.username || (user.bot && !opts.bots)) return;
    const nick = (message as Phoenix.GatewayMessage).member?.nick;
    const shown = nick ?? user.global_name;
    if (shown && shown !== user.username) return `@${user.username}`;
  },
});
phoenix.onUnload(accessory);
