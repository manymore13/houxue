import type { BackendAdapter } from "./backend";
import type {
  BranchInfo,
  CommitEntry,
  CommitFileEntry,
  DirSignature,
  FileNode,
  GitCloneProgressEvent,
  GitCredentialSummary,
  GitDiffPayload,
  GitIdentity,
  GitFileEntry,
  GitOpOutcome,
  GitOperationState,
  GitStashEntry,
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

const ROOT = "D:\\dev\\agent-runtime";

const IMG_BEFORE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
      <rect width="640" height="400" rx="16" fill="#EDF0F5"/>
      <rect x="40" y="40" width="560" height="320" rx="10" fill="#FFFFFF" stroke="#D1D5DB" stroke-width="2"/>
      <rect x="72" y="80" width="180" height="24" rx="4" fill="#9CA3AF"/>
      <rect x="72" y="124" width="320" height="14" rx="3" fill="#D1D5DB"/>
      <rect x="72" y="150" width="260" height="14" rx="3" fill="#E5E7EB"/>
      <circle cx="480" cy="210" r="64" fill="#9CA3AF"/>
      <text x="320" y="330" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="18" font-weight="600" fill="#6B7280">v1 · Legacy Layout</text>
    </svg>`,
  );

const IMG_AFTER =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#38BDF8"/>
          <stop offset="100%" stop-color="#2563EB"/>
        </linearGradient>
      </defs>
      <rect width="640" height="400" rx="16" fill="#0F172A"/>
      <rect x="40" y="40" width="560" height="320" rx="10" fill="#1E293B" stroke="#38BDF8" stroke-width="2"/>
      <rect x="72" y="80" width="210" height="24" rx="4" fill="url(#g)"/>
      <rect x="72" y="124" width="320" height="14" rx="3" fill="#94A3B8"/>
      <rect x="72" y="150" width="280" height="14" rx="3" fill="#475569"/>
      <circle cx="480" cy="200" r="64" fill="url(#g)"/>
      <circle cx="526" cy="146" r="18" fill="#22C55E"/>
      <text x="320" y="330" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="18" font-weight="600" fill="#38BDF8">v2 · Crystal Classic</text>
    </svg>`,
  );

