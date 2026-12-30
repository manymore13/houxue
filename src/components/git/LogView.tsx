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
  GitCommitHorizontal,
  RefreshCw,
  RotateCcw,
  Tag,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import type { CommitFileEntry } from "../../types/models";
import { openContextMenu, type ContextMenuItem } from "../../stores/contextMenuStore";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { useNarrowViewport } from "../../hooks/useNarrowViewport";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";
import { buildCommitGraph, type CommitGraphRow } from "../../utils/gitGraph";
import {
  compactCommitRefs,
  formatIdeaShortHash,
  parseCommitRefs,
  type CommitRefItem,
  type CommitRefKind,
} from "../../utils/gitRefs";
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
function formatIdeaLogDate(
  timestamp?: number,
  fallback?: string,
  t?: ReturnType<typeof useT>,
): string {
  if (!timestamp || !Number.isFinite(timestamp)) return fallback || "";
  const d = new Date(timestamp * 1000);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);
  const hm = formatTimeHM(d);
  if (diffDays === 0) return t ? t("git.log.dateToday", { time: hm }) : `Today ${hm}`;
  if (diffDays === 1) return t ? t("git.log.dateYesterday", { time: hm }) : `Yesterday ${hm}`;
  return `${formatYMD(d)} ${hm}`;
}

/** Format detail pane timestamp like IntelliJ IDEA: "2026/12/5 at 21:17" */
function formatIdeaDetailDate(
  timestamp?: number,
  fallback?: string,
  t?: ReturnType<typeof useT>,
): string {
  if (!timestamp || !Number.isFinite(timestamp)) return fallback || "";
  const d = new Date(timestamp * 1000);
  const date = formatYMD(d);
  const time = formatTimeHM(d);
  return t ? t("git.log.detailDate", { date, time }) : `${date} at ${time}`;
}

const REF_TAG_COLORS: Record<CommitRefKind, { fill: string; stroke: string }> = {
  head: { fill: "#E8B730", stroke: "#B88A12" },
  local: { fill: "#59A869", stroke: "#3C804A" },
  remote: { fill: "#9876AA", stroke: "#755586" },
  tag: { fill: "#8C8C8C", stroke: "#666666" },
};

/** IntelliJ IDEA Classic angled tag/label icon for HEAD, local, remote, and tag refs. */
function IdeaRefTagIcon({
  kind,
  size = 13,
  className = "",
  style,
}: {
  kind: CommitRefKind;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const { fill, stroke } = REF_TAG_COLORS[kind];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      style={style}
    >
      <path
        d="M2.2 2.2H6.4L12.1 7.9L7.9 12.1L2.2 6.4V2.2Z"
        fill={fill}
        stroke={stroke}
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      <circle cx="4.7" cy="4.7" r="1.15" fill="#FFFFFF" fillOpacity="0.9" />
    </svg>
  );
}

const GRAPH_ROW_HEIGHT = 22;
const GRAPH_MID_Y = GRAPH_ROW_HEIGHT / 2;
const GRAPH_LANE_WIDTH = 12;
const GRAPH_PAD_X = 7;

function graphColX(col: number): number {
  return GRAPH_PAD_X + col * GRAPH_LANE_WIDTH;
}

