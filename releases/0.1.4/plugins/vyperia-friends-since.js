// @description Port to Discord Phoenix (Rust). Original by Elvyra (https://discord.com/users/708275751816003615), Antti (https://discord.com/users/312974985876471810).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord-read

                                                                                       
const valid = /^\d{17,20}$/;

const remove = phoenix.ui.addProfileTab({
  title: "Friends Since",
  async render({ userId }) {
    if (!userId || !valid.test(userId)) return [];
    try {
      const result = await phoenix.discord.get("/users/@me/relationships");
      if (!result.ok) return [{ type: "text", text: "Friend dates are unavailable." }];
      const list = result.json            ();
      const friend = Array.isArray(list) ? list.find(rel =>
        rel.type === 1 && (rel.id ?? rel.user?.id) === userId,
      ) : undefined;
      const since = Date.parse(friend?.since ?? "");
      if (Number.isFinite(since)) {
        return [{ type: "text", title: "Friends since", text: new Date(since).toLocaleDateString(undefined, { dateStyle: "long" }) }];
      }
    } catch {}
    return [{ type: "text", text: "Discord has no friendship date for this profile." }];
  },
});
phoenix.onUnload(remove);
