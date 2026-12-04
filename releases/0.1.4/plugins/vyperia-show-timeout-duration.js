// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560), Sqaaakoi (https://discord.com/users/259558259491340288).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions gateway

                                                               
                                                            
const opts = phoenix.settings.define({
  displayStyle: {
    title: "Where to show the timeout", type: "select", default: "inline",
    options: [{ value: "inline", label: "Message header and menu" }, { value: "menu", label: "Message menu only" }],
    onChange: () => header.update?.(),
  },
});

async function ends(message                 ) {
  const guild = message?.guild_id;
  const user = message?.author?.id;
  if (!guild || !user) return;
  let end = message?.member?.communication_disabled_until;
  try {
    const [row] = await phoenix.stores.sql                     (
      "SELECT CAST(v AS TEXT) AS payload FROM members WHERE k = ? LIMIT 1",
      guild.padStart(20, "0") + ":" + user.padStart(20, "0"),
    );
    if (row?.payload) end = (JSON.parse(row.payload)          ).communication_disabled_until;
  } catch {}
  const time = typeof end === "string" ? Date.parse(end) : NaN;
  if (time > Date.now()) return time;
}

const header = phoenix.ui.addMessageAccessory({
  placement: "header",
  async render({ message }) {
    if (opts.displayStyle !== "inline") return;
    const until = await ends(message);
    if (!until) return;
    return { text: "Timeout until " + new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), color: 0xfff23f43 };
  },
});

const menu = phoenix.ui.addMessageAction({
  label: "Timeout remaining",
  async visible({ message }) { return Boolean(await ends(message)); },
  async onPress({ message }) {
    const until = await ends(message);
    if (!until) return;
    const mins = Math.ceil((until - Date.now()) / 60_000);
    const hours = Math.floor(mins / 60);
    const text = (hours ? hours + "h " : "") + mins % 60 + "m remaining\nEnds " + new Date(until).toLocaleString();
    await phoenix.ui.showSheet({ title: "Timeout remaining", text });
  },
});

phoenix.onUnload(() => {
  header();
  menu();
});