const INITIAL_FILES: Record<string, string> = {
  "D:\\dev\\agent-runtime\\AGENTS.md": `# AGENTS.md — Repository Map & Working Rules

> Keep this map under 100 lines so terminal coding agents stay fast and deterministic.

## Architecture Constraints

1. **Zero-copy IPC**: Stream large file slices over bounded channels; never buffer >4 MB on the main thread.
2. **Word-level Diff**: Compute unified and side-by-side patches via \`@codemirror/merge\`.
3. **Filesystem Sync**: React immediately to \`notify\` watcher events without background polling.

## Pre-Commit Verification Checklist

- [x] Run \`cargo test --workspace\` with zero skipped integration tests
- [x] Verify \`npm run build\` and TypeScript strict checks pass
- [ ] Review staged hunks in **Local Changes** before running \`git commit\`

| Subsystem | Runtime Budget | Owner |
| --- | --- | --- |
| Core Engine (Rust) | **< 45 MB RSS** | \`src/engine.rs\` |
| Diff & Router | **< 12 ms / patch** | \`src/router.ts\` |
| Docs & Diagrams | Lazy KaTeX + Mermaid | \`docs/architecture.md\` |
`,
  "D:\\dev\\agent-runtime\\README.md": `# agent-runtime

Fast, deterministic local runtime and diff inspection harness for terminal AI coding agents.

## Quick Commands

- \`Ctrl+P\` — Quick Open any file or symbol path
- \`Ctrl+Shift+F\` — Instant regex search across workspace
- \`Ctrl+K\` — Review staged & unstaged hunks and commit
- \`Alt+F12\` — Toggle integrated PTY terminal
`,
  "D:\\dev\\agent-runtime\\docs\\architecture.md": `---
title: "Architecture Overview"
summary: "Low-latency local runtime and diff inspection harness with zero-copy IPC and debounced FS sync."
episode: "EP001"
category: "Architecture"
status: "verified"
tags: [rust, tauri, codemirror]
---

# Architecture Overview

\`\`\`bash
npm run handoff            # 每次新会话开机体检（分支、STATE、环境、信源状态）
npm test                   # 运行全部单元测试（零外部目录依赖）
npm run lint -- episodes/ep001/article.md --require-style
\`\`\`

\`\`\`mermaid
flowchart LR
  CLI["Claude Code / Codex CLI"] -->|writes files| FS["Local Workspace"]
  FS -->|notify 300ms debounce| Watch["Rust Watcher"]
  Watch -->|fs:changed| UI["Houxue Diff & Docs UI"]
  UI -->|git stage / commit| Repo["Git Repository"]
\`\`\`

## Latency Target

The patch pipeline processes $N$ changed lines in $O(N \\log N)$ time while keeping memory flat:

\`\`\`rust
pub fn stream_patch(path: &Path, max_bytes: usize) -> io::Result<PatchStats> {
    let reader = BufReader::with_capacity(64 * 1024, File::open(path)?);
    Ok(PatchStats::from_reader(reader, max_bytes))
}
\`\`\`
`,
  "D:\\dev\\agent-runtime\\src\\engine.rs": `use std::path::Path;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct WatcherConfig {
    pub debounce: Duration,
    pub max_batch: usize,
    pub ignore_git_objects: bool,
}

impl Default for WatcherConfig {
    fn default() -> Self {
        Self {
            debounce: Duration::from_millis(300),
            max_batch: 256,
            ignore_git_objects: true,
        }
    }
}

pub fn should_rescan(overflowed: bool, root: &Path) -> bool {
    overflowed && root.exists()
}
`,
  "D:\\dev\\agent-runtime\\src\\router.ts": `export interface DiffSessionStats {
  memoryMb: number;
  changedFiles: number;
  renderMs: number;
}

export function formatRuntimeBudget(stats: DiffSessionStats): string {
  return \`RSS: \${stats.memoryMb} MB · Changed: \${stats.changedFiles} · Diff: \${stats.renderMs}ms\`;
}

export function selectViewerMode(byteLength: number): "codemirror" | "large-file" {
  return byteLength > 2 * 1024 * 1024 ? "large-file" : "codemirror";
}
`,
  "D:\\dev\\agent-runtime\\package.json": `{
  "name": "agent-runtime",
  "version": "0.4.1",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "test": "node --test src/**/*.test.ts"
  }
}
`,
  "D:\\dev\\agent-runtime\\.gitignore": `node_modules/
target/
dist/
.env.local
`,
};

const BASE_VERSIONS: Record<string, string> = {
  "AGENTS.md": `# AGENTS.md — Repository Map & Working Rules

> Keep this map concise so coding agents stay deterministic.

## Architecture Constraints

1. **Zero-copy IPC**: Stream large file slices over bounded channels.
2. **Word-level Diff**: Compute patches via \`@codemirror/merge\`.
3. **Filesystem Sync**: React to watcher events without polling.

## Pre-Commit Verification Checklist

- [x] Run \`cargo test --workspace\`
- [ ] Verify \`npm run build\`
- [ ] Review staged hunks in **Local Changes**
`,
  "src/router.ts": `export interface DiffSessionStats {
  memoryMb: number;
  changedFiles: number;
}

export function formatRuntimeBudget(stats: DiffSessionStats): string {
  return \`RSS: \${stats.memoryMb}MB · Files: \${stats.changedFiles}\`;
}
`,
  "src/engine.rs": `use std::path::Path;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct WatcherConfig {
    pub debounce: Duration,
    pub max_batch: usize,
}

impl Default for WatcherConfig {
    fn default() -> Self {
        Self {
            debounce: Duration::from_millis(500),
            max_batch: 128,
        }
    }
}
`,
};

const files = new Map<string, string>(Object.entries(INITIAL_FILES));
const dirs = new Set<string>([
  ROOT,
  `${ROOT}\\assets`,
  `${ROOT}\\docs`,
  `${ROOT}\\src`,
]);

