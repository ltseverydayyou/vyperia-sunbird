const needs = new Map([
  ["Account panel layout and the active server profile selector", ["accountPanelServerProfile", "fullUserInChatbox"]],
  ["Native GIF picker results, search and controls", ["betterGifAltText", "betterGifPicker", "favGifSearch"]],
  ["Native attachment grid, preview and picker controls", ["betterUploadButton", "hideAttachments", "noMosaic"]],
  ["Composer keyboard events, caret state and live text changes", ["characterCounter", "ctrlEnterSend", "gifPaste", "noMaskedUrlPaste", "quickReply", "stickerPaste"]],
  ["Native server folder grouping, context actions and icons", ["betterFolders", "plainFolderIcon"]],
  ["Native role detail controls and role context actions", ["betterRoleContext", "betterRoleDot"]],
  ["Native client settings and startup UI controls for this feature", ["betterSettings", "loadingQuotes", "noOnboardingDelay", "vencordToolbox"]],
  ["Native session/device settings rows and their change events", ["betterSessions"]],
  ["A native profile note visibility and input control", ["betterNotes"]],
  ["Native media viewer scale and zoom control", ["biggerStreamPreview", "imageZoom", "unlockedAvatarZoom"]],
  ["Native media, avatar and status animation controls", ["alwaysAnimate", "colorSighted", "noTypingAnimation"]],
  ["Native link trust prompt and selection context menu hooks", ["alwaysTrust", "replaceGoogleSearch"]],
  ["The browser Markdown renderer and its relative-time or code layout hooks", ["dontRoundMyTimestamps", "fixCodeblockGap", "shikiCodeblocks.desktop"]],
  ["Native search result layout and message grouping APIs", ["fullSearchContext"]],
  ["Native emoji and sticker picker filtering and selection hooks", ["expressionCloner", "favEmojiFirst", "greetStickerPicker", "noServerEmojis"]],
  ["The native embed player and image request controls for this media type", ["fixImagesQuality", "fixSpotifyEmbeds.desktop", "fixYoutubeEmbeds.desktop"]],
  ["Native app activity source and presence settings controls", ["customIdle", "customRPC", "gameActivityToggle", "ignoreActivities", "lastfmRichPresence", "streamerModeOnStream"]],
  ["Public profile decoration data and native avatar or profile rendering hooks", ["decor", "fakeProfileThemes", "mentionAvatars", "usrbg"]],
  ["Native voice capture, playback, call input or notification volume controls", ["notificationVolume", "secretRingTone", "vcDoubleClick", "vcNarrator", "voiceMessages", "volumeBooster"]],
  ["Windows voice overlay integration for the app's active voice session", ["xsOverlay"]],
  ["Native selected-account and selected-channel navigation events", ["keepCurrentChannel", "implicitRelationships", "noUnblockToJump"]],
  ["Native username rendering hooks with per-user color slots", ["ircColors"]],
  ["Native anti-spam group presentation and notification suppression decisions", ["iLoveSpam", "onePingPerDM"]],
  ["Native settings forms and the matching guild, forum or invitation actions", ["newGuildSettings", "overrideForumDefaults", "pauseInvitesForever"]],
  ["Native guild navigation and visibility settings for the affected surfaces", ["permissionFreeWill", "showHiddenChannels", "showHiddenThings"]],
  ["Native message spoiler click events and per-message reveal state", ["revealAllSpoilers"]],
  ["Native message toolbar registration and reaction controls", ["showAllMessageButtons", "superReactionTweaks"]],
  ["Native Spotify playback controls and full track, album and artist metadata", ["spotifyControls", "spotifyShareCommands"]],
  ["An Apple Music activity provider and its desktop integration", ["appleMusic.desktop"]],
  ["Native tab and media surfaces for moving a video into a floating window", ["pictureInPicture"]],
  ["A native animation overlay attached to pointer movement", ["oneko"]],
  ["Animated image generation and Phoenix's attachment composer controls", ["petpet"]],
  ["Native experimental settings state and appropriate desktop entry points", ["experiments", "seeSummaries"]],
  ["OS protocol handlers for supported links and a native link-click interceptor", ["openInApp"]],
  ["Browser theme attributes or a native theme selector that can express the same states", ["themeAttributes"]],
  ["Native app startup checkpoints and a duration view", ["startupTimings"]],
  ["Native keyboard binding for the help action on the target build", ["noF1"]],
  ["Native typing indicator style and tooltip hooks", ["typingTweaks"]],
  ["A desktop-safe cosmetic sticker and emoji renderer", ["fakeNitro"]],
  ["Electron's client recovery, logging or React diagnostic interfaces", ["consoleJanitor", "crashHandler", "noDevtoolsWarning", "reactErrorDecoder"]],
  ["Browser media player behavior for this extension", ["youtubeAdblock.desktop"]],
].flatMap(([reason, names]) => names.map(name => [name, reason])));

export function gap(plugin) {
  if (plugin.localOnly) return ["Local checkout only", "This plugin has no tracked Vencord source at the audited commit."];
  if (plugin.id === "consoleShortcuts") {
    return ["Built into Vyperia", "Discord shortcuts open real Chromium DevTools for Sunbird on Windows."];
  }
  if (plugin.id === "f8break") {
    return ["Available in Chromium DevTools", "Use the browser debugger's pause and resume controls for web content."];
  }
  if (/\.(?:web|dev)$/.test(plugin.id)) {
    return ["Browser or developer target", "The upstream plugin targets Vencord's web client or its own development environment."];
  }
  const reason = needs.get(plugin.id);
  return ["Needs a Phoenix adapter", reason ?? "The original uses a client hook that needs a Phoenix implementation."];
}
