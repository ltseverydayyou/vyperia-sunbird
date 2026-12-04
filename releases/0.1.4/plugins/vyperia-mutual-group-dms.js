// @description Port to Discord Phoenix (Rust). Original by amia (https://discord.com/users/142007603549962240).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord-read

                                                                     
                                                                                                          
const valid = /^\d{17,20}$/;

const remove = phoenix.ui.addProfileTab({
  title: "Mutual Group DMs",
  async render({ userId }) {
    if (!userId || !valid.test(userId)) return [];
    try {
      const res = await phoenix.discord.get("/users/@me/channels");
      if (!res.ok) return [{ type: "text", text: "Could not load group DMs." }];
      const value = res.json         ();
      const groups = Array.isArray(value) ? value.filter(group =>
        group?.type === 3 && valid.test(group.id ?? "")
        && (group.recipients?.some(user => user.id === userId) || group.recipient_ids?.includes(userId)),
      ) : [];
      if (!groups.length) return [{ type: "text", text: "You share no group DMs with this user." }];
      return groups.slice(0, 50).map(group => {
        const label = group.name || group.recipients?.map(user => user.global_name || user.username).filter(Boolean).join(", ") || "Group DM";
        const link = "discord://-/channels/@me/" + group.id;
        return {
          type: "button", label: label.slice(0, 100), onPress() {
            if (phoenix.ui.openUrl) phoenix.ui.openUrl(link);
            else phoenix.ui.copy("https://discord.com/channels/@me/" + group.id);
          },
        };
      });
    } catch {
      return [{ type: "text", text: "Could not load group DMs." }];
    }
  },
});
phoenix.onUnload(remove);
