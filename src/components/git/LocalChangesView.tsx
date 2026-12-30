import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  Ban,
  Check,
  CheckSquare,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  FileDiff,
  FileText,
  FolderOpen,
  FolderTree,
  Plus,
  Minus,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import type { GitFileEntry, LocalChangesViewMode } from "../../types/models";
import { openContextMenu, type ContextMenuItem } from "../../stores/contextMenuStore";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";
import {
  buildGroupedFileTree,
  collectNodeFiles,
  collectTreeDirKeys,
  type GroupedFileTreeNode,
} from "../../utils/fileTree";
import { getActiveShortcut } from "../../utils/keymap";
import { joinPath } from "../../utils/pathUtils";
import { usePlatform } from "../../hooks/usePlatform";
import {
  IdeaFolderIcon,
  IdeaGitFetchIcon,
  IdeaRefreshIcon,
  IdeaGitCommitIcon,
  IdeaRollbackIcon,
} from "../icons/IdeaIcons";
import { DiffViewer } from "./DiffViewer";

function entryKey(entry: GitFileEntry): string {
  return `${entry.staged ? "S" : "U"}:${entry.path}`;
}

function toFullPath(rootPath: string | null, relPath: string): string {
  if (!rootPath) return relPath;
  return joinPath(rootPath, relPath);
}

function uniquePaths(entries: GitFileEntry[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of entries) {
    if (!seen.has(e.path)) {
      seen.add(e.path);
      out.push(e.path);
    }
  }
  return out;
}

function dedupeByPath(entries: GitFileEntry[]): GitFileEntry[] {
  const seen = new Set<string>();
  const out: GitFileEntry[] = [];
  for (const e of entries) {
    if (!seen.has(e.path)) {
      seen.add(e.path);
      out.push(e);
    }
  }
  return out;
}

const LIST_PAD_Y = 2;
const OVERSCAN_ROWS = 14;
const MAX_CONFIRM_PREVIEW_PATHS = 50;

type FlatChangesRow =
  | {
      kind: "group";
      key: string;
      groupId: "conflicts" | "staged" | "changes" | "unversioned";
      label: string;
      count: number;
      isOpen: boolean;
      entries: GitFileEntry[];
      isConflict?: boolean;
    }
  | {
      kind: "empty";
      key: string;
      label: string;
    }
  | {
      kind: "dir";
      key: string;
      dirKey: string;
      depth: number;
      isOpen: boolean;
      node: GroupedFileTreeNode<GitFileEntry>;
    }
  | {
      kind: "file";
      key: string;
      entry: GitFileEntry;
      indentPx?: number;
      hideDir?: boolean;
      isConflict?: boolean;
    };

function extractExtension(fileName: string): string | null {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0 || dot === fileName.length - 1) return null;
  return fileName.slice(dot + 1).toLowerCase();
}

const CommitBox = memo(function CommitBox({
  rootPath,
  inputRef,
}: {
  rootPath: string | null;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const t = useT();
  const commitFocusTrigger = useUiStore((s) => s.commitFocusTrigger);
  const [commitMessage, setCommitMessage] = useState("");
  const [amend, setAmend] = useState(false);

  useEffect(() => {
    if (commitFocusTrigger > 0) {
      inputRef.current?.focus();
    }
  }, [commitFocusTrigger, inputRef]);

  const handleAmendToggle = async (checked: boolean) => {
    setAmend(checked);
    if (checked && !commitMessage.trim() && rootPath) {
      try {
        const last = await backend.gitLastCommitMessage(rootPath);
        if (last) setCommitMessage(last);
      } catch {
        // ignore
      }
    }
  };

  const handleCommit = async (pushAfter = false) => {
    if (!rootPath) return;
    const { staged, unstaged, stageFiles, commit } = useGitStore.getState();
    if (staged.length === 0 && unstaged.length > 0) {
      await stageFiles(
        rootPath,
        unstaged.map((f) => f.path),
      );
    }
    const ok = await commit(rootPath, commitMessage, amend, pushAfter);
    if (ok) {
      setCommitMessage("");
      setAmend(false);
    }
  };

  return (
    <div className="p-1.5 border-t border-[#D1D1D1] bg-[#F2F2F2] shrink-0">
      <textarea
        ref={inputRef}
        rows={2}
        value={commitMessage}
        onChange={(e) => setCommitMessage(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            void handleCommit(false);
          }
        }}
        placeholder={t("git.changes.commitPlaceholder")}
        className="w-full px-2 py-1 text-[12px] leading-[1.35] bg-white text-[#000000] border border-[#C4C4C4] rounded-[2px] resize-none focus:outline-none focus:border-[#4F9EE3]"
      />
      <div className="mt-1 flex items-center justify-between text-[11px]">
        <label className="inline-flex items-center gap-1.5 text-[#000000] cursor-pointer">
          <input
            type="checkbox"
            checked={amend}
            onChange={(e) => void handleAmendToggle(e.target.checked)}
            className="accent-[#3672B8]"
          />
          <span>{t("git.changes.amend")}</span>
        </label>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCommit(false)}
            className="px-3 py-0.5 idea-btn-primary font-medium"
          >
            {t("git.changes.commit")}
          </button>
          <button
            type="button"
            onClick={() => void handleCommit(true)}
            className="px-2.5 py-0.5 idea-btn-default"
          >
            {t("git.changes.commitAndPush")}
          </button>
        </div>
      </div>
    </div>
  );
});