const binaryImages = new Map<string, { url: string; size: number; w: number; h: number }>([
  [
    `${ROOT}\\assets\\banner-preview.png`,
    { url: IMG_AFTER, size: 184320, w: 640, h: 400 },
  ],
]);

let currentBranch = "main";
let branches: BranchInfo[] = [
  { name: "main", current: true, remote: false, ahead: 2, behind: 0 },
  { name: "feat/diff-engine", current: false, remote: false, ahead: 1, behind: 0 },
  { name: "fix/watcher-debounce", current: false, remote: false, ahead: 0, behind: 0 },
  { name: "origin/main", current: false, remote: true, ahead: 0, behind: 0 },
  { name: "origin/feat/diff-engine", current: false, remote: true, ahead: 0, behind: 0 },
];
const tags: string[] = [
  "v0.4.1",
  "v0.4.0",
  "v0.3.9",
];

let gitEntries: GitFileEntry[] = [
  {
    path: "src/router.ts",
    name: "router.ts",
    dir: "src",
    status: "M",
    staged: false,
  },
  {
    path: "AGENTS.md",
    name: "AGENTS.md",
    dir: "",
    status: "M",
    staged: false,
  },
  {
    path: "src/engine.rs",
    name: "engine.rs",
    dir: "src",
    status: "M",
    staged: true,
  },
  {
    path: "assets/banner-preview.png",
    name: "banner-preview.png",
    dir: "assets",
    status: "M",
    staged: false,
  },
  {
    path: "docs/architecture.md",
    name: "architecture.md",
    dir: "docs",
    status: "U",
    staged: false,
    untracked: true,
  },
];

let commitLog: CommitEntry[] = [
  {
    hash: "f4a9c2e1b8d00001",
    shortHash: "f4a9c2e1",
    author: "Alex Chen",
    email: "alex@agent-runtime.dev",
    date: "18 mins ago",
    timestamp: Math.floor(Date.now() / 1000) - 18 * 60,
    message: "feat(diff): add word-level highlight and slider image diff",
    refs: "HEAD -> main, tag: v0.4.1",
    parents: ["c8e3d1a4f7b20002", "d91b4e2f6a3c0003"],
  },
  {
    hash: "d91b4e2f6a3c0003",
    shortHash: "d91b4e2f",
    author: "Maya Lin",
    email: "maya@agent-runtime.dev",
    date: "2 hours ago",
    timestamp: Math.floor(Date.now() / 1000) - 2 * 3600,
    message: "perf(watcher): reduce notify debounce window to 300ms",
    refs: "feat/diff-engine, origin/feat/diff-engine",
    parents: ["a72e5c8b1f900004"],
  },
  {
    hash: "c8e3d1a4f7b20002",
    shortHash: "c8e3d1a4",
    author: "Alex Chen",
    email: "alex@agent-runtime.dev",
    date: "5 hours ago",
    timestamp: Math.floor(Date.now() / 1000) - 5 * 3600,
    message: "docs(agents): tighten AGENTS.md checklist for coding agents",
    refs: "origin/main, tag: v0.4.0",
    parents: ["a72e5c8b1f900004"],
  },
  {
    hash: "a72e5c8b1f900004",
    shortHash: "a72e5c8b",
    author: "Maya Lin",
    email: "maya@agent-runtime.dev",
    date: "yesterday",
    timestamp: Math.floor(Date.now() / 1000) - 26 * 3600,
    message: "feat(editor): integrate CodeMirror 6 and large file streaming",
    refs: "fix/watcher-debounce",
    parents: ["83d0f9b2c4e10005"],
  },
  {
    hash: "83d0f9b2c4e10005",
    shortHash: "83d0f9b2",
    author: "Alex Chen",
    email: "alex@agent-runtime.dev",
    date: "3 days ago",
    timestamp: Math.floor(Date.now() / 1000) - 72 * 3600,
    message: "chore: initialize agent-runtime workspace structure",
    refs: "tag: v0.3.9",
    parents: [],
  },
];

