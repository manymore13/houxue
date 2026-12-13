<p align="center">
  <img src="docs/assets/houxue-logo.png" alt="Houxue" width="96" height="96" />
</p>

<h1 align="center">Houxue（厚雪）</h1>

<p align="center">
  <strong>开源轻量级 IntelliJ Classic 风格 Git / Diff / 文档工作台 — 专为 Claude Code、Codex 终端 AI 编程与日常 Git 工作流打造的原生桌面伴侣。</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="https://manymore13.github.io/houxue/?lang=zh">官网</a> ·
  <a href="https://manymore13.github.io/houxue/demo/">在线试玩</a> ·
  <a href="https://github.com/manymore13/houxue/releases">下载安装包</a> ·
  <a href="https://github.com/manymore13/houxue/issues">反馈 Bug</a> ·
  <a href="https://github.com/manymore13/houxue/issues">功能建议</a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-0ea5e9.svg?style=flat-square" alt="Apache-2.0 License" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-1e293b.svg?style=flat-square" alt="Platforms" />
  <img src="https://img.shields.io/badge/Stack-Tauri%202%20%2B%20Rust%20%2B%20React%2019-38bdf8.svg?style=flat-square" alt="Stack" />
</p>

<p align="center">
  <img src="docs/assets/demo.gif" alt="Houxue 演示 — Git 词级 Diff、图片滑块对比、Git Log 分支图、Darcula Markdown 分屏与内置终端" width="900" />
</p>

---

## 为什么做厚雪（Houxue）？

日常开发中有两个高频场景一直很别扭：

1. **用 Claude Code / Codex 在终端写代码时，Review 改动与改文档很痛苦**：在纯终端里逐个看多文件 Diff、翻目录树、修改 `AGENTS.md` 或架构文档非常低效；但为此专门启动一个占用 2–4 GB 内存的 IntelliJ IDEA 又太重了。
2. **离开重型 IDE 后，很难找到同样好用的开源 Git 客户端**：IntelliJ IDEA 的 Local Changes、词级/双栏 Diff、提交图谱与冲突解决体验公认顶级，而市面上独立的 Git 客户端（如 Fork、GitKraken）大多闭源或收费。

**厚雪（Houxue）** 基于 **Tauri 2 + Rust + CodeMirror 6**，把经典 IDE 中最顺手的那一半——**高密度文件树 + 完整 Git/Diff 工作台 + Markdown 文档 + 终端**——拆出来做成一款开箱即用的原生桌面应用，常规内存仅 **~150–250 MB**，没有 JVM / Electron 负担，也不堆砌无用功能。

---

## 核心能力

| 模块 | 开箱即用的核心体验 |
| --- | --- |
| **IntelliJ 级 Git 与 Diff** | Local Changes（Staged / Unstaged / 未跟踪文件树）、单栏与双栏词级 Diff、**图片左右卷帘对比 Diff**、多泳道 **Git Log 提交图谱**（含分支/Tag 徽章与悬浮详情）、Commit / Amend / Fetch / Pull / Push（推送前自动比对远端未推 Tag）、Branch / Merge / Rebase 与交互式冲突解决 |
| **AI CLI 伴侣与实时同步** | 原生集成 PTY 终端（`xterm.js` + ConPTY / Unix PTY）；后端 Rust `notify` 防抖监听外部变更并自愈重扫，终端里 AI 工具改完文件，左侧目录树与 Local Changes 秒级同步 |
| **Markdown 文档与图表** | 编辑 / 分屏 / 纯预览三态与行级滚动同步、大纲面板（Outline）、**KaTeX** 数学公式、**Mermaid** 图表（自动适配浅色与 Darcula 深色主题）、可交互任务勾选框及样式化 HTML 导出 |
| **代码编辑与百兆大文件** | CodeMirror 6 多语言高亮、正则全文搜索（`Ctrl+Shift+F`）、快速跳转（`Ctrl+P`）、本地历史快照（Local History），以及不卡顿秒开百兆日志的**流式大文件查看器** |
| **经典桌面效率细节** | Classic Light、Darcula 与高对比度三套主题、可视化快捷键录制（Keymap）、专注模式（Zen Mode）、省电模式（Power Save），纯本地优先、零账号绑定 |

---

## 界面预览

<table>
  <tr>
    <td><strong>Classic Light 浅色主题 — 文档预览与词级 Diff</strong></td>
    <td><strong>Darcula 暗色主题 — 分屏图表与 Git Log 图谱</strong></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshot-light.png" alt="厚雪 Classic Light" /></td>
    <td><img src="docs/assets/screenshot-darcula.png" alt="厚雪 Darcula Dark" /></td>
  </tr>
</table>

---

## 横向对比

| 对比项 | **厚雪 (Houxue)** | IntelliJ IDEA | Fork / GitKraken | VS Code |
| --- | :---: | :---: | :---: | :---: |
| **开源免费** | **Apache-2.0** | 社区版 / 收费 | 闭源 / 收费 | MIT / 二进制分发 |
| **常规内存占用** | **约 150–250 MB** | 1.5–4 GB+ | 200–600 MB | 500 MB–1.5 GB |
| **冷启动速度** | **秒开（< 1s）** | 较慢（5–15s） | 1–3s | 2–4s |
| **IDEA 风格 Git + 图片 Diff** | **开箱即用** | 内置 | 部分支持 | 需装插件 |
| **Markdown + Mermaid + 公式** | **开箱即用** | 基础支持 | 不支持 | 需装插件 |
| **内置终端 + 百兆日志检索** | **开箱即用** | 大日志易卡顿 | 不支持 | 截断受限 |

---

## 快速开始

### 下载安装包

前往 [GitHub Releases](https://github.com/manymore13/houxue/releases) 下载对应 **Windows（`windows-x64`）** / **macOS（`macos-universal`）** / **Linux（`AppImage` / `.deb`）** 桌面安装包。

> [!NOTE]
> **Windows SmartScreen 提示说明**：Windows 安装包由本开源仓库的 [GitHub Actions](./.github/workflows/release.yml) 公开自动构建，目前尚未购买商业 EV 代码签名证书。首次运行时 Windows SmartScreen 可能会提示“未知发布者”，点击**“更多信息 → 仍要运行”**即可，或按下方步骤从源码自行编译。

### 从源码构建

环境要求：[Node.js 20+](https://nodejs.org/) 与 [Rust 1.85+](https://www.rust-lang.org/tools/install)。

```bash
git clone https://github.com/manymore13/houxue.git
cd houxue
npm install

# 启动桌面端开发模式
npm run tauri dev

# 构建发布安装包
npm run tauri build
```

---

## 参与贡献与开源协议

- **参与贡献**：欢迎提交 Issue、使用反馈与 Pull Request！提交前请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)。
- **开源协议**：本项目源代码采用 [Apache License 2.0](./LICENSE) 开源。

<p align="center">
  如果厚雪帮你省下了内存、或让 Review AI 与 Git 改动更顺手，欢迎点一颗 ⭐ Star 支持！
</p>
