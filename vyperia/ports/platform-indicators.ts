type Client = "desktop" | "mobile" | "web" | "embedded" | "vr";
type Status = "online" | "idle" | "dnd";
type Clients = Partial<Record<Client, Status>>;
type Presence = { user?: { id?: string; bot?: boolean }; user_id?: string; status?: string; client_status?: Clients | null };
type Member = { user?: { id?: string; bot?: boolean }; presence?: Presence };
type Session = { session_id?: string; status?: string; client_info?: { client?: string } };
type PlatformRow = string | [string, string] | { platform: string; status?: string };
type CachedPresence = {
  status?: string;
  platforms?: PlatformRow[] | Record<string, string>;
  mobile_online?: boolean;
  vr_online?: boolean;
};
type Extra = {
  presences?: Presence[];
  merged_presences?: { friends?: Presence[]; guilds?: Presence[][] };
  ops?: { items?: { member?: Member }[]; item?: { member?: Member } }[];
};

const platforms: { id: Client; label: string; path: string; viewBox: string }[] = [
  { id: "desktop", label: "Desktop", viewBox: "0 0 24 24", path: "M4 2.5c-1.103 0-2 .897-2 2v11c0 1.104.897 2 2 2h7v2H7v2h10v-2h-4v-2h7c1.103 0 2-.896 2-2v-11c0-1.103-.897-2-2-2H4Zm16 2v9H4v-9h16Z" },
  { id: "mobile", label: "Mobile", viewBox: "-250 0 1500 1500", path: "M 187 0 L 813 0 C 916.277 0 1000 83.723 1000 187 L 1000 1313 C 1000 1416.277 916.277 1500 813 1500 L 187 1500 C 83.723 1500 0 1416.277 0 1313 L 0 187 C 0 83.723 83.723 0 187 0 Z M 125 1000 L 875 1000 L 875 250 L 125 250 Z M 500 1125 C 430.964 1125 375 1180.964 375 1250 C 375 1319.036 430.964 1375 500 1375 C 569.036 1375 625 1319.036 625 1250 C 625 1180.964 569.036 1125 500 1125 Z" },
  { id: "web", label: "Web", viewBox: "0 0 24 24", path: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93Zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39Z" },
  { id: "embedded", label: "Console", viewBox: "0 0 24 24", path: "M3.06 20.4q-1.53 0-2.37-1.065T.06 16.74l1.26-9q.27-1.8 1.605-2.97T6.06 3.6h11.88q1.8 0 3.135 1.17t1.605 2.97l1.26 9q.21 1.53-.63 2.595T20.94 20.4q-.63 0-1.17-.225T18.78 19.5l-2.7-2.7H7.92l-2.7 2.7q-.45.45-.99.675t-1.17.225Zm14.94-7.2q.51 0 .855-.345T19.2 12q0-.51-.345-.855T18 10.8q-.51 0-.855.345T16.8 12q0 .51.345 .855T18 13.2Zm-2.4-3.6q.51 0 .855-.345T16.8 8.4q0-.51-.345-.855T15.6 7.2q-.51 0-.855.345T14.4 8.4q0 .51.345 .855T15.6 9.6ZM6.9 13.2h1.8v-2.1h2.1v-1.8h-2.1v-2.1h-1.8v2.1h-2.1v1.8h2.1v2.1Z" },
  { id: "vr", label: "VR", viewBox: "0 0 24 24", path: "M8.46 8.64a1 1 0 0 1 1 1c0 .44-.3.8-.72.92l-.11.07c-.08.06-.2.19-.2.41a.99.99 0 0 1-.98.86h-.06a1 1 0 0 1-.94-1.05l.02-.32c.05-1.06.92-1.9 1.99-1.9ZM15.55 5a5.5 5.5 0 0 1 5.15 3.67h.3a2 2 0 0 1 2 2v3.18a2 2 0 0 1-2 1.99h-.2A4.54 4.54 0 0 1 16.55 19a4.45 4.45 0 0 1-3.6-1.83 1.2 1.2 0 0 0-1.9 0 4.44 4.44 0 0 1-3.9 1.82 4.54 4.54 0 0 1-3.94-3.15H3a2 2 0 0 1-2-2v-3.18c0-1.1.9-1.99 2-1.99h.3A5.5 5.5 0 0 1 8.46 5h7.09Zm-7.1 2C6.6 7 5.06 8.5 4.97 10.41l-.02.66v3.18c0 1.43 1.05 2.66 2.34 2.74.85.06 1.63-.32 2.14-1.01a3.2 3.2 0 0 1 2.57-1.3c1 0 1.97.48 2.57 1.3.5.69 1.3 1.08 2.14 1.01 1.3-.08 2.34-1.31 2.34-2.74l-.02-3.84a3.54 3.54 0 0 0-3.49-3.43H8.45Z" },
];
const colors = { online: 0xff23a55a, idle: 0xfff0b232, dnd: 0xfff23f43 };
const labels = { online: "Online", idle: "Idle", dnd: "Do Not Disturb" };
const cache = new Map<string, Clients>();
const fromStore = new Set<string>();
const gatewayOffline = new Set<string>();
const rendered = new Set<string>();
const bots = new Set<string>();
const signals = new Set<string>();
const recent = new Set<string>();
const queued = new Set<string>();
const sampled = new Set<string>();
let self: string | null = null;
let member: Phoenix.Remover | undefined;
let header: Phoenix.Remover | undefined;
let drawn = 0;
let updates = 0;
let nativeReads = 0;
let generation = 0;
let running = false;
let stopped = false;
const native = ["windows", "linux", "macos"].includes(phoenix.platform) && Boolean(phoenix.discord?.command);

const opts = phoenix.settings.define({
  memberList: { title: "Member and DM lists", type: "switch", default: true, onChange: () => member?.update?.() },
  messageHeaders: { title: "Message headers", type: "switch", default: true, onChange: () => header?.update?.() },
  messageMenu: { title: "Device details in message menu", type: "switch", default: true },
  profileBadges: { title: "Profile device badges", type: "switch", default: true },
  showSelf: { title: "Show my devices", type: "switch", default: true, onChange: () => refresh() },
  ignoreBots: { title: "Ignore bots", type: "switch", default: true, onChange: () => refresh() },
  details: {
    title: "Show diagnostics",
    type: "button",
    onPress() {
      void phoenix.ui.showSheet({
        title: "Platform Indicators",
        text: [
          `Presence signals: ${Array.from(signals).join(", ") || "none"}`,
          `Presence changes: ${updates}`,
          `Native presence reads: ${nativeReads}`,
          `Users with a device: ${cache.size}`,
          `User rows seen: ${rendered.size}`,
          `Indicator renders: ${drawn}`,
        ].join("\n"),
      });
    },
  },
});

function refresh(id?: string) {
  member?.update?.(id);
  header?.update?.(id);
}

function isStatus(value: unknown): value is Status {
  return value === "online" || value === "idle" || value === "dnd";
}

function statusOf(raw?: string): Status | undefined {
  const value = typeof raw === "string" ? raw.toLowerCase() : undefined;
  return isStatus(value) ? value : undefined;
}

function remember(set: Set<string>, id: string, limit: number) {
  if (set.size >= limit && !set.has(id)) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) set.delete(oldest);
  }
  set.add(id);
}

