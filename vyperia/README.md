# Vyperia Sunbird

Vencord plugin ports for Discord Phoenix. Each port uses Sunbird's plugin API and appears in Settings → Sunbird under a `vyperia-` name. The port description credits the original plugin authors.

## Install

Run the [Vyperia Sunbird Windows x64 installer and launcher](https://ltseverydayyou.github.io/vyperia-sunbird/plugins/sunbird-windows-x86_64.exe). The installer displays the installed and published Sunbird and Phoenix builds. Select Stay to retain your current Phoenix, or Update to install the pinned newer build after reviewing compatibility notes. The new startup window reports download and startup progress. After it starts Phoenix, open **Settings → Sunbird → Install plugins** and choose the ports you want. The launcher, runtime, update manifest and complete plugin catalog are served directly by [Vyperia Sunbird Pages](https://ltseverydayyou.github.io/vyperia-sunbird/).

To migrate from a release-based Vyperia launcher, quit Phoenix and run the Pages launcher once. Existing plugins and settings are retained.

```powershell
$exe = Join-Path $env:TEMP 'Vyperia-Sunbird.exe'
Invoke-WebRequest 'https://ltseverydayyou.github.io/vyperia-sunbird/plugins/sunbird-windows-x86_64.exe' -OutFile $exe
Start-Process $exe -ArgumentList '--update-only' -Wait
Start-Process (Join-Path $env:LOCALAPPDATA 'Vyperia Sunbird\sunbird.exe')
```

To use the ports with an existing Sunbird launcher, extract the plugin pack from the release. Run `install-windows.ps1` to copy the pack, or choose **Settings → Sunbird → Install from file** for a single `dist/vyperia-*.js` or `dist/vyperia-*.wasm` bundle. Reopen Phoenix if it was running during the copy. Enable the plugins you want in **Settings → Sunbird**. If an equivalent stock plugin is already installed, turn it off before enabling the Vyperia port. Both stock and Vyperia ValidUser receive the embed-mention fix; enable only one.

The [compatibility table](COMPATIBILITY.md) lists the ports, their stock replacements, and features that still need Phoenix support. The catalog includes native PinDMs for Windows Phoenix `0.1.0.2383` and `0.1.0.2498` and ReviewDB in user profiles and server channel headers.

Reopen the installer using the Start Menu's **Vyperia Sunbird Setup** shortcut or the launcher's `--setup` argument. `--update-only` remains a silent Sunbird-only update. Native media favoriting has a known limitation on Phoenix 2498.

## Android ARM64

Download the signed APK from the [latest GitHub release](https://github.com/ltseverydayyou/vyperia-sunbird/releases/latest). Install it alongside regular Discord; its package name is `com.discord.phoenix`. Existing Vyperia installs with the matching signature can update in place. The APK uses the public upstream Phoenix test signing identity; verify the release SHA-256 before installing. Android uses its own Pages plugin catalog. Six desktop-only ports are currently unavailable on Android; see the [compatibility matrix](CROSS-PLATFORM-MATRIX.md) for known limitations.

## Platform Indicators and DevTools

Platform Indicators uses Vencord's icon artwork in chat headers, member and DM lists, and native profile badges. Phoenix refreshes profile badges on a fresh profile request. A console icon can appear alongside desktop and mobile when Discord reports an embedded session. A controller connected to the PC uses the same desktop session.

With Phoenix focused on Windows, press **Ctrl+Shift+I**, **Ctrl+Shift+J**, **Ctrl+Shift+C**, or **F12** to open real Chromium DevTools for the Sunbird dashboard. The dashboard's **Native** panel shows Phoenix patch status and installed JavaScript plugin sources. Its **Network** panel shows Phoenix's Discord API requests.

## Build and test

Run these commands from the repository root with Node.js 24 or newer.

```powershell
node vyperia/build.mjs
node vyperia/catalog.mjs
node --test vyperia/tests/ports.test.mjs vyperia/tests/platform-feed.test.mjs
```

Individual ports live in `vyperia/ports/`. The builder reads their permissions and upstream credits before writing standalone bundles to `vyperia/dist/`. The tests cover registration, cleanup and plugin behavior against a simulated Sunbird API. Full and DM-side profile badges have been exercised on Windows Phoenix `0.1.0.2383`. Simultaneous desktop, mobile and console sessions have automated coverage.

The imported runtime comes from [Sunbird](https://github.com/sunbird-tools/sunbird). The plugin inventory follows the supplied Desktop checkout at [Vencord 1.14.9](https://github.com/Vendicated/Vencord/tree/392d76fe6fb49f95edf5493cbcb687693338c541/src/plugins). Each bundle links the original authors. The Rust ports use Sunbird's native plugin SDK.

## Windows and Android builds

Build the components in native-ports.json and plugins/taptap with plugin-pack. Build the Windows x64 release binaries and the Android ARM64 loader. Point JAVA_HOME to a JDK and VYPERIA_APKSIGNER_JAR to the Android SDK's apksigner.jar. Android staging verifies the pinned stock Phoenix splits and the signed APK.

```powershell
node vyperia/stage-release.mjs <Windows release dir> <WASM dir> <new Windows stage>
node vyperia/stage-android.mjs <WASM dir> <ARM64 release dir> <patcher.exe> <stock split dir> <new Android stage>
node vyperia/platform-feed.mjs <version> <Windows stage> <Android stage> <ARM64 release dir> <new Pages stage>
```

The combined Pages stage carries platform-specific manifests under platforms/windows-x86_64/ and platforms/android-arm64/. Their artifacts live under each versioned release directory. Both manifests declare SHA-256 checksums and minimum runtime requirements. The root manifest supports existing Windows launchers. Android reads only its platform feed.

The [review checklist](CROSS-PLATFORM.md), [compatibility matrix](CROSS-PLATFORM-MATRIX.md), and [changelog](CROSS-PLATFORM-CHANGELOG.md) track the release and its remaining limitations. After owner approval, publish the combined Pages stage using the cross-platform release workflow:

```powershell
.\vyperia\publish-cross-platform.ps1 -Version 0.1.7 -Stage <combined Pages stage> -AndroidStage <signed APK stage>
```

Vencord's original Platform Indicators artwork is available under the [GNU General Public License](LICENSE-VENCORD.md).
