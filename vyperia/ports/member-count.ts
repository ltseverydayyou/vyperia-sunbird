type Counts = { approximate_member_count?: number; approximate_presence_count?: number };
type Result = { until: number; view?: string };
const cache = new Map<string, Result>();
const loading = new Set<string>();
let hook: ReturnType<NonNullable<Phoenix.Ui["addServerTooltip"]>>;
let stopped = false;

async function update(guildId: string) {
  await phoenix.sleep(220);
  if (stopped || (hook.isLatest && !hook.isLatest(guildId))) return;
  try {
    const result = await phoenix.discord.get(`/guilds/${guildId}?with_counts=true`);
    if (stopped) return;
    if (!result.ok) throw new Error();
    const { approximate_member_count: members, approximate_presence_count: online } = result.json<Counts>();
    const rows = [
      typeof online === "number" ? `${online.toLocaleString()} online` : "",
      typeof members === "number" ? `${members.toLocaleString()} members` : "",
    ].filter(Boolean);
    cache.set(guildId, { until: Date.now() + 120_000, view: rows.join(" · ") });
    hook.update?.(guildId);
  } catch {
    if (!stopped) cache.set(guildId, { until: Date.now() + 45_000 });
  }
  if (cache.size > 200) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

if (phoenix.ui.addServerTooltip) {
  hook = phoenix.ui.addServerTooltip({
    render({ guildId }) {
      if (!/^\d{17,20}$/.test(guildId)) return;
      const known = cache.get(guildId);
      if (known && known.until > Date.now()) return known.view;
      if (!loading.has(guildId) && loading.size < 3) {
        loading.add(guildId);
        void update(guildId).finally(() => loading.delete(guildId));
      }
      return known?.view;
    },
  });
  phoenix.onUnload(() => {
    stopped = true;
    hook();
  });
}
