type Relation = { id?: string; user?: { id?: string }; type?: number; since?: string };
const valid = /^\d{17,20}$/;

const remove = phoenix.ui.addProfileTab({
  title: "Friends Since",
  async render({ userId }) {
    if (!userId || !valid.test(userId)) return [];
    try {
      const result = await phoenix.discord.get("/users/@me/relationships");
      if (!result.ok) return [{ type: "text", text: "Friend dates are unavailable." }];
      const list = result.json<Relation[]>();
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
