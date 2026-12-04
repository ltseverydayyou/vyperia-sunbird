type User = {
  id: string;
  avatar?: string | null;
  banner?: string | null;
  discriminator?: string;
  avatar_decoration_data?: { asset?: string };
};
type IconRow = { label: string; url: string };
const snowflake = /^\d{17,20}$/;
const hash = /^(?:a_)?[a-f\d]{16,64}$/i;
const cdn = "https://cdn.discordapp.com";
const opts = phoenix.settings.define({
  format: {
    type: "select", title: "Image format", default: "png",
    options: ["png", "webp", "jpg"].map(value => ({ value, label: value.toUpperCase() })),
  },
  resolution: {
    type: "select", title: "Image size", default: "1024",
    options: ["128", "256", "512", "1024", "2048", "4096"].map(value => ({ value })),
  },
});

function asset(path: string, key?: string | null) {
  if (!key || !hash.test(key)) return;
  const animated = key.startsWith("a_");
  return cdn + "/" + path + "/" + key + "." + (animated ? "webp" : opts.format)
    + "?size=" + opts.resolution + (animated ? "&animated=true" : "");
}

async function data<T>(path: string) {
  try {
    const res = await phoenix.discord.get(path);
    if (res.ok) return res.json<T>();
  } catch {}
}

async function show(rows: (IconRow | undefined)[]) {
  const images = rows.filter((row): row is IconRow => Boolean(row));
  if (!images.length) {
    phoenix.ui.toast("No artwork available");
    return;
  }
  const index = await phoenix.ui.choose({ title: "View artwork", options: images.map(row => row.label) });
  const selected = images[index];
  if (!selected) return;
  if (phoenix.ui.openUrl) phoenix.ui.openUrl(selected.url);
  else phoenix.ui.copy(selected.url);
}

function row(label: string, url?: string): IconRow | undefined {
  if (url) return { label, url };
}

const message = phoenix.ui.addMessageAction({
  label: "View avatar or profile artwork",
  visible: ({ message }) => snowflake.test(message?.author?.id ?? ""),
  async onPress({ message }) {
    const author = message?.author;
    if (!author || !snowflake.test(author.id)) return;
    const guild = message?.guild_id;
    const path = "/users/" + author.id + "/profile"
      + (guild && snowflake.test(guild) ? "?guild_id=" + guild : "");
    const profile = await data<{ user?: User; guild_member?: { avatar?: string }; guild_member_profile?: { banner?: string } }>(path);
    const user = profile?.user?.id === author.id ? profile.user : author as User;
    const fallback = user.discriminator && user.discriminator !== "0"
      ? Number(user.discriminator) % 5 : Number((BigInt(author.id) >> 22n) % 6n);
    const deco = user.avatar_decoration_data?.asset;
    await show([
      row("Avatar", asset("avatars/" + user.id, user.avatar) ?? cdn + "/embed/avatars/" + fallback + ".png"),
      row("Banner", asset("banners/" + user.id, user.banner)),
      snowflake.test(guild ?? "") ? row("Server avatar", asset("guilds/" + guild + "/users/" + user.id + "/avatars", profile?.guild_member?.avatar)) : undefined,
      snowflake.test(guild ?? "") ? row("Server banner", asset("guilds/" + guild + "/users/" + user.id + "/banners", profile?.guild_member_profile?.banner)) : undefined,
      deco && /^[a-z\d_]{1,72}$/i.test(deco)
        ? row("Avatar decoration", cdn + "/avatar-decoration-presets/" + deco + ".png?size=" + opts.resolution)
        : undefined,
    ]);
  },
});

const header = phoenix.ui.addHeaderButton({
  label: "View server or group DM artwork",
  icon: "res://ic_mana_image",
  async onPress({ channelId }) {
    if (!channelId || !snowflake.test(channelId)) return;
    const channel = await data<{ guild_id?: string; type?: number; icon?: string }>("/channels/" + channelId);
    const guildId = channel?.guild_id;
    if (guildId && snowflake.test(guildId)) {
      const guild = await data<{ icon?: string; banner?: string; splash?: string }>("/guilds/" + guildId);
      await show([
        row("Server icon", asset("icons/" + guildId, guild?.icon)),
        row("Server banner", asset("banners/" + guildId, guild?.banner)),
        row("Invite splash", asset("splashes/" + guildId, guild?.splash)),
      ]);
    } else {
      await show([channel?.type === 3 ? row("Group DM icon", asset("channel-icons/" + channelId, channel.icon)) : undefined]);
    }
  },
});

phoenix.onUnload(() => {
  message();
  header();
});
