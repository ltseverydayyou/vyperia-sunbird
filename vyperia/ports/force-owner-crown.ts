const id = /^\d{17,20}$/;
const owners = new Map<string, Promise<string | undefined>>();

function owner(guild: string) {
  const cached = owners.get(guild);
  if (cached) return cached;
  if (owners.size >= 120) owners.delete(owners.keys().next().value!);
  const load = phoenix.stores.sql<{ payload: string }>(
    "SELECT CAST(v AS TEXT) AS payload FROM guilds WHERE k = ? LIMIT 1", guild.padStart(20, "0"),
  ).then(([row]) => {
    if (!row?.payload) return;
    const data = JSON.parse(row.payload) as { owner_id?: string };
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
