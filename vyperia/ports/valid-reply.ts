type Reference = { message_id?: string; channel_id?: string; type?: number };
type Msg = Phoenix.Message & { message_reference?: Reference };
const id = /^\d{17,20}$/;
const cache = new Map<string, Promise<string | undefined>>();
let pending = 0;

function read(channel: string, message: string) {
  const key = channel + "/" + message;
  const current = cache.get(key);
  if (current) return current;
  if (pending >= 4) return;
  if (cache.size >= 300) cache.delete(cache.keys().next().value!);
  pending++;
  const work = phoenix.discord.get("/channels/" + channel + "/messages/" + message).then(response => {
    if (!response.ok) return;
    const data = response.json<Phoenix.Message>();
    if (!data || data.id !== message) return;
    const name = data.author?.global_name || data.author?.username || "Unknown user";
    const body = data.content?.trim().replace(/\s+/g, " ").slice(0, 180) || "Attachment or embed";
    return "Reply to " + name.slice(0, 60) + " · " + body;
  }).catch(() => undefined).finally(() => { pending--; });
  cache.set(key, work);
  return work;
}

const remove = phoenix.ui.addMessageAccessory({
  placement: "content",
  async render({ message, channelId }) {
    if (message?.type !== 19 || message.referenced_message) return;
    const ref = (message as Msg).message_reference;
    const source = ref?.message_id;
    const channel = ref?.channel_id ?? channelId;
    if (!source || !id.test(source) || !channel || !id.test(channel)) return;
    return await read(channel, source);
  },
});
phoenix.onUnload(remove);
