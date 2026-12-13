<p align="center">
  <img src="docs/assets/houxue-logo.png" alt="Houxue" width="96" height="96" />
</p>

<h1 align="center">Houxue</h1>

<p align="center">
  <strong>An open-source, lightweight IntelliJ Classic-style Git, Diff &amp; Docs workbench — the fast native companion for Claude Code, Codex, and daily Git workflows.</strong>
</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="https://manymore13.github.io/houxue/">Website</a> ·
  <a href="https://manymore13.github.io/houxue/demo/">Live Demo</a> ·
  <a href="https://github.com/manymore13/houxue/releases">Download</a> ·
  <a href="https://github.com/manymore13/houxue/issues">Report Bug</a> ·
  <a href="https://github.com/manymore13/houxue/issues">Request Feature</a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-0ea5e9.svg?style=flat-square" alt="Apache-2.0 License" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-1e293b.svg?style=flat-square" alt="Platforms" />
  <img src="https://img.shields.io/badge/Stack-Tauri%202%20%2B%20Rust%20%2B%20React%2019-38bdf8.svg?style=flat-square" alt="Stack" />
</p>

<p align="center">
  <img src="docs/assets/demo.gif" alt="Houxue Demo — Git Diff, Image Slider, Git Log DAG, Darcula Markdown & Terminal" width="900" />
</p>

---

## Why Houxue?

Two everyday developer workflows still feel unnecessarily painful:

1. **Reviewing terminal AI coding agent changes without booting a 3 GB IDE** — When working in **Claude Code**, **Codex**, or **OpenCode**, inspecting multi-file diffs, browsing the directory tree, and editing `AGENTS.md` / `SPEC.md` inside a terminal is tedious. Booting a full JetBrains IDE or heavy Electron workspace just for review and docs feels overkill.
2. **Missing IntelliJ's Git & Diff UI outside of a full IDE** — IntelliJ IDEA has arguably the best Git workflow (Local Changes, word-level & side-by-side Diff, commit DAG, conflict resolver), while standalone Git clients like Fork or GitKraken are proprietary.

**Houxue** extracts the fast, high-density workbench half into an open-source native desktop app built on **Tauri 2 + Rust + CodeMirror 6** — staying around **~150–250 MB RAM** with zero JVM, zero Electron, and no LSP/debugger bloat.

---

## Key Capabilities

| Area | What You Get Out of the Box |
| --- | --- |
| **IntelliJ-Grade Git & Diff** | Local Changes tree (Staged / Unstaged / Unversioned), Unified & Side-by-Side word-level Diff, **Image Before/After Slider Diff**, multi-lane **Git Log DAG** with branch/tag badges, Commit / Amend / Fetch / Pull / Push (with unpushed tag diff preview), Branch / Merge / Rebase & interactive Conflict Resolver |
| **AI CLI Companion & Live Sync** | Built-in PTY terminal (`xterm.js` + ConPTY / Unix PTY), plus debounced Rust `notify` file watching with self-healing directory rescans — edits made by terminal agents appear instantly in the Project tree and Local Changes |
| **Markdown, Docs & Diagrams** | Edit / Split / Preview modes with scroll sync, Outline panel, **KaTeX** math, **Mermaid** diagrams (theme-aware in Light & Darcula), interactive task checkboxes, and styled HTML export |
| **Code & Multi-Hundred-MB Logs** | CodeMirror 6 syntax editing, instant regex Global Search (`Ctrl+Shift+F`), Quick Open (`Ctrl+P`), Local History snapshots, and a streaming **Large File Viewer** for huge logs |
| **Classic Ergonomics** | IntelliJ Classic Light, Darcula, and High Contrast themes, customizable Keymap recorder, Zen Mode, Power Save Mode, and zero cloud lock-in |

---

## Preview

<table>
  <tr>
    <td><strong>Classic Light — Docs Preview &amp; Word-Level Diff</strong></td>
    <td><strong>Darcula Dark — Split Mermaid/KaTeX &amp; Git Log DAG</strong></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshot-light.png" alt="Houxue Classic Light" /></td>
    <td><img src="docs/assets/screenshot-darcula.png" alt="Houxue Darcula Dark" /></td>
  </tr>
</table>

---

## How Houxue Compares

| | **Houxue** | IntelliJ IDEA | Fork / GitKraken | VS Code |
| --- | :---: | :---: | :---: | :---: |
| **Open-Source & Free** | **Apache-2.0** | Community / Paid | Proprietary | MIT / Binary |
| **Typical Memory** | **~150–250 MB** | 1.5–4 GB+ | 200–600 MB | 500 MB–1.5 GB |
| **Cold Startup** | **< 1s** | 5–15s | 1–3s | 2–4s |
| **IntelliJ-Style Git + Image Diff** | **Built-in** | Built-in | Partial | Via extensions |
| **Markdown + Mermaid + KaTeX** | **Built-in** | Basic | No | Via extensions |
| **Integrated Terminal + Huge Logs** | **Built-in** | Slow on huge logs | No | Truncated |

---

## Quick Start

### Download Prebuilt Binaries

Grab the latest desktop installer for **Windows (`windows-x64`)**, **macOS (`macos-universal`)**, or **Linux (`AppImage` / `.deb`)** from [GitHub Releases](https://github.com/manymore13/houxue/releases).

> [!NOTE]
> **Windows SmartScreen Notice**: The Windows installer is built publicly in [GitHub Actions](./.github/workflows/release.yml) from this open-source repository, but is not yet signed with a paid EV code-signing certificate. Windows Defender SmartScreen may display an *"Unknown publisher"* prompt on first launch — click **More info → Run anyway**, or build directly from source below.

### Build from Source

Prerequisites: [Node.js 20+](https://nodejs.org/) and [Rust 1.85+](https://www.rust-lang.org/tools/install).

```bash
git clone https://github.com/manymore13/houxue.git
cd houxue
npm install

# Run desktop app in dev mode
npm run tauri dev

# Build production installer
npm run tauri build
```

---

## Contributing & License

- **Contributions**: Bug reports, UX feedback, and Pull Requests are very welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a PR.
- **License**: Source code is licensed under the [Apache License 2.0](./LICENSE).

<p align="center">
  If Houxue saves you RAM or makes reviewing Git &amp; AI agent diffs faster, consider giving it a ⭐ on GitHub!
</p>
