# Changelog

All notable changes to **Houxue (厚雪)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Rebranded project to **Houxue (厚雪)** with new geometric snowflake × Git-node visual identity and full desktop/Windows Store icon set.
- Bilingual `README.md` / `README.zh-CN.md`, Apache-2.0 `LICENSE`, `NOTICE`, `TRADEMARK.md`, community templates, and cross-platform GitHub Actions CI & Release workflows.
- Indexed **Large File Viewer** for streaming multi-hundred-MB files with fast search.
- Local HTML preview server and unified IntelliJ-style context menus.
- `npm run check:versions` verifies that `package.json`, `package-lock.json`,
  `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`
  agree; CI runs it together with the frontend unit tests on Node 24.
- `scripts/clean-dist.mjs` replaces the Python helper, so `npm run build` can
  start from an empty `dist/` on any machine with Node.

### Changed
- **Git credentials no longer travel on the command line.** `clone`, `fetch`,
  `pull` and `push` pass the `Authorization` header as `GIT_CONFIG_*`
  environment variables instead of `-c http.<url>.extraheader=…` arguments, and
  `clone` no longer embeds the token in the remote URL (so `origin` is clean by
  construction and the post-clone rewrite is gone).
- Filesystem commands (`read_dir`, `write_file`, `create_entry`,
  `save_pasted_image`, `rename_entry`, `trash_entry`, `path_kind`,
  `dir_signatures`, `reveal_in_explorer`) run on blocking threads instead of the
  IPC thread, so a slow network share no longer freezes the window.
- Restored window layout is clamped to the current viewport, and the bottom tool
  window is capped at 60% of the window height (the spec limit) instead of 78%.

### Fixed
- Desktop builds with the placeholder updater key now report available releases
  through the GitHub API and offer the release page, instead of failing the
  update check and offering an install that cannot work.
- A failing OS watcher re-arms itself (the view refresh already existed, but the
  deaf handle was never replaced).
- `reveal_in_explorer` opens Finder/`xdg-open` on macOS and Linux and returns an
  error where it cannot work, instead of silently succeeding.
- The clone-authentication integration test is deterministic again: accepted
  sockets inherit non-blocking mode on Windows, so the fixture closed connections
  mid-response (`Recv failure: Connection was aborted`), and the auth challenge
  response carried a duplicated blank line.

### Security
- Credential files are written with mode `0600` on Unix; the remaining
  plaintext-at-rest tradeoff and the localhost preview server are documented in
  [SECURITY.md](SECURITY.md).

## [0.2.2] - 2026-12-10

### Added
- **Android (tablet) app**: Same IntelliJ Classic workspace, now on `com.houxue.app` (minSdk 24, targetSdk 36), shipping a signed arm64 APK.
- **In-process Git engine for mobile**: libgit2 1.9.7 is statically linked, so the tablet needs no system `git` binary. `status`/`diff`/`stage`/`commit`/`log`/`branches`/`tags`/`clone`/`fetch`/`pull`/`push` all run through it.
- **New Workspace**: creates an empty repository under the app-managed workspace directory, the only way to get a working tree on a device with no usable file picker.
- **Clone Repository** dialog with live target preview, plus **Git credentials** management in Settings (host/username/PAT, masked preview, two-step delete).
- **Touch UI**: pointer-driven splitters, 500 ms long-press that maps to the existing context menus, `<900px` drawer sidebar, single-column Markdown on narrow screens, software-keyboard viewport inset, and a collapsible Esc/Tab/arrow key strip.
- **On-demand Android CI**: `workflow_dispatch` workflow builds a signed release or debug APK for a chosen ABI and attaches it to the run without creating a Release.

### Fixed
- **HTTPS on Android**: `clone()` never installed the platform CA store, so the first TLS handshake failed with `the SSL certificate is invalid (CERTIFICATE -17)`. Every network entry point now points libgit2 at the readable hashed CA directory.
- **Mobile capabilities**: `updater`/`process` permissions moved to a desktop-only capability file, since those plugins are not compiled for mobile.
- **Build sandbox**: `vite build` no longer bulk-deletes `dist` (blocked by host sandbox); `npm run clean:dist` handles it explicitly.

## [0.2.1] - 2026-12-09

### Changed
- **Simplified 64-bit Release Packages**: Release builds now target only Windows 64-bit (`.exe` installer), macOS Universal (`.dmg` for Apple Silicon & Intel), and Linux 64-bit (`.AppImage` & `.deb`), with clear OS and architecture names in filenames (e.g. `Houxue-0.2.1-windows-x64-setup.exe`, `Houxue-0.2.1-macos-universal.dmg`).

### Fixed
- **CI Version Sync**: Fixed `scripts/release.mjs` regex replacement so synced `package.json` and Cargo manifests remain valid during CI builds.

## [0.2.0] - 2026-12-09

### Added
- **In-App OTA Updater**: Added built-in update checking (`tauri-plugin-updater` + Minisign signature verification), update modal, status bar indicator, and menu entry.
- **Update Mirror Support**: Added configurable mirror/proxy prefix in Settings for faster GitHub Release downloads without compromising signature verification.
- **Automated Tag-Based Release Pipeline**: GitHub Actions now runs a two-stage `prepare` → `publish-tauri` pipeline with per-version concurrency protection, automatic pre-release detection (`-` tags), single-job Draft Release creation, automatic Release Notes fallback, and build-time version syncing from Git tags.

### Fixed
- **About Modal Version**: Injected `__APP_VERSION__` from `package.json` at build time so the About dialog always displays the matching release version.

## [0.1.0] - 2026-12-08

### Added
- Native Tauri 2 + Rust + React 19 desktop workbench inspired by IntelliJ Classic UI.
- Three built-in themes: Classic Light, Darcula, and High Contrast.
- CodeMirror 6 editor with dynamic typography, keymap recorder, and Markdown Edit / Split / Preview modes (KaTeX, Mermaid, Outline, HTML export).
- Full Git workbench: Local Changes, unified & side-by-side Diff, Image Diff before/after slider, Git Log graph, branch switcher, Commit / Amend / Fetch / Pull / Push.
- Integrated PTY terminal (`xterm.js` + ConPTY / Unix PTY), Local History snapshots, Global Search (`Ctrl+Shift+F`), Quick Open (`Ctrl+P`), and Power Save Mode.
