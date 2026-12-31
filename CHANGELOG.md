# Changelog

All notable changes to **Houxue (厚雪)** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.6.0] - 2026-12-31

> Includes all changes since the last stable release (`v0.5.1`), consolidating the unreleased `0.5.2` preparation and `v0.5.2-zh.1` preview.

### Added
- **Simplified Chinese & English i18n**: Added a zero-dependency typed i18n layer (`src/i18n/`) with English and Simplified Chinese dictionaries, session-persisted language switching in **Settings** and the **View** menu, upright vertical rail styling for `zh-CN`, and localized UI across chrome, sidebar, editor, git, terminal, and modals.
- **Git Clone Progress, Cancel & Network Error Hints**: Added a shared Rust `git_clone_progress` parser/classifier with `git:clone-progress` event streaming, cooperative cancellation, and partial-directory cleanup across desktop (`git.rs`) and mobile (`git_libgit2.rs`), plus a progress bar, elapsed timer, 15s stall warning, active **Cancel** button, and localized failure hints in `GitCloneModal`.
- **Local Changes Flat / Directory Tree View Toggle**: Added a session-local `Group by Directory` toggle (plus `Expand All` / `Collapse All` actions and folder context menus) in **Git → Local Changes**, defaulting to `Flat`, with a persisted **Default view** option under **Settings → Git**.
- **YAML Frontmatter Card & Code Syntax Highlighting**: Rendered Markdown YAML frontmatter as a collapsible metadata card and added syntax highlighting for fenced code blocks in preview mode (Classic Light & Darcula).

### Changed
- **Preview-First Default for Markdown & HTML**: Changed the default view mode for Markdown and HTML files from split/editor to `preview`.
- **CI & Release Workflows**: Sped up PR checks by dropping redundant Node builds from Rust jobs, introduced the `CI Gate` aggregator check, split `macos-15` to push/schedule/dispatch (or `run-macos` PR label), removed the `release: published` trigger from `pages.yml`, and upgraded GitHub Actions to Node 24 majors.

### Fixed
- **Sidebar Header Wrapping at Narrow Widths**: Kept **Project** and **Outline** headers single-line with `shrink-0` icons/actions, compacted Project toolbar buttons to `18px` so Chinese `项目` and all 6 actions fit within `180px`, and raised the minimum left sidebar width from `160px` to `180px`.
- **Startup & Local Changes Lag with Thousands of Changed Files**: Virtualized **Local Changes** rows (Flat & Directory Tree), isolated `CommitBox` state so typing never re-renders the file list, switched folder context menus to lazy string building, capped Rollback/Delete confirmation previews at 50 entries, optimized `fileTree` sorting with a cached `Intl.Collator` and lazy `collectNodeFiles`, memoized status lookups in `TabBar` and `BreadcrumbToolbar`, added promise-coalesced single-flight `refreshStatus`, removed redundant `git rev-parse` spawns and unnecessary full-worktree `git diff` scans when `core.autocrlf` is off, and chunked `git_stage` / `git_unstage` / `git_rollback` arguments to avoid Windows 32 KB command-line limits (`os error 206`).

## [0.5.1] - 2026-12-25

### Fixed
- **Filter Phantom Unstaged Changes on Windows (`core.autocrlf`)**: Cross-checked unstaged tracked `M` entries (normal files with unchanged file mode) against `git diff --name-only -z` in `git_status` so stat-dirty LF files with identical content no longer appear in `Local Changes` while preserving staged edits, real EOL diffs, deletions, conflicts, submodules, and mode changes.
- **Preserve CRLF in Markdown Preview & Cold Buffer Reloads**: Kept original line endings when toggling task checkboxes in `MarkdownPreview` and synced `eol` on cold-buffer tab reloads in `editorStore`.

## [0.5.0] - 2026-12-25

### Added
- **GitHub Pages Landing Site & Live Demo Sandbox**: Added a bilingual product landing site (`site/`), an interactive browser demo banner (`WebDemoBanner`), and an automated GitHub Pages deployment workflow (`.github/workflows/pages.yml`).
- **Dynamic OS Window Title**: Updated the native window title to `<projectName> - Houxue` (falling back to `Houxue`), preset during Rust startup to prevent title flicker and synced dynamically on workspace changes.
- **Mobile Git Parity (`libgit2`)**: Implemented branch merge, rebase, interactive conflict resolution (`Continue` / `Abort`), and remote branch deletion in the in-process `libgit2` engine.
- **Android Built-in Workspace Shell**: Enabled the built-in `Workspace Shell` terminal tab on Android alongside desktop PTY sessions.
- **3-Tier Responsive Viewport & Tablet Touch UX**: Added 3-tier viewport layout adaptation (`useNarrowViewport`) and improved tablet touch interactions across the Git Log view, branch tree, and Project tree.

