import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  FileDiff,
  FileText,
  Filter,
  FolderOpen,
  FolderTree,
  GitBranch,
  RefreshCw,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { backend } from "../../services/backend";
import type { CommitFileEntry } from "../../types/models";
import { openContextMenu, type ContextMenuItem } from "../../stores/contextMenuStore";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";
import { joinPath } from "../../utils/pathUtils";
import { IdeaFolderIcon, IdeaRefreshIcon, IdeaSearchIcon } from "../icons/IdeaIcons";
import { DiffViewer } from "./DiffViewer";
import { LogBranchTree } from "./LogBranchTree";

const LOG_LAYOUT_KEY = "houxue_git_log_layout_v2";
const DEFAULT_BRANCH_WIDTH = 185;
const DEFAULT_RIGHT_WIDTH = 340;
const DEFAULT_DETAILS_HEIGHT = 135;
const DEFAULT_AUTHOR_WIDTH = 98;
const DEFAULT_DATE_WIDTH = 114;

interface LogPaneLayout {
  branchWidth: number;
  rightWidth: number;
  detailsHeight: number;
  authorWidth: number;
}

function loadSavedLayout(): LogPaneLayout {
  try {
    const raw = localStorage.getItem(LOG_LAYOUT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LogPaneLayout>;
      return {
        branchWidth:
          typeof parsed.branchWidth === "number" && parsed.branchWidth >= 130
            ? parsed.branchWidth
            : DEFAULT_BRANCH_WIDTH,
        rightWidth:
          typeof parsed.rightWidth === "number" && parsed.rightWidth >= 220
            ? parsed.rightWidth
            : DEFAULT_RIGHT_WIDTH,
        detailsHeight:
          typeof parsed.detailsHeight === "number" && parsed.detailsHeight >= 72
            ? parsed.detailsHeight
            : DEFAULT_DETAILS_HEIGHT,
        authorWidth:
          typeof parsed.authorWidth === "number" && parsed.authorWidth >= 64
            ? parsed.authorWidth
            : DEFAULT_AUTHOR_WIDTH,
      };
    }
  } catch {
    // ignore
  }
  return {
    branchWidth: DEFAULT_BRANCH_WIDTH,
    rightWidth: DEFAULT_RIGHT_WIDTH,
    detailsHeight: DEFAULT_DETAILS_HEIGHT,
    authorWidth: DEFAULT_AUTHOR_WIDTH,
  };
}

