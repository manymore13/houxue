# Houxue 技术与产品规格说明书（SPEC.md）

> **版本**：v1.0（桌面端基线）
> **目标平台**：Windows 10 / Windows 11（64-bit，系统原生 WebView2）
> **工作区根目录**：`D:\dev\IDER`（本仓库）
>
> **状态说明（2026-12）**：本文是 0.1.0 时期的桌面端 v1.0 规格，仍可用于对照布局、
> 尺寸、性能预算与交互约定，但已**晚于当前实现**。以下内容以代码与
> [AGENTS.md](AGENTS.md) / [CHANGELOG.md](CHANGELOG.md) 为准：
> - 技术栈已升级为 React 19 + Vite 6 + Zustand 5（本文写的是 React 18/Vite），
>   并保持 CodeMirror 6 + `@codemirror/merge`；
> - 新增 Android（平板）目标：桌面端用系统 `git` CLI，移动端用进程内 libgit2，
>   终端在移动端替换为内置 workspace shell；
> - 新增 Large File Viewer（>10MB 流式虚拟读取）、本地 HTML 预览服务器、
>   Darcula / High Contrast 主题、Local History、Power Save Mode、可录制 Keymap、
>   OTA 更新器（含镜像前缀）与统一右键菜单；
> - “Git 必须使用系统 CLI”仅适用于桌面；移动端没有 `git` 二进制，必须走 libgit2。

---

## 1. 项目概述与核心目标

### 1.1 产品定位
**Houxue** 是一款面向文档写作、笔记沉淀与本地代码仓审阅的**极度轻量桌面端 Markdown 文档与 Git 管理工具**。
界面骨架 1:1 复刻 JetBrains **Classic UI（经典老 UI）** 的高密度、零废话桌面交互手感（精简与文档/Git 无关的数据库、AI 助手等冗余按钮），配色全面采用清爽统一的 **IntelliJ Light** 浅色主题。

### 1.2 性能与内存硬指标
- **常规运行总内存**：**150MB–250MB**（含 WebView2 渲染进程 + 前端 React/CodeMirror 6 + Rust 主进程；开启 3–5 个 Markdown 标签页与 Git 面板状态下测量）。
- **冷启动时间**：`< 1.5s`（无边框窗口首帧可交互渲染）。
- **零主线程阻塞**：文件遍历、全文搜索、文件系统监听、Git CLI 调用与 PTY 终端全部下沉至 Rust 异步多线程，前端仅负责轻量化状态同步与 GPU 合成渲染。

---

## 2. 技术栈约束（严格不可替换）

| 层级 | 选型约束 | 说明与关键实现细节 |
| --- | --- | --- |
| **桌面框架** | **Tauri 2** | Rust 后端 + Windows 原生 WebView2；主窗口 `decorations: false` 实现无边框自定义顶栏 |
| **前端框架** | **React 18+ / TypeScript / Vite / Tailwind CSS** | 使用 Zustand 管理轻量 UI 状态，Vite 分包控制首屏 JS 体积 |
| **文本编辑器 & Diff** | **CodeMirror 6 + `@codemirror/merge`** | **严禁使用 Monaco Editor**；词级 Diff 高亮基于 `unifiedMergeView` 与 `MergeView` |
| **Markdown 预览** | **`markdown-it`** | 支持 GFM、行号级双向同步滚动、`highlight.js`（按需注册常用语言）、动态懒加载 `katex` 与 `mermaid` |
| **底部终端** | **前端 `xterm.js` + Rust `portable-pty`** | `@xterm/xterm` + `@xterm/addon-fit`，Windows ConPTY 驱动本地 `powershell.exe` / `cmd.exe` |
| **Git 管理** | **Rust 直接调用系统本地 `git` CLI** | `tokio::process::Command`；Windows 必须设置 `creation_flags(0x08000000)`（`CREATE_NO_WINDOW`）防止控制台黑框闪烁；强制携带 `-c core.quotepath=false` 确保中文路径无八进制转义 |
| **文件与系统能力** | **`notify` + `notify-debouncer-mini`、`trash`、`ignore`** | 300ms 防抖文件监听、安全删除至系统回收站、遵循 `.gitignore` 的极速文件扫描 |

---

## 3. UI 布局与视觉规范（Classic UI 骨架 + IntelliJ Light 配色）

### 3.1 色彩系统（CSS Variables / Tailwind Tokens）

在 `src/styles/tokens.css` 中定义全局设计令牌：

