# Vyperia Sunbird 0.1.7

Built for Windows x64 and Android ARM64. First cross-platform release, based on the approved Windows and Android review builds.

## Plugin management

- Android uses native plugin and catalog search. The same matching and status filters are shared with Windows.
- Installed plugins are grouped using their upstream Vencord tags. Android shows compact statuses and keeps the search input when results change.
- Opening an existing catalog entry shows its plugin page. Disabling a plugin, uninstalling an override, reloading, updating, and resetting settings are separate actions.
- Reset restores the plugin's default settings and leaves its saved plugin data in place.

## Android runtime

- Added the native server rail and voice dock to the WASM mount adapter using observed Phoenix accessibility IDs.
- Server List Indicators uses the native guild cache and gateway presence updates. Enable before a fresh connection for a complete initial online count.
- Read All uses cached unread channels and asks for confirmation before submitting acknowledgements on Android. It verifies the active account and limits updates to guild channels. Android v1.2.2 reports actual acknowledged channels and honors Discord HTTP 429 retry_after with bounded retries, rechecking cached read states before each attempt.
- Server rail controls now mount in a separate native toolbar above the list, not as virtualized rows. The list retains original row indexes; its viewport is resized and restored when the controls are enabled or disabled. Labels and hit areas are centered.
- Call Timer shares the existing WASM plugin logic and uses the Android voice dock.
- TypingIndicator 1.1.0 attaches to real Android channel and DM rows using native accessibility anchors. Android uses static dots and desktop retains animation. Live event test pending.
- Background plugin alerts can use an Android notification channel; Android permissions and Do Not Disturb remain in control. Synthetic background delivery and unload cleanup passed on Android. Real relationship event delivery remains untested.

## Updates

- Windows and Android manifests select different, versioned Pages paths. Each platform plugin and runtime has an explicit SHA-256 and plugin runtime requirement.
- Android cannot fall back to the legacy shared plugin or loader feed. New Windows launcher downloads verify SHA-256 when provided by the release manifest.
- Android recognizes exact Windows 0.1.6 overlays for PinDMs, Quick Delete, and Platform Indicators. It retains a recovery copy and uses the APK's Android port when it differs.

## Work still open

See [the per-plugin matrix](CROSS-PLATFORM-MATRIX.md) and [the verification checklist](CROSS-PLATFORM.md). Native DM row relocation on Android, full voice and role parity, real relationship event delivery, and a complete device test for every plugin remain open.

## Release scope

Windows x64: 64 catalog entries. Android ARM64: 64 bundled ports, with 58 listed as available for this platform. Six desktop-only ports remain unavailable; full native behavior is not verified for every listed port. Android Read All rate-limit recovery passed simulated batch tests; a complete live bulk acknowledgement was not performed. The Android package uses the upstream public Phoenix test signing identity, not a private production signing key. Existing installations must have the same signer to update in place.

## Windows plugin browser hotfix (same v0.1.7 release)

- Catalog installs run on an exclusive background worker, with visible download, verification, permission and installation states.
- Desktop settings render from a non-blocking plugin snapshot while the JavaScript engine is busy.
- Reuse the validated platform manifest for up to five minutes; explicit Refresh invalidates the cache. Plugin SHA-256 and permission checks still apply.
- Reuse the validated WASM component instead of checking it twice. Shared mobile source improvements are not yet included in the published Android APK.
- Three simulated contention/cache tests and 73 existing regression tests passed. Live interaction on the final Windows binary remains to be verified.

## Windows Phoenix 2498 compatibility update

- Native PinDMs now recognizes validated Windows x64 layouts for Phoenix 0.1.0.2383 and 0.1.0.2498, including their different DM cache offsets. The runtime verifies function boundaries, calls, literal references and hookable entries before installing; other builds retain the fallback.
- Settings now names unavailable patches instead of displaying only a count.
- Offline sigscan passed native DM grouping on both exact executable builds; 2383 passed all locators. On 2498 the attachment-favorite and poster locators still fail. All 73 plugin/feed regression tests passed and the optimized candidate built. Live native DM interaction on 2498 subsequently passed the checks below.

- Live test on December 6, 2026: upgraded the installed Phoenix application to the verified 2498 distribution while retaining account and plugin data; launched the local candidate explicitly. Native PinDMs placement, pin and unpin, real row relocation, category collapse/expand, and existing category color rendered correctly. The temporary test pin was removed. Server rail controls and platform indicators rendered; an existing catalog plugin reinstalled successfully. Patch Health reported only favorite_media unavailable. The older application binaries are backed up. A separate local test shortcut preserves the candidate without changing automatic update preferences; the compatibility candidate was initially tested separately from the public launcher.

## Native Windows installer and boot screen update

- Native Win32 installer shows the installed and published Sunbird runtime versions, installed Phoenix version and newest supported feed entry. Stay remembers a specific offered build; Update downloads the exact pinned distribution, verifies its size and SHA-256, safely extracts files and applies it with rollback on file-swap failure. Previously downloaded valid staged builds remain selectable when offline. An already newer Phoenix is never downgraded. The setup page can be reopened with --setup; --update-only remains silent and updates Sunbird only.
- Dark native startup window displays actual phases and Phoenix download percentages; it waits for a visible Discord window after launch, with a bounded timeout. Yellow Android adaptive-icon artwork is reused in seven EXE icon sizes and in shortcuts. The launcher checks both feeds concurrently and reuses the already fetched Sunbird manifest.
- Verification: 18 launcher tests plus the separately run real-package 2383-to-2498 upgrade test passed. Both version-selection states were exercised in live windows; Stay forwarded to the existing current client and Cancel closed the older-build fixture without installing anything. Full fresh network installation was not exercised end-to-end. Local test shortcuts use the patched runtime explicitly. Android remains on its original v0.1.7 build.
