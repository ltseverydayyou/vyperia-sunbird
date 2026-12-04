// @description Port to Discord Phoenix (Rust). Original by V (https://discord.com/users/343383572805058560), \\GGTyler\\ (https://discord.com/users/143117463788191746), Grzesiek11 (https://discord.com/users/368475654662127616).
// @author Vyperia
// @version 0.1.0
// @enabled false
// @permissions messages

const styles = [
  { value: "f", label: "Date and time" },
  { value: "F", label: "Full date and time" },
  { value: "d", label: "Short date" },
  { value: "D", label: "Long date" },
  { value: "t", label: "Short time" },
  { value: "T", label: "Long time" },
  { value: "R", label: "Relative time" },
  { value: "s", label: "Short date, short time" },
  { value: "S", label: "Short date, long time" },
];
let stopped = false;
const opts = phoenix.settings.define({
  inline: { type: "switch", title: "Expand inline times like `12:30`", default: true },
});

function timeToday(hours        , minutes        , suffix         ) {
  if (minutes > 59 || hours > 23 || (suffix && (hours < 1 || hours > 12))) return;
  if (suffix) hours = (hours % 12) + (suffix.toLowerCase() === "pm" ? 12 : 0);
  const now = new Date();
  const date = new Date(now.getTime());
  date.setHours(hours, minutes, 0, 0);
  if (date.getTime() < now.getTime()) date.setDate(date.getDate() + 1);
  return date;
}

function markup(date      , style        ) {
  return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`;
}

const send = phoenix.messages.onSend(text => {
  if (!opts.inline) return;
  const result = text.replace(/`{3,}[\s\S]*?`{3,}|`(\d{1,2}):(\d{2})(?:\s*([ap]m))?`|`[^`\n]*`/gi, (whole, h, m, suffix) => {
    if (h === undefined) return whole;
    const date = timeToday(Number(h), Number(m), suffix);
    return date ? markup(date, "t") : whole;
  });
  if (result !== text) return result;
});

const command = phoenix.commands.register({
  name: "timestamp",
  description: "Send a timestamp. Enter a date or time followed by an optional format.",
  execute(args) {
    let input = args.trim();
    const suffix = /\s+([fFdDtTRsS])$/.exec(input);
    if (suffix) input = input.slice(0, -suffix[0].length).trim();
    const time = /^(\d{1,2}):(\d{2})(?:\s*([ap]m))?$/i.exec(input);
    const date = time ? timeToday(Number(time[1]), Number(time[2]), time[3]) : input ? new Date(input) : new Date();
    if (!date || !Number.isFinite(date.getTime())) {
      phoenix.ui.toast("Enter a time like 18:30 or a date like 2026-12-24T18:30.");
      return;
    }
    return markup(date, suffix?.[1] ?? "f");
  },
});

const button = phoenix.ui.addComposerButton({
  label: "Copy a timestamp for now",
  icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm-1 3h2v5l3 2-1 1.7-4-2.7z" fill-rule="evenodd"/></svg>',
  async onPress() {
    const now = new Date();
    const choice = await phoenix.ui.choose({ title: "Timestamp format", options: styles.map(style => style.label) });
    const style = styles[choice];
    if (stopped || !style) return;
    phoenix.ui.copy(markup(now, style.value));
    phoenix.ui.toast("Timestamp copied");
  },
});
phoenix.onUnload(() => {
  stopped = true;
  send();
  command();
  button();
});