```css
:root {
  /* 背景色 */
  --bg-chrome: #F7F8FA;          /* 主侧边栏、顶栏、标签栏、底部面板与状态栏背景 */
  --bg-editor: #FFFFFF;          /* 编辑区与 Markdown 预览区纯白背景 */
  --bg-hover: #EDF0F5;           /* 树节点、菜单项、工具栏按钮悬停底色 */
  --bg-selected-focused: #D4E2FF;/* 文件树、变更列表聚焦选中高亮 */
  --bg-selected-unfocused: #E8EAEE; /* 窗口失焦状态选中柔化底色 */

  /* 边框与分割线 */
  --border-subtle: #EBECF0;      /* 面板分割线、标签边框、表格线 */
  --border-strong: #D1D5DB;      /* 拖拽手柄悬停、输入框描边 */

  /* 文字色 */
  --text-primary: #080808;       /* 主文字、正文、激活标题 */
  --text-secondary: #6C707E;     /* 次要文字、相对路径、行列号、非激活标签 */
  --text-muted: #9CA3AF;         /* 占位符、禁用图标 */

  /* 品牌与强调色 */
  --accent-blue: #3574F0;        /* 激活标签底部 2px 下划线、焦点框、主按钮 */

  /* Git 文件状态色 */
  --git-modified: #0B57D0;       /* Modified（蓝色） */
  --git-added: #067D17;          /* Added / Untracked（绿色） */
  --git-deleted: #6C707E;        /* Deleted（灰色 + 删除线） */
  --git-conflict: #C93B3B;       /* Conflict（红色） */

  /* Diff 词级高亮色（IntelliJ Light） */
  --diff-add-line: #E6F6E6;      /* 新增行浅绿底色 */
  --diff-add-word: #B7E6B7;      /* 新增词级深绿高亮 */
  --diff-del-line: #FCEAEA;      /* 删除行浅红底色 */
  --diff-del-word: #F5B8B8;      /* 删除词级深红高亮 */
  --diff-change-marker: #D4E2FF; /* 修改块左侧 Gutter 指示条 */

  /* 排版与微交互补充令牌 */
  --editor-gutter-text: #A8ADBD; /* 编辑区弱化行号色（当前行使用 #080808） */
  --editor-selection: #A6D2FF;   /* IntelliJ 经典柔和蓝选区 */
  --md-quote-bg: #F7F8FA;        /* 引用块浅灰底色 */
  --md-code-pill-bg: #F3F4F6;    /* 行内代码胶囊底色 */
  --md-code-pill-border: #E5E7EB;/* 行内代码胶囊细边框 */
}
```

### 3.2 字体与紧凑排版规范
- **UI 界面字体**：`"Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif`
  - 菜单栏、工具栏、面包屑、文件树、状态栏统一 `12px`，输入框/标签页 `12px–13px`。
- **代码 / 文档 / Diff / 终端字体**：`"JetBrains Mono", "Consolas", "Cascadia Mono", monospace`
  - 编辑器与终端基准字号 `13px`，编辑器行高 `1.55`；支持本地未安装 JetBrains Mono 时平滑回退至内置子集字体或 Consolas。
- **高密度桌面手感与视觉降噪**：
  - 树节点与列表项固定行高 `22px`；hover 态统一采用 `4px` 圆角浅灰胶囊（`#EDF0F5`）；不使用大留白卡片或重度阴影。
  - **线性单色图标降噪**：所有工具栏、面板图标统一使用 `1.5px` 描边单色线性图标（`#6C707E`），仅在关键语义处保留经典点缀色（Commit 绿勾、Update 蓝箭头、Modified 蓝/Added 绿文件名、激活标签 `2px #3574F0` 底条）。
  - **消除冗余硬边框 & 滚动条隐身**：激活标签页无缝融入下方 `#FFFFFF` 纯白画布；所有可滚动容器默认使用 `6px` 极细半透明滚动条，仅在悬停时轻柔浮现。
  - **窗口焦点感知**：监听主窗口 `focus` / `blur`，失焦时将选中高亮从 `#D4E2FF` 柔化为 `#E8EAEE`、顶栏标题微降对比度，聚焦瞬间恢复点亮。
  - **防误触拖拽条 & 双击复位**：所有分割线（侧边栏/底栏/分栏预览）悬停延迟 `150ms` 才高亮 `#3574F0`（避免快速划过闪烁），双击分割线一键复位默认黄金尺寸。

### 3.3 七大区域像素级布局结构

```text
+----------------------------------------------------------------------------------+
| [1] File  Edit  View  Navigate  Git  Help     houxue - 02-wechat.md       [_][□][×]| 28px
+----------------------------------------------------------------------------------+
| [2] wx-card > notes > 02-wechat.md        Git: [↓][✓][↗][↶] [main ▾] | [🔍]     | 28px
+--+-------------------------+-----------------------------------------------------+
|P | [4] Project ▾ [⌖][⊞][⊟][↻]| [5] 01-note.md  02-wechat.md* (蓝底线)   [✎|◫|👁] | 28px
|r |-------------------------+-------------------------+---------------------------+
|o | v wx-card  d:\dev\...   |  # 备选标题              |  # 备选标题                |
|j |   > assets              |  1. 【真实困惑型】...     |  1. 【真实困惑型】...      |
|e |   v notes               |  2. 【反常识结论型】...   |  2. 【反常识结论型】...    |
|c |     01-note.md (蓝)     |                         |                           |
|t |     02-wechat.md (选中) |  （CodeMirror 6 编辑区） |  （markdown-it 实时预览）  |
|  |     03-cards.md (绿)    |                         |                           |
|O |-------------------------+-------------------------+---------------------------+
|u |                         | [6] Git: [Local Changes] [Log]                      |
|t |                         |  Changes (5) | [Diff: Unified | Side-by-Side] [↑][↓]|
|l |   （可拖拽侧边栏 240px） |  Staged / Unstaged | 词级高亮 Diff / 图片对比预览  |
|i |                         |  [Commit Message] [Amend] [Commit]                |
|n |                         +-----------------------------------------------------+
|e |                         | [7a] [Git] [Terminal]                               | 22px
+--+-------------------------+-----------------------------------------------------+
| [7b] 已自动保存 · 14:32:05                     1:1  LF  UTF-8  2 spaces  [main ▾]| 22px
+----------------------------------------------------------------------------------+
```

