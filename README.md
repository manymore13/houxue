<p align="center">
  <img src="docs/assets/houxue-icon-1024.png" alt="Houxue (厚雪)" width="128" height="128" />
</p>

<h1 align="center">Houxue · 厚雪</h1>

<p align="center">
  <strong>A lightweight, native desktop workbench for Markdown, Code, Git &amp; Terminal — inspired by IntelliJ Classic UI.</strong>
</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="https://github.com/manymore13/houxue/releases">Download</a> ·
  <a href="https://github.com/manymore13/houxue/issues">Report Bug</a> ·
  <a href="https://github.com/manymore13/houxue/issues">Request Feature</a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-0ea5e9.svg?style=flat-square" alt="Apache-2.0 License" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-1e293b.svg?style=flat-square" alt="Platforms" />
  <img src="https://img.shields.io/badge/Stack-Tauri%202%20%2B%20Rust%20%2B%20React%2019-38bdf8.svg?style=flat-square" alt="Stack" />
</p>

---

## Why Houxue (厚雪)?

Most developers juggle three bloated tools every day: a heavy IDE just to read docs or inspect a repo, a separate Git client to review diffs, and a Markdown app that doesn't understand Git or code.

**Houxue** brings them together into one fast, distraction-free desktop workbench:

- **Native & Featherlight** — Built on Tauri 2 + Rust instead of Electron or JVM. Starts in under a second and stays around ~150–250 MB RAM so you can keep it open all day.
- **High-Density Classic UI** — Familiar IntelliJ Classic Light, Darcula, and High Contrast themes with zero AI popups or visual clutter.
- **Real Git Workbench Built In** — Local Changes, word-level & unified Diff, Image Before/After Slider Diff, Git Log graph, branch switching, and one-click Commit/Push.
- **Markdown, Code & Huge Files** — Split Markdown preview (KaTeX math, Mermaid diagrams, HTML export), CodeMirror 6 syntax editing, and a streaming **Large File Viewer** for multi-hundred-MB logs without freezing.
- **Zero-Config Local-First** — Works directly on any local folder or Git repository. No cloud lock-in, no account required.

---

## Preview

<table>
  <tr>
    <td><strong>Classic Light</strong></td>
    <td><strong>Darcula Dark</strong></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshot-light.png" alt="Houxue Classic Light" /></td>
    <td><img src="docs/assets/screenshot-darcula.png" alt="Houxue Darcula Dark" /></td>
  </tr>
</table>

---

## Key Features

| Area | Highlights |
| --- | --- |
| **Markdown & Docs** | Edit / Split / Preview modes, live Outline panel, KaTeX math, Mermaid diagrams, HTML preview server, and styled HTML export |
| **Git Workbench** | Local Changes tree, side-by-side & unified Diff, **Image Diff slider**, interactive Git Log & branch tree, Commit / Amend / Fetch / Pull / Push |
| **Code & Large Files** | CodeMirror 6 multi-language editing, instant regex Global Search (`Ctrl+Shift+F`), Quick Open (`Ctrl+P`), and indexed **Large File Viewer** |
| **Integrated Terminal** | Built-in PTY terminal (`xterm.js` + ConPTY / Unix PTY) right inside the bottom tool window |
| **Developer Ergonomics** | Local History snapshots, customizable Keymap recorder, Power Save Mode, Zen Mode, real-time `notify` file watching |

---

## How Houxue Compares

| | **Houxue (厚雪)** | IntelliJ IDEA | VS Code | Obsidian |
| --- | :---: | :---: | :---: | :---: |
| **Typical Memory** | **~150–250 MB** | 1.5–4 GB+ | 500 MB–1.5 GB | 400–800 MB |
| **Startup Speed** | **Instant (< 1s)** | Slow (5–15s) | Medium (2–4s) | Medium (2–4s) |
| **Classic IDE Density** | **Yes** | Yes | Partial | No |
| **Full Visual Git + Diff** | **Built-in** | Built-in | Via extensions | Via plugins |
| **Markdown + Mermaid + KaTeX** | **Built-in** | Basic | Via extensions | Built-in |
| **Huge Log / Large File Viewer** | **Built-in** | Slow / Limited | Truncated | No |

---

## Quick Start

### Download Prebuilt Binaries

Grab the latest installer for **Windows**, **macOS**, or **Linux** from [GitHub Releases](https://github.com/manymore13/houxue/releases).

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

## Contributing

Contributions, bug reports, and feature ideas are warmly welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a Pull Request.

## License & Trademark

- **Source Code**: Licensed under the [Apache License 2.0](./LICENSE).
- **Brand & Official Distribution**: The **Houxue / 厚雪** name, logo, and official store listings are protected under [TRADEMARK.md](./TRADEMARK.md).

---

<p align="center">
  If Houxue saves you time or memory every day, consider giving it a ⭐ on GitHub!
</p>
