// @description Port to Discord Phoenix (Rust). Original by D3SOX (https://discord.com/users/201052085641281538), Nickyux (https://discord.com/users/427146305651998721).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions gateway

const id = /^\d{17,20}$/;
const owners = new Map                                     ();

function owner(guild        ) {
  const cached = owners.get(guild);
  if (cached) return cached;
  if (owners.size >= 120) owners.delete(owners.keys().next().value );
  const load = phoenix.stores.sql                     (
    "SELECT CAST(v AS TEXT) AS payload FROM guilds WHERE k = ? LIMIT 1", guild.padStart(20, "0"),
  ).then(([row]) => {
    if (!row?.payload) return;
    const data = JSON.parse(row.payload)                         ;
    if (id.test(data?.owner_id ?? "")) return data.owner_id;
  }).catch(() => undefined);
  owners.set(guild, load);
  return load;
}

const remove = phoenix.ui.addMessageAccessory({
  placement: "header",
  async render({ message }) {
    const guild = message?.guild_id;
    const author = message?.author?.id;
    if (!guild || !id.test(guild) || !author) return;
    if (await owner(guild) === author) return { text: "♛", color: 0xfff0b232 };
  },
});
phoenix.onUnload(remove);
