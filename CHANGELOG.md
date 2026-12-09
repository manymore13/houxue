# Changelog

All notable changes to **Houxue (厚雪)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Rebranded project to **Houxue (厚雪)** with new geometric snowflake × Git-node visual identity and full desktop/Windows Store icon set.
- Bilingual `README.md` / `README.zh-CN.md`, Apache-2.0 `LICENSE`, `NOTICE`, `TRADEMARK.md`, community templates, and cross-platform GitHub Actions CI & Release workflows.
- Indexed **Large File Viewer** for streaming multi-hundred-MB files with fast search.
- Local HTML preview server and unified IntelliJ-style context menus.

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
