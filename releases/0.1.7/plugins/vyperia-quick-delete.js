// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord gateway

const pending = new Set        ();
let active = true;
const id = /^\d{17,20}$/;
const pad = (s        ) => s.padStart(20, "0");
const manage = 1n << 13n;
const view = 1n << 10n;
const admin = 1n << 3n;

async function cached(table        , key        ) {
  const [row] = await phoenix.stores.sql                     (
    "SELECT CAST(v AS TEXT) AS payload FROM " + table + " WHERE k = ? LIMIT 1", key,
  );
  return row?.payload ? JSON.parse(row.payload) : null;
}

function bits(value         )         {
  if (typeof value !== "string" && typeof value !== "number") throw new Error("Missing permissions");
  if (typeof value === "number" && !Number.isSafeInteger(value)) throw new Error("Invalid permissions");
  return BigInt(value);
}

async function canManage(guild        , channel        , user        ) {
  if (!id.test(guild)) return false;
  const [server, member, room] = await Promise.all([
    cached("guilds", pad(guild)),
    cached("members", pad(guild) + ":" + pad(user)),
    cached("channels", pad(guild) + ":" + pad(channel)),
  ]);
  if (!server || !room) return false;
  if (String(server.properties?.owner_id ?? server.owner_id ?? "") === user) return true;
  if (!member || !Array.isArray(member.roles)) return false;
  if (member.communication_disabled_until && Date.parse(member.communication_disabled_until) > Date.now()) return false;
  const roles = Array.isArray(server.roles) ? server.roles : Object.values(server.roles ?? {});
  const selected = new Set        (member.roles.map(String));
  selected.add(guild);
  let flags = 0n;
  for (const roleId of selected) {
    const role = roles.find((r     ) => String(r.id) === roleId)       ;
    if (!role) return false;
    flags |= bits(role.permissions);
  }
  if (flags & admin) return true;
  const source = [10, 11, 12].includes(room.type) ? String(room.parent_id ?? "") : channel;
  if (!id.test(source)) return false;
  const overwrites = await cached("channel_overwrites", pad(guild) + ":" + pad(source));
  if (!Array.isArray(overwrites)) return false;
  const apply = (allow        , deny        ) => { flags = (flags & ~deny) | allow; };
  const everyone = overwrites.find(o => String(o.id) === guild && Number(o.type) === 0);
  if (everyone) apply(bits(everyone.allow), bits(everyone.deny));
  let allow = 0n, deny = 0n;
  for (const o of overwrites) {
    if (Number(o.type) !== 0 || String(o.id) === guild || !selected.has(String(o.id))) continue;
    allow |= bits(o.allow); deny |= bits(o.deny);
  }
  apply(allow, deny);
  const individual = overwrites.find(o => Number(o.type) === 1 && String(o.id) === user);
  if (individual) apply(bits(individual.allow), bits(individual.deny));
  return (flags & (manage | view)) === (manage | view);
}

const removeMessage = (event                        ) => {
  const msg = event.message;
  const me = String(event.currentUserId ?? "");
  const mid = String(msg?.id ?? event.messageId ?? "");
  const channel = String(msg?.channel_id ?? event.channelId ?? "");
  const guild = String(msg?.guild_id ?? "");
  if (!active || !msg?.author?.id || !id.test(me) || !id.test(mid) || !id.test(channel)) return false;
  if ((msg.flags ?? 0) & 64) return false;
  const own = String(msg.author.id) === me;
  if (!own && !id.test(guild)) return false;
  if (pending.has(mid)) return true;
  pending.add(mid);
  void (async () => {
    try {
      if (!own && !await canManage(guild, channel, me)) {
        phoenix.ui.toast("Manage Messages permission could not be verified");
        return;
      }
      if (!active || String((await phoenix.discord.me())?.id ?? "") !== me) return;
      const res = await phoenix.discord.delete("/channels/" + channel + "/messages/" + mid);
      if (!res.ok) phoenix.ui.toast("Discord refused to delete this message");
    } catch {
      if (active) phoenix.ui.toast("Unable to delete this message");
    } finally { pending.delete(mid); }
  })();
  return true;
};

const mobile = phoenix.platform === "android" || phoenix.platform === "ios";
const remove = mobile ? phoenix.ui.addMessageAction({
  label: "Quick Delete",
  danger: true,
  visible: ({ message, currentUserId }) => Boolean(message?.author?.id && currentUserId
    && !((message.flags ?? 0) & 64)
    && (message.author.id === currentUserId || message.guild_id)),
  onPress: removeMessage,
}) : phoenix.ui.onEvent("rowBackspaceClick", removeMessage, { intercept: true });

phoenix.onUnload(() => { active = false; remove(); pending.clear(); });