### Changed
- **Android Build & CI Pipeline Optimization**: Optimized Cargo dev profile settings, OpenSSL build caching, and Android build/smoke scripts (`android-build.mjs`, `android-smoke.mjs`, `clean-target.mjs`), and updated CI to skip the Rust test matrix when `src-tauri/` is unchanged.

### Fixed
- **Show & Watch `target` and `node_modules` in Project Tree**: Exposed `target` and `node_modules` directories in the Project tree and filesystem watcher while keeping heavy subdirectories bounded.
- **Preserve CRLF Line Endings on Sync**: Tagged external CodeMirror sync transactions so clean disk reloads and CRLF files no longer trigger false dirty states or unintended LF autosaves.
- **Reset Terminal Sessions on Workspace Switch**: Cleared active `TerminalPanel` PTY sessions when switching workspace roots so shells always open in the new project directory.
- **Unborn `HEAD` Handling in `libgit2`**: Returned an empty commit list instead of an error when opening Git Log on a newly initialized repository with an unborn `HEAD`.

## [0.4.1] - 2026-12-13

### Added
- **Delete Local & Remote Branches**: Added `Delete '<branch>'...` in the Git Log branch tree context menu and `Delete...` in the status bar branch dropdown, backed by `git_delete_branch` across desktop (`git branch -d/-D`, optional `git push <remote> --delete <branch>`, and direct remote branch deletion) and mobile (`git_libgit2` local branch deletion).

### Fixed
- **Branch Dropdown Darcula Contrast**: Updated the expanded branch action submenu surface in `BranchDropdown` to use Darcula-mapped palette classes (`#F2F7FC` / `#CFE0F0`) so disabled and regular items stay legible in dark mode.

## [0.4.0] - 2026-12-13

### Added
- **Git Reset, Cherry-Pick & Revert Commit**: Added `Cherry-Pick`, `Revert Commit`, and `Reset Current Branch to Here...` (`Soft` / `Mixed` / `Hard` with destructive confirmation guard) in the Git Log context menu, plus branch-tree `Reset Current Branch to '<branch>'...`, automatic `-m 1` handling for merge commits, and full `cherry-picking` / `reverting` conflict Continue & Abort support across desktop and mobile engines.
- **Git Stash Manager**: Added a unified `Stash / Unstash Changes` modal (with optional message, `Include untracked files (-u)` enabled by default, and `Pop` / `Apply` / `Drop` actions), accessible from both the `Local Changes` toolbar and the top `Git` menu.
- **Git Fetch Toolbar & Keymap Shortcuts**: Added one-click `Fetch All & Prune` buttons to the `Git` panel header and `Local Changes` toolbar, wired `Update Project / Pull` (`Ctrl+T`) and configurable `Fetch` into the unified Keymap, and added disabled states for `Stage All` / `Unstage All`.

### Changed
- **Instant Git Tab Switching**: Kept `Local Changes` and `Log` mounted with isolated commit diff state (`commitDiff`), eliminating redundant Git subprocess reloads and CodeMirror rebuilds when switching tabs while preserving commit drafts and working-tree diffs.
- **Desktop Pull Prune Parity**: Updated desktop `git pull` to pass `--prune`, matching the mobile libgit2 engine so deleted remote branches are cleaned up consistently.

## [0.3.4] - 2026-12-13

### Fixed
- **Non-Blocking Filesystem Watcher Commands**: Offloaded `watch_workspace` and `unwatch_workspace` onto blocking worker threads (`tokio::task::spawn_blocking`) so `ReadDirectoryChangesW` rescans during branch checkouts never stall the main UI/WebView2 thread.
- **Branch Double-Click Checkout Race**: Debounced single-click log filtering in `LogBranchTree` (`220ms`) and cancelled it on double-click so checking out a branch does not fire duplicate log filter reloads.
- **Git Log & Watcher Event Coalescing**: Serialized `loadLog` and `selectCommit` with sequence guards, added re-entrancy protection to `checkoutBranch`, and debounced `git:dirty` (`250ms`) and `ev.rescan` (`350ms`) sync events.
- **Global UI Error Boundary**: Wrapped the root `<App />` in an `ErrorBoundary` with a one-click `Reload Window` recovery view.

## [0.3.3] - 2026-12-13

### Changed
- **Git Settings UX & English Copy**: Unified all labels, quick-fill presets (`GitHub`, `GitLab`, `Gitee`), validation hints, and backend credential error messages in **Settings → Git** to English, added inline credential editing, token visibility toggle, SSH URL warnings, dirty-state tracking for Git Author Identity, and updated the HTTPS token note to reflect `clone` support.

### Fixed
- **Git Settings Darcula Theme**: Added Darcula dark-theme overrides for Git Settings cards, info callouts, and error banners so surfaces remain dark and readable.

## [0.3.2] - 2026-12-13