const commitFilesMap: Record<string, CommitFileEntry[]> = {
  f4a9c2e1b8d00001: [
    { path: "src/router.ts", name: "router.ts", dir: "src", status: "M" },
    { path: "assets/banner-preview.png", name: "banner-preview.png", dir: "assets", status: "M" },
  ],
  d91b4e2f6a3c0003: [
    { path: "src/engine.rs", name: "engine.rs", dir: "src", status: "M" },
  ],
  c8e3d1a4f7b20002: [
    { path: "AGENTS.md", name: "AGENTS.md", dir: "", status: "M" },
    { path: "docs/architecture.md", name: "architecture.md", dir: "docs", status: "A" },
  ],
  a72e5c8b1f900004: [
    { path: "package.json", name: "package.json", dir: "", status: "M" },
    { path: "README.md", name: "README.md", dir: "", status: "A" },
  ],
};

const ptyOutputListeners = new Map<string, Set<(data: string) => void>>();
const ptyBuffers = new Map<string, string>();
let ptyCounter = 1;
const mockCredentials: GitCredentialSummary[] = [];
const mockCloneListeners = new Set<(event: GitCloneProgressEvent) => void>();
const mockCloneCancelled = new Set<string>();
let mockIdentity: GitIdentity | null = {
  name: "Alex Chen",
  email: "alex@agent-runtime.dev",
};

const SESSION_KEY = "houxue_mock_session_v2";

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

interface MockStashRecord {
  branch: string;
  message: string;
  date: string;
  entries: GitFileEntry[];
}
const mockStashes: MockStashRecord[] = [];

