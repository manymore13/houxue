import type { BackendAdapter } from "./backend";
import type {
  BranchInfo,
  CommitEntry,
  CommitFileEntry,
  DirSignature,
  FileNode,
  GitCredentialSummary,
  GitDiffPayload,
  GitIdentity,
  GitFileEntry,
  GitOpOutcome,
  GitOperationState,
  GitStatusPayload,
  LargeFileInfo,
  LargeFileLinesPayload,
  LargeFileSearchResult,
  QuickOpenItem,
  QuickOpenSearchResult,
  SearchMatchFile,
  SearchResponse,
  SessionState,
} from "../types/models";

const ROOT = "D:\\dev\\wx-card";

const IMG_BEFORE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <rect width="512" height="512" rx="256" fill="#EDF0F5"/>
      <circle cx="256" cy="210" r="84" fill="#6C707E"/>
      <path d="M116 420c24-78 86-114 140-114s116 36 140 114" fill="#6C707E"/>
      <text x="256" y="472" text-anchor="middle" font-family="Segoe UI" font-size="22" fill="#6C707E">v1 Classic Avatar</text>
    </svg>`,
  );

const IMG_AFTER =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#4083C9"/>
          <stop offset="100%" stop-color="#2675BF"/>
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="256" fill="#D4E2FF"/>
      <circle cx="256" cy="204" r="88" fill="url(#g)"/>
      <path d="M112 422c26-82 88-118 144-118s118 36 144 118" fill="url(#g)"/>
      <circle cx="384" cy="128" r="28" fill="#067D17"/>
      <text x="256" y="472" text-anchor="middle" font-family="Segoe UI" font-size="22" fill="#0B57D0">v2 IntelliJ Light</text>
    </svg>`,
  );

const INITIAL_FILES: Record<string, string> = {
  "D:\\dev\\wx-card\\AGENTS.md": `# AGENTS.md — 协作规则与工作区地图

> 一份不到 100 行的项目地图，比 500 行过期说明书更省 Token、更稳定。

## 核心约定

1. 桌面框架严格采用 **Tauri 2 + WebView2**，控制运行时总内存处于 \`150MB–250MB\`。
2. 编辑器与词级 Diff 统一基于 **CodeMirror 6 + @codemirror/merge**。
3. 所有外部修改由 Rust \`notify\` 防抖监听器驱动，禁止轮询。
`,
  "D:\\dev\\wx-card\\README.md": `# wx-card 内容工作区

轻量、高密度、IntelliJ Light 浅色主题桌面文档与 Git 工作台。

## 快速开始

- 使用 \`Ctrl+P\` 快速跳转文件
- 使用 \`Ctrl+Shift+F\` 全文检索
- 使用 \`Ctrl+K\` 唤起 Git 提交面板
`,
  "D:\\dev\\wx-card\\notes\\01-note.md": `# 01-note · 写作调研笔记

## 为什么轻量化依然重要

- 启动速度决定工具每天被打开的频率
- 内存占用 \`180MB\` 左右可以在后台长期常驻
- 高密度 Classic UI 在长文编辑与代码审阅间切换毫无割裂感

- [x] 验证 CodeMirror 6 首屏渲染耗时
- [x] 完成 IntelliJ Light 视觉令牌抽离
- [ ] 实测 5 个大 Markdown 标签页内存水位
`,
  "D:\\dev\\wx-card\\notes\\02-wechat.md": `# 备选标题（发稿时三选一，其余删除）

1. 【真实困惑型】AI 编程会话越开越多、代码越写越厚，新窗口 Token 会跟着暴涨吗？
2. 【反常识结论型】给 AI 写项目说明最容易踩的坑：过期文档比没写更坑，百行地图才省 Token
3. 【收益/实操型】多款 AI 编程工具混用不翻车：一份不到 100 行的 AGENTS.md 怎么写、怎么维护

---

用 AI 写代码久了，我前阵子突然冒出两个挺现实的焦虑。

第一，一个项目迭代了几个月，历史聊天记录攒了上百条，仓库里的文件也越写越多。每次新开一个会话窗口，起步消耗的 Token 会不会跟着水涨船高？

第二，平时我偶尔会在 Antigravity、Claude Code 这类不同工具（行话常叫 Harness，说白了就是包在模型外面的那层运行外壳，管读文件、跑命令和拼上下文）之间来回切换。换个工具重开窗口，总不能每次都把整个项目的来龙去脉重新讲一遍吧？

带着这两个问题，我把工具的上下文加载机制仔细核了一遍，还顺手给手头一个项目动了次手术。捋顺之后发现，之前担心的方向几乎全跑偏了。

## 历史会话和仓库文件变多，并不会直接撑爆起步 Token

很多人直觉里觉得，项目越大、聊得越多，新会话就越贵。其实拆开看，这两件事都不是罪魁祸首。

每个新会话都是干干净净的独立空间，旧的聊天记录不会自动灌进来，除非你自己手动引用。仓库里的几百上千个代码文件也一样，工具不会一开局就把全部文件塞进上下文，而是等你下指令后，再去按需定位、按需读取相关片段。

> [!TIP]
> 真正决定新窗口起步成本的，不是仓库里有多少文件，而是启动时**默认注入的系统提示词、规则文件和工具定义**。

### 核心清单与自检表

- [x] 核对 \`AGENTS.md\` 体积控制在 100 行以内
- [x] 确认按需读取策略不会全量扫描构建产物目录
- [ ] 补充实测前后的内存与响应对比表格

| 维度 | 传统重型 IDE | Houxue（Tauri 2 + CM6） |
| --- | --- | --- |
| 常规内存占用 | 650MB – 1.2GB | **150MB – 250MB** |
| 冷启动耗时 | 4.5s+ | **< 1.2s** |
| 词级 Diff 高亮 | 内置重型组件 | \`@codemirror/merge\` |

![示例配图](../docs/marketing/assets/xhs-avatar-circle.png)
`,
  "D:\\dev\\wx-card\\notes\\03-cards.md": `# 03-cards · 小红书卡片文案草稿

## 卡片 1：痛点共鸣
- 标题：为什么你的 AI 工具越用越慢？
- 核心金句：**别把过时说明书喂给新会话**

## 卡片 2：架构对比
\`\`\`ts
// 极简按需加载示例
export async function loadExtension(hasMath: boolean) {
  if (!hasMath) return null;
  return import("katex");
}
\`\`\`
`,
  "D:\\dev\\wx-card\\package.json": `{
  "name": "wx-card",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  }
}
`,
  "D:\\dev\\wx-card\\.gitignore": `node_modules/
dist/
.wrangler/
`,
  "D:\\dev\\wx-card\\src\\index.js": `export function initCard() {
  return { ready: true };
}
`,
  "D:\\dev\\wx-card\\src\\index.ts": `export interface WorkspaceStats {
  memoryMb: number;
  openTabs: number;
  gitDirtyCount: number;
}

export function formatMemoryBudget(stats: WorkspaceStats): string {
  return \`Memory: \${stats.memoryMb} MB · Tabs: \${stats.openTabs}\`;
}
`,
};

