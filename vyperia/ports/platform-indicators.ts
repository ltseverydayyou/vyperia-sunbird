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

const platforms: { id: Client; label: string; path: string }[] = [
  { id: "desktop", label: "Desktop", path: "M3 4h18v13h-8v2h4v2H7v-2h4v-2H3zm2 2v9h14V6z" },
  { id: "mobile", label: "Mobile", path: "M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm0 2v12h8V5zm3 13v2h2v-2z" },
  { id: "web", label: "Web", path: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm5 9c-.1-2.1-.7-4-1.6-5.3A8 8 0 0 1 20 11zm-5-7c1 0 2.7 2.6 3 7H9c.3-4.4 2-7 3-7zm-3.4 1.7A12 12 0 0 0 7 11H4a8 8 0 0 1 4.6-5.3zM4 13h3c.1 2.1.7 4 1.6 5.3A8 8 0 0 1 4 13zm8 7c-1 0-2.7-2.6-3-7h6c-.3 4.4-2 7-3 7zm3.4-1.7A12 12 0 0 0 17 13h3a8 8 0 0 1-4.6 5.3z" },
  { id: "embedded", label: "Console", path: "M6 6h12a3 3 0 0 1 3 2.6l1 7a2.8 2.8 0 0 1-4.8 2.3L15.4 16H8.6l-1.8 1.9A2.8 2.8 0 0 1 2 15.6l1-7A3 3 0 0 1 6 6zm1 3v2H5v2h2v2h2v-2h2v-2H9V9zm8 3a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm3-2a1 1 0 1 0 0 2 1 1 0 0 0 0-2z" },
  { id: "vr", label: "VR", path: "M5 5h14a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-2.2l-3.7-3h-2.2l-3.7 3H5a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3zm2.5 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm9 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z" },
];
const colors = { online: 0xff23a55a, idle: 0xfff0b232, dnd: 0xfff23f43 };
const labels = { online: "Online", idle: "Idle", dnd: "Do Not Disturb" };
const cache = new Map<string, Clients>();
const fromStore = new Set<string>();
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
  if (nativeSource && prev && !fromStore.has(id)) return;
  if (!nativeSource) fromStore.delete(id);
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
  if (!raw.client_status || typeof raw.client_status !== "object") return;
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
  for (const { id, label, path } of platforms) {
    const status = clients[id];
    if (!status) continue;
    names.push(label);
    icons.push({
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill-rule="evenodd" d="${path}"/></svg>`,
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

phoenix.onUnload(() => {
  stopped = true;
  queued.clear();
  member?.();
  header?.();
  menu();
});