function setPresence(id: string, next: Clients, nativeSource = false) {
  const prev = cache.get(id);
  if (nativeSource && (gatewayOffline.has(id) || (prev && !fromStore.has(id)))) return;
  if (!nativeSource) {
    fromStore.delete(id);
    if (Object.keys(next).length) gatewayOffline.delete(id);
    else remember(gatewayOffline, id, 16000);
  }
  if (platforms.every(({ id: key }) => prev?.[key] === next[key])) return;

  if (Object.keys(next).length) {
    if (!prev && cache.size >= 16_000) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) {
        cache.delete(oldest);
        fromStore.delete(oldest);
        if (rendered.has(oldest)) refresh(oldest);
      }
    }
    cache.set(id, next);
    if (nativeSource) fromStore.add(id);
  } else {
    cache.delete(id);
    fromStore.delete(id);
  }
  updates++;
  if (rendered.has(id)) refresh(id);
}

function readPresence(raw?: Presence, fallback?: string) {
  const id = raw?.user?.id ?? raw?.user_id ?? fallback;
  if (!raw || typeof id !== "string" || !/^\d{17,20}$/.test(id)) return;
  if (raw.user?.bot) remember(bots, id, 4000);
  if (raw.status === "offline" || raw.status === "invisible") {
    setPresence(id, {});
    return;
  }
  if (!raw.client_status || typeof raw.client_status !== "object") {
    if (statusOf(raw.status) && gatewayOffline.delete(id)) {
      sampled.delete(id);
      sample(id);
    }
    return;
  }
  const next: Clients = {};
  for (const { id: key } of platforms) {
    const status = raw.client_status[key];
    if (isStatus(status)) next[key] = status;
  }
  setPresence(id, next);
}