const BASE_VERSIONS: Record<string, string> = {
  "AGENTS.md": `# AGENTS.md — 协作规则与工作区地图

> 一份精简的项目地图。

## 核心约定

1. 桌面框架采用 Tauri 2 + WebView2。
2. 编辑器使用 CodeMirror 6。
3. 文件监听采用防抖机制。
`,
  "notes/02-wechat.md": INITIAL_FILES["D:\\dev\\wx-card\\notes\\02-wechat.md"]
    .replace("【反常识结论型】给 AI 写项目说明最容易踩的坑：过期文档比没写更坑，百行地图才省 Token", "【反常识结论型】给 AI 写项目说明最容易踩的坑：过期文档比没写更坑")
    .replace("**150MB – 250MB**", "180MB – 260MB"),
  "src/index.ts": `export interface WorkspaceStats {
  memoryMb: number;
  openTabs: number;
}

export function formatMemoryBudget(stats: WorkspaceStats): string {
  return \`Memory: \${stats.memoryMb}MB\`;
}
`,
};

const files = new Map<string, string>(Object.entries(INITIAL_FILES));
const dirs = new Set<string>([
  ROOT,
  `${ROOT}\\.wrangler`,
  `${ROOT}\\docs`,
  `${ROOT}\\docs\\marketing`,
  `${ROOT}\\docs\\marketing\\assets`,
  `${ROOT}\\node_modules`,
  `${ROOT}\\notes`,
  `${ROOT}\\src`,
]);

const binaryImages = new Map<string, { url: string; size: number; w: number; h: number }>([
  [
    `${ROOT}\\docs\\marketing\\assets\\xhs-avatar-circle.png`,
    { url: IMG_AFTER, size: 3764224, w: 1536, h: 1536 },
  ],
]);

let currentBranch = "dev";
const branches: BranchInfo[] = [
  { name: "dev", current: true, remote: false, ahead: 1, behind: 0 },
  { name: "main", current: false, remote: false, ahead: 1, behind: 0 },
  { name: "backup/v1-archive", current: false, remote: false, ahead: 0, behind: 0 },
  { name: "feat/classic-ui", current: false, remote: false, ahead: 0, behind: 0 },
  { name: "feat/log-branches", current: false, remote: false, ahead: 0, behind: 0 },
  { name: "origin/main", current: false, remote: true, ahead: 0, behind: 0 },
  { name: "origin/dev", current: false, remote: true, ahead: 0, behind: 0 },
];
const tags: string[] = [
  "cms-auto-register-2026-11-03",
  "cms-backup-2026-11-02",
  "cms-clean-mini-2026-11-02",
  "cms-codemirror-2026-11-01",
  "cms-docs-2026-11-01",
];

let gitEntries: GitFileEntry[] = [
  {
    path: "AGENTS.md",
    name: "AGENTS.md",
    dir: "",
    status: "M",
    staged: false,
  },
  {
    path: "notes/02-wechat.md",
    name: "02-wechat.md",
    dir: "notes",
    status: "M",
    staged: false,
  },
  {
    path: "src/index.ts",
    name: "index.ts",
    dir: "src",
    status: "M",
    staged: false,
  },
  {
    path: "notes/03-cards.md",
    name: "03-cards.md",
    dir: "notes",
    status: "U",
    staged: false,
    untracked: true,
  },
  {
    path: "docs/marketing/assets/xhs-avatar-circle.png",
    name: "xhs-avatar-circle.png",
    dir: "docs\\marketing\\assets",
    status: "U",
    staged: false,
    untracked: true,
  },
];

let commitLog: CommitEntry[] = [
  {
    hash: "a1b2c3d4e5f60001",
    shortHash: "a1b2c3d4",
    author: "leiyanlian",
    email: "leiyanlian@houxue.local",
    date: "2 hours ago",
    timestamp: Math.floor(Date.now() / 1000) - 2 * 3600,
    message: "Merge branch 'feat/classic-ui' into dev",
    refs: "HEAD -> dev, origin/dev, origin/HEAD",
    parents: ["9f8e7d6c5b4a0002", "b4c5d6e7f8a90004"],
  },
  {
    hash: "b4c5d6e7f8a90004",
    shortHash: "b4c5d6e7",
    author: "leiyanlian",
    email: "leiyanlian@houxue.local",
    date: "5 hours ago",
    timestamp: Math.floor(Date.now() / 1000) - 5 * 3600,
    message: "feat(git): render IDEA-style branch ref icons and hover popover",
    refs: "feat/classic-ui",
    parents: ["7c6b5a4938270003"],
  },
  {
    hash: "9f8e7d6c5b4a0002",
    shortHash: "9f8e7d6c",
    author: "leiyanlian",
    email: "leiyanlian@houxue.local",
    date: "yesterday",
    timestamp: Math.floor(Date.now() / 1000) - 26 * 3600,
    message: "feat(editor): integrate CodeMirror 6 and markdown-it line sync",
    refs: "origin/main, tag: cms-auto-register-2026-11-03",
    parents: ["7c6b5a4938270003"],
  },
  {
    hash: "7c6b5a4938270003",
    shortHash: "7c6b5a49",
    author: "leiyanlian",
    email: "leiyanlian@houxue.local",
    date: "3 days ago",
    timestamp: Math.floor(Date.now() / 1000) - 72 * 3600,
    message: "chore: initialize wx-card workspace structure",
    parents: [],
  },
];

