import { writeFileSync } from "node:fs";
import { commit, folder, load, source, upstream } from "./source.mjs";
import { gap } from "./port-coverage.mjs";

const js = Object.entries(load("ports.json"));
const native = Object.entries(load("native-ports.json"));
const ports = new Map();
for (const [name, value] of [...js, ...native]) {
  const group = ports.get(value.upstream) ?? [];
  group.push({ name, ...value });
  ports.set(value.upstream, group);
}
const notes = {
  clientTheme: "Applies the selected color to Phoenix's native theme palette.",
  copyStickerLinks: "Copies or opens PNG, GIF or Lottie links from the native message menu.",
  forceOwnerCrown: "Shows a crown in message headers using the server owner in Phoenix's cache.",
  friendsSince: "Shows the friendship date in the native profile actions.",
  imageLink: "Shows the original URL under image-only messages and offers to copy it.",
  messageClickActions: "Double-click to edit or reply after native child controls handle clicks. Separate Quick Delete port handles Backspace + click with permission checks.",
  mutualGroupDMs: "Lists mutual group DMs from the viewer's own channels and opens them through Phoenix.",
  previewMessage: "Previews the native composer draft or command text privately. Attachments and native Markdown preview need additional renderer support.",
  roleColorEverywhere: "Colors message text from the highest cached member role. Other role-color surfaces need their own Phoenix hooks.",
  showConnections: "Lists public connected accounts in a profile action with supported provider links.",
  sortFriendRequests: "Opens a dated and sorted pending-request list from the account bar.",
  unindent: "Trims common indentation from code fences when sending or editing.",
  userMessagesPronouns: "Shows cached Discord pronouns in message headers and loads them from a message action.",
  userVoiceShow: "Shows observed voice state in message headers, member rows and profile actions.",
  validReply: "Fetches a missing referenced message and adds a local reply preview.",
  whoReacted: "Shows reaction users, including super reactions, in the message menu.",
  anonymiseFileNames: "Random, consistent or timestamp names for cloud attachments, with a channel toggle and preserved extensions.",
  clearURLs: "Cleans common tracking parameters on send and edit. The current rules are narrower than the ClearURLs database.",
  copyEmojiMarkdown: "Copy a custom emoji from the message menu.",
  copyFileContents: "Copy a small text attachment from the message menu.",
  copyUserURLs: "Copy a profile URL from one of that user's message menus.",
  customCommands: "Templates and named arguments through Sunbird slash commands.",
  disableCallIdle: "Toggles the DM and server idle timers exposed by Desktop Sunbird.",
  friendInvites: "Local friend invite management through /friend-invite create, list or revoke.",
  imageFilename: "Filename or URL in a native message accessory.",
  memberCount: "Approximate server totals and online counts in the server tooltip.",
  messageLatency: "Timing from valid message nonces in a message-header accessory.",
  messageLinkEmbeds: "Open a linked-message preview from the message menu on demand.",
  noPendingCount: "Covers friend requests and message requests.",
  noProfileThemes: "Uses the default profile palette for other users and retains the signed-in user's theme.",
  noReplyMention: "Reply ping rules for users and roles in Phoenix's cache, with a composer toggle for the next reply.",
  platformIndicators: "Original Vencord icons in DM rows, member lists, and message headers. Native badges in profiles and DM-side cards on Windows Phoenix 0.1.0.2383. Phoenix refreshes those badges when it fetches the profile.",
  quickMention: "Inserts a mention into the native draft on Windows and copies it on clients without the draft command.",
  replyTimestamp: "Shows the time under a reply when the referenced message is already loaded.",
  reverseImageSearch: "Pick an image and a search provider from the message menu.",
  sendTimestamps: "Native composer button copies a timestamp for now. Use /timestamp for a custom date or time, or inline backtick time syntax.",
  serverInfo: "Server information from the channel header button.",
  showMeYourName: "Usernames in message headers where the cached display name differs.",
  showTimeoutDuration: "Shows the timeout deadline and remaining time using Phoenix's member cache.",
  silentMessageToggle: "Composer toggle applies the silent flag to regular message requests.",
  silentTyping: "Typing visibility, channel exceptions and an optional composer toggle.",
  textReplace: "Literal and regex replacements configured as JSON rules.",
  viewIcons: "Opens avatar, banner, decoration, server and group DM artwork from native message and channel actions.",
  viewRaw: "Message JSON and text through a message action.",
  voiceDownload: "Opens a voice attachment from the message menu.",
};

if (js.some(([, port]) => !notes[port.upstream])) {
  throw new Error("Missing port coverage notes or duplicate Vencord IDs");
}

const rows = [...upstream.values()].map(plugin => {
  const name = plugin.localOnly ? plugin.name : "[" + plugin.name + "](" + source(plugin) + ")";
  const port = ports.get(plugin.id);
  if (!port) return [name, ...gap(plugin)];
  const detail = port[0].detail ?? notes[plugin.id];
  return [name, port.map(p => "`vyperia-" + p.name + "`").join(", "), detail];
});
const count = [...upstream.values()].filter(plugin => !plugin.localOnly).length;
const lines = [
  "# Vencord compatibility",
  "",
  "This audit uses Vencord 1.14.9 from the supplied Desktop checkout at `" + commit + "`.",
  "",
  count + " tracked upstream plugins were inventoried. " + js.length + " JavaScript ports and "
    + native.length + " native WebAssembly ports are included. The table records the available surfaces and remaining Phoenix work.",
  "",
  "| Upstream plugin | Phoenix availability | Details |",
  "| --- | --- | --- |",
  ...rows.map(values => "| " + values.join(" | ") + " |"),
  "",
];
writeFileSync(new URL("COMPATIBILITY.md", folder), lines.join("\n"));
