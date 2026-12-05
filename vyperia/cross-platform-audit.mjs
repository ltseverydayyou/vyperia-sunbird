import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { load, source, upstream } from "./source.mjs";

const checkout = process.argv[2] && resolve(process.argv[2]);
if (!checkout) throw new Error("Usage: node vyperia/cross-platform-audit.mjs <Vencord checkout>");
const limits = load("android-limits.json");
const groups = load("plugin-groups.json");
const rows = [
  ...Object.entries(load("ports.json")).map(([id, port]) => ({ id, port, path: "vyperia/ports/" + id + ".ts", format: "JS" })),
  ...Object.entries(load("native-ports.json")).map(([id, port]) => ({ id, port, path: "plugins/" + port.component + "/src/lib.rs", format: "WASM" })),
].sort((a, b) => a.id.localeCompare(b.id));
const notes = {
  "typing-indicator": "Android native channel and DM row anchors; compact static typing dots on mobile and animated SVG on desktop. Live remote typing and expiration still require a test.",
  "call-timer": "Android voice-dock mount and shared gateway timer. Enable before joining a call and verify removal on disconnect.",
  "server-list-indicators": "Native home rail on both. Android counts locally cached guild memberships and observed online friends. A fresh READY Supplemental seeds the count.",
  "read-all-notifications-button": "Native rail and cached unread state on Android. Android confirms before bulk acknowledgement. Direct messages keep their read state.",
  "pin-dms": "Shared saved categories and picker. Android uses its header launcher and picker. Windows has native relocation. Android reordering must preserve virtualized row indexes and callbacks.",
  "message-logger": "Shared gateway history and account storage. Android has a local cache lookup. Verify decoration, edit merge, bulk deletion, retention, and DM/channel menu placement.",
  "message-click-actions": "Windows JS shortcut path and Android TapTap WASM variant. Android dispatches native Reply or Edit. Validate long-press and text selection interactions.",
  "quick-delete": "Windows keyboard and mouse action. Android long-press action with local permission precheck and account recheck. Confirm menu availability without deleting messages.",
  "platform-indicators": "Shared per-device presence and icon assets. Verify overlapping sessions, profile badge refresh, and icon size on both devices.",
  "valid-user": "Local and authorized user/profile fallback for unknown embed mentions. Verify denied lookups and embed-only mentions emit no notification.",
  "relationship-notifier": "Shared relationship event bookkeeping. Mobile foreground banners and Android OS notification channel for background alerts. Notification permissions and live delivery still require testing.",
  "review-db": "Native desktop and mobile page paths. Verify mobile search, pagination, list scrolling, account actions, and dismissal. Server action uses the native channel header.",
  "permissions-viewer": "Shared role and permissions rendering. Verify mobile tab/sheet navigation and search against a known role on each device.",
};
const md = value => String(value ?? "").replaceAll("|", "\\|").replace(/\s+/g, " ").trim();
const unique = values => [...new Set(values)].sort();
const lines = [
  "# Vyperia Sunbird cross-platform compatibility",
  "",
  "This inventory covers every bundled Vyperia port in the current checkout. It links the original Vencord entry point and records the local implementation paths, platform differences, and tests still needed. The [full upstream inventory](COMPATIBILITY.md) also covers Vencord plugins without a bundled port.",
  "",
  "The JS harness exercises registration and cleanup unless the test record names a particular feature. See the [native device test log](CROSS-PLATFORM.md) for individual device results.",
  "",
  "| Port | Original feature | Group and implementation | Windows | Android | Behavior tests |",
  "| --- | --- | --- | --- | --- | --- |",
];
const tests = readFileSync(new URL("./tests/ports.test.mjs", import.meta.url), "utf8");
let fallback = 0;
for (const { id, port, path, format } of rows) {
  const name = "vyperia-" + id;
  const original = upstream.get(port.upstream);
  const local = join(checkout, original.source);
  const src = existsSync(local) ? readFileSync(local, "utf8")
    : (++fallback, execFileSync("git", ["show", "HEAD:" + original.source], { cwd: checkout, encoding: "utf8" }));
  const detail = src.match(/\bdescription\s*:\s*["'\x60]([^"'\x60\r\n]+)/)?.[1] ?? original.name;
  const implementation = readFileSync(path, "utf8");
  const bridge = format === "JS"
    ? unique([...implementation.matchAll(/\bphoenix\.(\w+)(?:\.(\w+))?/g)].map(([, group, method]) => method ? group + "." + method : group))
    : unique([...implementation.matchAll(/\bfn (init|render|gateway_event|rewrite|message_action|ui_event|double_tapped|deferred|discord_rewrite_response)\b/g)].map(([, kind]) => kind));
  const adapter = "[" + format + "](../" + path + ")";
  const alternate = id === "message-click-actions" ? " and [Android WASM](../plugins/taptap/src/lib.rs)" : "";
  const baseline = format === "JS" && id !== "message-click-actions" ? "JS registration harness" : "WASM device behavior pending unless noted";
  const fixtures = new RegExp('harness\\("' + id + '"', "g");
  const count = [...tests.matchAll(fixtures)].length;
  const test = [baseline, count > 0 ? count + " JS harness references" : "", notes[id] ?? "Native behavior still to verify on both."].filter(Boolean).join(". ");
  lines.push("| " + [
    "[" + name + "](" + source(original) + ")",
    md(detail),
    md(groups[name]) + " · " + adapter + alternate + (bridge.length ? " · " + md(bridge.join(", ")) : ""),
    "Bundled source inspected",
    md(limits[name] ?? "Bundled source inspected"),
    md(test),
  ].join(" | ") + " |");
}
lines.push("", rows.length + " bundled ports. " + fallback + " upstream entry points were read from the pinned local Git tree because the working files were absent.", "");
writeFileSync(new URL("./CROSS-PLATFORM-MATRIX.md", import.meta.url), lines.join("\r\n"));
console.log("Inspected " + rows.length + " port entry points and upstream sources");