各区域精确尺寸与行为规范：
1. **顶部第 1 行 — 自定义标题栏 + 经典菜单栏（28px）**：
   - 左侧精简下拉菜单：`File | Edit | View | Navigate | Git | Help`（支持 Alt 快捷键与点击展开）。
   - 中间/右侧空白区域标记 `data-tauri-drag-region`，灰色展示 `<ProjectName> - <ActiveFileName>`，支持双击最大化/还原。
   - 最右放置 Windows 原生风格窗口控制按钮（最小化 `—`、最大化/还原 `□`、关闭 `×`，关闭按钮悬停红底白字 `#C42B1C`）。
2. **顶部第 2 行 — 面包屑 + 快捷工具栏（28px）**：
   - 左侧文件路径面包屑（如 `wx-card › notes › 02-wechat.md`），点击任一目录层级可弹出同级文件快速跳转菜单。
   - 右侧紧凑 `Git:` 图标组（Fetch/Pull、打开 Commit 面板、Push、Rollback）+ **Git 状态微胶囊**（如 `main ↑2 ↓1`，一眼掌握领先/落后提交数，点击直接下拉切分支或新建分支）与全局搜索按钮（`Ctrl+P` / `Ctrl+Shift+F`）。
3. **最左侧极细竖排 Tool Window 条（22px 宽）**：
   - 复刻 Classic UI 旋转 90° 竖排文字 + 14px 图标，仅保留 `Project` 与 `Outline`（Markdown 大纲）。点击切换激活视图或收起左侧栏。
4. **左侧可拖拽侧边栏（默认 `240px`，范围 `160px–480px`，可折叠）**：
   - **Project 视图**：顶部工具条含 `Project ▾` 与快捷按钮（定位当前打开文件 `Select Opened File`、全部展开、全部折叠、刷新、隐藏）；树节点按目录优先+字母序排列，文件名按 Git 状态着色。
   - **Outline 视图**：实时解析当前激活 `.md` 文件的 H1–H6 标题树，点击节点直接定位编辑器和预览区至对应行。
5. **右侧主编辑/预览区（`flex-1`，纯白 `#FFFFFF`）**：
   - **多标签栏（28px 高）**：展示文件类型图标 + 文件名 + `×` 关闭按钮；激活标签页背景切换为 `#FFFFFF` 无缝融入下方画布，底部渲染 `2px solid #3574F0` 指示条；支持鼠标中键关闭、右键菜单（关闭当前/关闭其他/关闭右侧/关闭全部/复制路径）、标签水平滚动与拖拽排序。
   - **Markdown 视图切换器**：打开 `.md` / `.markdown` 文件时，在编辑区右上角固定提供 3 个极简图标按钮：`纯编辑 (Edit)` / `左右分栏预览 (Split)` / `纯预览 (Preview)`；预览可见时附带「居中阅读 (`780px`) / 铺满 (`100%`)」与「沉浸写作模式 (`Ctrl+Shift+Enter`)」图标。
6. **底部可拖拽面板（默认 `260px`，范围 `140px–60% 视口高度`，可折叠）**：
   - 承载 **Git** 与 **Terminal** 两大工具窗口，顶部拖动条高 `4px`，悬停高亮 `#3574F0`。
7. **底部双层极细栏**：
   - **工具窗口切换栏（22px）**：Classic 横排按钮 `Git`、`Terminal`（当前打开项底色加深并加粗，再次点击即折叠底部面板）。
   - **状态栏（22px）**：左侧以极轻的静默内联文本反馈保存与 Git 状态（如 `✓ 已提交 · a1b2c3d`、`已保存 · 14:32:05`），不弹出打断心流的大弹窗；右侧依次展示 `Ln:Col`、换行符（`LF` / `CRLF`）、编码（`UTF-8`）、缩进（`2 spaces`）及可点击的 Git 分支指示器。