export function LocalChangesView() {
  const t = useT();
  const { isMobile } = usePlatform();
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const staged = useGitStore((s) => s.staged);
  const unstaged = useGitStore((s) => s.unstaged);
  const operationState = useGitStore((s) => s.operationState);
  const busyAction = useGitStore((s) => s.busyAction);
  const selectedChange = useGitStore((s) => s.selectedChange);
  const selectedDiff = useGitStore((s) => s.selectedDiff);
  const refreshStatus = useGitStore((s) => s.refreshStatus);
  const selectChangeFile = useGitStore((s) => s.selectChangeFile);
  const stageFiles = useGitStore((s) => s.stageFiles);
  const unstageFiles = useGitStore((s) => s.unstageFiles);
  const rollbackFiles = useGitStore((s) => s.rollbackFiles);
  const mergeAction = useGitStore((s) => s.mergeAction);
  const rebaseAction = useGitStore((s) => s.rebaseAction);
  const cherryPickAction = useGitStore((s) => s.cherryPickAction);
  const revertAction = useGitStore((s) => s.revertAction);
  const resolveConflict = useGitStore((s) => s.resolveConflict);
  const remoteOp = useGitStore((s) => s.remoteOp);

  const setGitStashModalOpen = useUiStore((s) => s.setGitStashModalOpen);
  const defaultViewMode = useUiStore((s) => s.localChangesViewMode);
  const uiFontSize = useUiStore((s) => s.uiFontSize);
  const keybindings = useUiStore((s) => s.keybindings);
  const fetchShortcut = getActiveShortcut("fetch", keybindings);

  const rowHeight = useMemo(() => {
    const clamped = Math.min(20, Math.max(10, uiFontSize || 12));
    const rowScale = Math.max(0.92, clamped / 12);
    return Math.round(22 * rowScale * 100) / 100;
  }, [uiFontSize]);

  const [viewMode, setViewMode] = useState<LocalChangesViewMode>(defaultViewMode);
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});
  const [conflictsOpen, setConflictsOpen] = useState(true);
  const [stagedOpen, setStagedOpen] = useState(true);
  const [changesOpen, setChangesOpen] = useState(true);
  const [unversionedOpen, setUnversionedOpen] = useState(true);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(320);
  const [leftWidth, setLeftWidth] = useState(() => {
    try {
      const raw = localStorage.getItem("houxue_git_changes_left_width_v1");
      const n = raw ? Number(raw) : NaN;
      if (!Number.isNaN(n) && n >= 180) return n;
    } catch {
      // ignore
    }
    return 340;
  });
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() =>
    selectedChange ? new Set([entryKey(selectedChange)]) : new Set(),
  );
  const [anchorKey, setAnchorKey] = useState<string | null>(() =>
    selectedChange ? entryKey(selectedChange) : null,
  );
  const [confirmRollback, setConfirmRollback] = useState<GitFileEntry[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<GitFileEntry[] | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const msgInputRef = useRef<HTMLTextAreaElement>(null);

  const conflictEntries = useMemo(
    () => unstaged.filter((e) => e.status === "C"),
    [unstaged],
  );
  const trackedUnstaged = useMemo(
    () => unstaged.filter((e) => !e.untracked && e.status !== "U" && e.status !== "C"),
    [unstaged],
  );
  const unversionedFiles = useMemo(
    () => unstaged.filter((e) => e.untracked || e.status === "U"),
    [unstaged],
  );

  const allEntries = useMemo(
    () => [...conflictEntries, ...staged, ...trackedUnstaged, ...unversionedFiles],
    [conflictEntries, staged, trackedUnstaged, unversionedFiles],
  );

  const conflictTree = useMemo(
    () => (viewMode === "tree" ? buildGroupedFileTree(conflictEntries) : []),
    [viewMode, conflictEntries],
  );
  const stagedTree = useMemo(
    () => (viewMode === "tree" ? buildGroupedFileTree(staged) : []),
    [viewMode, staged],
  );
  const changesTree = useMemo(
    () => (viewMode === "tree" ? buildGroupedFileTree(trackedUnstaged) : []),
    [viewMode, trackedUnstaged],
  );
  const unversionedTree = useMemo(
    () => (viewMode === "tree" ? buildGroupedFileTree(unversionedFiles) : []),
    [viewMode, unversionedFiles],
  );

  const allTreeDirKeys = useMemo(() => {
    if (viewMode !== "tree") return [];
    return [
      ...collectTreeDirKeys(conflictTree, "conflicts:"),
      ...collectTreeDirKeys(stagedTree, "staged:"),
      ...collectTreeDirKeys(changesTree, "changes:"),
      ...collectTreeDirKeys(unversionedTree, "unversioned:"),
    ];
  }, [viewMode, conflictTree, stagedTree, changesTree, unversionedTree]);

  const { flatRows, visibleEntries, visibleIndexByEntryKey, rowIndexByEntryKey } = useMemo(() => {
    const rows: FlatChangesRow[] = [];
    const entries: GitFileEntry[] = [];
    const entryIdxMap = new Map<string, number>();
    const rowIdxMap = new Map<string, number>();

    const pushFileRow = (
      entry: GitFileEntry,
      opts?: { indentPx?: number; hideDir?: boolean; isConflict?: boolean },
    ) => {
      const k = entryKey(entry);
      const rIdx = rows.length;
      const eIdx = entries.length;
      rows.push({
        kind: "file",
        key: k,
        entry,
        indentPx: opts?.indentPx,
        hideDir: opts?.hideDir,
        isConflict: opts?.isConflict,
      });
      entries.push(entry);
      entryIdxMap.set(k, eIdx);
      rowIdxMap.set(k, rIdx);
    };

    const pushTreeNodes = (
      nodes: GroupedFileTreeNode<GitFileEntry>[],
      depth: number,
      groupPrefix: string,
      isConflict: boolean,
    ) => {
      const indent = 20 + depth * 14;
      for (const node of nodes) {
        if (node.isDir) {
          const dirKey = `${groupPrefix}${node.key}`;
          const isOpen = !collapsedDirs[dirKey];
          rows.push({
            kind: "dir",
            key: dirKey,
            dirKey,
            depth,
            isOpen,
            node,
          });
          if (isOpen) {
            pushTreeNodes(node.children, depth + 1, groupPrefix, isConflict);
          }
        } else if (node.file) {
          pushFileRow(node.file, { indentPx: indent + 16, hideDir: true, isConflict });
        }
      }
    };

    const pushSection = (
      groupId: "conflicts" | "staged" | "changes" | "unversioned",
      label: string,
      groupEntries: GitFileEntry[],
      tree: GroupedFileTreeNode<GitFileEntry>[],
      isOpen: boolean,
      isConflict = false,
      emptyText?: string,
    ) => {
      rows.push({
        kind: "group",
        key: `group:${groupId}`,
        groupId,
        label,
        count: groupEntries.length,
        isOpen,
        entries: groupEntries,
        isConflict,
      });
      if (!isOpen) return;
      if (groupEntries.length === 0) {
        if (emptyText) {
          rows.push({ kind: "empty", key: `empty:${groupId}`, label: emptyText });
        }
        return;
      }
      if (viewMode === "tree") {
        pushTreeNodes(tree, 0, `${groupId}:`, isConflict);
      } else {
        for (const entry of groupEntries) {
          pushFileRow(entry, { isConflict });
        }
      }
    };

    if (conflictEntries.length > 0) {
      pushSection(
        "conflicts",
        t("git.changes.groupConflicts"),
        conflictEntries,
        conflictTree,
        conflictsOpen,
        true,
      );
    }
    if (staged.length > 0) {
      pushSection("staged", t("git.changes.groupStaged"), staged, stagedTree, stagedOpen);
    }
    pushSection(
      "changes",
      t("git.changes.groupChanges"),
      trackedUnstaged,
      changesTree,
      changesOpen,
      false,
      t("git.changes.noTrackedChanges"),
    );
    if (unversionedFiles.length > 0) {
      pushSection(
        "unversioned",
        t("git.changes.groupUnversioned"),
        unversionedFiles,
        unversionedTree,
        unversionedOpen,
      );
    }

    return {
      flatRows: rows,
      visibleEntries: entries,
      visibleIndexByEntryKey: entryIdxMap,
      rowIndexByEntryKey: rowIdxMap,
    };
  }, [
    t,
    viewMode,
    collapsedDirs,
    conflictEntries,
    conflictTree,
    conflictsOpen,
    staged,
    stagedTree,
    stagedOpen,
    trackedUnstaged,
    changesTree,
    changesOpen,
    unversionedFiles,
    unversionedTree,
    unversionedOpen,
  ]);

  const totalHeight = flatRows.length * rowHeight;

  useEffect(() => {
    const el = listScrollRef.current;
    if (!el) return;
    const update = () => setViewportHeight(el.clientHeight || 320);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Clamp scroll offset when rows shrink (e.g. after Collapse All or Stage All),
  // avoiding wiping scroll position on transient empty states.
  useEffect(() => {
    if (flatRows.length === 0) return;
    const el = listScrollRef.current;
    const effectiveHeight = el?.clientHeight || viewportHeight;
    const maxScroll = Math.max(0, totalHeight + LIST_PAD_Y * 2 - effectiveHeight);
    if (scrollTop > maxScroll) {
      if (el) el.scrollTop = maxScroll;
      setScrollTop(maxScroll);
    }
  }, [flatRows.length, totalHeight, viewportHeight, scrollTop]);

  const scrollToRowIndex = (rowIdx: number) => {
    const el = listScrollRef.current;
    if (!el || rowIdx < 0) return;
    const rowTop = LIST_PAD_Y + rowIdx * rowHeight;
    const rowBottom = rowTop + rowHeight;
    if (rowTop < el.scrollTop) {
      el.scrollTop = rowTop;
      setScrollTop(rowTop);
    } else if (rowBottom > el.scrollTop + el.clientHeight) {
      const next = Math.max(0, rowBottom - el.clientHeight);
      el.scrollTop = next;
      setScrollTop(next);
    }
  };

  const confirmRollbackPreview = useMemo(() => {
    if (!confirmRollback || confirmRollback.length <= 1) return null;
    const unique = uniquePaths(confirmRollback);
    return {
      shown: unique.slice(0, MAX_CONFIRM_PREVIEW_PATHS),
      remaining: Math.max(0, unique.length - MAX_CONFIRM_PREVIEW_PATHS),
      total: unique.length,
    };
  }, [confirmRollback]);

  const confirmDeletePreview = useMemo(() => {
    if (!confirmDelete || confirmDelete.length <= 1) return null;
    const unique = uniquePaths(confirmDelete);
    return {
      shown: unique.slice(0, MAX_CONFIRM_PREVIEW_PATHS),
      remaining: Math.max(0, unique.length - MAX_CONFIRM_PREVIEW_PATHS),
      total: unique.length,
    };
  }, [confirmDelete]);

  const selectedEntries = useMemo(
    () => allEntries.filter((e) => selectedKeys.has(entryKey(e))),
    [allEntries, selectedKeys],
  );

  // Keep selection valid as git status updates
  useEffect(() => {
    const validKeys = new Set(allEntries.map(entryKey));
    setSelectedKeys((prev) => {
      const next = new Set<string>();
      for (const k of prev) {
        if (validKeys.has(k)) next.add(k);
      }
      if (next.size === 0 && selectedChange) {
        const scKey = entryKey(selectedChange);
        if (validKeys.has(scKey)) next.add(scKey);
      }
      if (next.size === prev.size) {
        let same = true;
        for (const k of next) {
          if (!prev.has(k)) {
            same = false;
            break;
          }
        }
        if (same) return prev;
      }
      return next;
    });
  }, [allEntries, selectedChange]);

  useEffect(() => {
    try {
      localStorage.setItem("houxue_git_changes_left_width_v1", String(leftWidth));
    } catch {
      // ignore
    }
  }, [leftWidth]);

  useEffect(() => {
    const onEscape = () => {
      setConfirmRollback(null);
      setConfirmDelete(null);
    };
    window.addEventListener("houxue:escape", onEscape);
    return () => window.removeEventListener("houxue:escape", onEscape);
  }, []);

  useEffect(() => {
    setViewMode(defaultViewMode);
  }, [defaultViewMode]);

  const toggleTreeDir = (dirKey: string) => {
    setCollapsedDirs((prev) => ({
      ...prev,
      [dirKey]: !prev[dirKey],
    }));
  };

  const expandAllTreeDirs = () => {
    setCollapsedDirs({});
  };

  const collapseAllTreeDirs = () => {
    const next: Record<string, boolean> = {};
    for (const key of allTreeDirKeys) {
      next[key] = true;
    }
    setCollapsedDirs(next);
  };

  const appendToGitignore = async (patterns: string[]) => {
    if (!rootPath || patterns.length === 0) return;
    const gitignorePath = toFullPath(rootPath, ".gitignore");
    let existingText = "";
    try {
      const file = await backend.readFile(gitignorePath);
      existingText = file.content;
    } catch {
      existingText = "";
    }

    const eol = existingText.includes("\r\n") ? "\r\n" : "\n";
    const existingLines = new Set(
      existingText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    );

    const toAdd: string[] = [];
    for (const raw of patterns) {
      const normalized = raw.replace(/\\/g, "/").trim();
      if (normalized && !existingLines.has(normalized)) {
        existingLines.add(normalized);
        toAdd.push(normalized);
      }
    }

    if (toAdd.length === 0) {
      useUiStore.getState().setStatusMessage("Already present in .gitignore");
      return;
    }

    const prefix =
      existingText.length === 0
        ? ""
        : existingText.endsWith("\n")
          ? existingText
          : `${existingText}${eol}`;
    const nextContent = `${prefix}${toAdd.join(eol)}${eol}`;

    try {
      await backend.writeFile(gitignorePath, nextContent);
      await refreshStatus(rootPath);
      await useWorkspaceStore.getState().refreshExpandedDirs();
      useUiStore
        .getState()
        .pushToast(
          "success",
          `Added ${toAdd.length} ${toAdd.length === 1 ? "entry" : "entries"} to .gitignore`,
        );
    } catch (err) {
      useUiStore.getState().pushToast("error", `Failed to update .gitignore: ${String(err)}`);
    }
  };

  const executeRollback = async (targets: GitFileEntry[]) => {
    if (!rootPath || targets.length === 0) return;
    const stagedTrackedToUnstage = uniquePaths(
      targets.filter((e) => e.staged && !e.untracked && e.status !== "U"),
    );
    const trackedToCheckout = uniquePaths(
      targets.filter((e) => !e.untracked && e.status !== "U" && !(e.staged && e.status === "A")),
    );
    const untrackedToRemove = uniquePaths(
      targets.filter((e) => e.untracked || e.status === "U" || (e.staged && e.status === "A")),
    );

    try {
      if (stagedTrackedToUnstage.length > 0) {
        await backend.gitUnstage(rootPath, stagedTrackedToUnstage);
      }
      await rollbackFiles(rootPath, trackedToCheckout, untrackedToRemove);
      await useWorkspaceStore.getState().refreshExpandedDirs();
    } catch (err) {
      useUiStore.getState().pushToast("error", `Rollback failed: ${String(err)}`);
    }
  };

  const executeDelete = async (targets: GitFileEntry[]) => {
    if (!rootPath || targets.length === 0) return;
    const paths = uniquePaths(targets.filter((e) => e.status !== "D"));
    if (paths.length === 0) return;

    let deleted = 0;
    const errors: string[] = [];
    for (const rel of paths) {
      try {
        await backend.trashEntry(toFullPath(rootPath, rel));
        deleted += 1;
      } catch (err) {
        errors.push(`${rel}: ${String(err)}`);
      }
    }

    await refreshStatus(rootPath);
    await useWorkspaceStore.getState().refreshExpandedDirs();

    if (errors.length > 0) {
      useUiStore.getState().pushToast("error", `Delete failed: ${errors[0]}`);
    } else if (deleted > 0) {
      useUiStore
        .getState()
        .pushToast(
          "success",
          isMobile
            ? `Deleted ${deleted} ${deleted === 1 ? "file" : "files"}`
            : `Moved ${deleted} ${deleted === 1 ? "file" : "files"} to Recycle Bin`,
        );
    }
  };

  const openEntriesInEditor = (targets: GitFileEntry[]) => {
    if (!rootPath) return;
    const openable = dedupeByPath(targets.filter((e) => e.status !== "D"));
    if (openable.length === 0) return;
    const maxOpen = 12;
    const batch = openable.slice(0, maxOpen);
    for (const entry of batch) {
      void useEditorStore.getState().openFile(toFullPath(rootPath, entry.path), rootPath);
    }
    if (openable.length > maxOpen) {
      useUiStore
        .getState()
        .setStatusMessage(`Opened first ${maxOpen} of ${openable.length} selected files`);
    }
  };

  const openEntriesContextMenu = (
    x: number,
    y: number,
    targets: GitFileEntry[],
    primaryEntry: GitFileEntry | null,
    extraTopItems?: ContextMenuItem[],
  ) => {
    const count = targets.length;
    const stagedTargets = targets.filter((e) => e.staged);
    const unstagedTargets = targets.filter((e) => !e.staged);
    const trackedTargets = targets.filter((e) => !e.untracked && e.status !== "U");
    const existingTargets = dedupeByPath(targets.filter((e) => e.status !== "D"));
    const allUnstagedAreUnversioned =
      unstagedTargets.length > 0 &&
      unstagedTargets.every((e) => e.untracked || e.status === "U");
    const primary = primaryEntry ?? targets[0] ?? null;

    // Build .gitignore submenu options lazily (early-stop dir/ext sampling at 5)
    const ignoreChildren: ContextMenuItem[] = [];
    if (count > 0) {
      ignoreChildren.push({
        label:
          count > 1
            ? `Ignore ${count} Selected Files`
            : `Ignore "${targets[0].name}"`,
        onClick: () => void appendToGitignore(uniquePaths(targets)),
      });

      const dirSet = new Set<string>();
      for (const e of targets) {
        if (e.dir) {
          dirSet.add(e.dir);
          if (dirSet.size >= 5) break;
        }
      }
      const dirs = Array.from(dirSet);
      if (dirs.length > 0) {
        ignoreChildren.push({ divider: true });
        for (const dir of dirs) {
          const normDir = dir.replace(/\\/g, "/");
          ignoreChildren.push({
            label: `Ignore Folder "${normDir}/"`,
            onClick: () => void appendToGitignore([`${normDir}/`]),
          });
        }
      }

      const extSet = new Set<string>();
      for (const e of targets) {
        const ext = extractExtension(e.name);
        if (ext) {
          extSet.add(ext);
          if (extSet.size >= 5) break;
        }
      }
      const exts = Array.from(extSet);
      if (exts.length > 0) {
        ignoreChildren.push({ divider: true });
        for (const ext of exts) {
          ignoreChildren.push({
            label: `Ignore All *.${ext} Files`,
            onClick: () => void appendToGitignore([`*.${ext}`]),
          });
        }
      }
    }

    const items: ContextMenuItem[] = [
      ...(extraTopItems ?? []),
      ...(extraTopItems && extraTopItems.length > 0 ? [{ divider: true }] : []),
      {
        label: count > 1 ? `Commit ${count} Files...` : "Commit Files...",
        icon: <IdeaGitCommitIcon size={13} />,
        disabled: !rootPath || count === 0,
        onClick: async () => {
          if (!rootPath) return;
          if (unstagedTargets.length > 0) {
            await stageFiles(rootPath, uniquePaths(unstagedTargets));
          }
          msgInputRef.current?.focus();
        },
      },
      ...(trackedTargets.length > 0
        ? [
            {
              label:
                trackedTargets.length > 1
                  ? `Rollback ${trackedTargets.length} Files...`
                  : "Rollback...",
              shortcut: "Ctrl+Alt+Z",
              icon: <RotateCcw size={13} strokeWidth={1.6} />,
              danger: true,
              onClick: () => setConfirmRollback(trackedTargets),
            } satisfies ContextMenuItem,
          ]
        : []),
      {
        label: "Show Diff",
        shortcut: "Ctrl+D",
        icon: <FileDiff size={13} strokeWidth={1.6} />,
        disabled: !rootPath || !primary,
        onClick: () => {
          if (rootPath && primary) void selectChangeFile(rootPath, primary);
        },
      },
      {
        label: existingTargets.length > 1 ? `Jump to Source (${existingTargets.length})` : "Jump to Source",
        shortcut: "F4",
        icon: <FileText size={13} strokeWidth={1.6} />,
        disabled: !rootPath || existingTargets.length === 0,
        onClick: () => openEntriesInEditor(existingTargets),
      },
      { divider: true },
      {
        label: existingTargets.length > 1 ? `Delete ${existingTargets.length} Files...` : "Delete...",
        shortcut: "Delete",
        icon: <Trash2 size={13} strokeWidth={1.6} />,
        danger: true,
        disabled: !rootPath || existingTargets.length === 0,
        onClick: () => setConfirmDelete(existingTargets),
      },
      ...(unstagedTargets.length > 0
        ? [
            {
              label: allUnstagedAreUnversioned
                ? unstagedTargets.length > 1
                  ? `Add ${unstagedTargets.length} Files to VCS`
                  : "Add to VCS"
                : unstagedTargets.length > 1
                  ? `Stage ${unstagedTargets.length} Files`
                  : "Stage",
              shortcut: "Ctrl+Alt+A",
              icon: <Plus size={13} strokeWidth={1.7} />,
              disabled: !rootPath,
              onClick: () => {
                if (rootPath) void stageFiles(rootPath, uniquePaths(unstagedTargets));
              },
            } satisfies ContextMenuItem,
          ]
        : []),
      ...(stagedTargets.length > 0
        ? [
            {
              label:
                stagedTargets.length > 1
                  ? `Unstage ${stagedTargets.length} Files`
                  : "Unstage",
              icon: <Minus size={13} strokeWidth={1.7} />,
              disabled: !rootPath,
              onClick: () => {
                if (rootPath) void unstageFiles(rootPath, uniquePaths(stagedTargets));
              },
            } satisfies ContextMenuItem,
          ]
        : []),
      ...(ignoreChildren.length > 0
        ? [
            {
              label: "Add to .gitignore",
              icon: <Ban size={13} strokeWidth={1.6} />,
              disabled: !rootPath,
              children: ignoreChildren,
            } satisfies ContextMenuItem,
          ]
        : []),
      { divider: true },
      {
        label: count > 1 ? `Copy Paths (${count})` : "Copy Path/Reference",
        icon: <Copy size={13} strokeWidth={1.6} />,
        disabled: count === 0,
        children: [
          {
            label: "Path From Content Root",
            onClick: () => {
              const relPathsText = uniquePaths(targets).join("\n");
              void navigator.clipboard?.writeText(relPathsText);
              useUiStore
                .getState()
                .setStatusMessage(
                  count > 1
                    ? `Copied ${count} relative paths`
                    : `Copied relative path: ${relPathsText}`,
                );
            },
          },
          {
            label: "Absolute Path",
            onClick: () => {
              const absPathsText = uniquePaths(targets)
                .map((p) => toFullPath(rootPath, p))
                .join("\n");
              void navigator.clipboard?.writeText(absPathsText);
              useUiStore
                .getState()
                .setStatusMessage(
                  count > 1
                    ? `Copied ${count} absolute paths`
                    : `Copied path: ${absPathsText}`,
                );
            },
          },
          {
            label: "File Name",
            onClick: () => {
              const fileNamesText = Array.from(new Set(targets.map((e) => e.name))).join("\n");
              void navigator.clipboard?.writeText(fileNamesText);
              useUiStore
                .getState()
                .setStatusMessage(
                  count > 1
                    ? `Copied ${count} file names`
                    : `Copied file name: ${fileNamesText}`,
                );
            },
          },
        ],
      },
      {
        label: "Open In Explorer",
        icon: <FolderOpen size={13} strokeWidth={1.6} />,
        disabled: !rootPath || !primary,
        onClick: () => {
          if (rootPath && primary) {
            void backend.revealInExplorer(toFullPath(rootPath, primary.path));
          }
        },
      },
      { divider: true },
      {
        label: "Refresh",
        icon: <RefreshCw size={13} strokeWidth={1.6} />,
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) void refreshStatus(rootPath);
        },
      },
    ];

    openContextMenu(x, y, items);
  };

  const handleRowClick = (e: React.MouseEvent, entry: GitFileEntry) => {
    const key = entryKey(entry);
    treeRef.current?.focus();

    if (e.shiftKey) {
      const effectiveAnchor =
        anchorKey ?? (selectedChange ? entryKey(selectedChange) : key);
      const anchorIdx = visibleEntries.findIndex((item) => entryKey(item) === effectiveAnchor);
      const targetIdx = visibleEntries.findIndex((item) => entryKey(item) === key);

      if (anchorIdx >= 0 && targetIdx >= 0) {
        const start = Math.min(anchorIdx, targetIdx);
        const end = Math.max(anchorIdx, targetIdx);
        const rangeKeys = visibleEntries.slice(start, end + 1).map(entryKey);
        setSelectedKeys((prev) => {
          const next = e.ctrlKey || e.metaKey ? new Set(prev) : new Set<string>();
          for (const rk of rangeKeys) next.add(rk);
          return next;
        });
        if (!anchorKey) setAnchorKey(effectiveAnchor);
        if (rootPath) void selectChangeFile(rootPath, entry);
        return;
      }
    }

    if (e.ctrlKey || e.metaKey) {
      let willSelect = true;
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) {
          next.delete(key);
          willSelect = false;
        } else {
          next.add(key);
          willSelect = true;
        }
        return next;
      });
      setAnchorKey(key);
      if (willSelect && rootPath) {
        void selectChangeFile(rootPath, entry);
      }
      return;
    }

    setSelectedKeys(new Set([key]));
    setAnchorKey(key);
    if (rootPath) void selectChangeFile(rootPath, entry);
  };

  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) {
      return;
    }

    // Ctrl+A: select all visible files
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      if (visibleEntries.length > 0) {
        setSelectedKeys(new Set(visibleEntries.map(entryKey)));
        if (!anchorKey) setAnchorKey(entryKey(visibleEntries[0]));
      }
      return;
    }

    // Ctrl+Alt+A: Stage / Add to VCS
    if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      const unstagedSel = selectedEntries.filter((item) => !item.staged);
      if (rootPath && unstagedSel.length > 0) {
        void stageFiles(rootPath, uniquePaths(unstagedSel));
      }
      return;
    }

    // Ctrl+Alt+Z: Rollback tracked selected files
    if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      const trackedSel = selectedEntries.filter((item) => !item.untracked && item.status !== "U");
      if (trackedSel.length > 0) {
        setConfirmRollback(trackedSel);
      }
      return;
    }

    // Delete: Delete selected existing files
    if (e.key === "Delete" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const existingSel = dedupeByPath(selectedEntries.filter((item) => item.status !== "D"));
      if (existingSel.length > 0) {
        setConfirmDelete(existingSel);
      }
      return;
    }

    // F4 / Enter: Jump to Source
    if ((e.key === "F4" || e.key === "Enter") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const existingSel = dedupeByPath(selectedEntries.filter((item) => item.status !== "D"));
      if (existingSel.length > 0) {
        e.preventDefault();
        openEntriesInEditor(existingSel);
      }
      return;
    }

    // ArrowUp / ArrowDown navigation (with optional Shift range extension)
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && visibleEntries.length > 0) {
      e.preventDefault();
      const currentKey = selectedChange ? entryKey(selectedChange) : anchorKey;
      const curIdx = currentKey ? (visibleIndexByEntryKey.get(currentKey) ?? -1) : -1;
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const nextIdx =
        curIdx < 0
          ? delta > 0
            ? 0
            : visibleEntries.length - 1
          : Math.max(0, Math.min(visibleEntries.length - 1, curIdx + delta));
      const nextEntry = visibleEntries[nextIdx];
      const nextKey = entryKey(nextEntry);

      if (e.shiftKey) {
        const effAnchor = anchorKey ?? currentKey ?? nextKey;
        const anchorIdx = visibleIndexByEntryKey.get(effAnchor) ?? -1;
        if (anchorIdx >= 0) {
          const start = Math.min(anchorIdx, nextIdx);
          const end = Math.max(anchorIdx, nextIdx);
          setSelectedKeys(new Set(visibleEntries.slice(start, end + 1).map(entryKey)));
          if (!anchorKey) setAnchorKey(effAnchor);
        } else {
          setSelectedKeys(new Set([nextKey]));
          setAnchorKey(nextKey);
        }
      } else {
        setSelectedKeys(new Set([nextKey]));
        setAnchorKey(nextKey);
      }

      const targetRowIdx = rowIndexByEntryKey.get(nextKey);
      if (targetRowIdx !== undefined) {
        scrollToRowIndex(targetRowIdx);
      }
      if (rootPath) void selectChangeFile(rootPath, nextEntry);
    }
  };

  const startResize = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    setDraggingSplit(true);
    document.body.classList.add("houxue-resizing-col");
    const startX = e.clientX;
    const startW = leftWidth;
    const onMove = (ev: PointerEvent) => {
      const totalWidth = containerRef.current?.clientWidth || window.innerWidth;
      const maxW = Math.max(260, totalWidth - 220);
      setLeftWidth(Math.round(Math.min(maxW, Math.max(180, startW + (ev.clientX - startX)))));
    };
    const onUp = () => {
      setDraggingSplit(false);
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

  const openGroupContextMenu = (
    e: React.MouseEvent,
    groupName: string,
    groupEntries: GitFileEntry[],
  ) => {
    e.preventDefault();
    e.stopPropagation();
    treeRef.current?.focus();
    if (groupEntries.length === 0) {
      openContextMenu(e.clientX, e.clientY, [
        {
          label: "Refresh",
          icon: <RefreshCw size={13} strokeWidth={1.6} />,
          disabled: !rootPath,
          onClick: () => {
            if (rootPath) void refreshStatus(rootPath);
          },
        },
      ]);
      return;
    }

    const groupKeys = new Set(groupEntries.map(entryKey));
    setSelectedKeys(groupKeys);
    setAnchorKey(entryKey(groupEntries[0]));

    openEntriesContextMenu(e.clientX, e.clientY, groupEntries, groupEntries[0], [
      {
        label: `Select All in ${groupName} (${groupEntries.length})`,
        icon: <CheckSquare size={13} strokeWidth={1.6} />,
        onClick: () => {
          setSelectedKeys(groupKeys);
          setAnchorKey(entryKey(groupEntries[0]));
        },
      },
    ]);
  };

  const renderConflictRow = (
    entry: GitFileEntry,
    opts?: { indentPx?: number; hideDir?: boolean },
  ) => {
    const key = entryKey(entry);
    const isSelected = selectedKeys.has(key);
    const hasIndent = opts?.indentPx !== undefined;

    return (
      <div
        key={key}
        data-longpress
        style={{
          height: `${rowHeight}px`,
          ...(hasIndent ? { paddingLeft: `${opts.indentPx}px` } : {}),
        }}
        onClick={(e) => handleRowClick(e, entry)}
        onDoubleClick={() => {
          if (rootPath) {
            void useEditorStore.getState().openFile(toFullPath(rootPath, entry.path), rootPath);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          treeRef.current?.focus();
          setSelectedKeys(new Set([key]));
          setAnchorKey(key);
          if (rootPath) void selectChangeFile(rootPath, entry);
          openContextMenu(e.clientX, e.clientY, [
            {
              label: "Accept Ours",
              icon: <Check size={13} strokeWidth={1.8} />,
              disabled: !rootPath || busyAction !== null,
              onClick: () => {
                if (rootPath) void resolveConflict(rootPath, entry.path, "ours");
              },
            },
            {
              label: "Accept Theirs",
              icon: <Check size={13} strokeWidth={1.8} />,
              disabled: !rootPath || busyAction !== null,
              onClick: () => {
                if (rootPath) void resolveConflict(rootPath, entry.path, "theirs");
              },
            },
            { divider: true },
            {
              label: "Open in Editor",
              icon: <FileText size={13} strokeWidth={1.6} />,
              disabled: !rootPath,
              onClick: () => {
                if (rootPath) {
                  void useEditorStore.getState().openFile(toFullPath(rootPath, entry.path), rootPath);
                }
              },
            },
            {
              label: "Mark as Resolved (Stage)",
              icon: <Plus size={13} strokeWidth={1.8} />,
              disabled: !rootPath || busyAction !== null,
              onClick: () => {
                if (rootPath) void stageFiles(rootPath, [entry.path]);
              },
            },
            { divider: true },
            {
              label: "Copy Path",
              icon: <Copy size={13} strokeWidth={1.6} />,
              onClick: () => {
                void navigator.clipboard?.writeText(entry.path);
                useUiStore.getState().setStatusMessage(`Copied path: ${entry.path}`);
              },
            },
          ]);
        }}
        title={`${entry.path} (Merge Conflict) · Double-click to edit manually`}
        className={`idea-tree-row group h-[22px] ${hasIndent ? "pr-2" : "pl-6 pr-2"} flex items-center gap-1.5 cursor-pointer text-[12px] ${
          isSelected ? "selected" : "hover:bg-[#FDF2F2]"
        }`}
      >
        <FileTypeIcon name={entry.name} size={14} />
        <span className="truncate font-medium text-[#C7222D]">{entry.name}</span>
        {!opts?.hideDir && entry.dir && (
          <span className="text-[11px] text-[#787878] truncate flex-1">{entry.dir}</span>
        )}
        {(opts?.hideDir || !entry.dir) && <span className="flex-1" />}

        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={(e) => {
              e.stopPropagation();
              if (rootPath) void resolveConflict(rootPath, entry.path, "ours");
            }}
            className="idea-row-action px-1 py-0.5 text-[10px] rounded-[2px] bg-[#E8F1FA] hover:bg-[#D0E3F7] text-[#0032A0]"
            title="Accept Ours (current branch)"
          >
            Ours
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={(e) => {
              e.stopPropagation();
              if (rootPath) void resolveConflict(rootPath, entry.path, "theirs");
            }}
            className="idea-row-action px-1 py-0.5 text-[10px] rounded-[2px] bg-[#E8F1FA] hover:bg-[#D0E3F7] text-[#0032A0]"
            title="Accept Theirs (incoming branch)"
          >
            Theirs
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={(e) => {
              e.stopPropagation();
              if (rootPath) void stageFiles(rootPath, [entry.path]);
            }}
            className="idea-row-action p-0.5 rounded-[2px] hover:bg-[#DFDFDF] text-[#0A7700]"
            title="Mark as Resolved (Stage)"
          >
            <Check size={11} strokeWidth={2.2} />
          </button>
        </div>
      </div>
    );
  };

  const renderEntryRow = (
    entry: GitFileEntry,
    opts?: { indentPx?: number; hideDir?: boolean },
  ) => {
    const key = entryKey(entry);
    const isSelected = selectedKeys.has(key);
    const hasIndent = opts?.indentPx !== undefined;

    return (
      <div
        key={key}
        data-longpress
        style={{
          height: `${rowHeight}px`,
          ...(hasIndent ? { paddingLeft: `${opts.indentPx}px` } : {}),
        }}
        onClick={(e) => handleRowClick(e, entry)}
        onDoubleClick={() => {
          if (rootPath && entry.status !== "D") {
            void useEditorStore.getState().openFile(toFullPath(rootPath, entry.path), rootPath);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          treeRef.current?.focus();

          let targets: GitFileEntry[];
          if (selectedKeys.has(key) && selectedEntries.length > 0) {
            // Preserve existing multi-selection when right-clicking a selected item
            targets = selectedEntries;
          } else {
            // Right-clicking an unselected item selects only it
            setSelectedKeys(new Set([key]));
            setAnchorKey(key);
            if (rootPath) void selectChangeFile(rootPath, entry);
            targets = [entry];
          }

          openEntriesContextMenu(e.clientX, e.clientY, targets, entry);
        }}
        title={opts?.hideDir ? entry.path : undefined}
        className={`idea-tree-row group h-[22px] ${hasIndent ? "pr-2" : "pl-6 pr-2"} flex items-center gap-1.5 cursor-pointer text-[12px] ${
          isSelected ? "selected" : "hover:bg-[#EDF5FC]"
        }`}
      >
        <FileTypeIcon name={entry.name} size={14} />
        <span
          className={`truncate ${gitStatusTextClass(entry.status, {
            untracked: entry.untracked,
          })}`}
        >
          {entry.name}
        </span>
        {!opts?.hideDir && entry.dir && (
          <span className="text-[11px] text-[#787878] truncate flex-1">
            {entry.dir}
          </span>
        )}
        {(opts?.hideDir || !entry.dir) && <span className="flex-1" />}

        {/* 悬停才浮现的行内操作图标 */}
        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
          {entry.staged ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (rootPath) void unstageFiles(rootPath, [entry.path]);
              }}
              className="idea-row-action p-0.5 rounded-[2px] hover:bg-[#DFDFDF] text-[#595959] hover:text-[#000000]"
              title="Unstage"
            >
              <Minus size={11} strokeWidth={1.8} />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (rootPath) void stageFiles(rootPath, [entry.path]);
                }}
                className="idea-row-action p-0.5 rounded-[2px] hover:bg-[#DFDFDF] text-[#0A7700]"
                title={entry.untracked ? "Add to VCS" : "Stage"}
              >
                <Plus size={11} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (entry.untracked || entry.status === "U") {
                    setConfirmDelete([entry]);
                  } else {
                    setConfirmRollback([entry]);
                  }
                }}
                className="idea-row-action p-0.5 rounded-[2px] hover:bg-[#DFDFDF] text-[#D51010]"
                title={entry.untracked ? "Delete" : "Rollback"}
              >
                {entry.untracked ? (
                  <Trash2 size={11} strokeWidth={1.6} />
                ) : (
                  <RotateCcw size={11} strokeWidth={1.6} />
                )}
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const toggleGroupOpen = (groupId: "conflicts" | "staged" | "changes" | "unversioned") => {
    if (groupId === "conflicts") setConflictsOpen((v) => !v);
    else if (groupId === "staged") setStagedOpen((v) => !v);
    else if (groupId === "changes") setChangesOpen((v) => !v);
    else setUnversionedOpen((v) => !v);
  };

  const renderVirtualRow = (row: FlatChangesRow) => {
    if (row.kind === "group") {
      return (
        <div
          key={row.key}
          style={{ height: `${rowHeight}px` }}
          onClick={() => toggleGroupOpen(row.groupId)}
          data-longpress
          onContextMenu={
            row.isConflict ? undefined : (e) => openGroupContextMenu(e, row.label, row.entries)
          }
          className={`px-2 flex items-center gap-1.5 cursor-pointer text-[12px] ${
            row.isConflict ? "bg-[#FDF2F2] hover:bg-[#FCE4E4]" : "hover:bg-[#EDF5FC]"
          }`}
        >
          <span className={row.isConflict ? "text-[#C7222D]" : "text-[#6E6E6E]"}>
            {row.isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
          <span className={`font-semibold ${row.isConflict ? "text-[#C7222D]" : "text-[#000000]"}`}>
            {row.label}
          </span>
          <span className={`text-[11px] ${row.isConflict ? "text-[#991B1B]" : "text-[#787878]"}`}>
            {row.count === 1
              ? t("git.changes.fileOne", { count: row.count })
              : t("git.changes.filesCount", { count: row.count })}
          </span>
        </div>
      );
    }

    if (row.kind === "empty") {
      return (
        <div
          key={row.key}
          style={{ height: `${rowHeight}px` }}
          className="pl-7 flex items-center text-[11px] text-[#787878]"
        >
          {row.label}
        </div>
      );
    }

    if (row.kind === "dir") {
      const indent = 20 + row.depth * 14;
      return (
        <div
          key={row.key}
          onClick={() => toggleTreeDir(row.dirKey)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            treeRef.current?.focus();
            const folderFiles = collectNodeFiles(row.node);
            const folderKeys = new Set(folderFiles.map(entryKey));
            setSelectedKeys(folderKeys);
            if (folderFiles.length > 0) setAnchorKey(entryKey(folderFiles[0]));
            openEntriesContextMenu(e.clientX, e.clientY, folderFiles, folderFiles[0], [
              {
                label: t("git.changes.selectAllIn", { name: row.node.name, count: row.node.fileCount }),
                icon: <CheckSquare size={13} strokeWidth={1.6} />,
                onClick: () => {
                  setSelectedKeys(folderKeys);
                  if (folderFiles.length > 0) setAnchorKey(entryKey(folderFiles[0]));
                },
              },
            ]);
          }}
          style={{ height: `${rowHeight}px`, paddingLeft: `${indent}px` }}
          title={row.node.path}
          className="pr-2 flex items-center gap-1 cursor-pointer hover:bg-[#EDF5FC] text-[12px] text-[#000000]"
        >
          <span className="text-[#6E6E6E] shrink-0">
            {row.isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
          <IdeaFolderIcon size={14} open={row.isOpen} className="shrink-0" />
          <span className="truncate">{row.node.name}</span>
          <span className="text-[11px] text-[#787878] shrink-0 ml-1">
            {row.node.fileCount === 1
              ? t("git.changes.fileOne", { count: row.node.fileCount })
              : t("git.changes.filesCount", { count: row.node.fileCount })}
          </span>
        </div>
      );
    }

    const fileOpts =
      row.indentPx !== undefined || row.hideDir
        ? { indentPx: row.indentPx, hideDir: row.hideDir }
        : undefined;
    return row.isConflict
      ? renderConflictRow(row.entry, fileOpts)
      : renderEntryRow(row.entry, fileOpts);
  };

  const effectiveScrollTop = Math.max(0, scrollTop - LIST_PAD_Y);
  const startIdx = Math.max(0, Math.floor(effectiveScrollTop / rowHeight) - OVERSCAN_ROWS);
  const endIdx = Math.min(
    flatRows.length,
    Math.ceil((effectiveScrollTop + viewportHeight) / rowHeight) + OVERSCAN_ROWS,
  );
  const visibleRows = flatRows.slice(startIdx, endIdx);

  return (
    <div ref={containerRef} className="h-full flex min-h-0 overflow-hidden bg-[#F2F2F2]">
      {/* 最左侧竖排经典 IntelliJ 工具条 */}
      <div className="w-[26px] border-r border-[#D1D1D1] flex flex-col items-center py-1 gap-1 shrink-0 bg-[#F2F2F2]">
        <button
          type="button"
          onClick={() => rootPath && void refreshStatus(rootPath)}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title={t("git.changes.refresh")}
        >
          <IdeaRefreshIcon size={14} blue />
        </button>
        <button
          type="button"
          onClick={() => msgInputRef.current?.focus()}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title={t("git.changes.commitShortcut")}
        >
          <IdeaGitCommitIcon size={15} />
        </button>
        <button
          type="button"
          onClick={() => {
            const trackedSel = selectedEntries.filter(
              (item) => !item.untracked && item.status !== "U",
            );
            if (trackedSel.length > 0) {
              setConfirmRollback(trackedSel);
            } else if (selectedEntries.length > 0) {
              setConfirmDelete(dedupeByPath(selectedEntries.filter((e) => e.status !== "D")));
            }
          }}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title={t("git.changes.rollbackSelected")}
        >
          <IdeaRollbackIcon size={14} />
        </button>
        <div className="w-[14px] h-[1px] bg-[#D1D1D1] my-0.5" />
        <button
          type="button"
          disabled={!rootPath || unstaged.length === 0 || busyAction !== null}
          onClick={() => {
            if (rootPath && unstaged.length > 0) {
              void stageFiles(
                rootPath,
                unstaged.map((f) => f.path),
              );
            }
          }}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] hover:text-[#000000] disabled:opacity-35 disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-[#595959] flex items-center justify-center"
          title={t("git.changes.stageAll")}
        >
          <Plus size={13} strokeWidth={1.7} />
        </button>
        <button
          type="button"
          disabled={!rootPath || staged.length === 0 || busyAction !== null}
          onClick={() => {
            if (rootPath && staged.length > 0) {
              void unstageFiles(
                rootPath,
                staged.map((f) => f.path),
              );
            }
          }}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] hover:text-[#000000] disabled:opacity-35 disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-[#595959] flex items-center justify-center"
          title={t("git.changes.unstageAll")}
        >
          <Minus size={13} strokeWidth={1.7} />
        </button>
        <div className="w-[14px] h-[1px] bg-[#D1D1D1] my-0.5" />
        <button
          type="button"
          disabled={!rootPath || busyAction !== null}
          onClick={() => rootPath && void remoteOp(rootPath, "fetch")}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent flex items-center justify-center"
          title={
            fetchShortcut
              ? `${t("git.panel.fetchTitle")} (${fetchShortcut})`
              : t("git.panel.fetchTitle")
          }
        >
          <IdeaGitFetchIcon
            size={14}
            className={busyAction === "Running Git Fetch..." ? "animate-pulse" : ""}
          />
        </button>
        <button
          type="button"
          disabled={!rootPath}
          onClick={() => setGitStashModalOpen(true)}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] hover:text-[#000000] disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent flex items-center justify-center"
          title={t("git.changes.stashTitle")}
        >
          <Archive size={13} strokeWidth={1.7} />
        </button>
        <div className="w-[14px] h-[1px] bg-[#D1D1D1] my-0.5" />
        <button
          type="button"
          onClick={() => setViewMode((v) => (v === "flat" ? "tree" : "flat"))}
          className={`w-[22px] h-[22px] rounded-[3px] flex items-center justify-center ${
            viewMode === "tree"
              ? "bg-[#DFDFDF] text-[#000000]"
              : "text-[#6E6E6E] hover:bg-[#DFDFDF]"
          }`}
          title={
            viewMode === "tree"
              ? t("git.changes.groupByDirActive")
              : t("git.changes.groupByDir")
          }
          aria-label={viewMode === "tree" ? t("git.changes.showFlat") : t("git.changes.groupByDir")}
          aria-pressed={viewMode === "tree"}
        >
          <FolderTree size={13} strokeWidth={1.7} />
        </button>
        {viewMode === "tree" && (
          <>
            <button
              type="button"
              disabled={allTreeDirKeys.length === 0}
              onClick={expandAllTreeDirs}
              className="w-[22px] h-[22px] rounded-[3px] text-[#6E6E6E] hover:bg-[#DFDFDF] disabled:opacity-35 disabled:cursor-default disabled:hover:bg-transparent flex items-center justify-center"
              title={t("git.changes.expandAll")}
              aria-label={t("git.changes.expandAll")}
            >
              <ChevronsUpDown size={13} strokeWidth={1.7} />
            </button>
            <button
              type="button"
              disabled={allTreeDirKeys.length === 0}
              onClick={collapseAllTreeDirs}
              className="w-[22px] h-[22px] rounded-[3px] text-[#6E6E6E] hover:bg-[#DFDFDF] disabled:opacity-35 disabled:cursor-default disabled:hover:bg-transparent flex items-center justify-center"
              title={t("git.changes.collapseAll")}
              aria-label={t("git.changes.collapseAll")}
            >
              <ChevronsDownUp size={13} strokeWidth={1.7} />
            </button>
          </>
        )}
      </div>

      {/* 左栏：Changes / Unversioned Files 分组树 + 底部 Commit 区域 */}
      <div
        ref={treeRef}
        style={{ width: `${leftWidth}px` }}
        tabIndex={0}
        onKeyDown={handleTreeKeyDown}
        className="idea-tree idea-tool-surface flex flex-col min-w-[180px] shrink-0 bg-[#FFFFFF] focus:outline-none overflow-hidden"
      >
        {/* Merging / Rebasing / Cherry-Picking / Reverting 状态横幅 */}
        {operationState !== "none" && (
          <div className="px-2 py-1.5 bg-[#FFF7E6] border-b border-[#E5C07B] text-[11.5px] shrink-0 space-y-1.5 select-none">
            <div className="flex items-center gap-1.5 text-[#8A5300] font-semibold">
              <AlertTriangle size={13} className="shrink-0 text-[#D97706]" strokeWidth={2} />
              <span className="truncate">
                {operationState === "merging"
                  ? t("git.changes.merging")
                  : operationState === "rebasing"
                    ? t("git.changes.rebasing")
                    : operationState === "cherry-picking"
                      ? t("git.changes.cherryPicking")
                      : t("git.changes.reverting")}
              </span>
              <span className="ml-auto text-[10.5px] font-normal text-[#785315] shrink-0">
                {conflictEntries.length > 0
                  ? t("git.changes.conflictsCount", { count: conflictEntries.length })
                  : t("common.ready")}
              </span>
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              <button
                type="button"
                disabled={!rootPath || conflictEntries.length > 0 || busyAction !== null}
                onClick={() => {
                  if (!rootPath) return;
                  if (operationState === "merging") {
                    void mergeAction(rootPath, "continue");
                  } else if (operationState === "rebasing") {
                    void rebaseAction(rootPath, "continue");
                  } else if (operationState === "cherry-picking") {
                    void cherryPickAction(rootPath, "continue");
                  } else {
                    void revertAction(rootPath, "continue");
                  }
                }}
                title={
                  conflictEntries.length > 0
                    ? t("git.changes.resolveBeforeContinue")
                    : t("git.changes.continueOp")
                }
                className="px-2 py-0.5 text-[11px] idea-btn-primary disabled:opacity-45"
              >
                {t("git.changes.continue")}
              </button>
              {operationState === "rebasing" && (
                <button
                  type="button"
                  disabled={!rootPath || busyAction !== null}
                  onClick={() => {
                    if (rootPath) void rebaseAction(rootPath, "skip");
                  }}
                  className="px-2 py-0.5 text-[11px] idea-btn-default disabled:opacity-45"
                  title={t("git.changes.skipTitle")}
                >
                  {t("git.changes.skip")}
                </button>
              )}
              <button
                type="button"
                disabled={!rootPath || busyAction !== null}
                onClick={() => {
                  if (!rootPath) return;
                  if (operationState === "merging") {
                    void mergeAction(rootPath, "abort");
                  } else if (operationState === "rebasing") {
                    void rebaseAction(rootPath, "abort");
                  } else if (operationState === "cherry-picking") {
                    void cherryPickAction(rootPath, "abort");
                  } else {
                    void revertAction(rootPath, "abort");
                  }
                }}
                className="px-2 py-0.5 text-[11px] rounded-[2px] border border-[#D98282] bg-white hover:bg-[#FDF2F2] text-[#B91C1C] disabled:opacity-45 ml-auto"
                title={t("git.changes.abortTitle")}
              >
                {t("git.changes.abort")}
              </button>
            </div>
          </div>
        )}

        <div
          ref={listScrollRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          className="flex-1 min-h-0 overflow-y-auto select-none"
          data-longpress
          onContextMenu={(e) => {
            if (e.defaultPrevented) return;
            e.preventDefault();
            e.stopPropagation();
            openContextMenu(e.clientX, e.clientY, [
              {
                label: t("git.changes.selectAll"),
                shortcut: "Ctrl+A",
                icon: <CheckSquare size={13} strokeWidth={1.6} />,
                disabled: visibleEntries.length === 0,
                onClick: () => {
                  setSelectedKeys(new Set(visibleEntries.map(entryKey)));
                  if (visibleEntries.length > 0) setAnchorKey(entryKey(visibleEntries[0]));
                },
              },
              { divider: true },
              {
                label: t("git.changes.refresh"),
                icon: <RefreshCw size={13} strokeWidth={1.6} />,
                disabled: !rootPath,
                onClick: () => {
                  if (rootPath) void refreshStatus(rootPath);
                },
              },
            ]);
          }}
        >
          <div style={{ height: `${totalHeight + LIST_PAD_Y * 2}px`, position: "relative" }}>
            <div
              style={{
                position: "absolute",
                top: `${LIST_PAD_Y + startIdx * rowHeight}px`,
                left: 0,
                right: 0,
              }}
            >
              {visibleRows.map(renderVirtualRow)}
            </div>
          </div>
        </div>

        {/* 多选提示条 */}
        {selectedEntries.length > 1 && (
          <div className="h-[20px] px-2 border-t border-[#E5E5E5] bg-[#F7F7F7] flex items-center justify-between text-[11px] text-[#595959] shrink-0 select-none">
            <span>{t("git.changes.selectedCount", { count: selectedEntries.length })}</span>
            <button
              type="button"
              onClick={() => {
                if (selectedChange) {
                  setSelectedKeys(new Set([entryKey(selectedChange)]));
                  setAnchorKey(entryKey(selectedChange));
                } else {
                  setSelectedKeys(new Set());
                }
              }}
              className="text-[#2675BF] hover:underline"
            >
              {t("git.changes.clear")}
            </button>
          </div>
        )}

        {/* 经典 Commit 框（独立状态隔离，打字不触发文件列表重渲染） */}
        <CommitBox rootPath={rootPath} inputRef={msgInputRef} />
      </div>

      {/* 拖拽条 */}
      <div
        onPointerDown={startResize}
        onDoubleClick={() => setLeftWidth(340)}
        className={`houxue-splitter-v ${draggingSplit ? "dragging" : ""}`}
        title={t("git.changes.resizeTitle")}
      />

      {/* 右栏：Diff 对比视图 */}
      <div className="flex-1 min-w-0 h-full overflow-hidden">
        <DiffViewer diff={selectedDiff} />
      </div>

      {/* Rollback 确认弹窗（支持单文件与多文件批量还原） */}
      {confirmRollback && confirmRollback.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center">
          <div className="w-[380px] max-w-[92vw] bg-[#F2F2F2] border border-[#C4C4C4] shadow-lg overflow-hidden text-[12px]">
            <div className="px-3 py-2 bg-[#F2F2F2] border-b border-[#D1D1D1] font-semibold text-[#000000]">
              {t("git.changes.rollbackTitle")}
            </div>
            <div className="p-4 bg-white">
              {confirmRollback.length === 1 ? (
                <p className="text-[#1D1D1D] mb-4 break-all">
                  {t("git.changes.rollbackSingle")}{" "}
                  <span className="font-semibold">{confirmRollback[0].path}</span>?{" "}
                  {t("git.changes.rollbackUndoHint")}
                </p>
              ) : (
                <div className="mb-4">
                  <p className="text-[#1D1D1D] mb-2">
                    {t("git.changes.rollbackMany", { count: confirmRollback.length })}
                  </p>
                  <div className="max-h-36 overflow-y-auto border border-[#D1D1D1] bg-[#F7F7F7] px-2 py-1 text-[11px] font-mono text-[#333333] space-y-0.5">
                    {confirmRollbackPreview?.shown.map((p) => (
                      <div key={p} className="truncate" title={p}>
                        {p}
                      </div>
                    ))}
                    {confirmRollbackPreview && confirmRollbackPreview.remaining > 0 && (
                      <div className="text-[#787878] italic pt-0.5">
                        {t("git.changes.moreFiles", { count: confirmRollbackPreview.remaining })}
                      </div>
                    )}
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmRollback(null)}
                  className="px-3 py-1 idea-btn-default"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const targets = confirmRollback;
                    setConfirmRollback(null);
                    await executeRollback(targets);
                  }}
                  className="px-3 py-1 idea-btn-primary"
                >
                  {t("git.changes.rollbackBtn")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete 确认弹窗（移动到回收站，支持单文件与多文件批量删除） */}
      {confirmDelete && confirmDelete.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center">
          <div className="w-[380px] max-w-[92vw] bg-[#F2F2F2] border border-[#C4C4C4] shadow-lg overflow-hidden text-[12px]">
            <div className="px-3 py-2 bg-[#F2F2F2] border-b border-[#D1D1D1] font-semibold text-[#000000]">
              {confirmDelete.length === 1
                ? t("git.changes.deleteFileTitle")
                : t("git.changes.deleteFilesTitle", { count: confirmDelete.length })}
            </div>
            <div className="p-4 bg-white">
              {confirmDelete.length === 1 ? (
                <p className="text-[#1D1D1D] mb-4 break-all">
                  {isMobile ? t("git.changes.deleteVerb") : t("git.changes.moveVerb")}{" "}
                  <span className="font-semibold">{confirmDelete[0].path}</span>{" "}
                  {isMobile ? t("git.changes.deletePermanent") : t("git.changes.deleteRecycle")}
                </p>
              ) : (
                <div className="mb-4">
                  <p className="text-[#1D1D1D] mb-2">
                    {isMobile ? t("git.changes.deleteVerb") : t("git.changes.moveVerb")}{" "}
                    <span className="font-semibold">
                      {t("git.changes.filesCount", { count: confirmDelete.length })}
                    </span>{" "}
                    {isMobile ? t("git.changes.deletePermanent") : t("git.changes.deleteRecycle")}
                  </p>
                  <div className="max-h-36 overflow-y-auto border border-[#D1D1D1] bg-[#F7F7F7] px-2 py-1 text-[11px] font-mono text-[#333333] space-y-0.5">
                    {confirmDeletePreview?.shown.map((p) => (
                      <div key={p} className="truncate" title={p}>
                        {p}
                      </div>
                    ))}
                    {confirmDeletePreview && confirmDeletePreview.remaining > 0 && (
                      <div className="text-[#787878] italic pt-0.5">
                        {t("git.changes.moreFiles", { count: confirmDeletePreview.remaining })}
                      </div>
                    )}
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(null)}
                  className="px-3 py-1 idea-btn-default"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const targets = confirmDelete;
                    setConfirmDelete(null);
                    await executeDelete(targets);
                  }}
                  className="px-3 py-1 idea-btn-primary"
                >
                  {t("common.delete")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
