<p align="center">
  <img src="docs/assets/houxue-icon-1024.png" alt="Houxue (厚雪)" width="128" height="128" />
</p>

<h1 align="center">Houxue · 厚雪</h1>

<p align="center">
  <strong>轻量级 JetBrains Classic 风格「文档 + 代码 + Git + 终端」原生桌面工作台</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="https://github.com/manymore13/houxue/releases">下载安装包</a> ·
  <a href="https://github.com/manymore13/houxue/issues">反馈 Bug</a> ·
  <a href="https://github.com/manymore13/houxue/issues">功能建议</a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-0ea5e9.svg?style=flat-square" alt="Apache-2.0 License" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-1e293b.svg?style=flat-square" alt="Platforms" />
  <img src="https://img.shields.io/badge/Stack-Tauri%202%20%2B%20Rust%20%2B%20React%2019-38bdf8.svg?style=flat-square" alt="Stack" />
</p>

---

## 为什么选择厚雪（Houxue）？

日常写文档、看代码、做 Git 提交时，你是不是经常被迫同时开着三个笨重软件：动辄占用数 GB 内存的重型 IDE、单独的 Git 客户端，以及不懂 Git 与代码结构的 Markdown 笔记软件？

**厚雪（Houxue）** 将这些高频工作流融合成一个纯净、极速的原生桌面工作台：

- **原生轻量，常驻无负担** — 基于 Tauri 2 + Rust 打造，秒级启动，常规内存占用约 150–250 MB，告别重型 IDE 与 Electron 臃肿。
- **高密度经典 IDE 审美** — 还原 IntelliJ Classic Light、Darcula 与高对比度主题，信息密度高、交互直觉零学习成本，无冗余弹窗打扰。
- **开箱即用的完整 Git 工作台** — 内置 Local Changes、词级/行级 Diff、**图片卷帘对比 Diff**、分支树与 Git Log，一键完成 Commit / Pull / Push。
- **文档、代码与超大文件通吃** — Markdown 实时分屏预览（支持 KaTeX 数学公式、Mermaid 图表、HTML 导出）、CodeMirror 6 多语言编辑，以及不卡顿秒开百兆日志的**大文件索引查看器**。
- **本地优先，零绑定** — 直接打开任意本地目录或 Git 仓库即可工作，无需登录账号，不绑定任何云服务。

---

## 界面预览

<table>
  <tr>
    <td><strong>Classic Light 浅色主题</strong></td>
    <td><strong>Darcula 暗色主题</strong></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshot-light.png" alt="厚雪 Classic Light" /></td>
    <td><img src="docs/assets/screenshot-darcula.png" alt="厚雪 Darcula Dark" /></td>
  </tr>
</table>

---

## 核心特性

| 模块 | 核心能力 |
| --- | --- |
| **Markdown 与文档** | 编辑 / 分屏 / 纯预览三态切换、实时大纲（Outline）、KaTeX 公式、Mermaid 图表、本地 HTML 实时预览与样式导出 |
| **Git 工作台** | Local Changes 文件树、双栏与统一 Diff、**图片左右卷帘对比**、Git Log 提交图谱与分支切换、Commit / Amend / Fetch / Pull / Push |
| **代码与大文件** | CodeMirror 6 语法高亮、正则全文搜索（`Ctrl+Shift+F`）、快速跳转（`Ctrl+P`）、流式**超大文件查看与检索** |
| **内置终端** | 底部工具栏原生集成 PTY 终端（`xterm.js` + Windows ConPTY / Unix PTY） |
| **效率细节** | 本地历史快照（Local History）、可视化快捷键录制（Keymap）、省电模式（Power Save）、专注模式（Zen Mode）、毫秒级文件变动监听 |

---

## 横向对比

| 对比项 | **厚雪 (Houxue)** | IntelliJ IDEA | VS Code | Obsidian |
| --- | :---: | :---: | :---: | :---: |
| **常规内存占用** | **约 150–250 MB** | 1.5–4 GB+ | 500 MB–1.5 GB | 400–800 MB |
| **冷启动速度** | **秒开（< 1s）** | 较慢（5–15s） | 中等（2–4s） | 中等（2–4s） |
| **经典 IDE 高密度布局** | **原生支持** | 原生支持 | 部分 | 不支持 |
| **可视化 Git + 图片 Diff** | **开箱即用** | 内置 | 需装插件 | 需装插件 |
| **Markdown + Mermaid + 公式** | **开箱即用** | 基础支持 | 需装插件 | 内置 |
| **百兆大文件秒开检索** | **开箱即用** | 易卡顿 | 截断受限 | 不支持 |

---

## 快速开始

### 下载安装

前往 [GitHub Releases](https://github.com/manymore13/houxue/releases) 下载对应 **Windows** / **macOS** / **Linux** 安装包。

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

## 参与贡献

欢迎提交 Issue、功能建议与 Pull Request！提交前请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 开源协议与品牌说明

- **源代码协议**：采用 [Apache License 2.0](./LICENSE) 开源。
- **品牌与官方分发**：**Houxue / 厚雪** 名称、图标及官方应用商店分发标识受 [TRADEMARK.md](./TRADEMARK.md) 保护。

---

<p align="center">
  如果厚雪帮你省下了每天的等待时间和内存，欢迎点一颗 ⭐ Star 支持！
</p>