### 3.4 IDEA 程序员肌肉记忆快捷键 & 沉浸写作模式（Zen Mode）
- **Tool Window 切换**：`Alt+1` 开关 `Project`、`Alt+2` 开关 `Outline`、`Alt+9` 开关 `Git`、`Alt+F12` 开关 `Terminal`。
- **Git 极速提交流**：`Ctrl+K` 一键展开 Git 面板并自动聚焦 Commit Message 输入框；焦点在输入框时 `Ctrl+Enter` 直接提交。
- **搜索与文件**：`Ctrl+P` 快速打开文件（最近打开文件优先 + 命中字符加粗高亮）、`Ctrl+Shift+F` 全文搜索、`Ctrl+S` 立即保存、`Ctrl+W` 关闭当前标签。
- **沉浸写作模式（Zen Mode，`Ctrl+Shift+Enter`）**：一键平滑收起左侧栏、底部面板、Tool Window 竖条与面包屑工具栏，仅保留极简顶栏与居中纯白编辑/阅读画布；再按一次原样恢复全部面板布局。

---

## 4. 核心功能模块详细规格

### 4.1 工作区、文件树与会话持久化
- **打开目录与最近项目**：通过 Tauri Dialog 选择本地任意文件夹作为工作区；持久化最近打开的最多 10 个项目路径至 `File -> Recent Projects`。
- **完整文件操作（右键菜单 + 快捷键）**：
  - 新建文件（`Insert` / 右键）、新建文件夹、重命名（`F2`）、删除至系统回收站（`Delete`，调用 Rust `trash` crate，支持二次确认弹窗）、在文件资源管理器中打开、复制绝对路径 / 复制工作区相对路径。
- **实时文件监听与自写回抑制**：
  - Rust 侧使用 `notify` + `notify-debouncer-mini`（300ms 防抖）监听工作区根目录，默认过滤 `node_modules`、`target`、`dist`、`.vite` 等高频大目录；单独监听 `.git/HEAD` 与 `.git/index` 以触发 Git 状态增量刷新。
  - 维护最近写入文件的哈希/时间戳窗口（如 800ms 内同路径自触发事件忽略），防止自动保存触发“外部变更”误报；确认为外部编辑器或 `git checkout` 导致的变更时，自动热更新标签页内容（若未处于编辑冲突中）。
- **会话持久化（`session.json`）**：
  - 存储于 Windows `%APPDATA%\com.houxue.app\session.json`，记录：上次工作区路径、最近项目列表、已打开标签页列表与激活路径、左右/底部面板宽度与折叠状态、Markdown 默认视图模式（`edit`/`split`/`preview`）。

### 4.2 编辑器与保存策略
- **CodeMirror 6 核心能力**：
  - 启用弱化行号栏（`#A8ADBD`，仅当前行高亮为 `#080808`）、当前行极淡高亮、柔和蓝色选区（`#A6D2FF`）、舒适四周内边距、括号匹配、代码折叠、内置查找替换面板（`Ctrl+F` / `Ctrl+H`）、多光标编辑、完整 Undo/Redo 历史栈（按标签页实例/状态保留，切换标签不丢失撤销栈）。
- **轻量语言高亮**：
  - 按扩展名动态加载 `@codemirror/lang-markdown`、`@codemirror/lang-javascript`（覆盖 JS/JSX/TS/TSX）、`@codemirror/lang-json`、`@codemirror/lang-yaml`、`@codemirror/lang-html`、`@codemirror/lang-css`、`@codemirror/lang-rust`、`@codemirror/lang-python`，其余脚本/配置使用 `@codemirror/legacy-modes` 轻量高亮或纯文本。
- **IDEA 风格自动保存**：
  - 文本变更后 **1000ms 防抖**自动写入磁盘；
  - 切换标签页、关闭标签页或主窗口触发 `blur`（失焦）时立即落盘；
  - 保留 `Ctrl+S` 强制立即保存，并在状态栏短暂提示 `Saved · HH:mm:ss`（不显示烦人的阻塞弹窗）。
- **大文件与二进制保护**：
  - 单文件体积 `> 2MB` 时自动降级：禁用语法高亮与 Markdown 实时分栏预览，并在编辑区顶部展示浅黄提示条（`文件超过 2MB，已切换为轻量纯文本模式以保持内存占用`）。
  - 检测前 8KB 含 `\0` 字节的二进制文件禁止文本打开（图片文件则直接渲染高清图片预览卡片及分辨率/体积元数据）。

### 4.3 快速导航与全局搜索
- **快速打开文件（`Ctrl+P`）**：
  - 居中悬浮极简命令面板，Rust 后端基于 `ignore` crate（自动尊重 `.gitignore` 并排除 `.git`）缓存并增量更新文件路径索引，前端/后端进行路径模糊打分排序，回车立即打开并定位。
- **工作区全文搜索（`Ctrl+Shift+F`）**：
  - 弹出紧凑搜索框或侧边/底部搜索面板，Rust 后端并发流式扫描文本文件（自动跳过二进制、`> 2MB` 大文件及 `.gitignore` 忽略项）。
  - 支持区分大小写（`Aa`）、全字匹配（`W`）、正则表达式（`.*`），返回按文件分组的命中行号与上下文片段，点击命中项直接打开文件并高亮滚动至目标行。