function formatTimeHM(d: Date): string {
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

function formatYMD(d: Date): string {
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

/** Format commit timestamp like IntelliJ IDEA: "Today 15:19", "Yesterday 15:19", or "2026/12/5 21:17" */
function formatIdeaLogDate(timestamp?: number, fallback?: string): string {
  if (!timestamp || !Number.isFinite(timestamp)) return fallback || "";
  const d = new Date(timestamp * 1000);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);
  const hm = formatTimeHM(d);
  if (diffDays === 0) return `Today ${hm}`;
  if (diffDays === 1) return `Yesterday ${hm}`;
  return `${formatYMD(d)} ${hm}`;
}

/** Format detail pane timestamp like IntelliJ IDEA: "2026/12/5 at 21:17" */
function formatIdeaDetailDate(timestamp?: number, fallback?: string): string {
  if (!timestamp || !Number.isFinite(timestamp)) return fallback || "";
  const d = new Date(timestamp * 1000);
  return `${formatYMD(d)} at ${formatTimeHM(d)}`;
}

interface ParsedRefBadge {
  label: string;
  kind: "head" | "local" | "remote" | "tag";
}

function parseRefBadges(refs?: string): ParsedRefBadge[] {
  if (!refs) return [];
  const badges: ParsedRefBadge[] = [];
  for (const part of refs.split(",")) {
    const item = part.trim();
    if (!item) continue;
    if (item.startsWith("HEAD -> ")) {
      badges.push({ label: item.slice("HEAD -> ".length).trim(), kind: "head" });
    } else if (item === "HEAD") {
      badges.push({ label: "HEAD", kind: "head" });
    } else if (item.startsWith("tag: ")) {
      badges.push({ label: item.slice("tag: ".length).trim(), kind: "tag" });
    } else if (item.includes("/")) {
      badges.push({ label: item, kind: "remote" });
    } else {
      badges.push({ label: item, kind: "local" });
    }
  }
  return badges;
}

interface ChangedFileTreeNode {
  key: string;
  name: string;
  isDir: boolean;
  fileCount: number;
  file?: CommitFileEntry;
  children: ChangedFileTreeNode[];
}

function buildChangedFileTree(files: CommitFileEntry[]): ChangedFileTreeNode[] {
  interface MutableDir {
    name: string;
    path: string;
    dirs: Map<string, MutableDir>;
    files: CommitFileEntry[];
  }

  const root: MutableDir = { name: "", path: "", dirs: new Map(), files: [] };

  for (const f of files) {
    const segs = f.path.replace(/\\/g, "/").split("/").filter(Boolean);
    if (segs.length <= 1) {
      root.files.push(f);
      continue;
    }
    let cur = root;
    let prefix = "";
    for (let i = 0; i < segs.length - 1; i++) {
      const seg = segs[i];
      prefix = prefix ? `${prefix}/${seg}` : seg;
      let next = cur.dirs.get(seg);
      if (!next) {
        next = { name: seg, path: prefix, dirs: new Map(), files: [] };
        cur.dirs.set(seg, next);
      }
      cur = next;
    }
    cur.files.push(f);
  }

  // Convert and compact empty middle directories like IntelliJ IDEA ("server\src\v2")
  const finalizeDir = (dir: MutableDir): ChangedFileTreeNode => {
    let cur = dir;
    let label = cur.name;
    while (cur.files.length === 0 && cur.dirs.size === 1) {
      const onlyChild = Array.from(cur.dirs.values())[0];
      label = `${label}/${onlyChild.name}`;
      cur = onlyChild;
    }
    const dirChildren = Array.from(cur.dirs.values())
      .map(finalizeDir)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    const fileChildren: ChangedFileTreeNode[] = [...cur.files]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
      .map((file) => ({
        key: `file:${file.path}`,
        name: file.name,
        isDir: false,
        fileCount: 1,
        file,
        children: [],
      }));
    const children = [...dirChildren, ...fileChildren];
    const fileCount =
      dirChildren.reduce((acc, n) => acc + n.fileCount, 0) + fileChildren.length;
    return {
      key: `dir:${cur.path}`,
      name: label,
      isDir: true,
      fileCount,
      children,
    };
  };

  const topDirs = Array.from(root.dirs.values())
    .map(finalizeDir)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const topFiles: ChangedFileTreeNode[] = [...root.files]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    .map((file) => ({
      key: `file:${file.path}`,
      name: file.name,
      isDir: false,
      fileCount: 1,
      file,
      children: [],
    }));
  return [...topDirs, ...topFiles];
}

function collectDirKeys(nodes: ChangedFileTreeNode[]): string[] {
  const keys: string[] = [];
  const walk = (list: ChangedFileTreeNode[]) => {
    for (const n of list) {
      if (n.isDir) {
        keys.push(n.key);
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return keys;
}

export function LogView() {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const commits = useGitStore((s) => s.commits);
  const logHasMore = useGitStore((s) => s.logHasMore);
  const logFilter = useGitStore((s) => s.logFilter);
  const logBranch = useGitStore((s) => s.logBranch);
  const currentBranch = useGitStore((s) => s.branch);
  const selectedCommit = useGitStore((s) => s.selectedCommit);
  const commitFiles = useGitStore((s) => s.commitFiles);
  const commitBranches = useGitStore((s) => s.commitBranches);
  const selectedCommitFile = useGitStore((s) => s.selectedCommitFile);
  const selectedDiff = useGitStore((s) => s.selectedDiff);

  const setLogFilter = useGitStore((s) => s.setLogFilter);
  const setLogBranch = useGitStore((s) => s.setLogBranch);
  const loadLog = useGitStore((s) => s.loadLog);
  const refreshBranches = useGitStore((s) => s.refreshBranches);
  const refreshTags = useGitStore((s) => s.refreshTags);
  const selectCommit = useGitStore((s) => s.selectCommit);
  const selectCommitFile = useGitStore((s) => s.selectCommitFile);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);

  const containerRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);

  const [layout, setLayout] = useState<LogPaneLayout>(loadSavedLayout);
  const [branchesVisible, setBranchesVisible] = useState(true);
  const [groupByDir, setGroupByDir] = useState(true);
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [draggingPane, setDraggingPane] = useState<"branch" | "right" | "details" | "author" | null>(
    null,
  );

  useEffect(() => {
    try {
      localStorage.setItem(LOG_LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // ignore
    }
  }, [layout]);

  // Reset collapsed folder state when switching commits so all changed paths are immediately visible
  useEffect(() => {
    setCollapsedDirs({});
  }, [selectedCommit?.hash]);

  // Esc closes diff modal
  useEffect(() => {
    if (!diffModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setDiffModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [diffModalOpen]);

  const fileTree = useMemo(() => buildChangedFileTree(commitFiles), [commitFiles]);

  const startResizeCol = (pane: "branch" | "right" | "author") => (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    setDraggingPane(pane);
    document.body.classList.add("houxue-resizing-col");
    const startX = e.clientX;
    const startLayout = { ...layout };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const totalWidth = containerRef.current?.clientWidth || window.innerWidth;

      setLayout((prev) => {
        if (pane === "branch") {
          const maxW = Math.max(160, Math.min(440, totalWidth - prev.rightWidth - 320));
          const next = Math.round(Math.min(maxW, Math.max(130, startLayout.branchWidth + dx)));
          return { ...prev, branchWidth: next };
        }
        if (pane === "right") {
          const usedBranch = branchesVisible ? prev.branchWidth : 0;
          const maxW = Math.max(240, totalWidth - usedBranch - 300);
          // Dragging splitter left increases right pane width
          const next = Math.round(Math.min(maxW, Math.max(220, startLayout.rightWidth - dx)));
          return { ...prev, rightWidth: next };
        }
        // Resizing Author column divider (dragging left increases authorWidth)
        const next = Math.round(Math.min(220, Math.max(64, startLayout.authorWidth - dx)));
        return { ...prev, authorWidth: next };
      });
    };

    const onUp = () => {
      setDraggingPane(null);
      document.body.classList.remove("houxue-resizing-col");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", onUp);
  };

  const startResizeDetails = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    setDraggingPane("details");
    document.body.classList.add("houxue-resizing-row");
    const startY = e.clientY;
    const startHeight = layout.detailsHeight;

    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      const rightHeight = rightPaneRef.current?.clientHeight || 360;
      const maxH = Math.max(96, rightHeight - 90);
      // Dragging splitter up increases bottom details pane height
      const next = Math.round(Math.min(maxH, Math.max(72, startHeight - dy)));
      setLayout((prev) => ({ ...prev, detailsHeight: next }));
    };

    const onUp = () => {
      setDraggingPane(null);
      document.body.classList.remove("houxue-resizing-row");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", onUp);
  };

  const toggleDir = (key: string) => {
    setCollapsedDirs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandAllDirs = () => setCollapsedDirs({});

  const collapseAllDirs = () => {
    const next: Record<string, boolean> = {};
    for (const key of collectDirKeys(fileTree)) {
      next[key] = true;
    }
    setCollapsedDirs(next);
  };

  const openFileDiff = (file: CommitFileEntry) => {
    if (!rootPath) return;
    void selectCommitFile(rootPath, file);
    setDiffModalOpen(true);
  };

  const copyHash = () => {
    if (!selectedCommit) return;
    void navigator.clipboard?.writeText(selectedCommit.hash);
    setStatusMessage(`Copied commit hash ${selectedCommit.shortHash}`);
  };

  const renderTreeNodes = (nodes: ChangedFileTreeNode[], depth: number) => {
    return nodes.map((node) => {
      const indent = 12 + depth * 14;
      if (node.isDir) {
        const isOpen = !collapsedDirs[node.key];
        return (
          <div key={node.key}>
            <div
              onClick={() => toggleDir(node.key)}
              style={{ paddingLeft: `${indent}px` }}
              className="h-[22px] pr-2 flex items-center gap-1 cursor-pointer hover:bg-[#EDF5FC] text-[12px] text-[#000000]"
            >
              <span className="text-[#6E6E6E] shrink-0">
                {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              </span>
              <IdeaFolderIcon size={14} open={isOpen} className="shrink-0" />
              <span className="truncate">{node.name}</span>
              <span className="text-[11px] text-[#787878] shrink-0 ml-1">
                {node.fileCount} {node.fileCount === 1 ? "file" : "files"}
              </span>
            </div>
            {isOpen && renderTreeNodes(node.children, depth + 1)}
          </div>
        );
      }

      const f = node.file!;
      const active = selectedCommitFile?.path === f.path;
      const fullPath = rootPath ? joinPath(rootPath, f.path) : f.path;
      return (
        <div
          key={node.key}
          onClick={() => rootPath && void selectCommitFile(rootPath, f)}
          onDoubleClick={() => openFileDiff(f)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (rootPath) void selectCommitFile(rootPath, f);
            openContextMenu(e.clientX, e.clientY, [
              {
                label: "Show Diff",
                icon: <FileDiff size={13} strokeWidth={1.6} />,
                onClick: () => openFileDiff(f),
              },
              {
                label: "Jump to Source",
                icon: <FileText size={13} strokeWidth={1.6} />,
                disabled: !rootPath || f.status === "D",
                onClick: () => {
                  if (rootPath) void useEditorStore.getState().openFile(fullPath, rootPath);
                },
              },
              { divider: true },
              {
                label: "Copy Path/Reference",
                icon: <Copy size={13} strokeWidth={1.6} />,
                children: [
                  {
                    label: "Path From Content Root",
                    onClick: () => {
                      void navigator.clipboard?.writeText(f.path);
                      useUiStore.getState().setStatusMessage(`Copied relative path: ${f.path}`);
                    },
                  },
                  {
                    label: "Absolute Path",
                    onClick: () => {
                      void navigator.clipboard?.writeText(fullPath);
                      useUiStore.getState().setStatusMessage(`Copied path: ${fullPath}`);
                    },
                  },
                  {
                    label: "File Name",
                    onClick: () => {
                      void navigator.clipboard?.writeText(f.name);
                      useUiStore.getState().setStatusMessage(`Copied file name: ${f.name}`);
                    },
                  },
                ],
              },
              {
                label: "Open In Explorer",
                icon: <FolderOpen size={13} strokeWidth={1.6} />,
                disabled: !rootPath || f.status === "D",
                onClick: () => void backend.revealInExplorer(fullPath),
              },
            ]);
          }}
          style={{ paddingLeft: `${indent + 14}px` }}
          title={`${f.path} · Double-click to view diff`}
          className={`idea-tree-row h-[22px] pr-2 flex items-center gap-1.5 cursor-pointer text-[12px] ${
            active ? "selected" : "hover:bg-[#EDF5FC]"
          }`}
        >
          <FileTypeIcon name={f.name} size={14} />
          <span className={`truncate ${gitStatusTextClass(f.status)}`}>{f.name}</span>
        </div>
      );
    });
  };

  const activeBranchLabel =
    logBranch === "HEAD" ? (currentBranch ? `HEAD (${currentBranch})` : "HEAD") : logBranch;
  const repoLabel =
    rootPath?.replace(/\\/g, "/").split("/").filter(Boolean).pop() || "Repository";
  const rootExpanded = !collapsedDirs["__root__"];

  return (
    <div ref={containerRef} className="h-full flex min-h-0 overflow-hidden bg-[#FFFFFF]">
      {/* 左栏：IntelliJ 风格分支 & 标签树 */}
      {branchesVisible && (
        <>
          <LogBranchTree width={layout.branchWidth} />
          <div
            onPointerDown={startResizeCol("branch")}
            onDoubleClick={() => setLayout((p) => ({ ...p, branchWidth: DEFAULT_BRANCH_WIDTH }))}
            className={`houxue-splitter-v ${draggingPane === "branch" ? "dragging" : ""}`}
            title="Drag to resize branch panel, double-click to reset"
          />
        </>
      )}

      {/* 中栏：Commit 表格（Message + Refs | Author | Date） */}
      <div
        tabIndex={0}
        className="idea-tree flex-1 min-w-[280px] flex flex-col focus:outline-none overflow-hidden"
      >
        {/* 顶部工具栏 */}
        <div className="h-[26px] px-1.5 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setBranchesVisible((v) => !v)}
            className={`w-[20px] h-[20px] rounded-[3px] flex items-center justify-center shrink-0 ${
              branchesVisible
                ? "bg-[#DFDFDF] text-[#000000]"
                : "text-[#6E6E6E] hover:bg-[#DFDFDF]"
            }`}
            title={branchesVisible ? "Hide Branches Panel" : "Show Branches Panel"}
          >
            <GitBranch size={12} strokeWidth={1.7} />
          </button>

          <div className="idea-control-surface w-[220px] max-w-[42%] min-w-[120px] h-[20px] px-1.5 bg-white border border-[#C4C4C4] rounded-[2px] flex items-center gap-1 focus-within:border-[#4F9EE3]">
            <IdeaSearchIcon size={12} className="shrink-0" />
            <input
              value={logFilter}
              onChange={(e) => setLogFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && rootPath) void loadLog(rootPath, true);
              }}
              placeholder="Text or hash"
              className="flex-1 min-w-0 bg-transparent text-[11.5px] text-[#000000] focus:outline-none"
            />
            {logFilter && (
              <button
                type="button"
                onClick={() => {
                  setLogFilter("");
                  if (rootPath) void loadLog(rootPath, true);
                }}
                className="text-[#6E6E6E] hover:text-[#000000]"
                title="Clear search"
              >
                <X size={11} />
              </button>
            )}
          </div>

          {activeBranchLabel && (
            <span
              className="inline-flex items-center gap-1 px-1.5 h-[20px] bg-[#E3ECF7] border border-[#B8D0EB] rounded-[2px] text-[11px] text-[#0032A0] shrink-0 max-w-[150px]"
              title={`Filtering by branch: ${activeBranchLabel}`}
            >
              <span className="truncate">Branch: {activeBranchLabel}</span>
              <button
                type="button"
                onClick={() => rootPath && void setLogBranch(rootPath, null)}
                className="hover:bg-[#C9DCF2] rounded-[2px] p-0.5 shrink-0"
                title="Clear branch filter (show all)"
              >
                <X size={10} />
              </button>
            </span>
          )}

          <div className="ml-auto flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                if (!rootPath) return;
                void refreshBranches(rootPath);
                void refreshTags(rootPath);
                void loadLog(rootPath, true);
              }}
              className="w-[20px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center shrink-0"
              title="Refresh Log & Branches"
            >
              <IdeaRefreshIcon size={12} />
            </button>
          </div>
        </div>

        {/* Commit 单行表格列表 */}
        <div className="idea-tool-surface flex-1 overflow-y-auto select-none bg-[#FFFFFF]">
          {commits.length === 0 ? (
            <div className="p-4 text-[12px] text-[#787878] text-center">No commits found</div>
          ) : (
            commits.map((c, idx) => {
              const active = selectedCommit?.hash === c.hash;
              const isFirst = idx === 0;
              const isLast = idx === commits.length - 1;
              const badges = parseRefBadges(c.refs);
              const dateLabel = formatIdeaLogDate(c.timestamp, c.date);

              return (
                <div
                  key={c.hash}
                  onClick={() => rootPath && void selectCommit(rootPath, c)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (rootPath) void selectCommit(rootPath, c);
                    const commitTags = badges.filter((b) => b.kind === "tag").map((b) => b.label);
                    const tagItems: ContextMenuItem[] = [
                      {
                        label: "New Tag...",
                        icon: <Tag size={13} strokeWidth={1.6} />,
                        disabled: !rootPath,
                        onClick: () => {
                          useUiStore.getState().setGitNewTagTarget({
                            hash: c.hash,
                            shortHash: c.shortHash,
                            message: c.message,
                          });
                        },
                      },
                    ];
                    if (commitTags.length === 1) {
                      const t = commitTags[0];
                      tagItems.push(
                        {
                          label: `Push Tag '${t}'`,
                          icon: <Upload size={13} strokeWidth={1.6} />,
                          disabled: !rootPath,
                          onClick: () => {
                            if (rootPath) void useGitStore.getState().pushTag(rootPath, t);
                          },
                        },
                        {
                          label: `Delete Tag '${t}'...`,
                          icon: <Trash2 size={13} strokeWidth={1.6} />,
                          danger: true,
                          disabled: !rootPath,
                          onClick: () => {
                            useUiStore.getState().setGitDeleteTagName(t);
                          },
                        },
                      );
                    } else if (commitTags.length > 1) {
                      tagItems.push(
                        {
                          label: "Push Tag",
                          icon: <Upload size={13} strokeWidth={1.6} />,
                          disabled: !rootPath,
                          children: commitTags.map((t) => ({
                            label: t,
                            onClick: () => {
                              if (rootPath) void useGitStore.getState().pushTag(rootPath, t);
                            },
                          })),
                        },
                        {
                          label: "Delete Tag",
                          icon: <Trash2 size={13} strokeWidth={1.6} />,
                          danger: true,
                          disabled: !rootPath,
                          children: commitTags.map((t) => ({
                            label: `${t}...`,
                            danger: true,
                            onClick: () => {
                              useUiStore.getState().setGitDeleteTagName(t);
                            },
                          })),
                        },
                      );
                    }

                    openContextMenu(e.clientX, e.clientY, [
                      {
                        label: "New Branch...",
                        icon: <GitBranch size={13} strokeWidth={1.6} />,
                        disabled: !rootPath,
                        onClick: () => {
                          useUiStore.getState().setGitNewBranchTarget({
                            startPoint: c.hash,
                            shortHash: c.shortHash,
                            message: c.message,
                          });
                        },
                      },
                      ...tagItems,
                      { divider: true },
                      {
                        label: "Copy Revision Hash",
                        icon: <Copy size={13} strokeWidth={1.6} />,
                        onClick: () => {
                          void navigator.clipboard?.writeText(c.hash);
                          useUiStore.getState().setStatusMessage(`Copied commit hash: ${c.shortHash}`);
                        },
                      },
                      {
                        label: `Copy Short Hash (${c.shortHash})`,
                        onClick: () => {
                          void navigator.clipboard?.writeText(c.shortHash);
                          useUiStore.getState().setStatusMessage(`Copied short hash: ${c.shortHash}`);
                        },
                      },
                      {
                        label: "Copy Commit Message",
                        onClick: () => {
                          void navigator.clipboard?.writeText(c.message);
                          useUiStore.getState().setStatusMessage("Copied commit message");
                        },
                      },
                      { divider: true },
                      {
                        label: `Filter by Author '${c.author}'`,
                        icon: <Filter size={13} strokeWidth={1.6} />,
                        onClick: () => {
                          setLogFilter(c.author);
                          if (rootPath) void loadLog(rootPath, true);
                        },
                      },
                      {
                        label: "Refresh Log",
                        icon: <RefreshCw size={13} strokeWidth={1.6} />,
                        onClick: () => {
                          if (!rootPath) return;
                          void refreshBranches(rootPath);
                          void refreshTags(rootPath);
                          void loadLog(rootPath, true);
                        },
                      },
                    ]);
                  }}
                  className={`idea-tree-row h-[22px] flex items-center cursor-pointer text-[12px] ${
                    active ? "selected" : "hover:bg-[#EDF5FC] text-[var(--text-primary)]"
                  }`}
                >
                  {/* 列 1：提交图节点 + 提交信息 + 分支标签 */}
                  <div className="flex-1 min-w-0 h-full pl-2 pr-1.5 flex items-center gap-1.5 overflow-hidden">
                    <span className="relative w-3 h-full flex items-center justify-center shrink-0">
                      {!isFirst && (
                        <span className="absolute top-0 bottom-1/2 left-1/2 -translate-x-1/2 w-[1.5px] bg-[#6897BB]/75" />
                      )}
                      {!isLast && (
                        <span className="absolute top-1/2 bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-[#6897BB]/75" />
                      )}
                      <span
                        className={`relative z-10 w-[7px] h-[7px] rounded-full ${
                          isFirst ? "bg-[#589DF6]" : "bg-[#6897BB]"
                        }`}
                      />
                    </span>

                    <span className="truncate text-[var(--text-primary)]">{c.message}</span>

                    {badges.length > 0 && (
                      <span className="flex items-center gap-1 shrink-0 ml-auto pl-1 max-w-[38%] overflow-hidden">
                        {badges.slice(0, 2).map((b) => (
                          <span
                            key={`${b.kind}:${b.label}`}
                            className={`idea-ref-badge px-1.5 py-[0.5px] rounded-[2px] text-[10px] font-mono leading-[13px] truncate max-w-[110px] border ${
                              b.kind === "head"
                                ? "bg-[#E6F4EA] text-[#1E7E34] border-[#A8D5B5]"
                                : b.kind === "remote"
                                  ? "bg-[#EFE8F8] text-[#6B3FA0] border-[#D0BEEB]"
                                  : b.kind === "tag"
                                    ? "bg-[#FEF3C7] text-[#92400E] border-[#E7C675]"
                                    : "bg-[#E3ECF7] text-[#0032A0] border-[#B8D0EB]"
                            }`}
                          >
                            {b.label}
                          </span>
                        ))}
                        {badges.length > 2 && (
                          <span className="idea-ref-badge px-1 py-[0.5px] rounded-[2px] text-[10px] text-[#6E6E6E] border border-[#D1D1D1]">
                            +{badges.length - 2}
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  {/* 列 2：作者（可拖拽微调宽度） */}
                  <div
                    style={{ width: `${layout.authorWidth}px` }}
                    className="relative h-full px-2 flex items-center shrink-0 border-l border-[#EBEBEB] text-[11.5px] text-[#595959]"
                    title={c.email ? `${c.author} <${c.email}>` : c.author}
                  >
                    <span
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        startResizeCol("author")(e);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setLayout((p) => ({ ...p, authorWidth: DEFAULT_AUTHOR_WIDTH }));
                      }}
                      className="absolute left-[-3px] top-0 bottom-0 w-[6px] cursor-col-resize z-10"
                      title="Drag to resize Author column"
                    />
                    <span className="truncate">{c.author}</span>
                  </div>

                  {/* 列 3：时间 */}
                  <div
                    style={{ width: `${DEFAULT_DATE_WIDTH}px` }}
                    className="h-full px-2 flex items-center shrink-0 border-l border-[#EBEBEB] text-[11.5px] text-[#595959] tabular-nums"
                    title={formatIdeaDetailDate(c.timestamp, c.date)}
                  >
                    <span className="truncate">{dateLabel}</span>
                  </div>
                </div>
              );
            })
          )}
          {logHasMore && commits.length > 0 && (
            <button
              type="button"
              onClick={() => rootPath && void loadLog(rootPath, false)}
              className="w-full py-1.5 text-[11px] text-[#589DF6] hover:bg-[#EDF5FC]"
            >
              Load more commits...
            </button>
          )}
        </div>
      </div>

      {/* 垂直拖拽条：Commit 表格 <-> 右侧上下双窗口 */}
      <div
        onPointerDown={startResizeCol("right")}
        onDoubleClick={() => setLayout((p) => ({ ...p, rightWidth: DEFAULT_RIGHT_WIDTH }))}
        className={`houxue-splitter-v ${draggingPane === "right" ? "dragging" : ""}`}
        title="Drag to resize commit details panel, double-click to reset"
      />

      {/* 右栏：上下两个窗口（上：变更文件树；下：提交详情） */}
      <div
        ref={rightPaneRef}
        style={{ width: `${layout.rightWidth}px` }}
        className="min-w-[220px] flex flex-col shrink-0 min-h-0 overflow-hidden bg-[#FFFFFF]"
      >
        {/* 右上窗口：选中 Commit 的变更文件树 */}
        <div
          tabIndex={0}
          className="idea-tree idea-tool-surface flex-1 min-h-[80px] flex flex-col bg-[#FFFFFF] focus:outline-none overflow-hidden"
        >
          <div className="h-[26px] px-1.5 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                disabled={!selectedCommitFile}
                onClick={() => selectedCommitFile && setDiffModalOpen(true)}
                className={`w-[20px] h-[20px] rounded-[3px] flex items-center justify-center ${
                  selectedCommitFile
                    ? "text-[#333333] hover:bg-[#DFDFDF]"
                    : "text-[#A0A0A0] opacity-50 cursor-default"
                }`}
                title="Show Diff (Double-click file)"
              >
                <FileDiff size={13} strokeWidth={1.7} />
              </button>
              <button
                type="button"
                onClick={() => setGroupByDir((v) => !v)}
                className={`w-[20px] h-[20px] rounded-[3px] flex items-center justify-center ${
                  groupByDir
                    ? "bg-[#DFDFDF] text-[#000000]"
                    : "text-[#6E6E6E] hover:bg-[#DFDFDF]"
                }`}
                title={groupByDir ? "Group by Directory (Active)" : "Show Flat File List"}
              >
                <FolderTree size={12.5} strokeWidth={1.7} />
              </button>
            </div>

            <div className="flex items-center gap-0.5">
              {groupByDir && (
                <>
                  <button
                    type="button"
                    onClick={expandAllDirs}
                    className="w-[20px] h-[20px] rounded-[3px] text-[#6E6E6E] hover:bg-[#DFDFDF] flex items-center justify-center"
                    title="Expand All"
                  >
                    <ChevronsUpDown size={12.5} strokeWidth={1.7} />
                  </button>
                  <button
                    type="button"
                    onClick={collapseAllDirs}
                    className="w-[20px] h-[20px] rounded-[3px] text-[#6E6E6E] hover:bg-[#DFDFDF] flex items-center justify-center"
                    title="Collapse All"
                  >
                    <ChevronsDownUp size={12.5} strokeWidth={1.7} />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto py-0.5 select-none">
            {commitFiles.length === 0 ? (
              <div className="p-3 text-[11.5px] text-[#787878]">
                {selectedCommit ? "No changed files" : "Select a commit"}
              </div>
            ) : groupByDir ? (
              <div>
                <div
                  onClick={() => toggleDir("__root__")}
                  className="h-[22px] px-1.5 flex items-center gap-1 cursor-pointer hover:bg-[#EDF5FC] text-[12px] text-[#000000]"
                >
                  <span className="text-[#6E6E6E] shrink-0">
                    {rootExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  </span>
                  <IdeaFolderIcon size={14} open={rootExpanded} className="shrink-0" />
                  <span className="truncate font-medium">{repoLabel}</span>
                  <span className="text-[11px] text-[#787878] shrink-0 ml-1">
                    {commitFiles.length} {commitFiles.length === 1 ? "file" : "files"}
                  </span>
                </div>
                {rootExpanded && renderTreeNodes(fileTree, 1)}
              </div>
            ) : (
              commitFiles.map((f) => {
                const active = selectedCommitFile?.path === f.path;
                const fullPath = rootPath ? joinPath(rootPath, f.path) : f.path;
                return (
                  <div
                    key={f.path}
                    onClick={() => rootPath && void selectCommitFile(rootPath, f)}
                    onDoubleClick={() => openFileDiff(f)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (rootPath) void selectCommitFile(rootPath, f);
                      openContextMenu(e.clientX, e.clientY, [
                        {
                          label: "Show Diff",
                          icon: <FileDiff size={13} strokeWidth={1.6} />,
                          onClick: () => openFileDiff(f),
                        },
                        {
                          label: "Jump to Source",
                          icon: <FileText size={13} strokeWidth={1.6} />,
                          disabled: !rootPath || f.status === "D",
                          onClick: () => {
                            if (rootPath) void useEditorStore.getState().openFile(fullPath, rootPath);
                          },
                        },
                        { divider: true },
                        {
                          label: "Copy Path/Reference",
                          icon: <Copy size={13} strokeWidth={1.6} />,
                          children: [
                            {
                              label: "Path From Content Root",
                              onClick: () => {
                                void navigator.clipboard?.writeText(f.path);
                                useUiStore.getState().setStatusMessage(`Copied relative path: ${f.path}`);
                              },
                            },
                            {
                              label: "Absolute Path",
                              onClick: () => {
                                void navigator.clipboard?.writeText(fullPath);
                                useUiStore.getState().setStatusMessage(`Copied path: ${fullPath}`);
                              },
                            },
                            {
                              label: "File Name",
                              onClick: () => {
                                void navigator.clipboard?.writeText(f.name);
                                useUiStore.getState().setStatusMessage(`Copied file name: ${f.name}`);
                              },
                            },
                          ],
                        },
                        {
                          label: "Open In Explorer",
                          icon: <FolderOpen size={13} strokeWidth={1.6} />,
                          disabled: !rootPath || f.status === "D",
                          onClick: () => void backend.revealInExplorer(fullPath),
                        },
                      ]);
                    }}
                    title={`${f.path} · Double-click to view diff`}
                    className={`idea-tree-row h-[22px] px-2 flex items-center gap-1.5 cursor-pointer text-[12px] ${
                      active ? "selected" : "hover:bg-[#EDF5FC]"
                    }`}
                  >
                    <FileTypeIcon name={f.name} size={14} />
                    <span className={`truncate ${gitStatusTextClass(f.status)}`}>{f.name}</span>
                    {f.dir && (
                      <span className="text-[11px] text-[#787878] truncate ml-auto">{f.dir}</span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 水平拖拽条：变更文件树 <-> 提交详情 */}
        <div
          onPointerDown={startResizeDetails}
          onDoubleClick={() => setLayout((p) => ({ ...p, detailsHeight: DEFAULT_DETAILS_HEIGHT }))}
          className={`houxue-splitter-h ${draggingPane === "details" ? "dragging" : ""}`}
          title="Drag to resize commit details, double-click to reset"
        />

        {/* 右下窗口：Commit 详情（消息、哈希、作者邮箱、时间、所属分支） */}
        <div
          style={{ height: `${layout.detailsHeight}px` }}
          className="idea-tool-surface shrink-0 flex flex-col overflow-hidden bg-[#FFFFFF]"
        >
          <div className="flex-1 overflow-y-auto px-3 py-2.5 select-text">
            {selectedCommit ? (
              <>
                <div className="text-[12.5px] font-medium text-[#000000] leading-[1.45] break-words">
                  {selectedCommit.message}
                </div>

                {selectedCommit.body && (
                  <div className="mt-1.5 text-[12px] text-[#1D1D1D] leading-[1.5] whitespace-pre-wrap break-words">
                    {selectedCommit.body}
                  </div>
                )}

                <div className="mt-2.5 text-[11.5px] text-[#787878] leading-[1.5] break-words">
                  <button
                    type="button"
                    onClick={copyHash}
                    className="font-mono text-[#595959] hover:text-[#2675BF] hover:underline mr-1"
                    title="Click to copy full commit hash"
                  >
                    {selectedCommit.shortHash}
                  </button>
                  <span>{selectedCommit.author}</span>
                  {selectedCommit.email && <span> {`<${selectedCommit.email}>`}</span>}
                  <span> on {formatIdeaDetailDate(selectedCommit.timestamp, selectedCommit.date)}</span>
                </div>

                {commitBranches.length > 0 && (
                  <div className="mt-1.5 text-[11.5px] text-[#787878] leading-[1.5] break-words">
                    In {commitBranches.length}{" "}
                    {commitBranches.length === 1 ? "branch" : "branches"}:{" "}
                    {commitBranches.join(", ")}
                  </div>
                )}
              </>
            ) : (
              <div className="text-[11.5px] text-[#787878]">Select a commit to view details</div>
            )}
          </div>
        </div>
      </div>

      {/* 双击文件或点击 Show Diff 弹出的历史 Diff 查看窗口 */}
      {diffModalOpen && selectedCommit && selectedCommitFile && (
        <div
          onClick={() => setDiffModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[90vw] max-w-[1160px] h-[82vh] bg-[#FFFFFF] border border-[#A0A0A0] shadow-2xl rounded-[3px] flex flex-col overflow-hidden"
          >
            <div className="h-[28px] px-2.5 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between shrink-0 select-none">
              <div className="flex items-center gap-2 min-w-0 text-[12px]">
                <FileTypeIcon name={selectedCommitFile.name} size={14} />
                <span className="font-medium text-[#000000] truncate">
                  {selectedCommitFile.path}
                </span>
                <span className="font-mono text-[11px] text-[#787878] shrink-0">
                  {selectedCommit.shortHash}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDiffModalOpen(false)}
                className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] flex items-center justify-center shrink-0"
                title="Close (Esc)"
              >
                <X size={13} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <DiffViewer
                diff={selectedDiff}
                oldLabel={`${selectedCommit.shortHash}^ (Parent)`}
                newLabel={`${selectedCommit.shortHash} (${selectedCommit.author})`}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