### Changed
- **Focused Workbench Chrome**: Removed placeholder/duplicate top menus (`Refactor`, `Build`, `Run`) and non-functional toolbar stubs (`Build`, `Current File`, `Run`, `Debug`, `Stop`), replacing them with real `Terminal` (`Alt+F12`) and `Zen Mode` (`Ctrl+Shift+Enter`) toggles alongside Git and search actions.
- **English Showcase & Documentation Refresh**: Replaced browser-preview mock workspace data with an English `agent-runtime` demo repository, added automated showcase capture (`scripts/capture-showcase.mjs`), and updated `README.md` / `README.zh-CN.md` with `demo.gif`, refreshed Classic Light and Darcula screenshots, and clear SmartScreen guidance.

### Fixed
- **Terminal Focus & Fit Lifecycle**: Focused xterm automatically when activating the Terminal tab, cancelled pending `requestAnimationFrame` fit callbacks on unmount, and cleared `FitAddon` references on dispose to prevent `dimensions` errors.
- **Mermaid Hydration & Darcula Theme**: Hydrated Mermaid diagrams in a dedicated post-render effect keyed on `[html, theme]`, matched Darcula dark styling automatically, and unified English loading/error fallback text.

## [0.3.1] - 2026-12-13

### Changed
- **Windows NSIS Installer Icon**: Configured the Windows NSIS installer and uninstaller to use the Houxue application icon instead of the default NSIS icon.
- **Cleaner Tool Window Rails**: Removed unused placeholder buttons (`TODO`, `Problems`, `Services`, `Bookmarks`) and the redundant right tool window rail (`Notifications` and duplicate `Outline`) to maximize editor space.
- **Desktop-Only Release Pipeline**: Tagged releases now build Windows (`windows-x64`), macOS (`macos-universal`), and Linux (`linux-x64`) desktop packages only, deferring Android builds to the on-demand workflow.

### Fixed
- **Desktop Update Check Fallback**: Desktop builds falling back to the GitHub Releases API now open the GitHub Release page instead of matching Android `.apk` assets, and handle `404` responses cleanly when no release is published yet.

## [0.3.0] - 2026-12-13

### Added
- **Git Branch, Merge, Rebase & Conflict Workflow**: Added IDEA-style branch creation with selectable start points, Merge and Rebase modals, and an interactive conflict resolution UI backed by full Git CLI support.
- **IntelliJ IDEA-Style Git Log**: Aligned Git Log ref badges, hover detail popovers, and multi-lane DAG commit graph with IntelliJ IDEA, and added automatic Git Log refresh on repository changes while preserving the selected commit.
- **Unpushed Tags & Inline Commit Tags in Push Modal**: The Push dialog now diffs against remote tags to preview only unpushed tags and displays inline tag badges on pending commits.
- **Project Tree File Operations**: Added in-tree copy, cut, paste, and pointer drag-and-drop move (`move_entry` / `copy_entry` with cycle and size guards).
- **This Window / New Window Prompt**: Opening another workspace on desktop now prompts to open in the current window or launch a new window (with remembered preference).
- **Filesystem Sync & Self-Healing**: Kept the Project tree in sync with external filesystem changes via directory fingerprints, affected-parent refresh, and automatic OS watcher re-arming.
- **App Icon & Branding Refresh**: Updated the application icon with crystal H artwork (including flattened small sizes for crisp taskbar rendering) and synced README brand assets.
- **Build & Version Guards**: Added `npm run check:versions` to keep all version manifests in sync and `scripts/clean-dist.mjs` to replace the Python clean helper.

### Changed
- **Initial Desktop Window Layout**: Maximized the initial desktop window after applying the Win32 work-area fix, clamped restored layouts to the current viewport, and capped the bottom tool window height at 60%.
- **Git Credentials via Environment**: `clone`, `fetch`, `pull`, and `push` now pass `Authorization` headers through `GIT_CONFIG_*` environment variables instead of CLI flags or embedded remote URLs.
- **Non-Blocking Filesystem IPC**: Moved blocking filesystem commands (`read_dir`, `write_file`, `create_entry`, `save_pasted_image`, `rename_entry`, `trash_entry`, `path_kind`, `dir_signatures`, `reveal_in_explorer`) onto blocking worker threads so slow shares never freeze the UI.

### Fixed
- **Git Log Error Reporting**: Surfaced real Git log command failures instead of silently showing an empty history.
- **Recent Workspaces Session Safety**: Guarded recent workspaces against HMR store resets and concurrent session writes.
- **Updater Fallback**: Desktop builds using the placeholder updater key now check GitHub Releases via API and open the release page instead of failing update checks.
- **Cross-Platform Reveal & Clipboard**: Fixed `reveal_in_explorer` on macOS/Linux to open Finder/`xdg-open` and return real errors on failure, and fixed native OS clipboard reads in WebView2.
- **Deterministic Clone-Auth Test**: Fixed Windows non-blocking socket inheritance and duplicate blank lines in the clone authentication integration test.

### Security
- Wrote credential files with mode `0600` on Unix and documented the plaintext-at-rest tradeoff and localhost preview server in `SECURITY.md`.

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