function readList(list?: Presence[]) {
  if (Array.isArray(list)) for (const raw of list) readPresence(raw);
}

function readMember(member?: Member) {
  if (member?.user?.bot && member.user.id) remember(bots, member.user.id, 4000);
  readPresence(member?.presence, member?.user?.id);
}

function supplemental(payload: Extra) {
  readList(payload?.presences);
  readList(payload?.merged_presences?.friends);
  if (Array.isArray(payload?.merged_presences?.guilds)) {
    for (const group of payload.merged_presences.guilds) readList(group);
  }
}

function readMembers(payload: Extra) {
  readList(payload?.presences);
  if (!Array.isArray(payload?.ops)) return;
  for (const op of payload.ops) {
    if (Array.isArray(op.items)) for (const item of op.items) readMember(item?.member);
    else readMember(op.item?.member);
  }
}

function readSessions(raw: Session[] | { sessions?: Session[] }) {
  const sessions = Array.isArray(raw) ? raw : raw?.sessions;
  if (!self || !Array.isArray(sessions)) return;
  const next: Clients = {};
  const rank = { online: 3, idle: 2, dnd: 1 };
  for (const session of sessions) {
    const key = session?.client_info?.client;
    const status = session?.status;
    if (!isStatus(status) || !platforms.some(({ id }) => id === key)) continue;
    const client = key as Client;
    const prior = next[client];
    if (!prior || rank[prior] < rank[status]) next[client] = status;
  }
  setPresence(self, next);
}

function readNative(id: string, raw?: CachedPresence) {
  if (!raw) return;
  const overall = typeof raw.status === "string" ? raw.status.toLowerCase() : undefined;
  if (overall === "offline" || overall === "invisible") {
    setPresence(id, {}, true);
    return;
  }
  const status = statusOf(overall);
  const next: Clients = {};
  const values = raw.platforms;
  for (const { id: key } of platforms) {
    if (Array.isArray(values)) {
      const active = values.find(value => {
        const name = typeof value === "string" ? value : Array.isArray(value) ? value[0] : value?.platform;
        return typeof name === "string" && name.toLowerCase() === key;
      });
      if (active) {
        const rawStatus = typeof active === "string" ? undefined : Array.isArray(active) ? active[1] : active.status;
        const color = statusOf(rawStatus) ?? status;
        if (color) next[key] = color;
      }
    } else {
      const color = statusOf(values?.[key]);
      if (color) next[key] = color;
    }
  }
  if (status && raw.mobile_online) next.mobile ??= status;
  if (status && raw.vr_online) next.vr ??= status;
  if (status && id === self) next.desktop ??= status;
  setPresence(id, next, true);
}

async function drain() {
  if (running) return;
  running = true;
  try {
    while (!stopped && queued.size) {
      const id = queued.values().next().value;
      if (!id) break;
      queued.delete(id);
      const account = generation;
      try {
        const presence = await phoenix.discord.command<CachedPresence>("get_presence", { user_id: id });
        if (!stopped && account === generation) {
          nativeReads++;
          readNative(id, presence);
        }
      } catch {
        if (!stopped && account === generation) sampled.delete(id);
      }
    }
  } finally {
    running = false;
  }
}

function sample(id: string) {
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
    if (!opts.memberList && !opts.messageHeaders && !opts.messageMenu) continue;
    for (const id of [...recent].slice(-24)) queued.add(id);
    void drain();
  }
}

function bind<T>(name: string, fn: (payload: T) => void) {
  const handle = phoenix.gateway[name];
  if (!handle) return;
  phoenix.on(handle, payload => fn(payload as T));
  signals.add(name);
}

