type Profile = { user_profile?: { pronouns?: string }; guild_member_profile?: { pronouns?: string } };
const snow = /^\d{17,20}$/;
const cache = new Map<string, { until: number; pronouns: string }>();

function key(user: string, guild?: string) {
  return user + "/" + (guild ?? "");
}

function pronouns(data: Profile) {
  const text = data.guild_member_profile?.pronouns || data.user_profile?.pronouns || "";
  return typeof text === "string" ? text.trim().slice(0, 100) : "";
}

const hook = phoenix.discord.onResponse({
  method: "GET", pathPrefix: "/users/", pathSuffix: "/profile",
}, res => {
  if (res.status !== 200) return;
  const user = /^\/users\/(\d{17,20})\/profile(?:\?|$)/.exec(res.path)?.[1];
  if (!user) return;
  const guild = /[?&]guild_id=(\d{17,20})(?:&|$)/.exec(res.path)?.[1];
  const profile = res.json<Profile>();
  if (!profile || typeof profile !== "object") return;
  if (cache.size >= 300) cache.delete(cache.keys().next().value!);
  cache.set(key(user, guild), { until: Date.now() + 300_000, pronouns: pronouns(profile) });
  headers?.update?.(user);
});

const headers = phoenix.ui.addMessageHeaderDecoration?.({
  render({ userId }) {
    const row = cache.get(key(userId));
    if (row && row.until > Date.now() && row.pronouns) return row.pronouns;
  },
});

const menu = phoenix.ui.addMessageAction({
  label: "Show Discord pronouns",
  visible: ({ message }) => snow.test(message?.author?.id ?? ""),
  async onPress({ message }) {
    const user = message?.author?.id;
    if (!user || !snow.test(user)) return;
    try {
      const result = await phoenix.discord.get("/users/" + user + "/profile");
      if (!result.ok) throw new Error("Could not load profile");
      const text = pronouns(result.json<Profile>() ?? {});
      if (cache.size >= 300) cache.delete(cache.keys().next().value!);
      cache.set(key(user), { until: Date.now() + 300_000, pronouns: text });
      headers?.update?.(user);
      await phoenix.ui.showSheet({ title: "Discord pronouns", text: text || "No pronouns set." });
    } catch {
      phoenix.ui.toast("Could not load Discord pronouns");
    }
  },
});
phoenix.onUnload(() => {
  hook();
  headers?.();
  menu();
});
