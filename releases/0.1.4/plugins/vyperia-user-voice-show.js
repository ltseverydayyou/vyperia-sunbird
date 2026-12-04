// @description Port to Discord Phoenix (Rust). Original by Nuckyz (https://discord.com/users/235834946571337729), LordElias (https://discord.com/users/319460781567639554).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions gateway

                                                                                                                             
                                                     
                                                          
const id = /^\d{17,20}$/;
const observed = new Map               ();
const opts = phoenix.settings.define({
  showInUserProfileModal: { type: "switch", title: "Show in profiles", default: true, onChange: () => profile.update?.() },
  showInMemberList: { type: "switch", title: "Show in member and DM lists", default: true, onChange: () => member?.update?.() },
  showInMessages: { type: "switch", title: "Show in message headers", default: true, onChange: () => header?.update?.() },
});

function refresh(user         ) {
  member?.update?.(user);
  header?.update?.(user);
  profile.update?.(user);
}

function voice(raw       , guild         ) {
  const user = raw?.user_id ?? raw?.member?.user?.id;
  if (!user || !id.test(user)) return;
  if (!raw.channel_id || !id.test(raw.channel_id)) {
    if (observed.delete(user)) refresh(user);
    return;
  }
  const next = { ...raw, guild_id: raw.guild_id ?? guild };
  const before = observed.get(user);
  if (before?.channel_id === next.channel_id && before.guild_id === next.guild_id) return;
  if (observed.size >= 8000 && !before) observed.delete(observed.keys().next().value );
  observed.set(user, next);
  refresh(user);
}

function guild(raw       ) {
  if (Array.isArray(raw?.voice_states)) for (const status of raw.voice_states) voice(status, raw.id);
}

function ready(payload       ) {
  if (observed.size) {
    observed.clear();
    refresh();
  }
  if (Array.isArray(payload?.guilds)) for (const server of payload.guilds) guild(server);
  if (Array.isArray(payload?.voice_states)) for (const status of payload.voice_states) voice(status);
}

const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9zm14-3-1.4 1.4a6.5 6.5 0 0 1 0 9.2L17 18a8.5 8.5 0 0 0 0-12zm3-3-1.4 1.4a10.7 10.7 0 0 1 0 15.2L20 21a12.7 12.7 0 0 0 0-18z"/></svg>';

function render(user         )                   {
  if (user && observed.has(user)) return { text: "In voice", icons: [{ svg: icon }] };
}

const member = phoenix.ui.addMemberDecoration?.({ render: ({ userId }) => opts.showInMemberList ? render(userId) : undefined });
const header = phoenix.ui.addMessageHeaderDecoration?.({ render: ({ userId }) => opts.showInMessages ? render(userId) : undefined });
const profile = phoenix.ui.addProfileTab({
  title: "Voice activity",
  render({ userId }) {
    if (!opts.showInUserProfileModal) return [];
    return [{ type: "text", text: userId && observed.has(userId) ? "In a voice channel." : "No visible voice activity." }];
  },
});

if (phoenix.gateway.ready) phoenix.on(phoenix.gateway.ready, payload => ready(payload         ));
if (phoenix.gateway.guildCreate) phoenix.on(phoenix.gateway.guildCreate, payload => guild(payload         ));
if (phoenix.gateway.voiceStateUpdate) phoenix.on(phoenix.gateway.voiceStateUpdate, payload => voice(payload         ));
if (phoenix.gateway.guildDelete) phoenix.on(phoenix.gateway.guildDelete, payload => {
  for (const [user, status] of observed) {
    if (status.guild_id === payload.id) {
      observed.delete(user);
      refresh(user);
    }
  }
});

phoenix.onUnload(() => {
  member?.();
  header?.();
  profile();
});
