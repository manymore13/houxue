export type SiteLang = "en" | "zh";

export const SITE_DICTIONARY = {
  en: {
    "meta.title": "Houxue — Lightweight IntelliJ-Style Git, Diff & Docs Workbench",
    "meta.description":
      "An open-source, lightweight IntelliJ Classic-style Git, Diff & Docs desktop workbench built on Tauri 2 + Rust + CodeMirror 6. ~150–250 MB RAM, <1s cold start, built-in PTY terminal for Claude Code and Codex.",
    "nav.features": "Features",
    "nav.ai": "AI Workflow",
    "nav.compare": "Compare",
    "nav.download": "Download",
    "nav.star": "Star",
    "nav.demo": "Try Live Demo",
    "nav.themeLabel": "Toggle theme",
    "nav.langLabel": "中文",
    "hero.eyebrow": "Open Source · Apache-2.0 · Tauri 2 + Rust",
    "hero.titleLine1": "IntelliJ-Grade Git & Docs.",
    "hero.titleLine2": "Zero IDE Bloat.",
    "hero.subtitle":
      "Review multi-file diffs, resolve merge conflicts, edit Mermaid/KaTeX specs, and run Claude Code or Codex in one native ~200 MB workbench that boots in under a second.",
    "hero.ctaDownload": "Download for",
    "hero.ctaDownloadGeneric": "Download Desktop",
    "hero.ctaDemo": "Try Live Demo",
    "hero.ctaSub": "Runs directly in browser · No install required",
    "hero.modeSplit": "Split Compare",
    "hero.modeDarcula": "Darcula",
    "hero.modeLight": "Classic Light",
    "hero.modeGif": "Live GIF",
    "hero.labelDarcula": "Darcula Dark",
    "hero.labelLight": "Classic Light",
    "hero.sliderAria": "Compare Darcula and Classic Light themes",
    "metrics.ramValue": "~150–250 MB",
    "metrics.ramLabel": "Typical Working RAM",
    "metrics.bootValue": "< 1.0 s",
    "metrics.bootLabel": "Native Cold Startup",
    "metrics.runtimeValue": "0 JVM / Electron",
    "metrics.runtimeLabel": "Rust + System WebView",
    "metrics.licenseValue": "Apache-2.0",
    "metrics.licenseLabel": "100% Local-First & Free",
    "features.eyebrow": "Core Architecture",
    "features.title": "Everything you miss outside a full IDE — nothing that slows it down.",
    "features.subtitle":
      "Extracted from the classic IntelliJ workbench model and rebuilt natively on Tauri 2, Rust, and CodeMirror 6.",
    "features.gitBadge": "Signature Workflow",
    "features.gitTitle": "IntelliJ-Grade Git, Word Diff & Visual Image Diff",
    "features.gitDesc":
      "Staged, Unstaged, and Unversioned tree grouping, Unified & Side-by-Side word-level diffs, interactive Before/After image slider diff, multi-lane Git Log DAG with branch/tag badges, unpushed tag preview before push, and an interactive 3-way conflict resolver.",
    "features.gitTag1": "Word-Level Diff",
    "features.gitTag2": "Image Slider Diff",
    "features.gitTag3": "Multi-Lane DAG",
    "features.gitTag4": "Merge & Rebase",
    "features.docsTitle": "Markdown, Mermaid & KaTeX Docs",
    "features.docsDesc":
      "Edit, Split, and Preview modes with scroll sync, live Outline panel, theme-aware Mermaid diagrams, KaTeX math formulas, interactive checkboxes, and clean HTML export.",
    "features.logsTitle": "Code & Multi-Hundred-MB Logs",
    "features.logsDesc":
      "CodeMirror 6 editing, instant regex Global Search (Ctrl+Shift+F), Quick Open (Ctrl+P), Local History snapshots, and a streaming Large File Viewer that opens huge logs without freezing.",
    "features.ergoTitle": "Classic Ergonomics, Zero Lock-in",
    "features.ergoDesc":
      "Classic Light, Darcula, and High Contrast themes, custom Keymap recorder, Zen Mode, Power Save Mode, and atomic local session persistence with zero telemetry or cloud accounts.",
    "ai.eyebrow": "AI CLI Companion",
    "ai.title": "Built for the Claude Code & Codex Era.",
    "ai.subtitle":
      "Keep your terminal agent running in the integrated PTY while Houxue watches the filesystem and surfaces every changed line, diagram, and asset in real time.",
    "ai.step1Num": "01",
    "ai.step1Title": "Run Agent in Built-in PTY",
    "ai.step1Desc":
      "Launch Claude Code, Codex, or OpenCode inside Houxue's xterm.js + ConPTY/Unix PTY terminal right below your workspace.",
    "ai.step2Num": "02",
    "ai.step2Title": "300ms Debounced Self-Healing Sync",
    "ai.step2Desc":
      "Rust notify watches changes with 300ms debouncing, automatic rescan recovery, and 6s mtime safety polling so Project Tree and Local Changes never go stale.",
    "ai.step3Num": "03",
    "ai.step3Title": "Review Diffs & Specs Side-by-Side",
    "ai.step3Desc":
      "Inspect multi-file word-level diffs, slide through PNG/SVG UI changes, and refine AGENTS.md or SPEC.md without booting a 3 GB IDE.",
    "ai.tabDiff": "src-tauri/src/git.rs",
    "ai.tabImage": "assets/hero-banner.png",
    "ai.tabSpec": "docs/SPEC.md",
    "ai.terminalTag": "PTY · zsh · claude-code",
    "ai.syncBadge": "Synced in 18ms via Rust notify",
    "compare.eyebrow": "Performance & Positioning",
    "compare.title": "Desktop Speed. Honest Numbers.",
    "compare.subtitle":
      "Native Rust backend plus CodeMirror 6 keeps memory and startup lean while preserving the full Git and Docs toolset.",
    "compare.memTitle": "Typical Memory Footprint (Medium Repo)",
    "compare.bootTitle": "Cold Startup Time",
    "compare.colFeature": "Capability",
    "compare.colHouxue": "Houxue",
    "compare.colIdea": "IntelliJ IDEA",
    "compare.colFork": "Fork / GitKraken",
    "compare.colVscode": "VS Code",
    "compare.r1": "License & Pricing",
    "compare.r1Houxue": "Apache-2.0 · Free",
    "compare.r1Idea": "Community / Paid",
    "compare.r1Fork": "Proprietary",
    "compare.r1Vscode": "MIT / Proprietary Binaries",
    "compare.r2": "Typical Memory",
    "compare.r2Houxue": "~150–250 MB",
    "compare.r2Idea": "1.5–4 GB+",
    "compare.r2Fork": "200–600 MB",
    "compare.r2Vscode": "500 MB–1.5 GB",
    "compare.r3": "Cold Startup",
    "compare.r3Houxue": "< 1s",
    "compare.r3Idea": "5–15s",
    "compare.r3Fork": "1–3s",
    "compare.r3Vscode": "2–4s",
    "compare.r4": "IntelliJ Git + Image Slider Diff",
    "compare.r4Houxue": "Built-in",
    "compare.r4Idea": "Built-in",
    "compare.r4Fork": "Partial",
    "compare.r4Vscode": "Via Extensions",
    "compare.r5": "Markdown + Mermaid + KaTeX",
    "compare.r5Houxue": "Built-in",
    "compare.r5Idea": "Basic",
    "compare.r5Fork": "No",
    "compare.r5Vscode": "Via Extensions",
    "compare.r6": "Built-in PTY + Huge Log Viewer",
    "compare.r6Houxue": "Built-in",
    "compare.r6Idea": "Slow on huge logs",
    "compare.r6Fork": "No",
    "compare.r6Vscode": "Truncated",
    "download.eyebrow": "Get Houxue",
    "download.title": "Native Installers for Every Desktop.",
    "download.subtitle":
      "Built transparently in GitHub Actions from source. Pick your platform or launch the browser sandbox instantly.",
    "download.recommended": "Recommended for your OS",
    "download.winTitle": "Windows",
    "download.winSub": "Windows 10 / 11 (x64)",
    "download.winBtn": "Download Installer (.exe)",
    "download.macTitle": "macOS",
    "download.macSub": "Apple Silicon & Intel (Universal)",
    "download.macBtn": "Download Disk Image (.dmg)",
    "download.linTitle": "Linux",
    "download.linSub": "Ubuntu, Debian, Fedora, Arch (x64)",
    "download.linBtnApp": "Download AppImage",
    "download.linBtnDeb": "Download .deb",
    "download.allReleases": "View all releases & checksums on GitHub →",
    "download.smartscreenTitle": "Windows SmartScreen Notice",
    "download.smartscreenBody":
      "The Windows installer is built publicly in GitHub Actions from this open-source repository, but is not yet signed with a paid EV code-signing certificate. Windows Defender SmartScreen may show \"Unknown publisher\" on first launch — click More info → Run anyway, or inspect the release workflow directly.",
    "download.smartscreenLink": "Inspect release.yml",
    "footer.tagline":
      "Lightweight IntelliJ Classic-style Git, Diff & Docs desktop workbench.",
    "footer.colProduct": "Product",
    "footer.colCommunity": "Community",
    "footer.linkDemo": "Live Web Demo",
    "footer.linkDownload": "Releases",
    "footer.linkSource": "GitHub Repo",
    "footer.linkIssues": "Issues & Feedback",
    "footer.linkContrib": "Contributing",
    "footer.linkZhReadme": "中文 README",
    "footer.license": "Licensed under Apache License 2.0 · Built with Tauri 2, Rust & CodeMirror 6.",
  },
  zh: {
    "meta.title": "Houxue（厚雪）— 轻量级 IntelliJ 风格 Git、Diff 与文档工作台",
    "meta.description":
      "开源轻量级 IntelliJ Classic 风格桌面 Git、Diff 与文档工作台。基于 Tauri 2 + Rust + CodeMirror 6，常驻内存 ~150–250 MB，冷启动 <1s，内置 PTY 终端深度契合 Claude Code 与 Codex 工作流。",
    "nav.features": "核心能力",
    "nav.ai": "AI 协同",
    "nav.compare": "性能对比",
    "nav.download": "下载安装",
    "nav.star": "Star",
    "nav.demo": "在线试玩",
    "nav.themeLabel": "切换主题",
    "nav.langLabel": "EN",
    "hero.eyebrow": "开源免费 · Apache-2.0 · Tauri 2 + Rust",
    "hero.titleLine1": "IntelliJ 级 Git 与文档体验，",
    "hero.titleLine2": "摆脱重型 IDE 的负担。",
    "hero.subtitle":
      "专为 Claude Code / Codex 终端开发与高频代码审阅打造：词级双栏 Diff、图片卷帘对比、Mermaid/KaTeX 文档与原生 PTY 终端，常驻仅 ~200 MB、秒级冷启动。",
    "hero.ctaDownload": "下载版本：",
    "hero.ctaDownloadGeneric": "下载桌面版",
    "hero.ctaDemo": "在线交互试玩",
    "hero.ctaSub": "浏览器直接运行沙盒 · 无需安装",
    "hero.modeSplit": "双主题对比",
    "hero.modeDarcula": "Darcula 暗色",
    "hero.modeLight": "Classic 浅色",
    "hero.modeGif": "动图演示",
    "hero.labelDarcula": "Darcula 暗色",
    "hero.labelLight": "Classic 浅色",
    "hero.sliderAria": "拖拽对比 Darcula 与 Classic Light 主题界面",
    "metrics.ramValue": "~150–250 MB",
    "metrics.ramLabel": "常规工作内存",
    "metrics.bootValue": "< 1.0 s",
    "metrics.bootLabel": "原生冷启动耗时",
    "metrics.runtimeValue": "0 JVM / Electron",
    "metrics.runtimeLabel": "Rust + 系统 WebView",
    "metrics.licenseValue": "Apache-2.0",
    "metrics.licenseLabel": "纯本地优先 · 永久开源",
    "features.eyebrow": "核心能力矩阵",
    "features.title": "保留经典 IDE 最顺手的一半，拿掉所有沉重包袱。",
    "features.subtitle":
      "提取 IntelliJ Classic 最高效的工程交互模型，基于 Tauri 2、Rust 与 CodeMirror 6 原生重构。",
    "features.gitBadge": "核心王牌",
    "features.gitTitle": "IntelliJ 级 Git、词级 Diff 与图片卷帘对比",
    "features.gitDesc":
      "Local Changes（Staged / Unstaged / 未跟踪树形分组）、单栏与双栏词级 Diff、图片左右滑块对比 Diff、多泳道 Git Log 分支图谱（含未推 Tag 推送前预览），以及交互式三方冲突解决器。",
    "features.gitTag1": "词级 Diff",
    "features.gitTag2": "图片滑块 Diff",
    "features.gitTag3": "多泳道 DAG",
    "features.gitTag4": "Merge / Rebase",
    "features.docsTitle": "Markdown、Mermaid 与 KaTeX 文档",
    "features.docsDesc":
      "编辑 / 分屏 / 预览三态与行级滚动同步、大纲面板、随浅暗主题自动切换的 Mermaid 图表、KaTeX 公式、可交互任务清单与样式化 HTML 导出。",
    "features.logsTitle": "代码编辑与百兆大文件秒开",
    "features.logsDesc":
      "CodeMirror 6 多语言高亮、毫秒级正则全文搜索（Ctrl+Shift+F）、快速跳转（Ctrl+P）、本地历史快照，以及不卡顿秒开百兆日志的流式大文件查看器。",
    "features.ergoTitle": "经典桌面手感，零云端绑定",
    "features.ergoDesc":
      "Classic Light / Darcula / 高对比度三套主题、可视化 Keymap 录制、Zen 专注模式、Power Save 省电模式，原子级本地会话落盘，无任何遥测。",
    "ai.eyebrow": "AI CLI 最佳拍档",
    "ai.title": "为 Claude Code 与 Codex 时代而生。",
    "ai.subtitle":
      "在内置 PTY 终端里让 AI 代理全速写代码，Houxue 在旁实时监听文件树与 Diff 变化，让你以最高信息密度完成 Review 与规格修改。",
    "ai.step1Num": "01",
    "ai.step1Title": "内置 PTY 终端直连 AI CLI",
    "ai.step1Desc":
      "在工作区底部的 xterm.js + ConPTY / Unix PTY 终端直接运行 Claude Code、Codex 或 OpenCode，无需频繁切换窗口。",
    "ai.step2Num": "02",
    "ai.step2Title": "300ms 防抖监听 + 自愈重扫",
    "ai.step2Desc":
      "后端 Rust notify 防抖监听外部写入，叠加异常全量自愈与 6s 目录指纹兜底，AI 改完文件的一瞬间目录树与 Local Changes 立即刷新。",
    "ai.step3Num": "03",
    "ai.step3Title": "词级 Diff 与文档同屏审阅",
    "ai.step3Desc":
      "同屏核对多文件词级代码差异、拖拽比对 UI 截图改动，并随手修订 AGENTS.md 或 SPEC.md，不必为此启动 3 GB 重型 IDE。",
    "ai.tabDiff": "src-tauri/src/git.rs",
    "ai.tabImage": "assets/hero-banner.png",
    "ai.tabSpec": "docs/SPEC.md",
    "ai.terminalTag": "PTY · zsh · claude-code",
    "ai.syncBadge": "Rust notify 18ms 内完成同步",
    "compare.eyebrow": "性能与定位对比",
    "compare.title": "原生桌面速度，数据说话。",
    "compare.subtitle":
      "Rust 后端结合 CodeMirror 6，在极低内存与亚秒启动下提供完整的 Git 与文档工作台体验。",
    "compare.memTitle": "典型工作内存占用（中型仓库）",
    "compare.bootTitle": "冷启动时间",
    "compare.colFeature": "核心维度",
    "compare.colHouxue": "Houxue（厚雪）",
    "compare.colIdea": "IntelliJ IDEA",
    "compare.colFork": "Fork / GitKraken",
    "compare.colVscode": "VS Code",
    "compare.r1": "开源协议与授权",
    "compare.r1Houxue": "Apache-2.0 · 免费",
    "compare.r1Idea": "社区版 / 付费",
    "compare.r1Fork": "闭源商业软件",
    "compare.r1Vscode": "MIT / 闭源发行版",
    "compare.r2": "典型内存占用",
    "compare.r2Houxue": "~150–250 MB",
    "compare.r2Idea": "1.5–4 GB+",
    "compare.r2Fork": "200–600 MB",
    "compare.r2Vscode": "500 MB–1.5 GB",
    "compare.r3": "冷启动耗时",
    "compare.r3Houxue": "< 1s",
    "compare.r3Idea": "5–15s",
    "compare.r3Fork": "1–3s",
    "compare.r3Vscode": "2–4s",
    "compare.r4": "IntelliJ 风格 Git + 图片滑块 Diff",
    "compare.r4Houxue": "原生内置",
    "compare.r4Idea": "原生内置",
    "compare.r4Fork": "部分支持",
    "compare.r4Vscode": "依赖插件",
    "compare.r5": "Markdown + Mermaid + KaTeX",
    "compare.r5Houxue": "原生内置",
    "compare.r5Idea": "基础支持",
    "compare.r5Fork": "不支持",
    "compare.r5Vscode": "依赖插件",
    "compare.r6": "内置 PTY 终端 + 百兆大日志",
    "compare.r6Houxue": "原生内置",
    "compare.r6Idea": "大日志较慢",
    "compare.r6Fork": "不支持",
    "compare.r6Vscode": "大文件截断",
    "download.eyebrow": "获取 Houxue",
    "download.title": "全平台原生安装包，开箱即用。",
    "download.subtitle":
      "由 GitHub Actions 从本开源仓库公开构建。选择你的系统直接下载，或先在浏览器体验交互沙盒。",
    "download.recommended": "当前系统推荐",
    "download.winTitle": "Windows",
    "download.winSub": "Windows 10 / 11 (x64)",
    "download.winBtn": "下载安装包 (.exe)",
    "download.macTitle": "macOS",
    "download.macSub": "Apple Silicon 与 Intel 通用包",
    "download.macBtn": "下载磁盘映像 (.dmg)",
    "download.linTitle": "Linux",
    "download.linSub": "Ubuntu / Debian / Fedora / Arch (x64)",
    "download.linBtnApp": "下载 AppImage",
    "download.linBtnDeb": "下载 .deb 安装包",
    "download.allReleases": "前往 GitHub Releases 查看全部历史版本与校验文件 →",
    "download.smartscreenTitle": "Windows SmartScreen 安全提示说明",
    "download.smartscreenBody":
      "Windows 安装包由 GitHub Actions 从本开源仓库公开构建，目前尚未购买商业 EV 代码签名证书。首次运行若遇到 SmartScreen 提示“未知发布者”，点击「更多信息 → 仍要运行」即可，也可点击右侧链接直接审查构建流水线。",
    "download.smartscreenLink": "查看 release.yml",
    "footer.tagline": "轻量级 IntelliJ Classic 风格 Git、Diff 与文档桌面工作台。",
    "footer.colProduct": "产品",
    "footer.colCommunity": "开源社区",
    "footer.linkDemo": "在线交互试玩",
    "footer.linkDownload": "Releases 下载",
    "footer.linkSource": "GitHub 仓库",
    "footer.linkIssues": "Issues 反馈",
    "footer.linkContrib": "贡献指南",
    "footer.linkZhReadme": "中文 README",
    "footer.license": "基于 Apache License 2.0 开源 · 使用 Tauri 2、Rust 与 CodeMirror 6 构建。",
  },
} as const;

export type I18nKey = keyof typeof SITE_DICTIONARY.en;

const LANG_STORAGE_KEY = "houxue_site_lang";

export function resolveInitialLang(): SiteLang {
  try {
    const params = new URLSearchParams(window.location.search);
    const paramLang = params.get("lang");
    if (paramLang === "zh" || paramLang === "zh-CN") return "zh";
    if (paramLang === "en") return "en";
    const stored = localStorage.getItem(LANG_STORAGE_KEY);
    if (stored === "zh" || stored === "en") return stored;
  } catch {
    // Ignore storage/URL access errors in restricted contexts
  }
  return "en";
}

export function persistLang(lang: SiteLang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
    const url = new URL(window.location.href);
    if (lang === "zh") {
      url.searchParams.set("lang", "zh");
    } else {
      url.searchParams.delete("lang");
    }
    window.history.replaceState({}, "", url.toString());
  } catch {
    // Ignore
  }
}