export const mockBackend: BackendAdapter = {
  isTauri: false,

  async getPlatformInfo() {
    return {
      os: "browser",
      kind: "desktop",
      supportsLocalPty: true,
      supportsTerminal: true,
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
      return a.name.localeCompare(b.name, "en-US", { sensitivity: "base" });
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
      throw new Error(`Source file or directory not found: ${srcPath}`);
    }
    if (
      isDir &&
      (normDest.toLowerCase() === srcKey || normDest.toLowerCase().startsWith(srcKey + "\\"))
    ) {
      throw new Error("Cannot move a directory into itself or its subdirectory");
    }

    const target = `${normDest}\\${name}`;
    const targetKey = target.toLowerCase();
    const exists =
      Array.from(dirs).some((d) => d.toLowerCase() === targetKey) ||
      Array.from(files.keys()).some((k) => k.toLowerCase() === targetKey) ||
      Array.from(binaryImages.keys()).some((k) => k.toLowerCase() === targetKey);
    if (exists) {
      throw new Error(`Target already exists: ${name}`);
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
      throw new Error(`Source file or directory not found: ${srcPath}`);
    }
    if (
      isDir &&
      (normDest.toLowerCase() === srcKey || normDest.toLowerCase().startsWith(srcKey + "\\"))
    ) {
      throw new Error("Cannot copy a directory into itself or its subdirectory");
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
        oldSize: 128400,
        newSize: 184320,
        oldDimensions: "640×400 PNG",
        newDimensions: "640×400 PNG",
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
          author: "Alex Chen",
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
    return ["HEAD", currentBranch, "main", "feat/diff-engine", "origin/main"].filter(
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

  async gitDeleteBranch(_root, name, remote = false, _force = false, deleteRemote = false) {
    const clean = name.trim();
    if (!clean) throw new Error("Branch name cannot be empty");
    if (!remote && clean === currentBranch) {
      throw new Error(`Cannot delete checked out branch '${clean}'`);
    }
    const idx = branches.findIndex((b) => Boolean(b.remote) === remote && b.name === clean);
    if (idx < 0) {
      throw new Error(`Branch '${clean}' not found`);
    }
    branches.splice(idx, 1);
    if (!remote && deleteRemote) {
      branches = branches.filter((b) => !(b.remote && b.name.endsWith(`/${clean}`)));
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

  async gitReset(_root, _target, mode) {
    if (mode === "mixed") {
      gitEntries = gitEntries.map((e) => ({ ...e, staged: false }));
    } else if (mode === "hard") {
      gitEntries = [];
    }
    mockOperationState = "none";
  },

  async gitCherryPick(_root, hash): Promise<GitOpOutcome> {
    const found = commitLog.find((c) => c.hash === hash || c.shortHash === hash);
    const short = `cp${hash.slice(0, 6)}`;
    commitLog = [
      {
        hash: `${short}0000000000`,
        shortHash: short,
        author: "Alex Chen",
        email: "alex@agent-runtime.dev",
        date: "just now",
        timestamp: Math.floor(Date.now() / 1000),
        message: found ? found.message : `Cherry-pick ${hash}`,
        parents: commitLog[0] ? [commitLog[0].hash] : [],
      },
      ...commitLog,
    ];
    return {
      status: "ok",
      message: `Cherry-picked ${found?.shortHash ?? hash} (mock)`,
      conflicts: [],
    };
  },

  async gitCherryPickAction(_root, action): Promise<GitOpOutcome> {
    mockOperationState = "none";
    gitEntries = gitEntries.filter((e) => e.status !== "C");
    return { status: "ok", message: `Cherry-pick ${action} completed (mock)`, conflicts: [] };
  },

  async gitRevert(_root, hash): Promise<GitOpOutcome> {
    const found = commitLog.find((c) => c.hash === hash || c.shortHash === hash);
    const short = `rv${hash.slice(0, 6)}`;
    commitLog = [
      {
        hash: `${short}0000000000`,
        shortHash: short,
        author: "Alex Chen",
        email: "alex@agent-runtime.dev",
        date: "just now",
        timestamp: Math.floor(Date.now() / 1000),
        message: `Revert "${found ? found.message : hash}"`,
        parents: commitLog[0] ? [commitLog[0].hash] : [],
      },
      ...commitLog,
    ];
    return {
      status: "ok",
      message: `Reverted ${found?.shortHash ?? hash} (mock)`,
      conflicts: [],
    };
  },

  async gitRevertAction(_root, action): Promise<GitOpOutcome> {
    mockOperationState = "none";
    gitEntries = gitEntries.filter((e) => e.status !== "C");
    return { status: "ok", message: `Revert ${action} completed (mock)`, conflicts: [] };
  },

  async gitStashList(): Promise<GitStashEntry[]> {
    return mockStashes.map((s, index) => ({
      index,
      reference: `stash@{${index}}`,
      branch: s.branch,
      message: s.message,
      date: s.date,
    }));
  },

  async gitStashPush(_root, message, includeUntracked = true) {
    const toSave = gitEntries.filter((e) =>
      includeUntracked ? true : !e.untracked && e.status !== "U",
    );
    if (toSave.length === 0) {
      throw new Error("No local changes to stash");
    }
    const savedPaths = new Set(toSave.map((e) => e.path));
    const cleanMsg = message?.trim() || `WIP on ${currentBranch}: ${commitLog[0]?.shortHash ?? "HEAD"}`;
    mockStashes.unshift({
      branch: currentBranch,
      message: cleanMsg,
      date: "just now",
      entries: toSave.map((e) => ({ ...e })),
    });
    gitEntries = gitEntries.filter((e) => !savedPaths.has(e.path));
    return `Saved working directory and index state ${cleanMsg}`;
  },

  async gitStashApply(_root, index, pop): Promise<GitOpOutcome> {
    const target = mockStashes[index];
    if (!target) {
      throw new Error(`stash@{${index}} does not exist`);
    }
    const existing = new Set(gitEntries.map((e) => e.path));
    for (const entry of target.entries) {
      if (!existing.has(entry.path)) {
        gitEntries.push({ ...entry });
        existing.add(entry.path);
      }
    }
    if (pop) {
      mockStashes.splice(index, 1);
    }
    return {
      status: "ok",
      message: `${pop ? "Popped" : "Applied"} stash@{${index}} (mock)`,
      conflicts: [],
    };
  },

  async gitStashDrop(_root, index) {
    if (index < 0 || index >= mockStashes.length) {
      throw new Error(`stash@{${index}} does not exist`);
    }
    mockStashes.splice(index, 1);
  },

  async gitRemoteOp(_root, op) {
    return `git ${op} completed cleanly (mock)`;
  },

  async gitCreateTag(_root, name, target, _message, force = false) {
    const clean = name.trim();
    if (!clean || /\s/.test(clean) || clean.startsWith("-")) {
      throw new Error(`Invalid tag name: ${clean}`);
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

  async gitCloneWithProgress(url, targetDir, jobId) {
    const emit = (event: GitCloneProgressEvent) => {
      mockCloneListeners.forEach((cb) => cb(event));
    };
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    mockCloneCancelled.delete(jobId);

    const checkCancelled = () => {
      if (mockCloneCancelled.has(jobId)) {
        mockCloneCancelled.delete(jobId);
        throw new Error("Clone cancelled.");
      }
    };

    const trimmedUrl = url.trim().toLowerCase();
    if (trimmedUrl.includes("fail-timeout")) {
      emit({
        jobId,
        phase: "connecting",
        percent: null,
        current: null,
        total: null,
        receivedBytes: null,
        message: "Connecting to remote…",
      });
      await sleep(900);
      checkCancelled();
      throw new Error(
        "fatal: unable to access repository: Failed to connect to github.com port 443: Timed out\nNetwork connection failed or timed out. Check your internet connection, VPN, or proxy settings and retry.",
      );
    }

    const steps: GitCloneProgressEvent[] = [
      { jobId, phase: "connecting", percent: null, current: null, total: null, receivedBytes: null, message: "Connecting to remote…" },
      { jobId, phase: "counting", percent: 5, current: 240, total: 480, receivedBytes: null, message: "remote: Counting objects: 50% (240/480)" },
      { jobId, phase: "compressing", percent: 16, current: 180, total: 240, receivedBytes: null, message: "remote: Compressing objects: 75% (180/240)" },
      { jobId, phase: "receiving", percent: 38, current: 160, total: 480, receivedBytes: 620 * 1024, message: "Receiving objects: 33% (160/480)" },
      { jobId, phase: "receiving", percent: 64, current: 384, total: 480, receivedBytes: 1820 * 1024, message: "Receiving objects: 80% (384/480)" },
      { jobId, phase: "resolving", percent: 84, current: 112, total: 160, receivedBytes: 2450 * 1024, message: "Resolving deltas: 70% (112/160)" },
      { jobId, phase: "checking-out", percent: 96, current: 64, total: 72, receivedBytes: null, message: "Checking out files: 64/72" },
      { jobId, phase: "done", percent: 100, current: 72, total: 72, receivedBytes: null, message: "Done" },
    ];

    for (const step of steps) {
      checkCancelled();
      emit(step);
      await sleep(step.phase === "done" ? 120 : 320);
    }
    checkCancelled();
    return targetDir;
  },

  async gitCancelClone(jobId) {
    mockCloneCancelled.add(jobId);
    return true;
  },

  async onGitCloneProgress(cb) {
    mockCloneListeners.add(cb);
    return () => {
      mockCloneListeners.delete(cb);
    };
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
        out += `AGENTS.md  README.md  assets/  docs/  package.json  src/\r\n`;
      } else if (cmd === "git status") {
        out += `On branch ${currentBranch}\r\nChanges not staged for commit: ${gitEntries.filter((e) => !e.staged).length}\r\n`;
      } else if (cmd === "git diff --stat") {
        out += ` AGENTS.md     | 14 ++++++++++----\r\n src/router.ts |  9 +++++++--\r\n src/engine.rs |  8 ++++++--\r\n 3 files changed, 23 insertions(+), 8 deletions(-)\r\n`;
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
        `${ROOT}\\src\\router.ts`,
        `${ROOT}\\docs\\architecture.md`,
      ],
      activeTabPath: `${ROOT}\\AGENTS.md`,
      leftWidth: 230,
      bottomHeight: 260,
      leftOpen: true,
      leftTab: "project",
      bottomOpen: true,
      bottomTab: "git",
      markdownMode: "preview",
      htmlPreviewMode: "preview",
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

  async windowSetTitle(title) {
    if (typeof document !== "undefined") {
      document.title = title;
    }
  },
};