### 4.4 Markdown 预览与写作增强
- **三态视图切换与出版级中文排版**：
  - 支持 `纯编辑 (edit)`、`左右分栏 (split)`、`纯预览 (preview)`，状态记忆至会话。
  - **出版级排版美学**：纯预览模式默认采用 `780px` 最佳阅读栏宽居中显示（右上角提供“居中 / 铺满”切换），行高 `1.75`、舒适段间距、柔和引用块（`#F7F8FA` 浅灰底 + `3px #D4E2FF` 左竖线）、行内代码浅灰微圆角胶囊（`#F3F4F6` + `1px #E5E7EB` 描边），兼顾长文阅读舒适度。
- **`markdown-it` 渲染管线**：
  - 启用 GFM 表格、删除线（`~~text~~`）、自动链接、引用块与 GitHub 风格提示块（`[!NOTE]` / `[!WARNING]` 等）。
  - 代码块采用 `highlight.js`（仅显式注册 `markdown`, `javascript`, `typescript`, `json`, `yaml`, `bash`, `powershell`, `rust`, `python`, `sql`, `css`, `html` 等高频语言，避免全量包体积膨胀）。
  - **交互式任务清单**：支持 `- [ ]` / `- [x]` 渲染为可点击复选框；在预览区直接勾选时，自动反向写回对应行号的 Markdown 源码。
- **本地相对路径图片渲染**：
  - 自定义 `markdown-it` 图片规则：识别非 `http(s)://` 与 `data:` 的相对路径，基于当前 `.md` 文件所在目录拼接规范化绝对路径，通过 Tauri `convertFileSrc` 安全协议加载本地图片，完整支持 Windows `\` 分隔符与中文文件名。
- **粘贴 / 拖拽本地插图**：
  - 编辑器捕获剪贴板图片（`Ctrl+V`）或文件拖拽放置，调用 Rust 命令将图片保存至当前文档同级 `assets/<doc-stem>-<yyyyMMddHHmmss>.png`，自动在光标位置插入相对路径 Markdown 语法 `![](assets/<filename>.png)`。
- **行号级精准双向同步滚动**：
  - 编写 `markdown-it` 块级 token 注入插件，为段落、标题、列表、代码块、表格、引用等 DOM 节点注入 `data-line-start` 与 `data-line-end` 属性。
  - **编辑器 → 预览区**：读取 CodeMirror 可视区顶部行号，在预览 DOM 中二分查找匹配锚点并结合段落高度做线性插值滚动。
  - **预览区 → 编辑器**：反查当前视口最顶部的块级元素 `data-line-start`，平滑映射回编辑器对应行号；采用双向防抖滚动锁（80ms）杜绝相互触发抖动。
- **按需懒加载 KaTeX 与 Mermaid**：
  - 默认首屏**不加载** KaTeX 与 Mermaid；仅当检测到文档含 `$...$` / `$$...$$` 时动态 `import('katex')` 渲染公式，检测到 ```` ```mermaid ```` 代码块时动态 `import('mermaid')` 渲染 SVG 图表，平时保持零内存开销。

### 4.5 Git 管理面板（系统 Git CLI）
- **非 Git 仓库降级处理**：检测到非 Git 目录时，Git 面板展示清晰空态引导与 `Initialize Git Repository`（执行 `git init`）一键按钮。
- **`Local Changes` 视图**：
  - 左侧竖排极细操作条（刷新、Commit 绿勾、Rollback 撤销选中、全部 Stage、全部 Unstage）。
  - 双分组变更文件树（**平时极简、悬停现身**）：**`Staged Changes`** 与 **`Unstaged Changes`**（含 Untracked），平时仅展示干净的「文件图标 + Git 着色文件名 + 右侧浅灰相对路径」；鼠标悬停到某一行时，行右侧才浮现迷你 `+`（Stage）/ `−`（Unstage）/ `↶`（Rollback）操作图标（同时支持右键菜单）。
  - 左侧底部精简 Commit 区域：多行提交信息文本框 + `Amend` 复选框（自动回填上次提交信息）+ `Commit`（`Ctrl+Enter`） / `Commit & Push` 按钮。
  - 右侧 Diff 预览区：
    - 顶部 Diff 工具栏：`Previous Change (↑)`、`Next Change (↓)`、`+N -M` 变更行数徽标、视图模式切换（**`Unified`** 默认 / **`Side-by-Side`**）、语义状态横幅（如绿色 `Content added` / 蓝色 `Modified`）。
    - **文本词级高亮 Diff**：调用 `@codemirror/merge`（`unifiedMergeView` / `MergeView`）渲染左右或统一视图的精确词级差异高亮，块间以淡虚线分隔。
    - **图片 Diff 卷帘对比预览**：变更文件为 `.png/.jpg/.jpeg/.webp/.gif/.svg` 时自动切换为透明棋盘格底纹的图片对比视图，展示像素分辨率与体积（如 `1,536×1,536 PNG · 3.59 MB`），并支持「并排对比 / 左右滑动卷帘对比（Before/After Slider）」两种模式切换。