bind("ready", (payload: { user?: { id?: string } }) => {
  const current = payload?.user?.id;
  if (typeof current !== "string") return;
  self = current;
  generation++;
  cache.clear();
  fromStore.clear();
  gatewayOffline.clear();
  bots.clear();
  queued.clear();
  sampled.clear();
  recent.clear();
  refresh();
  sample(current);
});
bind("readySupplemental", supplemental);
bind("presenceUpdate", readPresence);
bind("presencesReplace", (payload: Presence[] | Extra) => Array.isArray(payload) ? readList(payload) : supplemental(payload));
bind("guildMembersChunk", (payload: Extra) => readList(payload?.presences));
bind("guildMemberListUpdate", readMembers);
bind("sessionsReplace", readSessions);

function shown(userId: string) {
  if ((!opts.showSelf && userId === self) || (opts.ignoreBots && bots.has(userId))) return;
  return cache.get(userId);
}

function render(userId: string): Phoenix.Rendered {
  remember(rendered, userId, 5000);
  sample(userId);
  const clients = shown(userId);
  if (!clients) return;
  const icons: Phoenix.RenderedIcon[] = [];
  const names: string[] = [];
  for (const { id, label, path, viewBox } of platforms) {
    const status = clients[id];
    if (!status) continue;
    names.push(label);
    icons.push({
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><path fill-rule="evenodd" d="${path}"/></svg>`,
      color: colors[status],
    });
  }
  drawn++;
  return { text: names.join(" · "), icons };
}

member = phoenix.ui.addMemberDecoration?.({ render: ({ userId }) => opts.memberList ? render(userId) : null });
header = phoenix.ui.addMessageHeaderDecoration?.({ render: ({ userId }) => opts.messageHeaders ? render(userId) : null });
if (native) {
  void resample();
  void phoenix.discord.me().then(user => {
    if (stopped || !user?.id) return;
    self ??= user.id;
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

const badgeArt = "https://gitlab.com/ltseverydayyou/vyperia-sunbird/-/raw/5b0bf5b/web/plugins/platform-indicators/";
const profile = native && phoenix.discord.onResponse?.({ method: "GET", pathPrefix: "/users/", pathSuffix: "/profile" }, async res => {
  if (stopped || !opts.profileBadges || res.status !== 200) return;
  const id = /^\/users\/(\d{17,20})\/profile(?:\?|$)/.exec(res.path)?.[1];
  if (!id) return;
  const data = res.json<{ user?: { id?: string; bot?: boolean }; badges?: Record<string, unknown>[] }>();
  if (!data || typeof data !== "object" || (data.user?.id && data.user.id !== id)) return;
  if (data.user?.bot) remember(bots, id, 4000);
  if ((!opts.showSelf && id === self) || (opts.ignoreBots && bots.has(id))) return;
  if (!gatewayOffline.has(id) && (!cache.has(id) || fromStore.has(id))) {
    const account = generation;
    try {
      const current = await Promise.race([
        phoenix.discord.command<CachedPresence>("get_presence", { user_id: id }),
        phoenix.sleep(750).then(() => undefined),
      ]);
      if (!stopped && account === generation && current) readNative(id, current);
    } catch {}
  }
  if (stopped) return;
  const clients = shown(id);
  if (!clients) return;
  if (data.badges !== undefined && !Array.isArray(data.badges)) return;
  const badges = platforms.flatMap(({ id: key, label }, i) => {
    const status = clients[key];
    if (!status) return [];
    const url = badgeArt + key + "-" + status + ".png";
    const encoded = Array.from(url, ch => ch.charCodeAt(0).toString(16).padStart(2, "0")).join("");
    return [{
      id: String(980000000 + i),
      description: label + " · " + labels[status] + " (Platform Indicators)",
      icon: "phx_u_" + encoded,
      simple_icon_url: url,
    }];
  });
  const existing = (data.badges ?? []).filter(badge => !platforms.some((_, i) => badge.id === String(980000000 + i)) || !String(badge.description ?? "").endsWith("(Platform Indicators)"));
  return { body: { ...data, badges: [...badges, ...existing] } };
});
phoenix.onUnload(() => {
  stopped = true;
  queued.clear();
  member?.();
  header?.();
  menu();
  if (profile) profile();
});
