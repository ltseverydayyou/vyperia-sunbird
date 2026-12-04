# Vyperia Sunbird

Vencord plugin ports for Discord Phoenix. Each port uses Sunbird's plugin API and appears in Settings → Sunbird under a `vyperia-` name. The port description credits the original plugin authors.

## Install

1. Download the plugin pack from [GitLab releases](https://gitlab.com/ltseverydayyou/vyperia-sunbird/-/releases) and extract it.
2. On Windows, run `install-windows.ps1` from the extracted folder to install the full pack. For individual plugins, use **Settings → Sunbird → Install from file** and pick a `dist/vyperia-*.js` file.
3. If you installed the pack into a running client, reopen Phoenix. Enable the Vyperia plugins you want under **Settings → Sunbird**. Turn off the equivalent bundled plugin when using a Vyperia port of the same feature.

The ports are off by default. Windows Discord Phoenix is the primary target. UI availability depends on the Sunbird and Phoenix builds. Platform Indicators uses gateway events and Phoenix's local presence store. It shows a device when the client has that device's status. The [compatibility table](COMPATIBILITY.md) records each feature and its current status.

## Build and test

Run these commands from the repository root with Node.js 24 or newer.

```powershell
node vyperia/build.mjs
node --test vyperia/tests/ports.test.mjs
```

Individual ports live in `vyperia/ports/`. The builder reads their permissions and the pinned upstream credits before writing standalone Sunbird bundles to `vyperia/dist/`. The tests cover plugin registration, cleanup and behavior against a simulated Sunbird API. All 22 ports loaded on Windows Phoenix `0.1.0.2383` with Sunbird `0.6.7` (`45b555e`). The Platform Indicators test confirmed a native presence lookup and indicator render on that build.

The imported runtime comes from [Sunbird](https://github.com/sunbird-tools/sunbird). The plugin inventory follows [Vencord commit `4a96887`](https://github.com/Vendicated/Vencord/tree/4a96887e7ce14119a5f48b5cf13819fc1908ba3b/src/plugins). Current authors and links are resolved from that snapshot.

## Windows update feed

The Vyperia Windows launcher and runtime use the latest GitLab release, not the upstream Sunbird asset service. Releases contain a version.json manifest and CRC-32 checksums for the Windows x64 launcher, runtime, and all 22 JavaScript ports plus the native PinDMs component. PinDMs category relocation is tied to the tested Phoenix 0.1.0.2383 build; a future Discord update may need a new renderer patch.

Stage the Windows release from a successful Rust build and the matching PinDMs WASM:

    node vyperia/stage-release.mjs <Rust release dir> <PinDMs.wasm> <new output dir>

Platform Indicators 0.1.2 adds native profile badges. It requests HTTP permission to fetch fixed PNG artwork hosted in this GitLab project. On Windows Phoenix 0.1.0.2383, both the full profile and DM-side profile card rendered a mobile indicator alongside existing badges. Badges can be cached by Phoenix until the next profile fetch.

The desktop shortcuts open Sunbird's developer dashboard, not Chromium/Electron DevTools.