- **`Log` 视图**：
  - 调用 `git log` 分页拉取提交历史（每页 50 条，支持滚动加载更多及按提交信息/作者实时过滤）。
  - 选中任意 Commit 后，下方/中栏列出该次提交涉及的文件变更（`git show --name-status`），点击文件在右侧实时渲染该提交与父提交之间的文本或图片 Diff（`git show <hash>^:<path>` 与 `git show <hash>:<path>`）。
- **分支管理与远程同步**：
  - 支持查看本地/远程分支列表、切换分支（`git checkout` / `git switch`）、基于当前 HEAD 新建并切换分支、执行 `Fetch` / `Pull` / `Push`。
  - 直接继承本机系统环境变量与 Git Credential Manager，不自建密码框；所有远程网络操作异步执行并在状态栏反馈状态与错误详情。

### 4.6 内嵌终端（Terminal）
- **多标签终端**：支持点击 `+` 新建多个独立 Terminal Tab，并在下拉菜单中选择 `PowerShell` 或 `Command Prompt (cmd)`；默认工作目录 `cwd` 为当前打开的项目根目录。
- **前端 `xterm.js` 配置**：搭配 `@xterm/addon-fit` 自动适配底部面板高度与窗口缩放；设置 `scrollback: 2000` 严格限制内存上限；采用 JetBrains Mono `13px` 与 IntelliJ Light 浅色终端配色（白底 `#FFFFFF`、深灰字 `#080808`、蓝选区 `#D4E2FF`）。
- **Rust `portable-pty` 生命周期**：
  - **严格懒加载**：只要用户未打开 Terminal 面板，后端不创建任何 PTY 进程（零内存与句柄占用）。
  - **防进程泄漏**：关闭某个 Terminal Tab 或退出应用时，立即向 Rust 发送终止指令关闭 PTY Master 并清理子进程树。

---

## 5. 前后端架构与接口契约（含 `/browser` 双模式适配器）

### 5.1 工程目录结构

```text
d:\dev\houxue\
├── SPEC.md
├── package.json
├── vite.config.ts
├── tsconfig.json
├── tailwind.config.ts
├── index.html
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── styles/
│   │   ├── tokens.css              # IntelliJ Light 全局设计令牌
│   │   └── idea-classic.css        # 紧凑滚动条、竖排 Tool Window、Split 分割线样式
│   ├── stores/
│   │   ├── workspaceStore.ts       # 当前项目、文件树、最近项目、会话状态
│   │   ├── editorStore.ts          # 多标签页、激活文件、大纲、视图模式(edit/split/preview)
│   │   ├── gitStore.ts             # Git 状态、Staged/Unstaged、Log 分页、当前 Diff
│   │   └── uiStore.ts              # 左右/底面板尺寸与折叠态、快捷键弹窗(Ctrl+P / Ctrl+Shift+F)
│   ├── services/
│   │   ├── backend.ts              # 核心 Transport 抽象层（自动切换 Tauri IPC / Browser Mock）
│   │   ├── tauriBackend.ts         # 真实 Tauri invoke & listen 实现
│   │   └── mockBackend.ts          # 供 /browser 预览的高仿真 Mock 数据与交互实现
│   ├── components/
│   │   ├── chrome/                 # TitleMenuBar (28px), BreadcrumbToolbar (28px), StatusBar (22px)
│   │   ├── sidebar/                # ToolWindowRail (22px), ProjectTree, OutlinePanel
│   │   ├── editor/                 # TabBar, CodeMirrorEditor, MarkdownPreview, SplitContainer
│   │   ├── git/                    # GitPanel, ChangesTree, CommitBox, DiffViewer, LogPanel
│   │   ├── terminal/               # TerminalPanel, XtermTab
│   │   └── modals/                 # QuickOpenModal (Ctrl+P), GlobalSearchModal (Ctrl+Shift+F)
│   └── utils/
│       ├── markdownRenderer.ts     # markdown-it 配置 + 行号注入 + 懒加载 KaTeX/Mermaid
│       └── fileIcons.ts            # 轻量 SVG 文件类型图标映射
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    └── src/
        ├── main.rs
        ├── lib.rs                  # Tauri 插件注册、应用退出清理 PTY
        ├── fs.rs                   # 目录读取、文件读写、图片粘贴保存、创建/重命名/回收站删除
        ├── watcher.rs              # notify + debouncer 文件与 .git 变化监听
        ├── search.rs               # ignore 遍历索引 (Ctrl+P) 与并发全文搜索 (Ctrl+Shift+F)
        ├── git.rs                  # 系统 git CLI 异步封装（状态、Diff 原文、Commit、Log、分支/远程）
        ├── pty.rs                  # portable-pty 多实例会话管理与字节流事件推送
        └── session.rs              # session.json 读写与窗口状态恢复
```

### 5.2 核心 Tauri Commands & Events 契约