const commitFilesMap: Record<string, CommitFileEntry[]> = {
  a1b2c3d4e5f60001: [
    { path: "notes/02-wechat.md", name: "02-wechat.md", dir: "notes", status: "M" },
    { path: "AGENTS.md", name: "AGENTS.md", dir: "", status: "A" },
  ],
  "9f8e7d6c5b4a0002": [
    { path: "src/index.ts", name: "index.ts", dir: "src", status: "M" },
    { path: "notes/01-note.md", name: "01-note.md", dir: "notes", status: "A" },
  ],
  "7c6b5a4938270003": [
    { path: "README.md", name: "README.md", dir: "", status: "A" },
  ],
};

const ptyOutputListeners = new Map<string, Set<(data: string) => void>>();
const ptyBuffers = new Map<string, string>();
let ptyCounter = 1;
const mockCredentials: GitCredentialSummary[] = [];
let mockIdentity: GitIdentity | null = {
  name: "Houxue User",
  email: "houxue@example.com",
};

const SESSION_KEY = "houxue_mock_session_v1";

function toRel(fullPath: string, root: string): string {
  const normRoot = root.replace(/\//g, "\\").replace(/\\+$/, "");
  const normFull = fullPath.replace(/\//g, "\\");
  if (normFull.toLowerCase().startsWith(normRoot.toLowerCase() + "\\")) {
    return normFull.slice(normRoot.length + 1).replace(/\\/g, "/");
  }
  return normFull.replace(/\\/g, "/");
}

function resolveDocRelative(docPath: string, rel: string): string {
  const baseDir = docPath.replace(/\//g, "\\").replace(/\\[^\\]+$/, "");
  const parts = baseDir.split("\\");
  for (const seg of rel.replace(/\//g, "\\").split("\\")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length > 1) parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join("\\");
}

let mockOperationState: GitOperationState = "none";

export const mockBackend: BackendAdapter = {
  isTauri: false,

  async getPlatformInfo() {
    return {
      os: "browser",
      kind: "desktop",
      supportsLocalPty: true,
      supportsNativeUpdater: false,
      supportsSystemTrash: true,
      supportsWindowControls: true,
      managedWorkspacesDir: null,
    };
  },

  async getStartupWorkspace() {
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("workspace");
    return raw && raw.trim() ? raw.trim() : null;
  },

  async openInNewWindow(path) {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("workspace", path);
    window.open(url.toString(), "_blank", "noopener");
  },

  async pickFolder() {
    return ROOT;
  },

  async saveFileDialog(defaultName) {
    return `${ROOT}\\${defaultName}`;
  },

  async watchWorkspace() {
    // No-op in browser preview mode
  },

  async unwatchWorkspace() {
    // No-op in browser preview mode
  },

  async dirSignatures(paths): Promise<DirSignature[]> {
    // Browser preview has no real filesystem; the entry count is enough to make
    // the poll fallback behave (structure changes ⇒ different signature).
    return paths.map((path) => {
      const norm = path.replace(/\//g, "\\").replace(/\\+$/, "");
      const lower = norm.toLowerCase();
      let count = 0;
      for (const d of dirs) {
        if (d.replace(/\\[^\\]+$/, "").toLowerCase() === lower) count += 1;
      }
      for (const f of files.keys()) {
        if (f.replace(/\\[^\\]+$/, "").toLowerCase() === lower) count += 1;
      }
      return { path, modifiedMs: count, exists: count > 0 || dirs.has(norm) };
    });
  },

  async readDir(dirPath, root) {
    const norm = dirPath.replace(/\//g, "\\").replace(/\\+$/, "");
    const seen = new Map<string, FileNode>();

    for (const d of dirs) {
      const parent = d.replace(/\\[^\\]+$/, "");
      if (parent.toLowerCase() === norm.toLowerCase() && d.toLowerCase() !== norm.toLowerCase()) {
        const name = d.split("\\").pop() || d;
        seen.set(d.toLowerCase(), {
          name,
          path: d,
          relativePath: toRel(d, root),
          isDir: true,
          size: 0,
        });
      }
    }

    for (const [fPath, content] of files.entries()) {
      const parent = fPath.replace(/\\[^\\]+$/, "");
      if (parent.toLowerCase() === norm.toLowerCase()) {
        const name = fPath.split("\\").pop() || fPath;
        seen.set(fPath.toLowerCase(), {
          name,
          path: fPath,
          relativePath: toRel(fPath, root),
          isDir: false,
          size: content.length,
        });
      }
    }

    for (const [imgPath, meta] of binaryImages.entries()) {
      const parent = imgPath.replace(/\\[^\\]+$/, "");
      if (parent.toLowerCase() === norm.toLowerCase()) {
        const name = imgPath.split("\\").pop() || imgPath;
        seen.set(imgPath.toLowerCase(), {
          name,
          path: imgPath,
          relativePath: toRel(imgPath, root),
          isDir: false,
          size: meta.size,
        });
      }
    }

    return Array.from(seen.values()).sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name, "zh-Hans-CN", { sensitivity: "base" });
    });
  },

  async readFile(filePath) {
    const norm = filePath.replace(/\//g, "\\");
    const img = binaryImages.get(norm);
    if (img) {
      return {
        path: norm,
        content: "",
        isLarge: false,
        isBinary: true,
        isImage: true,
        imageDataUrl: img.url,
        imageWidth: img.w,
        imageHeight: img.h,
        size: img.size,
        eol: "LF",
      };
    }
    const content = files.get(norm) ?? "";
    return {
      path: norm,
      content,
      isLarge: content.length > 2 * 1024 * 1024,
      isBinary: false,
      isImage: false,
      size: content.length,
      eol: "LF",
    };
  },

  async writeFile(filePath, content) {
    const norm = filePath.replace(/\//g, "\\");
    files.set(norm, content);
  },

  async savePastedImage(docPath, base64Png) {
    const dir = docPath.replace(/\//g, "\\").replace(/\\[^\\]+$/, "");
    const assetsDir = `${dir}\\assets`;
    dirs.add(assetsDir);
    const filename = `pasted-${Date.now()}.png`;
    const full = `${assetsDir}\\${filename}`;
    binaryImages.set(full, {
      url: base64Png.startsWith("data:") ? base64Png : `data:image/png;base64,${base64Png}`,
      size: base64Png.length,
      w: 800,
      h: 450,
    });
    return `assets/${filename}`;
  },

  async createEntry(parentDir, name, isDir) {
    const normParent = parentDir.replace(/\//g, "\\").replace(/\\+$/, "");
    const nextPath = `${normParent}\\${name}`;
    if (isDir) {
      dirs.add(nextPath);
    } else {
      files.set(nextPath, "");
      const rel = toRel(nextPath, ROOT);
      gitEntries.push({
        path: rel,
        name,
        dir: rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "",
        status: "A",
        staged: false,
        untracked: true,
      });
    }
    return nextPath;
  },

  async renameEntry(oldPath, newName) {
    const normOld = oldPath.replace(/\//g, "\\");
    const parent = normOld.replace(/\\[^\\]+$/, "");
    const next = `${parent}\\${newName}`;
    if (files.has(normOld)) {
      const content = files.get(normOld) ?? "";
      files.delete(normOld);
      files.set(next, content);
    }
    return next;
  },

  async moveEntry(srcPath, destDir) {
    const normSrc = srcPath.replace(/\//g, "\\").replace(/\\+$/, "");
    const normDest = destDir.replace(/\//g, "\\").replace(/\\+$/, "");
    const name = normSrc.split("\\").pop() || "";
    const parent = normSrc.replace(/\\[^\\]+$/, "");
    if (parent.toLowerCase() === normDest.toLowerCase()) {
      return normSrc;
    }

    const srcKey = normSrc.toLowerCase();
    const isDir = Array.from(dirs).some((d) => d.toLowerCase() === srcKey);
    const isFile =
      Array.from(files.keys()).some((k) => k.toLowerCase() === srcKey) ||
      Array.from(binaryImages.keys()).some((k) => k.toLowerCase() === srcKey);
    if (!isDir && !isFile) {
      throw new Error(`源文件或目录不存在: ${srcPath}`);
    }
    if (
      isDir &&
      (normDest.toLowerCase() === srcKey || normDest.toLowerCase().startsWith(srcKey + "\\"))
    ) {
      throw new Error("不能将目录移动到其自身或子目录内");
    }

    const target = `${normDest}\\${name}`;
    const targetKey = target.toLowerCase();
    const exists =
      Array.from(dirs).some((d) => d.toLowerCase() === targetKey) ||
      Array.from(files.keys()).some((k) => k.toLowerCase() === targetKey) ||
      Array.from(binaryImages.keys()).some((k) => k.toLowerCase() === targetKey);
    if (exists) {
      throw new Error(`目标目录已存在同名项: ${name}`);
    }

    if (isDir) {
      const prefix = `${srcKey}\\`;
      const movingDirs = Array.from(dirs).filter(
        (d) => d.toLowerCase() === srcKey || d.toLowerCase().startsWith(prefix),
      );
      for (const d of movingDirs) {
        dirs.delete(d);
        dirs.add(`${target}${d.slice(normSrc.length)}`);
      }
      for (const [k, v] of Array.from(files.entries())) {
        if (k.toLowerCase().startsWith(prefix)) {
          files.delete(k);
          files.set(`${target}${k.slice(normSrc.length)}`, v);
        }
      }
      for (const [k, v] of Array.from(binaryImages.entries())) {
        if (k.toLowerCase().startsWith(prefix)) {
          binaryImages.delete(k);
          binaryImages.set(`${target}${k.slice(normSrc.length)}`, v);
        }
      }
    } else {
      for (const [k, v] of Array.from(files.entries())) {
        if (k.toLowerCase() === srcKey) {
          files.delete(k);
          files.set(target, v);
          break;
        }
      }
      for (const [k, v] of Array.from(binaryImages.entries())) {
        if (k.toLowerCase() === srcKey) {
          binaryImages.delete(k);
          binaryImages.set(target, v);
          break;
        }
      }
    }
    return target;
  },

  async copyEntry(srcPath, destDir) {
    const normSrc = srcPath.replace(/\//g, "\\").replace(/\\+$/, "");
    const normDest = destDir.replace(/\//g, "\\").replace(/\\+$/, "");
    const name = normSrc.split("\\").pop() || "";
    const srcKey = normSrc.toLowerCase();
    const isDir = Array.from(dirs).some((d) => d.toLowerCase() === srcKey);
    const isFile =
      Array.from(files.keys()).some((k) => k.toLowerCase() === srcKey) ||
      Array.from(binaryImages.keys()).some((k) => k.toLowerCase() === srcKey);
    if (!isDir && !isFile) {
      throw new Error(`源文件或目录不存在: ${srcPath}`);
    }
    if (
      isDir &&
      (normDest.toLowerCase() === srcKey || normDest.toLowerCase().startsWith(srcKey + "\\"))
    ) {
      throw new Error("不能将目录复制到其自身或子目录内");
    }

    const existsPath = (candidate: string) => {
      const key = candidate.toLowerCase();
      return (
        Array.from(dirs).some((d) => d.toLowerCase() === key) ||
        Array.from(files.keys()).some((k) => k.toLowerCase() === key) ||
        Array.from(binaryImages.keys()).some((k) => k.toLowerCase() === key)
      );
    };

    let target = `${normDest}\\${name}`;
    if (existsPath(target)) {
      const dot = isDir ? -1 : name.lastIndexOf(".");
      const stem = dot > 0 && dot < name.length - 1 ? name.slice(0, dot) : name;
      const ext = dot > 0 && dot < name.length - 1 ? name.slice(dot) : "";
      target = `${normDest}\\${stem} copy${ext}`;
      let idx = 2;
      while (existsPath(target)) {
        target = `${normDest}\\${stem} copy ${idx}${ext}`;
        idx += 1;
      }
    }

    if (isDir) {
      const prefix = `${srcKey}\\`;
      dirs.add(target);
      for (const d of Array.from(dirs)) {
        if (d.toLowerCase().startsWith(prefix)) {
          dirs.add(`${target}${d.slice(normSrc.length)}`);
        }
      }
      for (const [k, v] of Array.from(files.entries())) {
        if (k.toLowerCase().startsWith(prefix)) {
          files.set(`${target}${k.slice(normSrc.length)}`, v);
        }
      }
      for (const [k, v] of Array.from(binaryImages.entries())) {
        if (k.toLowerCase().startsWith(prefix)) {
          binaryImages.set(`${target}${k.slice(normSrc.length)}`, v);
        }
      }
    } else {
      for (const [k, v] of Array.from(files.entries())) {
        if (k.toLowerCase() === srcKey) {
          files.set(target, v);
          break;
        }
      }
      for (const [k, v] of Array.from(binaryImages.entries())) {
        if (k.toLowerCase() === srcKey) {
          binaryImages.set(target, v);
          break;
        }
      }
    }
    return target;
  },

  async trashEntry(targetPath) {
    const norm = targetPath.replace(/\//g, "\\");
    files.delete(norm);
    binaryImages.delete(norm);
  },

  async pathKind(targetPath) {
    const norm = targetPath.replace(/\//g, "\\").replace(/\\+$/, "");
    if (norm.toLowerCase() === ROOT.toLowerCase()) return "dir";
    for (const d of dirs) {
      if (d.toLowerCase() === norm.toLowerCase()) return "dir";
    }
    for (const k of files.keys()) {
      if (k.toLowerCase() === norm.toLowerCase()) return "file";
    }
    for (const k of binaryImages.keys()) {
      if (k.toLowerCase() === norm.toLowerCase()) return "file";
    }
    return "missing";
  },

  async revealInExplorer() {
    // Browser mock no-op
  },

  async startPreviewServer() {
    // Browser preview mode falls back to iframe srcdoc
    return null;
  },

  async stopPreviewServer() {
    // Browser mock no-op
  },

  async openExternalUrl(url) {
    window.open(url, "_blank", "noopener,noreferrer");
  },

  async readClipboardText() {
    const text = await navigator.clipboard?.readText();
    return typeof text === "string" ? text : "";
  },

  resolveAssetUrl(docPath, relSrc) {
    if (/^(https?:|data:)/i.test(relSrc)) return relSrc;
    const resolved = resolveDocRelative(docPath, relSrc);
    return binaryImages.get(resolved)?.url ?? IMG_AFTER;
  },

  async largeFileOpen(path): Promise<LargeFileInfo> {
    const norm = path.replace(/\//g, "\\");
    const text = files.get(norm) ?? "";
    const lines = text ? text.split(/\r?\n/) : [""];
    return {
      path: norm,
      size: text.length,
      totalLines: lines.length,
      indexed: true,
      indexedBytes: text.length,
      eol: text.includes("\r\n") ? "CRLF" : "LF",
    };
  },

  async largeFileInfo(path): Promise<LargeFileInfo> {
    return mockBackend.largeFileOpen(path);
  },

  async largeFileReadLines(path, startLine, count): Promise<LargeFileLinesPayload> {
    const norm = path.replace(/\//g, "\\");
    const text = files.get(norm) ?? "";
    const all = text ? text.split(/\r?\n/) : [""];
    const slice = all.slice(startLine, startLine + count).map((t, i) => ({
      lineNumber: startLine + i + 1,
      text: t,
      truncated: false,
    }));
    return {
      path: norm,
      startLine,
      totalLines: all.length,
      indexed: true,
      size: text.length,
      lines: slice,
    };
  },

  async largeFileSearch(
    path,
    query,
    caseSensitive,
    useRegex,
    startLine,
    maxMatches = 200,
  ): Promise<LargeFileSearchResult> {
    if (!query.trim()) return { matches: [], hasMore: false, cancelled: false };
    const norm = path.replace(/\//g, "\\");
    const text = files.get(norm) ?? "";
    const lines = text.split(/\r?\n/);
    const matcher = useRegex
      ? new RegExp(query, caseSensitive ? "" : "i")
      : new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), caseSensitive ? "" : "i");
    const matches: LargeFileSearchResult["matches"] = [];
    let hasMore = false;
    for (let i = startLine; i < lines.length; i++) {
      const m = matcher.exec(lines[i]);
      if (m) {
        if (matches.length >= maxMatches) {
          hasMore = true;
          break;
        }
        matches.push({
          line: i + 1,
          column: m.index + 1,
          text: lines[i].slice(0, 240),
          matchStart: m.index,
          matchEnd: m.index + m[0].length,
        });
      }
    }
    return { matches, hasMore, cancelled: false };
  },

  async largeFileClose() {
    // Mock no-op
  },

  async listWorkspaceFiles(root) {
    const list: string[] = [];
    for (const p of files.keys()) list.push(toRel(p, root));
    for (const p of binaryImages.keys()) list.push(toRel(p, root));
    return list.sort();
  },

  async refreshWorkspaceIndex(root) {
    const list = await mockBackend.listWorkspaceFiles(root);
    return list.length;
  },

  async searchWorkspaceFiles(root, query, limit = 50, recentFiles = []): Promise<QuickOpenSearchResult> {
    const all = await mockBackend.listWorkspaceFiles(root);
    let qPart = query.trim();
    let jumpLine: number | null = null;
    const colonIdx = qPart.lastIndexOf(":");
    if (colonIdx >= 0) {
      const maybeLine = qPart.slice(colonIdx + 1).trim();
      if (/^\d+$/.test(maybeLine) && Number(maybeLine) > 0) {
        jumpLine = Number(maybeLine);
        qPart = qPart.slice(0, colonIdx).trim();
      }
    }
    const tokens = qPart.toLowerCase().split(/\s+/).filter(Boolean);
    const recentMap = new Map<string, number>();
    recentFiles.forEach((r, i) => recentMap.set(r, Math.max(10, 150 - i * 5)));

    const items: QuickOpenItem[] = [];
    for (const rel of all) {
      const lower = rel.toLowerCase();
      let ok = true;
      let score = recentMap.get(rel) ?? 0;
      const indices: number[] = [];
      for (const tok of tokens) {
        let qi = 0;
        for (let ti = 0; ti < lower.length && qi < tok.length; ti++) {
          if (lower[ti] === tok[qi]) {
            indices.push(ti);
            qi++;
          }
        }
        if (qi < tok.length) {
          ok = false;
          break;
        }
        const name = lower.split("/").pop() ?? lower;
        if (name.includes(tok)) score += 80;
        else score += 20;
      }
      if (ok) {
        items.push({ relativePath: rel, score: score - rel.length * 0.05, matchIndices: indices });
      }
    }
    items.sort((a, b) => b.score - a.score);
    return {
      items: items.slice(0, limit),
      totalIndexed: all.length,
      truncated: false,
      jumpLine,
    };
  },

  async searchInFiles(root, query, caseSensitive, useRegex, options): Promise<SearchResponse> {
    const started = performance.now();
    if (!query.trim()) {
      return {
        files: [],
        totalMatches: 0,
        truncated: false,
        skippedLargeFiles: 0,
        cancelled: false,
        elapsedMs: 0,
      };
    }
    const results: SearchMatchFile[] = [];
    const base = useRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = options?.wholeWord ? `\\b(?:${base})\\b` : base;
    const matcher = new RegExp(pattern, caseSensitive ? "g" : "gi");

    const masks = (options?.fileMask ?? "")
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const matchMask = (rel: string) => {
      if (masks.length === 0) return true;
      const name = rel.split("/").pop() ?? rel;
      const inc = masks.filter((m) => !m.startsWith("!"));
      const exc = masks.filter((m) => m.startsWith("!")).map((m) => m.slice(1).trim());
      const globToRe = (g: string) =>
        new RegExp(
          "^" + g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$",
          "i",
        );
      if (exc.some((e) => globToRe(e).test(e.includes("/") ? rel : name))) return false;
      if (inc.length === 0) return true;
      return inc.some((i) => globToRe(i).test(i.includes("/") ? rel : name));
    };

    let totalMatches = 0;
    for (const [path, content] of files.entries()) {
      const rel = toRel(path, root);
      if (!matchMask(rel)) continue;
      const lines = content.split(/\r?\n/);
      const matches: SearchMatchFile["matches"] = [];
      lines.forEach((lineText, idx) => {
        matcher.lastIndex = 0;
        const m = matcher.exec(lineText);
        if (m) {
          matches.push({
            line: idx + 1,
            column: m.index + 1,
            text: lineText.slice(0, 240),
            matchStart: m.index,
            matchEnd: m.index + m[0].length,
          });
        }
      });
      if (matches.length > 0) {
        totalMatches += matches.length;
        results.push({ path, relativePath: rel, matches });
      }
    }
    return {
      files: results,
      totalMatches,
      truncated: false,
      skippedLargeFiles: 0,
      cancelled: false,
      elapsedMs: Math.round(performance.now() - started),
    };
  },

  async gitInit() {
    // Already initialized
  },

  async gitStatus(): Promise<GitStatusPayload> {
    return {
      isRepo: true,
      branch: currentBranch,
      ahead: 2,
      behind: 0,
      staged: gitEntries.filter((e) => e.staged),
      unstaged: gitEntries.filter((e) => !e.staged),
      operationState: mockOperationState,
      conflicts: gitEntries.filter((e) => e.status === "C").map((e) => e.path),
    };
  },

  async gitDiffContent(_root, relPath, _staged, commitHash): Promise<GitDiffPayload> {
    const normRel = relPath.replace(/\\/g, "/");
    if (/\.(png|jpg|jpeg|webp|gif|svg)$/i.test(normRel)) {
      return {
        path: normRel,
        status: "M",
        isImage: true,
        isLarge: false,
        oldText: "",
        newText: "",
        oldImageUrl: IMG_BEFORE,
        newImageUrl: IMG_AFTER,
        oldSize: 2140120,
        newSize: 3764224,
        oldDimensions: "1,024×1,024 PNG",
        newDimensions: "1,536×1,536 PNG",
      };
    }

    const fullPath = `${ROOT}\\${normRel.replace(/\//g, "\\")}`;
    const newText = files.get(fullPath) ?? "";
    const oldText = commitHash
      ? (BASE_VERSIONS[normRel] ?? "# Historical snapshot\n")
      : (BASE_VERSIONS[normRel] ?? "");

    return {
      path: normRel,
      status: oldText ? "M" : "A",
      isImage: false,
      isLarge: false,
      oldText,
      newText,
    };
  },

  async gitStage(_root, paths) {
    const set = new Set(paths.map((p) => p.replace(/\\/g, "/")));
    gitEntries = gitEntries.map((e) =>
      set.has(e.path.replace(/\\/g, "/"))
        ? { ...e, staged: true, untracked: false, status: e.untracked ? "A" : e.status }
        : e,
    );
  },

  async gitUnstage(_root, paths) {
    const set = new Set(paths.map((p) => p.replace(/\\/g, "/")));
    gitEntries = gitEntries.map((e) =>
      set.has(e.path.replace(/\\/g, "/")) ? { ...e, staged: false } : e,
    );
  },

  async gitRollback(_root, paths, untrackedPaths) {
    const trackedSet = new Set(paths.map((p) => p.replace(/\\/g, "/")));
    const untrackedSet = new Set(untrackedPaths.map((p) => p.replace(/\\/g, "/")));
    gitEntries = gitEntries.filter((e) => !trackedSet.has(e.path) && !untrackedSet.has(e.path));
  },

  async gitCommit(_root, message, amend) {
    const hash = Math.random().toString(16).slice(2, 9);
    if (amend && commitLog.length > 0) {
      commitLog[0] = { ...commitLog[0], message, shortHash: hash };
    } else {
      commitLog = [
        {
          hash: hash + "000000000",
          shortHash: hash,
          author: "leiyanlian",
          date: "just now",
          message,
          refs: `HEAD -> ${currentBranch}`,
        },
        ...commitLog,
      ];
    }
    gitEntries = gitEntries.filter((e) => !e.staged);
    return hash;
  },

  async gitLastCommitMessage() {
    return commitLog[0]?.message ?? "";
  },

  async gitLog(_root, skip, limit, filter, branch) {
    let filtered = commitLog;
    if (branch && branch !== "HEAD") {
      const byBranch = filtered.filter((c) => c.refs?.includes(branch));
      if (byBranch.length > 0) filtered = byBranch;
    }
    if (filter) {
      filtered = filtered.filter(
        (c) =>
          c.message.toLowerCase().includes(filter.toLowerCase()) ||
          c.author.toLowerCase().includes(filter.toLowerCase()) ||
          c.shortHash.toLowerCase().includes(filter.toLowerCase()),
      );
    }
    return filtered.slice(skip, skip + limit);
  },

  async gitCommitFiles(_root, hash) {
    return commitFilesMap[hash] ?? [{ path: "README.md", name: "README.md", dir: "", status: "M" }];
  },

  async gitCommitBranches() {
    return ["HEAD", currentBranch, "main", "origin/main", "origin/dev"].filter(
      (v, i, arr) => arr.indexOf(v) === i,
    );
  },

  async gitBranches() {
    return branches.map((b) => ({ ...b, current: b.name === currentBranch }));
  },

  async gitTags() {
    return [...tags];
  },

  async gitCheckout(_root, branch) {
    currentBranch = branch.replace(/^origin\//, "");
  },

  async gitCreateBranch(_root, name, _startPoint, checkout = true) {
    const clean = name.trim();
    if (!clean) throw new Error("Branch name cannot be empty");
    if (branches.some((b) => !b.remote && b.name === clean)) {
      throw new Error(`fatal: a branch named '${clean}' already exists`);
    }
    branches.unshift({ name: clean, current: checkout, remote: false });
    if (checkout) {
      currentBranch = clean;
    }
  },

  async gitMerge(_root, source): Promise<GitOpOutcome> {
    return {
      status: "ok",
      message: `Merged '${source}' into '${currentBranch}' (mock)`,
      conflicts: [],
    };
  },

  async gitMergeAction(_root, action): Promise<GitOpOutcome> {
    mockOperationState = "none";
    gitEntries = gitEntries.filter((e) => e.status !== "C");
    return { status: "ok", message: `Merge ${action} completed (mock)`, conflicts: [] };
  },

  async gitRebase(_root, onto): Promise<GitOpOutcome> {
    return {
      status: "ok",
      message: `Rebased '${currentBranch}' onto '${onto}' (mock)`,
      conflicts: [],
    };
  },

  async gitRebaseAction(_root, action): Promise<GitOpOutcome> {
    mockOperationState = "none";
    gitEntries = gitEntries.filter((e) => e.status !== "C");
    return { status: "ok", message: `Rebase ${action} completed (mock)`, conflicts: [] };
  },

  async gitResolveConflict(_root, path) {
    const norm = path.replace(/\\/g, "/");
    gitEntries = gitEntries.map((e) =>
      e.path.replace(/\\/g, "/") === norm ? { ...e, status: "M", staged: true } : e,
    );
  },

  async gitRemoteOp(_root, op) {
    return `git ${op} completed cleanly (mock)`;
  },

  async gitCreateTag(_root, name, target, _message, force = false) {
    const clean = name.trim();
    if (!clean || /\s/.test(clean) || clean.startsWith("-")) {
      throw new Error(`Tag 名称格式不合法: ${clean}`);
    }
    if (!force && tags.includes(clean)) {
      throw new Error(`fatal: tag '${clean}' already exists`);
    }
    const existingIdx = tags.indexOf(clean);
    if (existingIdx >= 0) tags.splice(existingIdx, 1);
    tags.unshift(clean);

    const tagBadge = `tag: ${clean}`;
    commitLog = commitLog.map((c) => {
      if (!c.refs) return c;
      const parts = c.refs
        .split(",")
        .map((p) => p.trim())
        .filter((p) => p && p !== tagBadge);
      return { ...c, refs: parts.length > 0 ? parts.join(", ") : undefined };
    });

    const targetIdx = target
      ? commitLog.findIndex((c) => c.hash === target || c.shortHash === target)
      : 0;
    const idx = targetIdx >= 0 ? targetIdx : 0;
    if (commitLog[idx]) {
      const cur = commitLog[idx].refs;
      commitLog[idx] = {
        ...commitLog[idx],
        refs: cur ? `${cur}, ${tagBadge}` : tagBadge,
      };
    }
  },

  async gitDeleteTag(_root, name) {
    const clean = name.trim();
    const idx = tags.indexOf(clean);
    if (idx < 0) {
      throw new Error(`error: tag '${clean}' not found.`);
    }
    tags.splice(idx, 1);
    const tagBadge = `tag: ${clean}`;
    commitLog = commitLog.map((c) => {
      if (!c.refs) return c;
      const parts = c.refs
        .split(",")
        .map((p) => p.trim())
        .filter((p) => p && p !== tagBadge);
      return { ...c, refs: parts.length > 0 ? parts.join(", ") : undefined };
    });
  },

  async gitPushTag(_root, name) {
    return `Pushed tag ${name} (mock)`;
  },

  async gitPushPreview() {
    return {
      branch: currentBranch,
      remote: "origin",
      remoteBranch: currentBranch,
      hasUpstream: true,
      hasRemote: true,
      commits: commitLog.slice(0, 2),
      allTags: [...tags],
      currentBranchTags: [...tags],
    };
  },

  async gitRemoteTags() {
    // Browser preview: assume existing tags except the newest one are already on remote
    return tags.slice(1);
  },

  async gitPush(_root, pushTags, force) {
    return `git push${force ? " --force-with-lease" : ""} (tags: ${pushTags}) completed cleanly (mock)`;
  },

  async gitClone(_url, targetDir) {
    return targetDir;
  },

  async listGitCredentials() {
    return [...mockCredentials];
  },

  async saveGitCredential(host, username, token) {
    const cleanHost = host.trim().replace(/^https?:\/\//i, "").split("/")[0].toLowerCase();
    const preview =
      token.length <= 8 ? "••••" : `${token.slice(0, 4)}…${token.slice(-4)}`;
    const item: GitCredentialSummary = {
      host: cleanHost,
      username: username.trim(),
      tokenPreview: preview,
      updatedAt: Math.floor(Date.now() / 1000),
    };
    const idx = mockCredentials.findIndex((c) => c.host === cleanHost);
    if (idx >= 0) mockCredentials[idx] = item;
    else mockCredentials.push(item);
    return item;
  },

  async deleteGitCredential(host) {
    const cleanHost = host.trim().replace(/^https?:\/\//i, "").split("/")[0].toLowerCase();
    const idx = mockCredentials.findIndex((c) => c.host === cleanHost);
    if (idx >= 0) mockCredentials.splice(idx, 1);
  },

  async getGitIdentity() {
    return mockIdentity;
  },

  async saveGitIdentity(name, email) {
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    if (!cleanName || !cleanEmail) {
      throw new Error("Name and Email are required");
    }
    mockIdentity = { name: cleanName, email: cleanEmail };
    return mockIdentity;
  },

  async ptySpawn(shell, cwd) {
    const id = `mock-pty-${ptyCounter++}`;
    const banner =
      shell === "powershell"
        ? `Windows PowerShell\r\nPS ${cwd}> `
        : `Microsoft Windows [Version 10.0.26100]\r\n${cwd}> `;
    ptyBuffers.set(id, "");
    setTimeout(() => {
      ptyOutputListeners.get(id)?.forEach((cb) => cb(banner));
    }, 30);
    return id;
  },

  async ptyWrite(ptyId, data) {
    const listeners = ptyOutputListeners.get(ptyId);
    if (!listeners) return;
    if (data === "\r" || data === "\n") {
      const cmd = (ptyBuffers.get(ptyId) ?? "").trim();
      ptyBuffers.set(ptyId, "");
      let out = "\r\n";
      if (cmd === "pwd") {
        out += `${ROOT}\r\n`;
      } else if (cmd === "ls" || cmd === "dir") {
        out += `AGENTS.md  README.md  docs/  notes/  src/\r\n`;
      } else if (cmd === "git status") {
        out += `On branch ${currentBranch}\r\nChanges not staged for commit: ${gitEntries.filter((e) => !e.staged).length}\r\n`;
      } else if (cmd === "clear" || cmd === "cls") {
        out = "\x1b[2J\x1b[H";
      } else if (cmd) {
        out += `Executed: ${cmd}\r\n`;
      }
      out += `PS ${ROOT}> `;
      listeners.forEach((cb) => cb(out));
    } else if (data === "\x7f") {
      const cur = ptyBuffers.get(ptyId) ?? "";
      if (cur.length > 0) {
        ptyBuffers.set(ptyId, cur.slice(0, -1));
        listeners.forEach((cb) => cb("\b \b"));
      }
    } else {
      ptyBuffers.set(ptyId, (ptyBuffers.get(ptyId) ?? "") + data);
      listeners.forEach((cb) => cb(data));
    }
  },

  async ptyResize() {
    // Mock resize
  },

  async ptyKill(ptyId) {
    ptyOutputListeners.delete(ptyId);
    ptyBuffers.delete(ptyId);
  },

  async onPtyOutput(ptyId, cb) {
    if (!ptyOutputListeners.has(ptyId)) ptyOutputListeners.set(ptyId, new Set());
    ptyOutputListeners.get(ptyId)!.add(cb);
    return () => {
      ptyOutputListeners.get(ptyId)?.delete(cb);
    };
  },

  async onPtyExit() {
    return () => {};
  },

  async onFsChanged() {
    return () => {};
  },

  async onGitDirty() {
    return () => {};
  },

  async loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) return JSON.parse(raw) as SessionState;
    } catch {
      // ignore
    }
    return {
      lastWorkspace: ROOT,
      recentWorkspaces: [ROOT],
      openTabs: [
        `${ROOT}\\AGENTS.md`,
        `${ROOT}\\package.json`,
        `${ROOT}\\notes\\02-wechat.md`,
      ],
      activeTabPath: `${ROOT}\\AGENTS.md`,
      leftWidth: 230,
      bottomHeight: 260,
      leftOpen: true,
      leftTab: "project",
      bottomOpen: true,
      bottomTab: "git",
      markdownMode: "preview",
      previewCentered: false,
    };
  },

  async saveSession(state) {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  },

  async updaterCheck() {
    const currentVersion = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.0.0";
    return {
      available: false,
      currentVersion,
      version: null,
      date: null,
      body: null,
      releaseUrl: "https://github.com/manymore13/houxue/releases/latest",
    };
  },

  async updaterInstall() {
    throw new Error("In-app updates are only available in the desktop application.");
  },

  async onUpdaterProgress() {
    return () => {};
  },

  async onUpdaterFinished() {
    return () => {};
  },

  async windowMinimize() {},
  async windowToggleMaximize() {},
  async windowClose() {},
  async windowIsMaximized() {
    return false;
  },
};
