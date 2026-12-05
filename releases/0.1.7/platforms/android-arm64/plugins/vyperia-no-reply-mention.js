// @description Port to Discord Phoenix (Rust). Original by DustyAngel47 (https://discord.com/users/714583473804935238), rae (https://discord.com/users/1398136199503282277), pylix (https://discord.com/users/492949202121261067), outfoxxed (https://discord.com/users/837425748435796060).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions discord gateway

                                                                                            
                                                                                                                 
                                                                                                                                
const valid = /^\d{17,20}$/;
const opts = phoenix.settings.define({
  userList: { title: "User IDs", type: "text", default: "", multiline: true },
  roleList: { title: "Role IDs", type: "text", default: "", multiline: true },
  behaviour: {
    title: "When to allow a reply ping", type: "select", default: "only",
    options: [{ value: "only", label: "Only listed users and roles" }, { value: "except", label: "Everyone except listed users and roles" }],
  },
});

function ids(text        ) {
  return new Set(text.split(/[\s,]+/).filter(id => valid.test(id)));
}

async function cached   (table                        , key        ) {
  try {
    const [row] = await phoenix.stores.sql                     (
      'SELECT CAST(v AS TEXT) AS payload FROM ' + table + ' WHERE k = ? LIMIT 1', key,
    );
    if (row?.payload) return JSON.parse(row.payload)     ;
  } catch {}
}

let override                = null;
const button = phoenix.ui.addComposerButton({
  icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 5h16v12h-9l-5 4v-4H4zm2 2v8h2v2l2-2h8V7zm2 3h8v2H8z"/></svg>',
  label: "Allow the native mention setting on the next reply",
  onPress({ channelId }) {
    if (!channelId) return;
    override = override === channelId ? null : channelId;
    button.update({ tint: override ? 0xff807aff : null });
    phoenix.ui.toast(override ? "Next reply uses Discord's mention setting" : "Reply mention rules enabled");
  },
});

const remove = phoenix.discord.onRequest({
  method: "POST", pathPrefix: "/channels/", pathSuffix: "/messages",
}, async req => {
  const channel = /^\/channels\/(\d{17,20})\/messages(?:\?|$)/.exec(req.path)?.[1];
  if (!channel) return;
  const body = req.json      ();
  const ref = body?.message_reference;
  if (!ref?.message_id || !valid.test(ref.message_id) || (ref.type !== undefined && ref.type !== 0)) return;
  if (override === channel) {
    override = null;
    button.update({ tint: null });
    return;
  }
  if (body.allowed_mentions?.replied_user !== true) return;
  const users = ids(opts.userList);
  const roles = ids(opts.roleList);
  let listed = false;
  if (users.size || roles.size) {
    const msg = await cached         ("messages", ref.message_id.padStart(20, "0"));
    const author = msg?.channel_id === channel ? msg.author?.id : undefined;
    listed = Boolean(author && users.has(author));
    if (!listed && author && valid.test(author) && roles.size) {
      const guild = ref.guild_id ?? msg?.guild_id;
      const member = msg?.member ?? (guild && valid.test(guild)
        ? await cached                      ("members", guild.padStart(20, "0") + ":" + author.padStart(20, "0"))
        : undefined);
      listed = Boolean(member?.roles?.some(role => roles.has(role)));
    }
  }
  if (listed === (opts.behaviour === "only")) return;
  return { body: { ...body, allowed_mentions: { ...body.allowed_mentions, replied_user: false } } };
});

phoenix.onUnload(() => {
  button();
  remove();
});