| 领域 | Command / Event | 参数与核心返回值 |
| --- | --- | --- |
| **文件系统** | `read_dir(path)` | 返回懒加载子节点列表 `FileNode[]`（`name, path, isDir, size`） |
| | `read_file(path)` | 检查大小（`>2MB` 标记 `isLarge`）与二进制头，返回 `FileContentPayload` |
| | `write_file(path, content)` | 写入文件并登记自写回抑制表，避免监听器误触发外部修改事件 |
| | `save_pasted_image(docPath, base64Png)` | 存至同级 `assets/<stem>-<ts>.png`，返回相对路径字符串 |
| | `create_entry / rename_entry / trash_entry / reveal_in_explorer` | 文件树 CRUD 与系统回收站/资源管理器联动 |
| **监听事件** | Event: `fs:changed` / `git:dirty` | 300ms 防抖推送变更路径与 Git 刷新信号 |
| **搜索导航** | `list_workspace_files(root)` | 基于 `ignore` 返回工作区可索引相对路径列表 |
| | `search_in_files(root, query, caseSensitive, regex)` | 返回 `SearchMatchFile[]`（路径、行号、列范围、行预览） |
| **Git CLI** | `git_status(root)` | 返回 `{ isRepo, branch, ahead, behind, staged: GitFile[], unstaged: GitFile[] }` |
| | `git_diff_content(root, path, scope, commitHash?)` | 返回 `{ isImage, oldText, newText, oldImageSrc?, newImageSrc?, meta }` |
| | `git_stage / git_unstage / git_rollback` | 支持单文件或批量路径操作 |
| | `git_commit(root, message, amend)` | 执行提交，返回最新 commit hash |
| | `git_log(root, skip, limit, filter?)` | 返回 `CommitEntry[]`（hash, shortHash, message, author, date） |
| | `git_commit_files(root, hash)` | 返回指定提交修改的文件及状态列表 |
| | `git_branches / git_checkout / git_create_branch / git_remote_op` | 分支管理与 `fetch`/`pull`/`push` 异步操作 |
| **终端 PTY** | `pty_spawn(shell, cwd, cols, rows)` | 创建 ConPTY 会话，返回 `ptyId` |
| | `pty_write(ptyId, data)` / `pty_resize(ptyId, cols, rows)` / `pty_kill(ptyId)` | 双向数据写入、尺寸同步与销毁进程树 |
| | Event: `pty:output:{ptyId}` / `pty:exit:{ptyId}` | 实时推送终端 ANSI 字节流与退出码 |
| **会话状态** | `load_session()` / `save_session(state)` | 读写 AppData 下的 `session.json` |

### 5.3 Transport Adapter（Tauri / Browser Preview 双模式）
为保障开发过程中可直接通过 Vite + `/browser` 进行快速视觉自检与截屏验收，前端通过 `src/services/backend.ts` 统一导出后端接口：
- **桌面模式**：检测到 `window.__TAURI_INTERNALS__` 时，走 `tauriBackend.ts` 调用真实 Rust IPC 与原生窗口 API。
- **浏览器预览模式**：非 Tauri 环境下自动启用 `mockBackend.ts`，内置高仿真模拟工作区（包含多层目录、带不同 Git 状态颜色的中文 Markdown 文件、本地示例图片、Staged/Unstaged 词级 Diff 数据、Commit Log 历史记录、以及可响应 `ls` / `git status` / `pwd` 回显的模拟终端），确保浏览器直接访问 `http://localhost:5173` 即可 1:1 审查完整 UI。

---

## 6. 150MB–250MB 内存预算与性能优化策略

### 6.1 内存分项预算表

| 模块 / 进程 | 目标内存预算 | 控制手段 |
| --- | --- | --- |
| Windows WebView2 宿主与渲染基础 | ~85–110 MB | 单窗口无冗余透明特效，禁用不用的浏览器扩展/WebGL 重资源 |
| React + Zustand + Classic UI 壳 | ~20–30 MB | 虚拟化或按需渲染文件树节点，避免深层组件重渲染 |
| CodeMirror 6 + `@codemirror/merge` | ~20–35 MB | 单主编辑器 DOM 挂载，后台标签仅缓存轻量文本与 `EditorState` |
| `markdown-it` 预览 + 懒加载扩展 | ~10–25 MB | 仅保留高频 `highlight.js` 语言；KaTeX/Mermaid 未触发不加载 |
| `xterm.js` + `portable-pty`（开启时） | ~15–25 MB | 面板未展开时不启动；限制 `scrollback: 2000`；关 Tab 即杀进程 |
| Rust 后端（Tauri + `notify` + 临时 Git 子进程） | ~10–20 MB | 流式读取搜索、分页拉取 Git Log、Git 子进程随用随退 |
| **合计常规运行时总内存** | **160–245 MB** | 严格控制在 **150MB–250MB** 区间内 |

