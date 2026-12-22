// @description Port to Discord Phoenix (Rust). Original by kemo (https://discord.com/users/715746190813298788), sunnie (https://discord.com/users/406028027768733696), Nuckyz (https://discord.com/users/235834946571337729), V (https://discord.com/users/343383572805058560).
// @author Vyperia
// @version 0.2.1
// @enabled false
// @permissions gateway discord http

/*
 * Vencord, a modification for Discord's desktop app
 * Copyright (c) 2022 Vendicated and contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

                                                               
                                        
                                               
                                           
                                      
                 
              
                   
                  
                                                
                          
  
                                                   
                                                   
                
                      
                     
                  
                   
                           
                          
  
                                                                                     
                       
                  
                                                     
                          
                      
                          
  
                                                          
              
              
                            
                         
                                                                     
                                                                        
  
                                                                  
                                                   
                                                                                           
                               
               
                      
                 
                 
                  
                       
                          
                                 
                                  
  
                                                                                                  

const platforms                                                                 = [
  { id: "desktop", label: "Desktop", viewBox: "0 0 24 24", path: "M4 2.5c-1.103 0-2 .897-2 2v11c0 1.104.897 2 2 2h7v2H7v2h10v-2h-4v-2h7c1.103 0 2-.896 2-2v-11c0-1.103-.897-2-2-2H4Zm16 2v9H4v-9h16Z" },
  { id: "mobile", label: "Mobile", viewBox: "-400 -150 1800 1800", path: "M 187 0 L 813 0 C 916.277 0 1000 83.723 1000 187 L 1000 1313 C 1000 1416.277 916.277 1500 813 1500 L 187 1500 C 83.723 1500 0 1416.277 0 1313 L 0 187 C 0 83.723 83.723 0 187 0 Z M 125 1000 L 875 1000 L 875 250 L 125 250 Z M 500 1125 C 430.964 1125 375 1180.964 375 1250 C 375 1319.036 430.964 1375 500 1375 C 569.036 1375 625 1319.036 625 1250 C 625 1180.964 569.036 1125 500 1125 Z" },
  { id: "web", label: "Web", viewBox: "0 0 24 24", path: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93Zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39Z" },
  { id: "embedded", label: "Embedded (Console or Game)", viewBox: "0 0 24 24", path: "M3.06 20.4q-1.53 0-2.37-1.065T.06 16.74l1.26-9q.27-1.8 1.605-2.97T6.06 3.6h11.88q1.8 0 3.135 1.17t1.605 2.97l1.26 9q.21 1.53-.63 2.595T20.94 20.4q-.63 0-1.17-.225T18.78 19.5l-2.7-2.7H7.92l-2.7 2.7q-.45.45-.99.675t-1.17.225Zm14.94-7.2q.51 0 .855-.345T19.2 12q0-.51-.345-.855T18 10.8q-.51 0-.855.345T16.8 12q0 .51.345 .855T18 13.2Zm-2.4-3.6q.51 0 .855-.345T16.8 8.4q0-.51-.345-.855T15.6 7.2q-.51 0-.855.345T14.4 8.4q0 .51.345 .855T15.6 9.6ZM6.9 13.2h1.8v-2.1h2.1v-1.8h-2.1v-2.1h-1.8v2.1h-2.1v1.8h2.1v2.1Z" },
  { id: "vr", label: "VR", viewBox: "0 4 24 16", path: "M8.46 8.64a1 1 0 0 1 1 1c0 .44-.3.8-.72.92l-.11.07c-.08.06-.2.19-.2.41a.99.99 0 0 1-.98.86h-.06a1 1 0 0 1-.94-1.05l.02-.32c.05-1.06.92-1.9 1.99-1.9ZM15.55 5a5.5 5.5 0 0 1 5.15 3.67h.3a2 2 0 0 1 2 2v3.18a2 2 0 0 1-2 1.99h-.2A4.54 4.54 0 0 1 16.55 19a4.45 4.45 0 0 1-3.6-1.83 1.2 1.2 0 0 0-1.9 0 4.44 4.44 0 0 1-3.9 1.82 4.54 4.54 0 0 1-3.94-3.15H3a2 2 0 0 1-2-2v-3.18c0-1.1.9-1.99 2-1.99h.3A5.5 5.5 0 0 1 8.46 5h7.09Zm-7.1 2C6.6 7 5.06 8.5 4.97 10.41l-.02.66v3.18c0 1.43 1.05 2.66 2.34 2.74.85.06 1.63-.32 2.14-1.01a3.2 3.2 0 0 1 2.57-1.3c1 0 1.97.48 2.57 1.3.5.69 1.3 1.08 2.14 1.01 1.3-.08 2.34-1.31 2.34-2.74l-.02-3.84a3.54 3.54 0 0 0-3.49-3.43H8.45Z" },
];
const colors = { online: 0xff23a55a, idle: 0xfff0b232, dnd: 0xfff23f43 };
const labels = { online: "Online", idle: "Idle", dnd: "Do Not Disturb" };
const rank = { online: 3, idle: 2, dnd: 1 };
const badgeBase = 1_512_084_100;
const badgeAssets = "https://ltseverydayyou.github.io/vyperia-sunbird/releases/0.1.6/plugins/platform-art";
const badgeCdn = "https://cdn.discordapp.com/badge-icons";
const idPattern = /^\d{17,20}$/;
const cache = new Map                       ();
const rendered = new Set        ();
const bots = new Set        ();
const signals = new Set        ();
const recent = new Set        ();
const queued = new Set        ();
const sampled = new Set        ();
const pending = new Map                       ();
let self                = null;
let ownSessions          = {};
let member                             ;
let header                             ;
let drawn = 0;
let badgeRenders = 0;
let updates = 0;
let nativeReads = 0;
let generation = 0;
let running = false;
let stopped = false;
const native = ["windows", "linux", "macos"].includes(phoenix.platform) && Boolean(phoenix.discord?.command);

const opts = phoenix.settings.define({
  memberList: { title: "Member and DM lists", type: "switch", default: true, onChange: () => member?.update?.() },
  messageHeaders: { title: "Message headers", type: "switch", default: true, onChange: () => header?.update?.() },
  profileBadges: { title: "Profiles and profile cards", type: "switch", default: true },
  messageMenu: { title: "Device details in message menu", type: "switch", default: true },
  showSelf: { title: "Show my devices", type: "switch", default: true, onChange: () => refresh() },
  ignoreBots: { title: "Ignore bots", type: "switch", default: true, onChange: () => refresh() },
  details: {
    title: "Show diagnostics",
    type: "button",
    onPress() {
      const owned = shown(self ?? "");
      void phoenix.ui.showSheet({
        title: "Platform Indicators",
        text: [
          `My devices: ${platforms.filter(({ id }) => owned?.[id]).map(({ label }) => label).join(", ") || "none"}`,
          `Presence signals: ${Array.from(signals).join(", ") || "none"}`,
          `Presence changes: ${updates}`,
          `Native presence reads: ${nativeReads}`,
          `User rows seen: ${rendered.size}`,
          `Indicator renders: ${drawn}`,
          `Profile responses decorated: ${badgeRenders}`,
        ].join("\n"),
      });
    },
  },
});

function refresh(id         ) {
  member?.update?.(id);
  header?.update?.(id);
}

function statusOf(raw         )                     {
  if (typeof raw !== "string") return;
  const status = raw.toLowerCase();
  if (status === "online" || status === "idle" || status === "dnd") return status;
  if (status === "do_not_disturb") return "dnd";
}

function clientOf(raw         )                     {
  if (typeof raw !== "string") return;
  switch (raw.toLowerCase()) {
    case "desktop": case "windows": case "win32": case "macos": case "osx": case "linux": return "desktop";
    case "mobile": case "android": case "ios": return "mobile";
    case "web": case "browser": return "web";
    case "embedded": case "console": case "xbox": case "xbox_one": case "xbox_series":
    case "playstation": case "playstation4": case "playstation5": case "ps4": case "ps5": return "embedded";
    case "vr": return "vr";
  }
}

function offline(raw         ) {
  return typeof raw === "string" && /^(offline|invisible)$/i.test(raw);
}

function remember(set             , id        , limit        ) {
  if (set.size >= limit && !set.has(id)) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) set.delete(oldest);
  }
  set.add(id);
}

function pick(clients         , rawClient         , rawStatus         ) {
  const client = clientOf(rawClient);
  const status = statusOf(rawStatus);
  if (!client || !status) return;
  const previous = clients[client];
  if (!previous || rank[status] > rank[previous]) clients[client] = status;
}

function readActivities(next         , activities                        , status                    ) {
  if (!status || !Array.isArray(activities)) return;
  for (const activity of activities) {
    const client = clientOf(activity?.platform);
    if (client === "embedded" || client === "vr") next[client] ??= status;
  }
}

function updatePresence(id        , source                                  , next          = {}) {
  let state = cache.get(id);
  if (!state) {
    if (cache.size >= 16_000) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) {
        cache.delete(oldest);
        if (rendered.has(oldest)) refresh(oldest);
      }
    }
    state = { current: {} };
    cache.set(id, state);
  }
  if (source === "offline") {
    state.gateway = {};
    state.native = {};
    state.offline = true;
    if (id === self) ownSessions = {};
  } else {
    state[source] = next;
    if (source === "gateway") state.offline = false;
  }
  const combined = state.offline ? {} : { ...state.native, ...state.gateway };
  if (id === self) Object.assign(combined, ownSessions);
  if (platforms.every(({ id: key }) => state.current[key] === combined[key])) return;
  state.current = combined;
  updates++;
  if (rendered.has(id)) refresh(id);
}

function readPresence(raw           , fallback         ) {
  const id = raw?.user?.id ?? raw?.user_id ?? fallback;
  if (!raw || typeof id !== "string" || !idPattern.test(id)) return;
  if (raw.user?.bot) remember(bots, id, 4000);
  if (offline(raw.status)) {
    updatePresence(id, "offline");
    return;
  }
  if (!raw.client_status || typeof raw.client_status !== "object") {
    const state = cache.get(id);
    const status = statusOf(raw.status);
    if (status) {
      const next = { ...state?.gateway };
      readActivities(next, raw.activities, status);
      if (state?.offline || Object.keys(next).length) updatePresence(id, "gateway", next);
    }
    return;
  }
  const next          = {};
  for (const [client, status] of Object.entries(raw.client_status)) pick(next, client, status);
  readActivities(next, raw.activities, statusOf(raw.status));
  updatePresence(id, "gateway", next);
}

function readList(list             ) {
  if (Array.isArray(list)) for (const raw of list) readPresence(raw);
}

function readMember(member         ) {
  if (member?.user?.bot && member.user.id) remember(bots, member.user.id, 4000);
  readPresence(member?.presence, member?.user?.id);
}

function supplemental(payload       ) {
  if (payload?.sessions) readSessions(payload.sessions);
  readList(payload?.presences);
  readList(payload?.merged_presences?.friends);
  if (Array.isArray(payload?.merged_presences?.guilds)) {
    for (const group of payload.merged_presences.guilds) readList(group);
  }
}

function readMembers(payload       ) {
  readList(payload?.presences);
  if (!Array.isArray(payload?.ops)) return;
  for (const op of payload.ops) {
    if (Array.isArray(op.items)) for (const item of op.items) readMember(item?.member);
    else readMember(op.item?.member);
  }
}

function sessionsFrom(list                 ) {
  if (!list || typeof list !== "object") return;
  const sessions = Object.values(list);
  if (sessions.length && !sessions.some(row => row?.client_info || row?.clientInfo || row?.session_id || row?.sessionId)) return;
  const next          = {};
  for (const session of sessions) {
    const id = session?.session_id ?? session?.sessionId;
    if (id === "all" || session.active === false) continue;
    const info = session?.client_info ?? session?.clientInfo;
    const client = clientOf(info?.client) ?? clientOf(info?.os);
    pick(next, client, session?.status);
  }
  return next;
}

function readSessions(raw                                                ) {
  const wrapped = raw && !Array.isArray(raw) && "sessions" in raw ? raw                                  : null;
  const next = sessionsFrom(wrapped ? wrapped.sessions : raw                  );
  if (!next) return;
  ownSessions = next;
  if (self) {
    updatePresence(self, "native", cache.get(self)?.native ?? {});
  }
}

function readNative(id        , raw                 ) {
  if (!raw) return;
  if (offline(raw.status)) {
    updatePresence(id, "native");
    return;
  }
  const overall = statusOf(raw.status);
  const next          = {};
  if (Array.isArray(raw.platforms)) {
    for (const row of raw.platforms) {
      if (typeof row === "string") pick(next, row, overall);
      else if (Array.isArray(row)) pick(next, row[0], row[1] ?? overall);
      else pick(next, row?.platform, row?.status ?? overall);
    }
  } else if (raw.platforms && typeof raw.platforms === "object") {
    for (const [client, status] of Object.entries(raw.platforms)) pick(next, client, status);
  }
  if (overall && raw.mobile_online) next.mobile ??= overall;
  if (overall && raw.vr_online) next.vr ??= overall;
  if (overall && id === self) next.desktop ??= overall;
  readActivities(next, raw.activities, overall);
  updatePresence(id, "native", next);
}

function lookup(id        ) {
  if (!native || stopped || !idPattern.test(id)) return;
  const existing = pending.get(id);
  if (existing) return existing;
  if (pending.size >= 6) return;
  const account = generation;
  const request = phoenix.discord.command                ("get_presence", { user_id: id })
    .then(presence => {
      if (stopped || account !== generation) return;
      nativeReads++;
      readNative(id, presence);
    }).catch(() => {
      if (!stopped && account === generation) sampled.delete(id);
    }).finally(() => {
      if (pending.get(id) === request) pending.delete(id);
    });
  pending.set(id, request);
  return request;
}

async function drain() {
  if (running) return;
  running = true;
  try {
    while (!stopped && queued.size) {
      const id = queued.values().next().value;
      if (!id) break;
      queued.delete(id);
      await lookup(id);
    }
  } finally {
    running = false;
  }
}

function sample(id        ) {
  if (!native || stopped || (opts.ignoreBots && bots.has(id))) return;
  recent.delete(id);
  remember(recent, id, 48);
  if (sampled.has(id) || queued.size >= 48) return;
  remember(sampled, id, 1000);
  queued.add(id);
  void drain();
}

async function resample() {
  while (!stopped) {
    await phoenix.sleep(45_000);
    if (stopped) return;
    if (!opts.memberList && !opts.messageHeaders && !opts.messageMenu && !opts.profileBadges) continue;
    for (const id of [...recent].slice(-24)) queued.add(id);
    void drain();
  }
}

function bind   (name        , fn                      ) {
  const handle = phoenix.gateway[name];
  if (!handle) return;
  phoenix.on(handle, payload => fn(payload     ));
  signals.add(name);
}

bind("ready", (payload       ) => {
  const current = payload?.user?.id;
  if (typeof current !== "string") return;
  if (self !== current) {
    if (self) ownSessions = {};
    self = current;
    generation++;
    cache.clear();
    bots.clear();
    queued.clear();
    sampled.clear();
    recent.clear();
    pending.clear();
    refresh();
  }
  supplemental(payload);
  updatePresence(current, "native", cache.get(current)?.native ?? {});
  sample(current);
});
bind("readySupplemental", supplemental);
bind("presenceUpdate", readPresence);
bind("presencesReplace", (payload                    ) => Array.isArray(payload) ? readList(payload) : supplemental(payload));
bind("guildMembersChunk", (payload       ) => readList(payload?.presences));
bind("guildMemberListUpdate", readMembers);
bind("sessionsReplace", readSessions);

function shown(userId        ) {
  if ((!opts.showSelf && userId === self) || (opts.ignoreBots && bots.has(userId))) return;
  const state = cache.get(userId)?.current;
  if (state && platforms.some(({ id }) => state[id])) return state;
}

function artUrl(client        , status        ) {
  return `${badgeAssets}/${client}-${status}.png`;
}

function render(userId        )                   {
  remember(rendered, userId, 5000);
  sample(userId);
  const clients = shown(userId);
  if (!clients) return;
  const icons                         = [];
  const names           = [];
  for (const { id, label, viewBox, path } of platforms) {
    const status = clients[id];
    if (!status) continue;
    names.push(label);
    icons.push({
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><path d="${path}"/></svg>`,
      uri: artUrl(id, status),
      color: colors[status],
    });
  }
  drawn++;
  return { text: names.join(" · "), icons };
}

function hex(text        ) {
  return Array.from(text, char => char.charCodeAt(0).toString(16).padStart(2, "0")).join("");
}

function isPlatformBadge(badge       ) {
  const id = Number(badge?.id ?? badge?.badge_id);
  return (id >= badgeBase && id < badgeBase + platforms.length)
    || (id >= 980_000_000 && id < 980_000_000 + platforms.length);
}

async function addBadges(res                             ) {
  if (stopped || !opts.profileBadges) return;
  const route = /^\/users\/(@me|\d{17,20})\/(profile|badges)(?:\?|$)/.exec(res.path);
  if (!route) return;
  const [, target, kind] = route;
  const directory = kind === "badges";
  const missing = directory && res.status === 404;
  if (!missing && (res.status < 200 || res.status >= 300)) return;
  const data = missing ? {} : res.json           ();
  if (!data || typeof data !== "object" || Array.isArray(data)) return;
  const id = target === "@me" ? self ?? data.user?.id : target;
  if (!id || !idPattern.test(id) || (data.user?.id && data.user.id !== id)) return;
  if (data.badges !== undefined && !Array.isArray(data.badges)) return;
  if (data.user?.bot) remember(bots, id, 4000);
  if (!shown(id) && native && (opts.showSelf || id !== self) && (!opts.ignoreBots || !bots.has(id))) {
    await Promise.race([lookup(id), phoenix.sleep(350)]);
  }
  if (stopped || !opts.profileBadges) return;
  const devices = shown(id);
  if (!devices) return;
  const badges = platforms.flatMap                               (({ id: client, label }, i) => {
    const status = devices[client];
    if (!status) return [];
    const key = badgeBase + i;
    const art = artUrl(client, status);
    const icon = `phx_u_${hex(art)}`;
    const url = `${badgeCdn}/${icon}.png`;
    const name = `${label} · ${labels[status]}`;
    if (!directory) return [{ id: String(key), description: `${name} (Platform Indicators)`, icon, simple_icon_url: art }];
    return [{
      badge_id: key, name, description: name, rarity: 5, owned: true, hidden: false, is_earnable: false,
      simple_icon_url: url, simple_icon_raster_url: url, complex_icon_static_url: url,
    }];
  });
  const existing = Array.isArray(data.badges) ? data.badges.filter(badge => !isPlatformBadge(badge)) : [];
  badgeRenders++;
  return { ...(missing ? { status: 200 } : {}), body: { ...data, badges: [...badges, ...existing] } };
}

member = phoenix.ui.addMemberDecoration?.({ render: ({ userId }) => opts.memberList ? render(userId) : null });
header = phoenix.ui.addMessageHeaderDecoration?.({ render: ({ userId }) => opts.messageHeaders ? render(userId) : null });
const profiles = phoenix.discord.onResponse({ method: "GET", pathPrefix: "/users/", pathSuffix: "/profile" }, addBadges);
const directory = phoenix.discord.onResponse({ method: "GET", pathPrefix: "/users/", pathSuffix: "/badges" }, addBadges);
if (native) {
  void resample();
  void phoenix.discord.me().then(user => {
    if (stopped || !user?.id) return;
    self ??= user.id;
    updatePresence(self, "native", cache.get(self)?.native ?? {});
    sample(self);
  }).catch(() => {});
}

const menu = phoenix.ui.addMessageAction({
  label: "Platform details",
  visible: ({ message, currentUserId }) => {
    self ??= currentUserId;
    const author = message?.author;
    if (opts.messageMenu && author && (!opts.ignoreBots || !author.bot)) sample(author.id);
    return Boolean(opts.messageMenu && author && (!opts.ignoreBots || !author.bot) && shown(author.id));
  },
  onPress: ({ message }) => {
    const author = message?.author;
    const clients = author && shown(author.id);
    if (!clients) return;
    const rows = platforms.flatMap(({ id, label }) => {
      const status = clients[id];
      return status ? [`${label} · ${labels[status]}`] : [];
    });
    void phoenix.ui.showSheet({ title: "Active devices", text: rows.join("\n") });
  },
});

phoenix.onUnload(() => {
  stopped = true;
  queued.clear();
  pending.clear();
  member?.();
  header?.();
  profiles();
  directory();
  menu();
});