function CommitGraphCell({
  row,
  width,
}: {
  row: CommitGraphRow;
  width: number;
}) {
  return (
    <svg
      width={width}
      height={GRAPH_ROW_HEIGHT}
      viewBox={`0 0 ${width} ${GRAPH_ROW_HEIGHT}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      {row.passThroughLanes.map((lane) => {
        const x = graphColX(lane.col);
        return (
          <line
            key={`pt:${lane.col}`}
            x1={x}
            y1={-0.5}
            x2={x}
            y2={GRAPH_ROW_HEIGHT + 0.5}
            stroke={lane.color}
            strokeWidth={1.6}
          />
        );
      })}
      {row.upperSegments.map((seg, i) => (
        <line
          key={`up:${i}:${seg.fromCol}-${seg.toCol}`}
          x1={graphColX(seg.fromCol)}
          y1={-0.5}
          x2={graphColX(seg.toCol)}
          y2={GRAPH_MID_Y}
          stroke={seg.color}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      ))}
      {row.lowerSegments.map((seg, i) => (
        <line
          key={`dn:${i}:${seg.fromCol}-${seg.toCol}`}
          x1={graphColX(seg.fromCol)}
          y1={GRAPH_MID_Y}
          x2={graphColX(seg.toCol)}
          y2={GRAPH_ROW_HEIGHT + 0.5}
          stroke={seg.color}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      ))}
      <circle
        cx={graphColX(row.nodeCol)}
        cy={GRAPH_MID_Y}
        r={3.5}
        fill={row.nodeColor}
      />
    </svg>
  );
}

interface RefPopoverState {
  commitHash: string;
  refs: CommitRefItem[];
  left: number;
  top: number;
  placement: "below" | "above";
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
  const t = useT();
  const commits = useGitStore((s) => s.commits);
  const branches = useGitStore((s) => s.branches);
  const logHasMore = useGitStore((s) => s.logHasMore);
  const logFilter = useGitStore((s) => s.logFilter);
  const logBranch = useGitStore((s) => s.logBranch);
  const currentBranch = useGitStore((s) => s.branch);
  const operationState = useGitStore((s) => s.operationState);
  const busyAction = useGitStore((s) => s.busyAction);
  const selectedCommit = useGitStore((s) => s.selectedCommit);
  const commitFiles = useGitStore((s) => s.commitFiles);
  const commitBranches = useGitStore((s) => s.commitBranches);
  const selectedCommitFile = useGitStore((s) => s.selectedCommitFile);
  const commitDiff = useGitStore((s) => s.commitDiff);
  const commitDiffLoading = useGitStore((s) => s.commitDiffLoading);

  const setLogFilter = useGitStore((s) => s.setLogFilter);
  const setLogBranch = useGitStore((s) => s.setLogBranch);
  const loadLog = useGitStore((s) => s.loadLog);
  const refreshBranches = useGitStore((s) => s.refreshBranches);
  const refreshTags = useGitStore((s) => s.refreshTags);
  const selectCommit = useGitStore((s) => s.selectCommit);
  const selectCommitFile = useGitStore((s) => s.selectCommitFile);
  const cherryPickCommit = useGitStore((s) => s.cherryPickCommit);
  const revertCommit = useGitStore((s) => s.revertCommit);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);

  const containerRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);

  const [layout, setLayout] = useState<LogPaneLayout>(loadSavedLayout);
  const [branchesVisible, setBranchesVisible] = useState(
    () => typeof window === "undefined" || window.innerWidth >= 900,
  );
  const isNarrow = useNarrowViewport();
  const wasNarrowRef = useRef(isNarrow);
  useEffect(() => {
    if (isNarrow && !wasNarrowRef.current) {
      setBranchesVisible(false);
    }
    wasNarrowRef.current = isNarrow;
  }, [isNarrow]);
  const [groupByDir, setGroupByDir] = useState(true);
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [refPopover, setRefPopover] = useState<RefPopoverState | null>(null);
  const refPopoverTimerRef = useRef<number | null>(null);
  const [draggingPane, setDraggingPane] = useState<"branch" | "right" | "details" | "author" | null>(
    null,
  );

  const branchSets = useMemo(() => {
    const localBranches = new Set<string>();
    const remoteBranches = new Set<string>();
    for (const b of branches) {
      if (b.remote) remoteBranches.add(b.name);
      else localBranches.add(b.name);
    }
    return { localBranches, remoteBranches };
  }, [branches]);

  const clearRefPopoverTimer = () => {
    if (refPopoverTimerRef.current !== null) {
      window.clearTimeout(refPopoverTimerRef.current);
      refPopoverTimerRef.current = null;
    }
  };

  const openRefPopover = (anchor: HTMLElement, commitHash: string, refs: CommitRefItem[]) => {
    if (refs.length === 0) return;
    clearRefPopoverTimer();
    const rect = anchor.getBoundingClientRect();
    const estimatedHeight = refs.length * 22 + 14;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placement: "below" | "above" =
      spaceBelow >= estimatedHeight + 10 || spaceBelow >= rect.top ? "below" : "above";
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - 220));
    const top = placement === "below" ? rect.bottom + 4 : rect.top - 4;
    setRefPopover({ commitHash, refs, left, top, placement });
  };

  const scheduleCloseRefPopover = () => {
    clearRefPopoverTimer();
    refPopoverTimerRef.current = window.setTimeout(() => {
      setRefPopover(null);
      refPopoverTimerRef.current = null;
    }, 90);
  };

  useEffect(() => {
    return () => clearRefPopoverTimer();
  }, []);

  // Close ref popover on outside tap/click (especially on touch tablets where
  // mouseleave does not fire).
  useEffect(() => {
    if (!refPopover) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-ref-popover]") || target?.closest(".idea-ref-cluster")) {
        return;
      }
      setRefPopover(null);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [refPopover]);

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
  const commitGraph = useMemo(() => buildCommitGraph(commits), [commits]);
  const graphWidth = Math.min(120, Math.max(1, commitGraph.maxCols) * GRAPH_LANE_WIDTH + 6);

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
    const shortHash = formatIdeaShortHash(selectedCommit.hash, selectedCommit.shortHash);
    void navigator.clipboard?.writeText(selectedCommit.hash);
    setStatusMessage(`Copied commit hash ${shortHash}`);
  };

  const selectedCommitRefs = useMemo(
    () => parseCommitRefs(selectedCommit?.refs, branchSets),
    [selectedCommit?.refs, branchSets],
  );
  const selectedShortHash = selectedCommit
    ? formatIdeaShortHash(selectedCommit.hash, selectedCommit.shortHash)
    : "";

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
                {node.fileCount === 1
                  ? t("git.changes.fileOne", { count: node.fileCount })
                  : t("git.changes.filesCount", { count: node.fileCount })}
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
          title={t("git.log.doubleClickDiff", { path: f.path })}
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

  const effectiveBranchWidth = isNarrow
    ? Math.min(layout.branchWidth, 160)
    : layout.branchWidth;
  const effectiveRightWidth = isNarrow
    ? Math.min(layout.rightWidth, 240)
    : layout.rightWidth;

  return (
    <div ref={containerRef} className="h-full flex min-h-0 overflow-hidden bg-[#FFFFFF]">
      {/* 左栏：IntelliJ 风格分支 & 标签树 */}
      {branchesVisible && (
        <>
          <LogBranchTree width={effectiveBranchWidth} />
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
        className="idea-tree flex-1 min-w-[200px] flex flex-col focus:outline-none overflow-hidden"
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
            title={branchesVisible ? t("git.log.hideBranches") : t("git.log.showBranches")}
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
              placeholder={t("git.log.filterPlaceholder")}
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
                title={t("git.log.clearSearch")}
              >
                <X size={11} />
              </button>
            )}
          </div>

          {activeBranchLabel && (
            <span
              className="inline-flex items-center gap-1 px-1.5 h-[20px] bg-[#E3ECF7] border border-[#B8D0EB] rounded-[2px] text-[11px] text-[#0032A0] shrink-0 max-w-[150px]"
              title={t("git.log.branchFilterTitle", { branch: activeBranchLabel })}
            >
              <span className="truncate">{t("git.log.branchBadge", { branch: activeBranchLabel })}</span>
              <button
                type="button"
                onClick={() => rootPath && void setLogBranch(rootPath, null)}
                className="hover:bg-[#C9DCF2] rounded-[2px] p-0.5 shrink-0"
                title={t("git.log.clearBranchFilter")}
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
              title={t("git.log.refreshTitle")}
            >
              <IdeaRefreshIcon size={12} />
            </button>
          </div>
        </div>

        {/* Commit 单行表格列表 */}
        <div
          onScroll={() => {
            if (refPopover) setRefPopover(null);
          }}
          className="idea-tool-surface flex-1 overflow-y-auto select-none bg-[#FFFFFF]"
        >
          {commits.length === 0 ? (
            <div className="p-4 text-[12px] text-[#787878] text-center">{t("git.log.empty")}</div>
          ) : (
            commits.map((c, idx) => {
              const active = selectedCommit?.hash === c.hash;
              const graphRow = commitGraph.rows[idx];
              const refs = parseCommitRefs(c.refs, branchSets);
              const compactRefs = compactCommitRefs(refs);
              const shortHash = formatIdeaShortHash(c.hash, c.shortHash);
              const dateLabel = formatIdeaLogDate(c.timestamp, c.date, t);

              return (
                <div
                  key={c.hash}
                  data-longpress
                  onClick={() => rootPath && void selectCommit(rootPath, c)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (rootPath) void selectCommit(rootPath, c);
                    const commitTags = refs.filter((b) => b.kind === "tag").map((b) => b.label);
                    const tagItems: ContextMenuItem[] = [
                      {
                        label: t("git.log.newTag"),
                        icon: <Tag size={13} strokeWidth={1.6} />,
                        disabled: !rootPath,
                        onClick: () => {
                          useUiStore.getState().setGitNewTagTarget({
                            hash: c.hash,
                            shortHash,
                            message: c.message,
                          });
                        },
                      },
                    ];
                    if (commitTags.length === 1) {
                      const tg = commitTags[0];
                      tagItems.push(
                        {
                          label: t("git.log.pushTagNamed", { tag: tg }),
                          icon: <Upload size={13} strokeWidth={1.6} />,
                          disabled: !rootPath,
                          onClick: () => {
                            if (rootPath) void useGitStore.getState().pushTag(rootPath, tg);
                          },
                        },
                        {
                          label: t("git.log.deleteTagNamed", { tag: tg }),
                          icon: <Trash2 size={13} strokeWidth={1.6} />,
                          danger: true,
                          disabled: !rootPath,
                          onClick: () => {
                            useUiStore.getState().setGitDeleteTagName(tg);
                          },
                        },
                      );
                    } else if (commitTags.length > 1) {
                      tagItems.push(
                        {
                          label: t("git.log.pushTag"),
                          icon: <Upload size={13} strokeWidth={1.6} />,
                          disabled: !rootPath,
                          children: commitTags.map((tg) => ({
                            label: tg,
                            onClick: () => {
                              if (rootPath) void useGitStore.getState().pushTag(rootPath, tg);
                            },
                          })),
                        },
                        {
                          label: t("git.log.deleteTag"),
                          icon: <Trash2 size={13} strokeWidth={1.6} />,
                          danger: true,
                          disabled: !rootPath,
                          children: commitTags.map((tg) => ({
                            label: `${tg}...`,
                            danger: true,
                            onClick: () => {
                              useUiStore.getState().setGitDeleteTagName(tg);
                            },
                          })),
                        },
                      );
                    }

                    const isDetached =
                      !currentBranch || currentBranch === "HEAD" || currentBranch === "(detached)";
                    const commitOpDisabled =
                      !rootPath || operationState !== "none" || isDetached || busyAction !== null;

                    openContextMenu(e.clientX, e.clientY, [
                      {
                        label: t("git.log.cherryPick"),
                        icon: <GitCommitHorizontal size={13} strokeWidth={1.6} />,
                        disabled: commitOpDisabled,
                        onClick: () => {
                          if (rootPath) void cherryPickCommit(rootPath, c.hash);
                        },
                      },
                      {
                        label: t("git.log.revertCommit"),
                        icon: <Undo2 size={13} strokeWidth={1.6} />,
                        disabled: commitOpDisabled,
                        onClick: () => {
                          if (rootPath) void revertCommit(rootPath, c.hash);
                        },
                      },
                      {
                        label: t("git.log.resetHere"),
                        icon: <RotateCcw size={13} strokeWidth={1.6} />,
                        disabled: !rootPath || operationState !== "none" || busyAction !== null,
                        onClick: () => {
                          useUiStore.getState().setGitResetTarget({
                            target: c.hash,
                            label: shortHash,
                            shortHash,
                            message: c.message,
                          });
                        },
                      },
                      { divider: true },
                      {
                        label: t("git.log.newBranch"),
                        icon: <GitBranch size={13} strokeWidth={1.6} />,
                        disabled: !rootPath,
                        onClick: () => {
                          useUiStore.getState().setGitNewBranchTarget({
                            startPoint: c.hash,
                            shortHash,
                            message: c.message,
                          });
                        },
                      },
                      ...tagItems,
                      { divider: true },
                      {
                        label: t("git.log.copyHash"),
                        icon: <Copy size={13} strokeWidth={1.6} />,
                        onClick: () => {
                          void navigator.clipboard?.writeText(c.hash);
                          useUiStore.getState().setStatusMessage(t("git.log.copiedHash", { hash: shortHash }));
                        },
                      },
                      {
                        label: t("git.log.copyShortHash", { hash: shortHash }),
                        onClick: () => {
                          void navigator.clipboard?.writeText(shortHash);
                          useUiStore.getState().setStatusMessage(t("git.log.copiedShortHash", { hash: shortHash }));
                        },
                      },
                      {
                        label: t("git.log.copyMessage"),
                        onClick: () => {
                          void navigator.clipboard?.writeText(c.message);
                          useUiStore.getState().setStatusMessage(t("git.log.copiedMessage"));
                        },
                      },
                      { divider: true },
                      {
                        label: t("git.log.filterAuthor", { author: c.author }),
                        icon: <Filter size={13} strokeWidth={1.6} />,
                        onClick: () => {
                          setLogFilter(c.author);
                          if (rootPath) void loadLog(rootPath, true);
                        },
                      },
                      {
                        label: t("git.log.refreshLog"),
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
                  <div className="flex-1 min-w-0 h-full pl-1.5 pr-1.5 flex items-center gap-1.5 overflow-hidden">
                    {graphRow && <CommitGraphCell row={graphRow} width={graphWidth} />}

                    <span className="truncate text-[var(--text-primary)]">{c.message}</span>

                    {refs.length > 0 && (
                      <span
                        onMouseEnter={(e) => openRefPopover(e.currentTarget, c.hash, refs)}
                        onMouseLeave={scheduleCloseRefPopover}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (refPopover?.commitHash === c.hash) {
                            setRefPopover(null);
                          } else {
                            openRefPopover(e.currentTarget, c.hash, refs);
                          }
                        }}
                        className="idea-ref-cluster h-full inline-flex items-center gap-1 shrink-0 ml-auto pl-1.5 pr-1 max-w-[46%] overflow-hidden"
                      >
                        <span className="inline-flex items-center shrink-0">
                          {compactRefs.icons.slice(0, 4).map((refItem, i) => (
                            <IdeaRefTagIcon
                              key={`${refItem.kind}:${refItem.label}`}
                              kind={refItem.kind}
                              size={13}
                              className={i > 0 ? "-ml-[6px]" : ""}
                              style={{ zIndex: 4 - i }}
                            />
                          ))}
                        </span>
                        <span className="idea-ref-label text-[11.5px] leading-[15px] text-[#595959] truncate">
                          {compactRefs.label}
                        </span>
                      </span>
                    )}
                  </div>

                  {/* 列 2：作者（宽屏显示，可拖拽微调宽度） */}
                  {!isNarrow && (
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
                        title={t("git.log.resizeAuthor")}
                      />
                      <span className="truncate">{c.author}</span>
                    </div>
                  )}

                  {/* 列 3：时间 */}
                  <div
                    style={{ width: `${DEFAULT_DATE_WIDTH}px` }}
                    className="h-full px-2 flex items-center shrink-0 border-l border-[#EBEBEB] text-[11.5px] text-[#595959] tabular-nums"
                    title={formatIdeaDetailDate(c.timestamp, c.date, t)}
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
              {t("git.log.loadMore")}
            </button>
          )}
        </div>
      </div>

      {/* 垂直拖拽条：Commit 表格 <-> 右侧上下双窗口 */}
      <div
        onPointerDown={startResizeCol("right")}
        onDoubleClick={() => setLayout((p) => ({ ...p, rightWidth: DEFAULT_RIGHT_WIDTH }))}
        className={`houxue-splitter-v ${draggingPane === "right" ? "dragging" : ""}`}
        title={t("git.log.resizeDetailsPanel")}
      />

      {/* 右栏：上下两个窗口（上：变更文件树；下：提交详情） */}
      <div
        ref={rightPaneRef}
        style={{ width: `${effectiveRightWidth}px` }}
        className="min-w-[200px] flex flex-col shrink-0 min-h-0 overflow-hidden bg-[#FFFFFF]"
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
                onClick={() => selectedCommitFile && openFileDiff(selectedCommitFile)}
                className={`w-[20px] h-[20px] rounded-[3px] flex items-center justify-center ${
                  selectedCommitFile
                    ? "text-[#333333] hover:bg-[#DFDFDF]"
                    : "text-[#A0A0A0] opacity-50 cursor-default"
                }`}
                title={t("git.log.showDiffTitle")}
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
                title={groupByDir ? t("git.changes.groupByDir") : t("git.changes.showFlat")}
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
                    title={t("git.changes.expandAll")}
                  >
                    <ChevronsUpDown size={12.5} strokeWidth={1.7} />
                  </button>
                  <button
                    type="button"
                    onClick={collapseAllDirs}
                    className="w-[20px] h-[20px] rounded-[3px] text-[#6E6E6E] hover:bg-[#DFDFDF] flex items-center justify-center"
                    title={t("git.changes.collapseAll")}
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
                {selectedCommit ? t("git.log.noChangedFiles") : t("git.log.selectCommit")}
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
                    {commitFiles.length === 1
                      ? t("git.changes.fileOne", { count: commitFiles.length })
                      : t("git.changes.filesCount", { count: commitFiles.length })}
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
                          label: t("git.log.showDiff"),
                          icon: <FileDiff size={13} strokeWidth={1.6} />,
                          onClick: () => openFileDiff(f),
                        },
                        {
                          label: t("git.log.jumpToSource"),
                          icon: <FileText size={13} strokeWidth={1.6} />,
                          disabled: !rootPath || f.status === "D",
                          onClick: () => {
                            if (rootPath) void useEditorStore.getState().openFile(fullPath, rootPath);
                          },
                        },
                        { divider: true },
                        {
                          label: t("tree.ctx.copyPathRef"),
                          icon: <Copy size={13} strokeWidth={1.6} />,
                          children: [
                            {
                              label: t("tree.ctx.relativePath"),
                              onClick: () => {
                                void navigator.clipboard?.writeText(f.path);
                                useUiStore.getState().setStatusMessage(t("status.copiedRelativePath", { path: f.path }));
                              },
                            },
                            {
                              label: t("tree.ctx.absolutePath"),
                              onClick: () => {
                                void navigator.clipboard?.writeText(fullPath);
                                useUiStore.getState().setStatusMessage(t("status.copiedPath", { path: fullPath }));
                              },
                            },
                            {
                              label: t("tree.ctx.fileName"),
                              onClick: () => {
                                void navigator.clipboard?.writeText(f.name);
                                useUiStore.getState().setStatusMessage(t("tree.status.copiedName", { name: f.name }));
                              },
                            },
                          ],
                        },
                        {
                          label: t("tree.ctx.openInExplorer"),
                          icon: <FolderOpen size={13} strokeWidth={1.6} />,
                          disabled: !rootPath || f.status === "D",
                          onClick: () => void backend.revealInExplorer(fullPath),
                        },
                      ]);
                    }}
                    title={t("git.log.doubleClickDiff", { path: f.path })}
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
          title={t("git.log.resizeDetails")}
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
                    title={t("git.log.copyHashTitle")}
                  >
                    {selectedShortHash}
                  </button>
                  <span>{selectedCommit.author}</span>
                  {selectedCommit.email && <span> {`<${selectedCommit.email}>`}</span>}
                  <span>{" "}{t("git.log.authoredOn", { date: formatIdeaDetailDate(selectedCommit.timestamp, selectedCommit.date, t) })}</span>
                </div>

                {selectedCommitRefs.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-[#595959]">
                    {selectedCommitRefs.map((refItem) => (
                      <span
                        key={`${refItem.kind}:${refItem.label}`}
                        className="inline-flex items-center gap-1"
                      >
                        <IdeaRefTagIcon kind={refItem.kind} size={13} />
                        <span>{refItem.label}</span>
                      </span>
                    ))}
                  </div>
                )}

                {commitBranches.length > 0 && (
                  <div className="mt-1.5 text-[11.5px] text-[#787878] leading-[1.5] break-words">
                    {t("git.log.inBranches", {
                      count: commitBranches.length,
                      branches: commitBranches.join(", "),
                    })}
                  </div>
                )}
              </>
            ) : (
              <div className="text-[11.5px] text-[#787878]">{t("git.log.selectCommitDetails")}</div>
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
                  {selectedShortHash}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDiffModalOpen(false)}
                className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] flex items-center justify-center shrink-0"
                title={t("common.closeEsc")}
              >
                <X size={13} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <DiffViewer
                diff={commitDiff}
                loading={commitDiffLoading}
                oldLabel={t("git.log.parentLabel", { hash: selectedShortHash })}
                newLabel={`${selectedShortHash} (${selectedCommit.author})`}
              />
            </div>
          </div>
        </div>
      )}

      {/* 悬停 Commit 分支/标签区时弹出的 IntelliJ 风格 Ref 列表浮层 */}
      {refPopover && (
        <div
          data-ref-popover
          onMouseEnter={clearRefPopoverTimer}
          onMouseLeave={scheduleCloseRefPopover}
          style={{
            left: `${refPopover.left}px`,
            top: `${refPopover.top}px`,
            transform: refPopover.placement === "above" ? "translateY(-100%)" : undefined,
          }}
          className="idea-ref-popover fixed z-50 min-w-[130px] max-w-[300px] py-1.5 px-2.5 rounded-[4px] bg-[#FFFFFF] border border-[#C4C4C4] shadow-lg text-[11.5px] text-[#1D1D1D] select-none"
        >
          <div className="flex flex-col gap-1">
            {refPopover.refs.map((refItem) => (
              <div
                key={`${refItem.kind}:${refItem.label}`}
                className="flex items-center gap-1.5 leading-[17px]"
              >
                <IdeaRefTagIcon kind={refItem.kind} size={13} />
                <span className="truncate">{refItem.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