### 6.2 七条硬性优化守则
1. **严禁引入 Monaco Editor**（体积与常驻内存会直接击穿预算）。
2. **编辑器实例复用与后台 LRU 回收**：主编辑区仅保持 1 个活跃 CodeMirror `EditorView` DOM 挂载，最多保留最近访问的 10 个标签页状态；超限的冷标签页在已落盘前提下释放内存中的字符串缓存，切回时按需从磁盘秒级重载。
3. **大文件降级熔断**：`> 2MB` 文件自动关闭语言解析、折叠、Linter 与 Markdown 实时预览。
4. **Markdown 重依赖按需动态 `import()`**：`katex` 与 `mermaid` 打包为独立 async chunk，文档无相关语法时零下载、零解析。
5. **Terminal 严格懒启动与进程清理**：底部 Terminal 面板未激活时 zero-PTY；退出清理全部子进程。
6. **文件树按需懒展开 + 忽略重目录**：初始仅展开根层级，打开深层目录时再 `read_dir`，跳过 `node_modules`、`target`、`.git/objects`。
7. **Git 与搜索防阻塞**：Diff 拉取增加大小上限保护（单文件 Diff > 1MB 提示仅查看摘要），Log 每次分页 50 条。

---

## 7. 分阶段开发里程碑与无人干预自检闭环

### 7.1 分阶段里程碑（M1–M6）

- **M1：工程脚手架、Classic UI 外壳与双模式适配器**
  - 初始化 Tauri 2 + React + TypeScript + Vite + Tailwind + Rust 工作区配置。
  - 实现 7 大区域像素级框架（28px 双层顶栏、22px 竖排 Tool Window 条、可拖拽左/底面板、22px 双层底栏）、`tokens.css` IntelliJ Light 色彩令牌与 `mockBackend.ts`。
- **M2：文件树、本地读写、实时监听与自动保存**
  - 实现 Rust `fs.rs`、`watcher.rs`、`session.rs`（打开本地任意目录、文件 CRUD 与回收站、防抖监听、防自触发写回、会话恢复）。
  - 接通前后端真实文件树展示（含 Git 着色位）、面包屑导航与最近项目。
- **M3：CodeMirror 6 多标签编辑与大文件保护**
  - 集成多标签栏（排序、中键/右键关闭、蓝底线激活态）、CodeMirror 6 编辑核心、常用语言按需高亮、1000ms + 失焦自动保存、`Ctrl+S` 手动保存与 `> 2MB` 大文件降级。
- **M4：Markdown 实时分栏预览与写作增强**
  - 实现右上角三态切换（纯编辑 / 左右分栏 / 纯预览）、`markdown-it` + GFM + 任务清单回写、本地相对路径图片渲染、粘贴插图保存、行号级双向同步滚动、Outline 大纲树与 KaTeX/Mermaid 按需懒加载。
- **M5：系统 Git CLI 集成与词级/图片 Diff**
  - 实现 Rust `git.rs`（`CREATE_NO_WINDOW` + `core.quotepath=false`）。
  - 完成 `Local Changes`（Staged/Unstaged 分组、Stage/Unstage/Rollback、Commit/Amend）、`Log` 分页历史与文件查看、`@codemirror/merge` Unified/Side-by-Side 词级高亮 Diff、图片 Diff 对比、分支切换与 Fetch/Pull/Push。
- **M6：portable-pty 内嵌终端、快速导航搜索与性能验收**
  - 实现 Rust `pty.rs` + 前端 `xterm.js` 多标签终端（PowerShell/cmd 懒加载与退出清理）。
  - 实现 `Ctrl+P` 快速打开文件与 `Ctrl+Shift+F` 工作区全文搜索。
  - 执行全量内存采样（目标稳定在 150MB–250MB）与端到端交互验证。

### 7.2 无人干预自检闭环（每阶段强制执行）
1. **编译与静态检查**：每完成一个功能模块或里程碑，必须自行运行：
   - 前端构建校验：`npm run build`（要求 TypeScript 零报错、Vite 打包退出码为 `0`）。
   - Rust 后端校验：`cargo check`（在 `src-tauri/` 下执行，要求零 error，并尽量清零 warning）。
   - 若出现任何报错，必须自动定位并修复，直到连续通过零错误为止。
2. **视觉与交互 `/browser` 自检**：
   - 前端界面与交互模块完成时，启动本地预览服务并调用 `/browser` 打开页面并截屏检查：
     - 核对主侧边栏/工具栏 `#F7F8FA`、编辑区 `#FFFFFF`、边框 `#EBECF0`、文件树选中 `#D4E2FF`、文字 `#080808` / `#6C707E`；
     - 核对 Classic UI 高密度布局、标签页蓝底线、Markdown 三态分栏与行号同步；
     - 核对 Git 面板 Staged/Unstaged 列表、词级高亮 Diff（绿/红词级底色）与 Terminal 浅色终端外观。
   - 发现任何视觉偏差或溢出遮挡，自动调整 CSS/组件代码并重新构建截屏确认，直至完全符合 IntelliJ Light 风格。
