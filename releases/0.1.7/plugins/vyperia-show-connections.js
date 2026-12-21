// @description Port to Discord Phoenix (Rust). Original by TheKodeToad (https://discord.com/users/706152404072267788).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord-read http

                                                                                    
const valid = /^\d{17,20}$/;
const providers                                                  = {
  bluesky: ["Bluesky", "https://bsky.app/profile/", "name"],
  github: ["GitHub", "https://github.com/", "name"],
  reddit: ["Reddit", "https://www.reddit.com/user/", "name"],
  spotify: ["Spotify", "https://open.spotify.com/user/", "id"],
  steam: ["Steam", "https://steamcommunity.com/profiles/", "id"],
  tiktok: ["TikTok", "https://www.tiktok.com/@", "name"],
  twitch: ["Twitch", "https://www.twitch.tv/", "name"],
  twitter: ["X", "https://x.com/", "name"],
  xbox: ["Xbox", "https://www.xbox.com/play/user/", "name"],
  youtube: ["YouTube", "https://www.youtube.com/channel/", "id"],
};

const remove = phoenix.ui.addProfileTab({
  title: "Connections",
  async render({ userId }) {
    if (!userId || !valid.test(userId)) return [];
    try {
      const response = await phoenix.discord.get("/users/" + userId + "/profile");
      if (!response.ok) return [{ type: "text", text: "Could not load connections." }];
      const rows = response.json                                       ()?.connected_accounts;
      if (!Array.isArray(rows) || !rows.length) return [{ type: "text", text: "No public connections." }];
      const blocks                         = [];
      for (const row of rows.slice(0, 25)) {
        if (typeof row?.name !== "string" || typeof row.type !== "string") continue;
        const info = Object.hasOwn(providers, row.type) ? providers[row.type] : undefined;
        const name = row.name.slice(0, 100);
        const label = (info?.[0] ?? row.type) + " · " + name;
        const id = info && row[info[2]];
        if (info && id && phoenix.ui.openUrl) {
          const link = info[1] + encodeURIComponent(id.replace(/^@/, ""));
          blocks.push({ type: "button", label, onPress: () => phoenix.ui.openUrl?.(link) });
        } else blocks.push({ type: "text", text: label });
      }
      return blocks;
    } catch {
      return [{ type: "text", text: "Could not load connections." }];
    }
  },
});
phoenix.onUnload(remove);
