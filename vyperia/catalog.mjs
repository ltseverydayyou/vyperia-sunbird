import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("./", import.meta.url);
const read = file => JSON.parse(readFileSync(new URL(file, root), "utf8"));
const plugins = read("upstream-plugins.json");
const ports = new Map(Object.entries(read("ports.json")).map(([name, value]) => [value.upstream, name]));
const notes = {
  clearURLs: "Cleans common tracking parameters on send and edit. The current rules are narrower than the ClearURLs database.",
  copyEmojiMarkdown: "Copy a custom emoji from the message menu.",
  copyFileContents: "Copy a small text attachment from the message menu.",
  copyUserURLs: "Copy a profile URL from one of that user's message menus.",
  customCommands: "Templates and named arguments through Sunbird slash commands.",
  disableCallIdle: "Toggles the DM and server idle timers exposed by Desktop Sunbird.",
  imageFilename: "Filename or URL in a native message accessory.",
  memberCount: "Approximate server totals and online counts in the server tooltip.",
  messageLatency: "Timing from valid message nonces in a message-header accessory.",
  messageLinkEmbeds: "Open a linked-message preview from the message menu on demand.",
  noPendingCount: "Covers friend requests and message requests.",
  platformIndicators: "Device icons in DM rows, member lists and message headers. Native device badges in full profiles and DM-side profile cards on Windows Phoenix 0.1.0.2383. Profile badges refresh on a new profile fetch.",
  replyTimestamp: "Shows the time under a reply when the referenced message is already loaded.",
  reverseImageSearch: "Pick an image and a search provider from the message menu.",
  sendTimestamps: "Native composer button copies a timestamp for now. Use /timestamp for a custom date or time, or inline backtick time syntax.",
  serverInfo: "Server information from the channel header button.",
  showMeYourName: "Usernames in message headers where the cached display name differs.",
  silentMessageToggle: "Composer toggle applies the silent flag to regular message requests.",
  silentTyping: "Typing visibility, channel exceptions and an optional composer toggle.",
  textReplace: "Literal and regex replacements configured as JSON rules.",
  viewRaw: "Message JSON and text through a message action.",
  voiceDownload: "Opens a voice attachment from the message menu.",
};
const bundled = {
  alwaysExpandRoles: "always-expand-roles",
  anonymiseFileNames: "anonymise-file-names",
  blurNsfw: "blur-nsfw",
  callTimer: "call-timer",
  dearrow: "dearrow",
  fakeNitro: "fakenitro",
  moreQuickReactions: "more-quick-reactions",
  messageLogger: "message-logger",
  noBlockedMessages: "no-blocked-messages",
  noProfileThemes: "no-profile-themes",
  noReplyMention: "no-reply-mention",
  permissionsViewer: "permissions-viewer",
  readAllNotificationsButton: "read-all",
  relationshipNotifier: "relationship-notifier",
  reviewDB: "reviewdb",
  serverListIndicators: "server-list-indicators",
  showTimeoutDuration: "show-timeout-duration",
  spotifyCrack: "spotify-tweaks",
  translate: "translate",
  typingIndicator: "typing-indicator",
  unsuppressEmbeds: "unsuppress-embeds",
  validUser: "valid-user",
  viewIcons: "view-icons",
};

function row(plugin) {
  const source = `https://github.com/Vendicated/Vencord/blob/4a96887e7ce14119a5f48b5cf13819fc1908ba3b/${plugin.source}`;
  const name = `[${plugin.name}](${source})`;
  const port = ports.get(plugin.id);
  if (port) return [name, `\`vyperia-${port}\``, notes[plugin.id]];
  if (plugin.id === "pinDms") return [name, "Native PinDMs port", "Native DM category relocation and persistent shortcuts; Windows Phoenix 0.1.0.2383 only."];
  if (plugin.id === "consoleShortcuts") return [name, "Native runtime", "Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C and F12 open Sunbird DevTools on supported desktop builds."];
  if (Object.hasOwn(bundled, plugin.id)) return [name, "Sunbird equivalent", `\`${bundled[plugin.id]}\` in Sunbird 0.6.7. Feature coverage can differ.`];
  if (/\.(?:web|browser|dev)$/.test(plugin.id)) return [name, "Web or developer target", "Targets browser or Vencord tooling."];
  if (plugin.usesNative) return [name, "Needs a Phoenix port", "Uses desktop-client APIs or a native Vencord module."];
  if (plugin.usesPatches || plugin.usesWebpack || plugin.usesReact) return [name, "Needs a Phoenix port", "Uses web-client modules, components or patches."];
  return [name, "Needs a Phoenix port", "Plugin integration still needs implementation."];
}

if (ports.size !== Object.keys(notes).length) throw new Error("Every port needs a compatibility note");
const rows = plugins.map(row);
const output = [
  "# Vencord compatibility",
  "",
  `The pinned Vencord tree contains ${plugins.length} user plugin entries. This fork includes ${ports.size} ports. The table also identifies ${Object.keys(bundled).length} features with a bundled Sunbird equivalent.`,
  "",
  "| Upstream plugin | Phoenix availability | Details |",
  "| --- | --- | --- |",
  ...rows.map(values => `| ${values.join(" | ")} |`),
  "",
].join("\n");

writeFileSync(new URL("COMPATIBILITY.md", root), output);
