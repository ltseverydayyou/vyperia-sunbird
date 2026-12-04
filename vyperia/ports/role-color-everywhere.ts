type Role = { id: string; color?: number; position?: number; colors?: { primary_color?: number } };
type Member = { roles?: string[] };
type Msg = Phoenix.Message & { member?: Member };
const id = /^\d{17,20}$/;
const guilds = new Map<string, Promise<Role[]>>();
const members = new Map<string, Promise<Member | undefined>>();
const opts = phoenix.settings.define({
  colorChatMessages: { type: "switch", title: "Color messages by the author's role", default: true, onChange: () => row.update?.() },
});

function roles(guild: string) {
  const existing = guilds.get(guild);
  if (existing) return existing;
  if (guilds.size >= 80) guilds.delete(guilds.keys().next().value!);
  const load = phoenix.discord.get("/guilds/" + guild + "/roles").then(res => {
    const rows = res.ok ? res.json<Role[]>() : [];
    return Array.isArray(rows) ? rows : [];
  }).catch(() => []);
  guilds.set(guild, load);
  return load;
}

function member(guild: string, user: string) {
  const key = guild.padStart(20, "0") + ":" + user.padStart(20, "0");
  const existing = members.get(key);
  if (existing) return existing;
  if (members.size >= 1000) members.delete(members.keys().next().value!);
  const load = phoenix.stores.sql<{ payload: string }>(
    "SELECT CAST(v AS TEXT) AS payload FROM members WHERE k = ? LIMIT 1", key,
  ).then(([item]) => item?.payload ? JSON.parse(item.payload) as Member : undefined).catch(() => undefined);
  members.set(key, load);
  return load;
}

const row = phoenix.ui.addMessageAccessory({
  placement: "header",
  async render({ message }) {
    const user = message?.author?.id;
    const guild = message?.guild_id;
    if (!opts.colorChatMessages || !user || !id.test(user) || !guild || !id.test(guild)) return;
    const roleIds = (message as Msg | undefined)?.member?.roles ?? (await member(guild, user))?.roles;
    if (!roleIds?.length) return;
    const allRoles = await roles(guild);
    const match = allRoles.filter(role => roleIds.includes(role.id) && (role.colors?.primary_color || role.color))
      .sort((a, b) => (b.position ?? 0) - (a.position ?? 0) || a.id.length - b.id.length || a.id.localeCompare(b.id))[0];
    const color = match?.colors?.primary_color || match?.color;
    if (color && color <= 0xffffff) return { tint: (0xff000000 + color) >>> 0 };
  },
});
phoenix.onUnload(row);
