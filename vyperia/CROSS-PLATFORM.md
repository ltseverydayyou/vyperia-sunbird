# Vyperia Sunbird Windows and Android rework

Release 0.1.7 received owner approval on December 5, 2026. The open items below remain follow-up work.

- [x] Record the working tree and the installed Android host build.
- [ ] Match each bundled plugin against its Vencord source and record feature coverage and device tests.
- [x] Split and verify local Windows and Android Pages feeds; release approved by owner.
- [ ] Exercise update rollback, preserved settings, and plugin lifecycle on both targets.
- [ ] Inspect and expand Android UI, event, composer, notification, and native store adapters.
- [ ] Port and test the desktop-only plugins and the prioritized native plugins.
- [ ] Verify plugin search, filters, settings, and diagnostics with real touch and mouse input.
- [ ] Build and verify Windows x64 and signed Android ARM64 artifacts.
- [x] Install the Android candidate without clearing its data. Verify selected runtime and plugin changes on-device.
- [x] Hand off with a changelog, compatibility matrix, and unresolved items for owner approval.

## Baseline

Windows worktree based on `0fd6c7e` with 15 pre-existing modified or new files. Original Vencord checkout at `392d76fe`. Android `com.discord.phoenix` is 358.2 Alpha (`358202`) on ARM64. The baseline toggle-fix APK and regular Discord are present on the phone.

## Device verification, 2026-12-05

- Installed the signed touch-fix APK in place over `com.discord.phoenix`; SHA-256 `95a4f24646d386de91059c53b8ae914feabefd43af5df7c1fdbab3d2fd81180c`. Existing account session and settings survived.
- Native manager search `pin-dms`: keyboard remained open while results filtered. Disabled filter correctly excluded the enabled plugin. Toggled PinDMs off/on and restored its original enabled state. Runtime listed 64 bundled plugins, 37 enabled, 0 failures.
- Read All and Server List Indicators mounted on the genuine Android server rail. No bulk acknowledgement was submitted.
- The installed Android build requested `/platforms/android-arm64/version.json` and received 404 because the candidate feed has not been published; it did not fall back to Windows assets.
- Prior Windows candidate: release build passed, 15 launcher tests and the management search unit test passed. Live mouse interaction testing remains pending.
- New source: TypingIndicator uses observed `navigation.channel:<id>` and `dm.row:<id>` native row anchors; Android static dots, Windows animated SVG. Account switching clears cached typing state. WASM 1.1.0 built. Live typing and expiration still need validation.
- New source: Android background plugin notifications use the OS notification channel and existing application permissions. No new permission is forced and no Discord message/mention metadata is modified. Synthetic background delivery verified on-device; Android NotificationManager reported the dedicated channel, system sound, and no DND bypass. Unloading the temporary test plugin removed its notification. Real relationship event delivery remains untested.
- JS and feed fixtures: 73 passed, 0 failed.
- Installed the signed native candidate in place, retaining settings and account state: Vyperia-Sunbird-Cross-Platform-Native.apk (SHA-256 7b95467403105da2c65de18591bae2b5a69eb79f7414cf9d53d3d70263deb1c5).
- TypingIndicator 1.1.0 enabled without an initialization error and then restored to its original disabled state. Real remote typing events remain untested.
- Final runtime inventory: 64 plugins, 37 enabled, 0 initialization errors. Local catalog: 64 Windows entries, 58 Android entries; no public deployment.

## Android rail and Read All regression, 2026-12-05

- Reproduced the virtualized-list index offset: two injected child rows were not counted by Phoenix. Moved the controls into a separate native toolbar, reserved its viewport space, preserved list row counts and native row events.
- Installed the signed rail candidate; verified correct server selection with real touch input and checked that Read All and count text are horizontally centered.
- A live Read All attempt reported HTTP 429 after 100 acknowledged channels. Implemented bounded retry_after handling in the native command, including account revalidation and avoiding stale acknowledgements. No full destructive bulk test is being initiated by the assistant.
- Regression checks: 73 JS/feed tests, 6 UI mirror tests, and 2 retry timing tests (portable harness using exact production helper).

- The final Read All 1.2.2 review APK was signed and installed in place; 64 plugins present, 37 enabled, no initialization failures. Four simulated acknowledgement tests passed (resume pending batch, long cooldown, account change, already-read channel).
