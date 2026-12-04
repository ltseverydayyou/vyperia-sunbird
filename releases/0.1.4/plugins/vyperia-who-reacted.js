// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560), Kanna (https://discord.com/users/317728561106518019), newwares (https://discord.com/users/421405303951851520).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord-read

                                                                                                                                
                                                                        
                                                        
const id = /^\d{17,20}$/;
const page = 100;

const remove = phoenix.ui.addMessageAction({
  label: "Who reacted",
  visible: ({ message }) => Boolean((message                   )?.reactions?.length),
  async onPress({ message, messageId, channelId }) {
    const ch = message?.channel_id ?? channelId;
    if (!ch || !id.test(ch) || !id.test(messageId)) return;
    const items = ((message                   )?.reactions ?? []).flatMap(reaction => {
      const emoji = reaction.emoji;
      if (!emoji?.name) return [];
      const key = emoji.id && id.test(emoji.id) ? emoji.name + ":" + emoji.id : emoji.name;
      const entries = [{ name: emoji.name, key, kind: 0, count: reaction.count_details?.normal ?? reaction.count ?? 0 }];
      if (reaction.count_details?.burst) entries.push({ name: emoji.name + " · Super", key, kind: 1, count: reaction.count_details.burst });
      return entries.filter(item => item.count > 0);
    });
    if (!items.length) return;
    const chosen = items[await phoenix.ui.choose({
      title: "Who reacted", options: items.map(item => item.name + " (" + item.count + ")"),
    })];
    if (!chosen) return;
    const path = "/channels/" + ch + "/messages/" + messageId + "/reactions/" + encodeURIComponent(chosen.key);
    let after                    ;
    try {
      do {
        const response = await phoenix.discord.get(path + "?limit=" + page + "&type=" + chosen.kind
          + (after ? "&after=" + after : ""));
        if (!response.ok) throw new Error("Reaction request failed");
        const entries = response.json           ();
        if (!Array.isArray(entries) || !entries.length) return;
        const cursor = entries[entries.length - 1]?.id;
        const next = entries.length === page && cursor && id.test(cursor) && cursor !== after;
        const text = entries.map(user => user.global_name || user.username || "Unknown user").join("\n");
        const answer = await phoenix.ui.showSheet({
          title: chosen.name + " reactions", text, options: next ? ["Next page", "Close"] : ["Close"],
        });
        if (!next || answer !== 0) return;
        after = cursor;
      } while (after);
    } catch {
      phoenix.ui.toast("Could not load reaction users");
    }
  },
});
phoenix.onUnload(remove);
