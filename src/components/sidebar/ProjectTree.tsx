import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Minus,
  FilePlus,
  FolderPlus,
  Trash2,
  Pencil,
  Copy,
  Scissors,
  ClipboardPaste,
  FolderOpen,
  MoreVertical,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import type { FileNode, GitFileStatusKind } from "../../types/models";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { openContextMenu, type ContextMenuItem } from "../../stores/contextMenuStore";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useCompactViewport, useNarrowViewport } from "../../hooks/useNarrowViewport";
import { usePlatform } from "../../hooks/usePlatform";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { dirname, isPathInside, isSamePath } from "../../utils/pathUtils";
import {
  FileTypeIcon,
  gitStatusTextClass,
  isIgnoredDirName,
} from "../../utils/fileIcons";
import {
  IdeaFolderIcon,
  IdeaLocateIcon,
  IdeaRefreshIcon,
} from "../icons/IdeaIcons";

interface InlineEditState {
  mode: "new-file" | "new-dir" | "rename";
  parentDir: string;
  targetPath?: string;
  value: string;
}

interface TreeClipboard {
  mode: "copy" | "cut";
  path: string;
  name: string;
  isDir: boolean;
}

interface DragState {
  srcPath: string;
  srcName: string;
  srcIsDir: boolean;
  srcParent: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  dropTargetDir: string | null;
}

const DRAG_THRESHOLD_PX = 5;
const HOVER_EXPAND_MS = 600;

type FlatTreeRow =
  | {
      kind: "root";
      path: string;
      depth: number;
      isDir: true;
      parentDir: null;
      node: null;
    }
  | {
      kind: "node";
      path: string;
      depth: number;
      isDir: boolean;
      parentDir: string;
      node: FileNode;
    }
  | {
      kind: "inline-new";
      path: string;
      depth: number;
      parentDir: string;
      mode: "new-file" | "new-dir";
    };

const ROW_HEIGHT = 22;
const OVERSCAN_ROWS = 16;

function renderHighlightedName(name: string, query: string): React.ReactNode {
  if (!query) return name;
  const idx = name.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return name;
  return (
    <>
      {name.slice(0, idx)}
      <mark className="bg-[#FFE58F] text-[#000000] rounded-[1px]">
        {name.slice(idx, idx + query.length)}
      </mark>
      {name.slice(idx + query.length)}
    </>
  );
}

export function ProjectTree() {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const t = useT();
  const projectName = useWorkspaceStore((s) => s.projectName);
  const expandedDirs = useWorkspaceStore((s) => s.expandedDirs);
  const dirChildren = useWorkspaceStore((s) => s.dirChildren);
  const selectedPath = useWorkspaceStore((s) => s.selectedPath);
  const toggleDir = useWorkspaceStore((s) => s.toggleDir);
  const expandDir = useWorkspaceStore((s) => s.expandDir);
  const collapseAllDirs = useWorkspaceStore((s) => s.collapseAllDirs);
  const expandLoadedDirs = useWorkspaceStore((s) => s.expandLoadedDirs);
  const refreshExpandedDirs = useWorkspaceStore((s) => s.refreshExpandedDirs);
  const refreshDir = useWorkspaceStore((s) => s.refreshDir);
  const setSelectedPath = useWorkspaceStore((s) => s.setSelectedPath);
  const revealPathInTree = useWorkspaceStore((s) => s.revealPathInTree);

  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const openFile = useEditorStore((s) => s.openFile);
  const renameTabPath = useEditorStore((s) => s.renameTabPath);
  const removeTabsUnderPath = useEditorStore((s) => s.removeTabsUnderPath);

  const setLeftOpen = useUiStore((s) => s.setLeftOpen);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);
  const pushToast = useUiStore((s) => s.pushToast);
  const { isMobile } = usePlatform();
  const isCompact = useCompactViewport();
  const isNarrow = useNarrowViewport();

  const staged = useGitStore((s) => s.staged);
  const unstaged = useGitStore((s) => s.unstaged);

  const [inlineEdit, setInlineEdit] = useState<InlineEditState | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<FileNode | null>(null);
  const [speedSearch, setSpeedSearch] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(500);
  const [clipboard, setClipboard] = useState<TreeClipboard | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);

  const treeScrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressNextClickRef = useRef(false);
  const hoverExpandTimerRef = useRef<number | null>(null);
  const hoverExpandDirRef = useRef<string | null>(null);

  useEffect(() => {
    setClipboard(null);
    dragRef.current = null;
    setDragState(null);
  }, [rootPath]);

  useEffect(() => {
    const onEscape = () => {
      setInlineEdit(null);
      setDeleteConfirm(null);
      setSpeedSearch("");
      setClipboard((prev) => (prev?.mode === "cut" ? null : prev));
      if (dragRef.current) {
        dragRef.current = null;
        setDragState(null);
      }
    };
    window.addEventListener("houxue:escape", onEscape);
    return () => window.removeEventListener("houxue:escape", onEscape);
  }, []);

  // Measure scroll viewport height for virtualization
  useEffect(() => {
    const el = treeScrollRef.current;
    if (!el) return;
    const update = () => setViewportHeight(el.clientHeight || 500);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const statusByRel = useMemo(() => {
    const map = new Map<string, { status: GitFileStatusKind; untracked?: boolean }>();
    for (const f of staged) {
      map.set(f.path.replace(/\\/g, "/"), { status: f.status, untracked: false });
    }
    for (const f of unstaged) {
      map.set(f.path.replace(/\\/g, "/"), { status: f.status, untracked: f.untracked });
    }
    return map;
  }, [staged, unstaged]);

  // Flatten visible tree rows for O(1) virtualized rendering & keyboard navigation
  const flatRows = useMemo<FlatTreeRow[]>(() => {
    if (!rootPath) return [];
    const rows: FlatTreeRow[] = [
      { kind: "root", path: rootPath, depth: 0, isDir: true, parentDir: null, node: null },
    ];

    const walk = (dirPath: string, depth: number) => {
      if (!expandedDirs[dirPath]) return;
      if (
        inlineEdit &&
        (inlineEdit.mode === "new-file" || inlineEdit.mode === "new-dir") &&
        inlineEdit.parentDir.toLowerCase() === dirPath.toLowerCase()
      ) {
        rows.push({
          kind: "inline-new",
          path: `__inline_new__:${dirPath}`,
          depth,
          parentDir: dirPath,
          mode: inlineEdit.mode,
        });
      }
      const children = dirChildren[dirPath] ?? [];
      for (const child of children) {
        rows.push({
          kind: "node",
          path: child.path,
          depth,
          isDir: child.isDir,
          parentDir: dirPath,
          node: child,
        });
        if (child.isDir && expandedDirs[child.path]) {
          walk(child.path, depth + 1);
        }
      }
    };

    walk(rootPath, 1);
    return rows;
  }, [rootPath, expandedDirs, dirChildren, inlineEdit]);

  // Speed search matching row indices
  const speedMatches = useMemo(() => {
    const q = speedSearch.trim().toLowerCase();
    if (!q) return [];
    const matched: number[] = [];
    flatRows.forEach((row, idx) => {
      if (row.kind === "node" && row.node.name.toLowerCase().includes(q)) {
        matched.push(idx);
      } else if (row.kind === "root" && projectName.toLowerCase().includes(q)) {
        matched.push(idx);
      }
    });
    return matched;
  }, [flatRows, speedSearch, projectName]);

  const scrollToRowIndex = (idx: number) => {
    const el = treeScrollRef.current;
    if (!el || idx < 0) return;
    const rowTop = idx * ROW_HEIGHT;
    const rowBottom = rowTop + ROW_HEIGHT;
    if (rowTop < el.scrollTop) {
      el.scrollTop = rowTop;
      setScrollTop(rowTop);
    } else if (rowBottom > el.scrollTop + el.clientHeight) {
      const next = Math.max(0, rowBottom - el.clientHeight);
      el.scrollTop = next;
      setScrollTop(next);
    }
  };

  const selectAndScrollTo = (path: string) => {
    setSelectedPath(path);
    const idx = flatRows.findIndex(
      (r) => r.kind !== "inline-new" && r.path.toLowerCase() === path.toLowerCase(),
    );
    if (idx >= 0) scrollToRowIndex(idx);
  };

  // Scroll selected path into view when revealPathInTree updates selectedPath
  useEffect(() => {
    if (!selectedPath) return;
    const idx = flatRows.findIndex(
      (r) => r.kind !== "inline-new" && r.path.toLowerCase() === selectedPath.toLowerCase(),
    );
    if (idx >= 0) scrollToRowIndex(idx);
  }, [selectedPath, flatRows]);

  const performMove = async (srcPath: string, srcName: string, destDir: string): Promise<boolean> => {
    if (!rootPath) return false;
    if (isSamePath(srcPath, rootPath)) return false;
    const srcParent = dirname(srcPath);
    if (isSamePath(srcParent, destDir)) return false;
    if (isSamePath(srcPath, destDir) || isPathInside(srcPath, destDir)) {
      pushToast("warning", t("tree.status.cannotMoveIntoSelf"));
      return false;
    }
    try {
      const nextPath = await backend.moveEntry(srcPath, destDir);
      renameTabPath(srcPath, nextPath);
      await expandDir(destDir);
      await refreshDir(destDir);
      if (!isSamePath(srcParent, destDir)) {
        await refreshDir(srcParent);
      }
      setSelectedPath(nextPath);
      await useGitStore.getState().refreshStatus(rootPath);
      setStatusMessage(t("tree.status.moved", { name: srcName }));
      return true;
    } catch (err) {
      const msg = String(err);
      pushToast("error", t("tree.status.moveFailed", { error: msg }));
      setStatusMessage(t("tree.status.moveFailed", { error: msg }));
      return false;
    }
  };

  const pasteIntoDir = async (destDir: string) => {
    if (!clipboard || !rootPath) return;
    const item = clipboard;
    if (item.isDir && (isSamePath(item.path, destDir) || isPathInside(item.path, destDir))) {
      pushToast(
        "warning",
        t("tree.status.cannotPasteIntoSelf", {
          action: item.mode === "cut" ? t("tree.status.moveVerb") : t("tree.status.copyVerb"),
        }),
      );
      return;
    }

    if (item.mode === "cut") {
      if (isSamePath(dirname(item.path), destDir)) {
        setClipboard(null);
        return;
      }
      const ok = await performMove(item.path, item.name, destDir);
      if (ok) {
        setClipboard(null);
      } else {
        const kind = await backend.pathKind(item.path).catch(() => "missing" as const);
        if (kind === "missing") setClipboard(null);
      }
      return;
    }

    try {
      const nextPath = await backend.copyEntry(item.path, destDir);
      await expandDir(destDir);
      await refreshDir(destDir);
      setSelectedPath(nextPath);
      await useGitStore.getState().refreshStatus(rootPath);
      setStatusMessage(t("tree.status.copied", { name: item.name }));
    } catch (err) {
      const msg = String(err);
      pushToast("error", t("tree.status.copyFailed", { error: msg }));
      setStatusMessage(t("tree.status.copyFailed", { error: msg }));
      const kind = await backend.pathKind(item.path).catch(() => "missing" as const);
      if (kind === "missing") setClipboard(null);
    }
  };

  const performMoveRef = useRef(performMove);
  performMoveRef.current = performMove;
  const flatRowsRef = useRef(flatRows);
  flatRowsRef.current = flatRows;

  // Pointer-based drag-and-drop move (avoids Tauri WebView2 HTML5 dragDropEnabled conflicts)
  useEffect(() => {
    const clearHoverExpand = () => {
      if (hoverExpandTimerRef.current !== null) {
        window.clearTimeout(hoverExpandTimerRef.current);
        hoverExpandTimerRef.current = null;
      }
      hoverExpandDirRef.current = null;
    };

    const resolveDropTarget = (clientX: number, clientY: number, cur: DragState): string | null => {
      const el = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-tree-path]");
      if (!el) return null;
      const hitPath = el.dataset.treePath;
      if (!hitPath) return null;

      const hitRow = flatRowsRef.current.find(
        (r) => r.kind !== "inline-new" && isSamePath(r.path, hitPath),
      );
      if (!hitRow || hitRow.kind === "inline-new") return null;

      const candidateDir = hitRow.isDir ? hitRow.path : hitRow.parentDir;
      if (!candidateDir) return null;
      if (isSamePath(candidateDir, cur.srcParent)) return null;
      if (
        cur.srcIsDir &&
        (isSamePath(cur.srcPath, candidateDir) || isPathInside(cur.srcPath, candidateDir))
      ) {
        return null;
      }
      return candidateDir;
    };

    const onPointerMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;

      const dx = e.clientX - cur.startX;
      const dy = e.clientY - cur.startY;
      let active = cur.active;
      if (!active && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        active = true;
        suppressNextClickRef.current = true;
      }
      if (!active) return;

      // Auto-scroll tree viewport when dragging near top/bottom edge
      const scrollEl = treeScrollRef.current;
      if (scrollEl) {
        const rect = scrollEl.getBoundingClientRect();
        if (e.clientY < rect.top + 26 && scrollEl.scrollTop > 0) {
          scrollEl.scrollTop = Math.max(0, scrollEl.scrollTop - 10);
          setScrollTop(scrollEl.scrollTop);
        } else if (e.clientY > rect.bottom - 26) {
          scrollEl.scrollTop += 10;
          setScrollTop(scrollEl.scrollTop);
        }
      }

      const dropTargetDir = resolveDropTarget(e.clientX, e.clientY, cur);
      const next: DragState = {
        ...cur,
        active,
        x: e.clientX,
        y: e.clientY,
        dropTargetDir,
      };
      dragRef.current = next;
      setDragState(next);

      // Hover-to-expand collapsed directory after 600ms
      const expanded = useWorkspaceStore.getState().expandedDirs;
      if (dropTargetDir && !expanded[dropTargetDir]) {
        if (!hoverExpandDirRef.current || !isSamePath(hoverExpandDirRef.current, dropTargetDir)) {
          clearHoverExpand();
          hoverExpandDirRef.current = dropTargetDir;
          hoverExpandTimerRef.current = window.setTimeout(() => {
            void useWorkspaceStore.getState().expandDir(dropTargetDir);
            hoverExpandTimerRef.current = null;
          }, HOVER_EXPAND_MS);
        }
      } else {
        clearHoverExpand();
      }
    };

    const finishDrag = (commit: boolean) => {
      const cur = dragRef.current;
      clearHoverExpand();
      if (!cur) return;
      dragRef.current = null;
      setDragState(null);
      if (cur.active) {
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
        if (commit && cur.dropTargetDir) {
          void performMoveRef.current(cur.srcPath, cur.srcName, cur.dropTargetDir);
        }
      }
    };

    const onPointerUp = () => finishDrag(true);
    const onPointerCancel = () => finishDrag(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dragRef.current) {
        e.preventDefault();
        finishDrag(false);
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearHoverExpand();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const showTreeContextMenu = (x: number, y: number, node: FileNode | null) => {
    if (!rootPath) return;
    const targetDir = node
      ? node.isDir
        ? node.path
        : node.path.replace(/[\\/][^\\/]+$/, "")
      : rootPath;
    const fullPath = node?.path ?? rootPath;
    const relPath = node?.relativePath ?? ".";
    const fileName = node?.name ?? projectName;

    const items: ContextMenuItem[] = [];

    if (node && !node.isDir) {
      items.push({
        label: t("tree.ctx.open"),
        icon: <FolderOpen size={13} strokeWidth={1.6} />,
        onClick: () => void openFile(node.path, rootPath),
      });
      items.push({ divider: true });
    }

    items.push({
      label: t("tree.ctx.new"),
      icon: <FilePlus size={13} strokeWidth={1.6} />,
      children: [
        {
          label: t("tree.ctx.file"),
          icon: <FilePlus size={13} strokeWidth={1.6} />,
          onClick: async () => {
            await expandDir(targetDir);
            setInlineEdit({ mode: "new-file", parentDir: targetDir, value: "" });
          },
        },
        {
          label: t("tree.ctx.directory"),
          icon: <FolderPlus size={13} strokeWidth={1.6} />,
          onClick: async () => {
            await expandDir(targetDir);
            setInlineEdit({ mode: "new-dir", parentDir: targetDir, value: "" });
          },
        },
      ],
    });

    if (node) {
      items.push(
        { divider: true },
        {
          label: t("tree.ctx.cut"),
          shortcut: "Ctrl+X",
          icon: <Scissors size={13} strokeWidth={1.6} />,
          onClick: () => {
            setClipboard({ mode: "cut", path: node.path, name: node.name, isDir: node.isDir });
            setStatusMessage(t("tree.status.cut", { name: node.name }));
          },
        },
        {
          label: t("tree.ctx.copy"),
          shortcut: "Ctrl+C",
          icon: <Copy size={13} strokeWidth={1.6} />,
          onClick: () => {
            setClipboard({ mode: "copy", path: node.path, name: node.name, isDir: node.isDir });
            setStatusMessage(t("tree.status.copied", { name: node.name }));
          },
        },
        {
          label: t("tree.ctx.paste"),
          shortcut: "Ctrl+V",
          disabled: !clipboard,
          icon: <ClipboardPaste size={13} strokeWidth={1.6} />,
          onClick: () => void pasteIntoDir(targetDir),
        },
        { divider: true },
        {
          label: t("tree.ctx.rename"),
          shortcut: "F2",
          icon: <Pencil size={13} strokeWidth={1.6} />,
          onClick: () => {
            setInlineEdit({
              mode: "rename",
              parentDir: node.path.replace(/[\\/][^\\/]+$/, ""),
              targetPath: node.path,
              value: node.name,
            });
          },
        },
        {
          label: t("tree.ctx.delete"),
          shortcut: "Del",
          danger: true,
          icon: <Trash2 size={13} strokeWidth={1.6} />,
          onClick: () => setDeleteConfirm(node),
        },
      );
    } else {
      items.push(
        { divider: true },
        {
          label: t("tree.ctx.paste"),
          shortcut: "Ctrl+V",
          disabled: !clipboard,
          icon: <ClipboardPaste size={13} strokeWidth={1.6} />,
          onClick: () => void pasteIntoDir(rootPath),
        },
      );
    }

    items.push(
      { divider: true },
      {
        label: t("tree.ctx.copyPathRef"),
        icon: <Copy size={13} strokeWidth={1.6} />,
        children: [
          {
            label: t("tree.ctx.absolutePath"),
            onClick: () => {
              void navigator.clipboard?.writeText(fullPath);
              setStatusMessage(t("status.copiedPath", { path: fullPath }));
            },
          },
          {
            label: t("tree.ctx.relativePath"),
            onClick: () => {
              void navigator.clipboard?.writeText(relPath);
              setStatusMessage(t("status.copiedRelativePath", { path: relPath }));
            },
          },
          {
            label: t("tree.ctx.fileName"),
            onClick: () => {
              void navigator.clipboard?.writeText(fileName);
              setStatusMessage(t("tree.status.copiedName", { name: fileName }));
            },
          },
        ],
      },
      ...(isMobile
        ? []
        : [
            {
              label: t("tree.ctx.openInExplorer"),
              icon: <FolderOpen size={13} strokeWidth={1.6} />,
              onClick: () => void backend.revealInExplorer(fullPath),
            },
          ]),
      {
        label: t("tree.reload"),
        icon: <RefreshCw size={13} strokeWidth={1.6} />,
        onClick: () => void refreshExpandedDirs(),
      },
    );

    openContextMenu(x, y, items);
  };

  const submitInlineEdit = async () => {
    if (!inlineEdit || !rootPath) return;
    const trimmed = inlineEdit.value.trim();
    if (!trimmed) {
      setInlineEdit(null);
      return;
    }
    try {
      if (inlineEdit.mode === "rename" && inlineEdit.targetPath) {
        const nextPath = await backend.renameEntry(inlineEdit.targetPath, trimmed);
        renameTabPath(inlineEdit.targetPath, nextPath);
        await refreshDir(inlineEdit.parentDir);
        setSelectedPath(nextPath);
      } else {
        const isDir = inlineEdit.mode === "new-dir";
        const created = await backend.createEntry(inlineEdit.parentDir, trimmed, isDir);
        await refreshDir(inlineEdit.parentDir);
        setSelectedPath(created);
        if (!isDir) {
          await openFile(created, rootPath);
        }
      }
      await useGitStore.getState().refreshStatus(rootPath);
    } catch (err) {
      setStatusMessage(t("tree.status.opFailed", { error: String(err) }));
    } finally {
      setInlineEdit(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteConfirm || !rootPath) return;
    const target = deleteConfirm;
    setDeleteConfirm(null);
    try {
      await backend.trashEntry(target.path);
      removeTabsUnderPath(target.path);
      const parent = target.path.replace(/[\\/][^\\/]+$/, "");
      await refreshDir(parent);
      await useGitStore.getState().refreshStatus(rootPath);
      setStatusMessage(
        isMobile
          ? t("tree.status.deleted", { name: target.name })
          : t("tree.status.trashed", { name: target.name }),
      );
    } catch (err) {
      setStatusMessage(t("tree.status.deleteFailed", { error: String(err) }));
    }
  };

  const jumpToSpeedMatch = (nextQuery: string) => {
    const q = nextQuery.trim().toLowerCase();
    if (!q) return;
    const foundIdx = flatRows.findIndex(
      (r) =>
        (r.kind === "node" && r.node.name.toLowerCase().includes(q)) ||
        (r.kind === "root" && projectName.toLowerCase().includes(q)),
    );
    if (foundIdx >= 0) {
      const row = flatRows[foundIdx];
      if (row.kind !== "inline-new") {
        setSelectedPath(row.path);
        scrollToRowIndex(foundIdx);
      }
    }
  };

  const handleTreeKeyDown = (e: React.KeyboardEvent) => {
    if (deleteConfirm) {
      if (e.key === "Escape") {
        e.preventDefault();
        setDeleteConfirm(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        void confirmDelete();
      }
      return;
    }
    if (!rootPath || inlineEdit) return;
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl &&
      (targetEl.tagName === "INPUT" ||
        targetEl.tagName === "TEXTAREA" ||
        targetEl.isContentEditable)
    ) {
      return;
    }

    // Clear cut clipboard on Escape when speed search is inactive
    if (!speedSearch && clipboard?.mode === "cut" && e.key === "Escape") {
      e.preventDefault();
      setClipboard(null);
      setStatusMessage(t("tree.status.cutCancelled"));
      return;
    }

    // In-tree Copy / Cut / Paste (scoped to ProjectTree focus)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
      const lowerKey = e.key.toLowerCase();
      if (lowerKey === "c" || lowerKey === "x" || lowerKey === "v") {
        const navRows = flatRows.filter(
          (r): r is Exclude<FlatTreeRow, { kind: "inline-new" }> => r.kind !== "inline-new",
        );
        const curIdx = selectedPath
          ? navRows.findIndex((it) => isSamePath(it.path, selectedPath))
          : -1;
        const curRow = curIdx >= 0 ? navRows[curIdx] : navRows[0];
        if (!curRow) return;

        if (lowerKey === "c" || lowerKey === "x") {
          if (curRow.kind === "node") {
            e.preventDefault();
            e.stopPropagation();
            const mode = lowerKey === "x" ? "cut" : "copy";
            setClipboard({
              mode,
              path: curRow.node.path,
              name: curRow.node.name,
              isDir: curRow.node.isDir,
            });
            setStatusMessage(
              t(mode === "cut" ? "tree.status.cut" : "tree.status.copied", {
                name: curRow.node.name,
              }),
            );
          }
          return;
        }
        if (lowerKey === "v" && clipboard) {
          e.preventDefault();
          e.stopPropagation();
          const destDir = curRow.isDir ? curRow.path : (curRow.parentDir ?? rootPath);
          void pasteIntoDir(destDir);
          return;
        }
      }
    }

    // Speed Search typing (IntelliJ style: focus tree and type to locate)
    if (speedSearch && e.key === "Escape") {
      e.preventDefault();
      setSpeedSearch("");
      return;
    }
    if (speedSearch && e.key === "Backspace") {
      e.preventDefault();
      const next = speedSearch.slice(0, -1);
      setSpeedSearch(next);
      jumpToSpeedMatch(next);
      return;
    }
    if (
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      e.key.length === 1 &&
      /[a-zA-Z0-9._\-\u4e00-\u9fa5]/.test(e.key)
    ) {
      e.preventDefault();
      const next = speedSearch + e.key;
      setSpeedSearch(next);
      jumpToSpeedMatch(next);
      return;
    }

    const navigable = flatRows.filter(
      (r): r is Exclude<FlatTreeRow, { kind: "inline-new" }> => r.kind !== "inline-new",
    );
    if (navigable.length === 0) return;

    const currentIdx = selectedPath
      ? navigable.findIndex((it) => it.path.toLowerCase() === selectedPath.toLowerCase())
      : -1;
    const current = currentIdx >= 0 ? navigable[currentIdx] : navigable[0];

    // If speed search is active, Up/Down cycles through matching nodes
    if (speedSearch && speedMatches.length > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const curFlatIdx = flatRows.findIndex(
        (r) => r.kind !== "inline-new" && r.path.toLowerCase() === (selectedPath ?? "").toLowerCase(),
      );
      const posInMatches = speedMatches.indexOf(curFlatIdx);
      const nextPos =
        e.key === "ArrowDown"
          ? (posInMatches + 1) % speedMatches.length
          : (posInMatches - 1 + speedMatches.length) % speedMatches.length;
      const targetRow = flatRows[speedMatches[nextPos]];
      if (targetRow && targetRow.kind !== "inline-new") {
        setSelectedPath(targetRow.path);
        scrollToRowIndex(speedMatches[nextPos]);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = navigable[Math.min(navigable.length - 1, currentIdx < 0 ? 0 : currentIdx + 1)];
      if (next) selectAndScrollTo(next.path);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = navigable[Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1)];
      if (prev) selectAndScrollTo(prev.path);
      return;
    }
    if (e.key === "Home") {
      e.preventDefault();
      selectAndScrollTo(navigable[0].path);
      return;
    }
    if (e.key === "End") {
      e.preventDefault();
      selectAndScrollTo(navigable[navigable.length - 1].path);
      return;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      if (current.isDir) {
        if (!expandedDirs[current.path]) {
          void expandDir(current.path);
        } else {
          const children = dirChildren[current.path] ?? [];
          if (children.length > 0) selectAndScrollTo(children[0].path);
        }
      }
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (current.isDir && expandedDirs[current.path]) {
        void toggleDir(current.path);
      } else if (current.parentDir) {
        selectAndScrollTo(current.parentDir);
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      setSpeedSearch("");
      if (current.isDir) {
        void toggleDir(current.path);
      } else {
        void openFile(current.path, rootPath);
      }
      return;
    }
    if (e.key === "F2" && current.path !== rootPath) {
      e.preventDefault();
      const name = current.path.split(/[\\/]/).pop() || "";
      const parentDir = current.path.replace(/[\\/][^\\/]+$/, "");
      setInlineEdit({ mode: "rename", parentDir, targetPath: current.path, value: name });
      return;
    }
    if (e.key === "Delete" && current.path !== rootPath && current.node) {
      e.preventDefault();
      setDeleteConfirm(current.node);
    }
  };

  // Virtualized slice computation
  const totalHeight = flatRows.length * ROW_HEIGHT;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
  const endIdx = Math.min(
    flatRows.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN_ROWS,
  );
  const visibleRows = flatRows.slice(startIdx, endIdx);

  return (
    <div
      tabIndex={0}
      onKeyDown={handleTreeKeyDown}
      className="idea-tree h-full flex flex-col bg-[#FFFFFF] focus:outline-none select-none relative"
    >
      {/* 顶部栏 Project ▾ + 经典 IntelliJ 操作图标 */}
      <div
        className={`${
          isCompact ? "h-[38px] px-2" : "h-[26px] px-1"
        } bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between gap-0.5 shrink-0 overflow-hidden`}
      >
        <div
          className={`flex items-center gap-1 min-w-0 whitespace-nowrap ${
            isCompact ? "text-[13px]" : "text-[12px]"
          } font-medium text-[#000000]`}
          title={t("tree.title")}
        >
          <IdeaFolderIcon size={isCompact ? 16 : 14} className="shrink-0" />
          <span className="whitespace-nowrap truncate">{t("tree.title")}</span>
          <ChevronDown size={11} className="text-[#6E6E6E] shrink-0" />
        </div>
        <div className={`flex items-center ${isCompact ? "gap-1" : "gap-0"} text-[#6E6E6E] shrink-0`}>
          <button
            type="button"
            onClick={() => {
              if (activeTabPath) void revealPathInTree(activeTabPath);
            }}
            className={`${
              isCompact ? "w-[32px] h-[32px]" : "w-[18px] h-[20px]"
            } shrink-0 rounded-[3px] hover:bg-[#DFDFDF] active:bg-[#DFDFDF] flex items-center justify-center`}
            title={t("tree.selectOpened")}
          >
            <IdeaLocateIcon size={isCompact ? 16 : 13} />
          </button>
          <button
            type="button"
            onClick={() => void expandLoadedDirs()}
            className={`${
              isCompact ? "w-[32px] h-[32px]" : "w-[18px] h-[20px]"
            } shrink-0 rounded-[3px] hover:bg-[#DFDFDF] active:bg-[#DFDFDF] flex items-center justify-center`}
            title={t("tree.expandAll")}
          >
            <ChevronsUpDown size={isCompact ? 16 : 13} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={collapseAllDirs}
            className={`${
              isCompact ? "w-[32px] h-[32px]" : "w-[18px] h-[20px]"
            } shrink-0 rounded-[3px] hover:bg-[#DFDFDF] active:bg-[#DFDFDF] flex items-center justify-center`}
            title={t("tree.collapseAll")}
          >
            <ChevronsDownUp size={isCompact ? 16 : 13} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => void refreshExpandedDirs()}
            className={`${
              isCompact ? "w-[32px] h-[32px]" : "w-[18px] h-[20px]"
            } shrink-0 rounded-[3px] hover:bg-[#DFDFDF] active:bg-[#DFDFDF] flex items-center justify-center`}
            title={t("tree.reload")}
          >
            <IdeaRefreshIcon size={isCompact ? 16 : 13} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (rootPath) {
                setInlineEdit({ mode: "new-file", parentDir: rootPath, value: "" });
              }
            }}
            className={`${
              isCompact ? "w-[32px] h-[32px]" : "w-[18px] h-[20px]"
            } shrink-0 rounded-[3px] hover:bg-[#DFDFDF] active:bg-[#DFDFDF] flex items-center justify-center`}
            title={t("tree.newFile")}
          >
            <FilePlus size={isCompact ? 16 : 13} strokeWidth={1.6} />
          </button>
          {!isCompact && (
            <button
              type="button"
              onClick={() => setLeftOpen(false)}
              className="w-[18px] h-[20px] shrink-0 rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
              title={t("tree.hide")}
            >
              <Minus size={13} strokeWidth={1.6} />
            </button>
          )}
        </div>
      </div>

      {/* IntelliJ Speed Search 悬浮条（聚焦树直接打字即触发） */}
      {speedSearch && (
        <div className="px-2 py-1 bg-[#FFFBEB] border-b border-[#FDE68A] flex items-center gap-1.5 text-[11px] shrink-0">
          <Search size={11} className="text-[#92400E] shrink-0" />
          <span className="font-mono text-[#000000] truncate flex-1">{speedSearch}</span>
          <span className="text-[10px] text-[#92400E] font-mono shrink-0">
            {speedMatches.length === 1
              ? t("tree.hitsOne", { count: speedMatches.length })
              : t("tree.hitsMany", { count: speedMatches.length })}
          </span>
          <button
            type="button"
            onClick={() => setSpeedSearch("")}
            className="p-0.5 rounded hover:bg-black/10 text-[#92400E]"
            title={t("tree.clearSpeedSearch")}
          >
            <X size={11} />
          </button>
        </div>
      )}

      {/* 虚拟化树内容区 */}
      <div
        ref={treeScrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="idea-tool-surface flex-1 overflow-y-auto overflow-x-hidden py-0.5 bg-[#FFFFFF]"
      >
        {!rootPath ? (
          <div className="p-4 text-center text-[#787878] text-[12px]">
            <p className="mb-2">{t("tree.noProject")}</p>
            <button
              type="button"
              onClick={async () => {
                // The Android system picker hands back a content:// URI that no
                // workspace fs command can address, so mobile opens the in-app
                // workspace browser instead (same entry as File -> Open...).
                if (isMobile) {
                  useUiStore.getState().setWorkspacePickerOpen(true);
                  return;
                }
                const chosen = await backend.pickFolder();
                if (chosen) {
                  await useWorkspaceStore.getState().openWorkspace(chosen);
                }
              }}
              className="px-3 py-1 idea-btn-primary text-[12px]"
            >
              {isMobile ? t("tree.openWorkspace") : t("tree.openFolder")}
            </button>
          </div>
        ) : (
          <div style={{ height: `${totalHeight}px`, position: "relative" }}>
            <div
              style={{
                position: "absolute",
                top: `${startIdx * ROW_HEIGHT}px`,
                left: 0,
                right: 0,
              }}
            >
              {visibleRows.map((row) => {
                if (row.kind === "inline-new" && inlineEdit) {
                  return (
                    <div
                      key={row.path}
                      style={{
                        height: `${ROW_HEIGHT}px`,
                        paddingLeft: `${row.depth * 14 + 10}px`,
                      }}
                      className="flex items-center gap-1.5 pr-2"
                    >
                      <FileTypeIcon
                        name={inlineEdit.value || "new"}
                        isDir={row.mode === "new-dir"}
                        size={15}
                      />
                      <input
                        autoFocus
                        value={inlineEdit.value}
                        onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                        onBlur={() => void submitInlineEdit()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void submitInlineEdit();
                          if (e.key === "Escape") setInlineEdit(null);
                        }}
                        placeholder={
                          row.mode === "new-dir"
                            ? t("tree.newFolderPlaceholder")
                            : t("tree.newFilePlaceholder")
                        }
                        className="flex-1 min-w-0 h-[18px] px-1 text-[12px] bg-white border border-[#4F9EE3] rounded-[2px] focus:outline-none"
                      />
                    </div>
                  );
                }

                if (row.kind === "root") {
                  const isSelected = selectedPath === rootPath;
                  const isDropTarget =
                    Boolean(dragState?.active && dragState.dropTargetDir) &&
                    isSamePath(dragState!.dropTargetDir!, rootPath);
                  return (
                    <div
                      key={row.path}
                      data-tree-path={row.path}
                      data-longpress
                      style={{ height: `${ROW_HEIGHT}px` }}
                      onClick={() => {
                        if (suppressNextClickRef.current) return;
                        setSelectedPath(rootPath);
                        void toggleDir(rootPath);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedPath(rootPath);
                        showTreeContextMenu(e.clientX, e.clientY, null);
                      }}
                      className={`idea-tree-row px-1.5 flex items-center gap-1 cursor-pointer text-[12px] ${
                        isDropTarget
                          ? "bg-[#D4E7FB] ring-1 ring-inset ring-[#3574F0]"
                          : isSelected
                            ? "selected"
                            : "hover:bg-[#EDF5FC]"
                      }`}
                    >
                      <span className="w-3.5 h-3.5 flex items-center justify-center text-[#6E6E6E]">
                        {expandedDirs[rootPath] ? (
                          <ChevronDown size={12} strokeWidth={1.6} />
                        ) : (
                          <ChevronRight size={12} strokeWidth={1.6} />
                        )}
                      </span>
                      <FileTypeIcon
                        name={projectName}
                        isDir
                        isOpen={!!expandedDirs[rootPath]}
                        size={15}
                      />
                      <span className="font-semibold text-[#000000] truncate">
                        {renderHighlightedName(projectName, speedSearch)}
                      </span>
                      <span className="text-[11px] text-[#787878] truncate ml-1">{rootPath}</span>
                    </div>
                  );
                }

                if (row.kind !== "node") return null;
                const { node, depth } = row;
                const isExpanded = !!expandedDirs[node.path];
                const isSelected = selectedPath?.toLowerCase() === node.path.toLowerCase();
                const isRenaming =
                  inlineEdit?.mode === "rename" &&
                  inlineEdit.targetPath?.toLowerCase() === node.path.toLowerCase();
                const gitInfo = statusByRel.get(node.relativePath.replace(/\\/g, "/"));
                const isIgnored = node.isDir && isIgnoredDirName(node.name);
                const isCut =
                  clipboard?.mode === "cut" && isSamePath(clipboard.path, node.path);
                const isDraggingSelf =
                  Boolean(dragState?.active) && isSamePath(dragState!.srcPath, node.path);
                const isDropTarget =
                  node.isDir &&
                  Boolean(dragState?.active && dragState.dropTargetDir) &&
                  isSamePath(dragState!.dropTargetDir!, node.path);

                return (
                  <div
                    key={node.path}
                    data-tree-path={node.path}
                    data-longpress
                    style={{
                      height: `${ROW_HEIGHT}px`,
                      paddingLeft: `${depth * 14 + 6}px`,
                    }}
                    onPointerDown={(e) => {
                      // Skip finger-touch drag so scrolling and 500ms long-press context menu
                      // are never hijacked; mouse and stylus keep full drag-and-drop move.
                      if (e.pointerType === "touch" || e.button !== 0 || inlineEdit) return;
                      dragRef.current = {
                        srcPath: node.path,
                        srcName: node.name,
                        srcIsDir: node.isDir,
                        srcParent: row.parentDir,
                        startX: e.clientX,
                        startY: e.clientY,
                        x: e.clientX,
                        y: e.clientY,
                        active: false,
                        dropTargetDir: null,
                      };
                    }}
                    onClick={() => {
                      if (suppressNextClickRef.current) return;
                      setSelectedPath(node.path);
                      if (node.isDir) {
                        void toggleDir(node.path);
                      } else {
                        void openFile(node.path, rootPath);
                        if (isCompact) {
                          useUiStore.getState().setMobileActivePane("editor");
                        } else if (isNarrow) {
                          setLeftOpen(false);
                        }
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedPath(node.path);
                      showTreeContextMenu(e.clientX, e.clientY, node);
                    }}
                    className={`idea-tree-row flex items-center ${
                      isCompact
                        ? "min-h-[40px] gap-2 pr-1 text-[13.5px]"
                        : "gap-1 pr-2 text-[12px]"
                    } cursor-pointer ${
                      isDropTarget
                        ? "bg-[#D4E7FB] ring-1 ring-inset ring-[#3574F0]"
                        : isSelected
                          ? "selected"
                          : "hover:bg-[#EDF5FC]"
                    } ${isCut || isDraggingSelf ? "opacity-50" : ""}`}
                  >
                    <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-[#6E6E6E]">
                      {node.isDir ? (
                        isExpanded ? (
                          <ChevronDown size={isCompact ? 15 : 12} strokeWidth={1.6} />
                        ) : (
                          <ChevronRight size={isCompact ? 15 : 12} strokeWidth={1.6} />
                        )
                      ) : null}
                    </span>

                    <FileTypeIcon
                      name={node.name}
                      isDir={node.isDir}
                      isOpen={isExpanded}
                      size={isCompact ? 17 : 15}
                    />

                    {isRenaming && inlineEdit ? (
                      <input
                        autoFocus
                        value={inlineEdit.value}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                        onBlur={() => void submitInlineEdit()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void submitInlineEdit();
                          if (e.key === "Escape") setInlineEdit(null);
                        }}
                        className="flex-1 min-w-0 h-[28px] sm:h-[18px] px-1.5 sm:px-1 text-[14px] sm:text-[12px] bg-white text-[#000000] border border-[#4F9EE3] rounded-[2px] focus:outline-none"
                      />
                    ) : (
                      <>
                        <span
                          className={`truncate flex-1 ${gitStatusTextClass(gitInfo?.status, {
                            untracked: gitInfo?.untracked,
                            isIgnored,
                          })}`}
                        >
                          {renderHighlightedName(node.name, speedSearch)}
                        </span>
                        {isCompact && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedPath(node.path);
                              showTreeContextMenu(e.clientX, e.clientY, node);
                            }}
                            className="w-[34px] h-[34px] rounded-[4px] flex items-center justify-center text-[#6E6E6E] active:bg-[#DFDFDF] shrink-0"
                            aria-label="More actions"
                          >
                            <MoreVertical size={16} strokeWidth={1.7} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 拖拽移动跟随浮层 */}
      {dragState?.active && (
        <div
          style={{
            left: `${dragState.x + 12}px`,
            top: `${dragState.y + 10}px`,
          }}
          className="fixed z-[120] pointer-events-none px-2 py-0.5 rounded-[2px] bg-[#FFFFFF] border border-[#3574F0] shadow-md flex items-center gap-1.5 text-[11.5px] text-[#000000]"
        >
          <FileTypeIcon name={dragState.srcName} isDir={dragState.srcIsDir} size={13} />
          <span className="font-medium max-w-[180px] truncate">{dragState.srcName}</span>
          {dragState.dropTargetDir && (
            <span className="text-[10.5px] text-[#3574F0] max-w-[140px] truncate">
              → {dragState.dropTargetDir.split(/[\\/]/).pop() || dragState.dropTargetDir}
            </span>
          )}
        </div>
      )}

      {/* 删除二次确认弹窗 */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center">
          <div className="w-80 bg-[#F2F2F2] border border-[#C4C4C4] shadow-lg overflow-hidden text-[12px]">
            <div className="px-3 py-2 bg-[#F2F2F2] border-b border-[#D1D1D1] font-semibold text-[#000000]">
              {t("tree.deleteTitle")}
            </div>
            <div className="p-4 bg-white">
              <p className="text-[#1D1D1D] mb-4 break-all">
                {t("tree.deleteConfirmPrefix")}{" "}
                <span className="font-semibold">{deleteConfirm.name}</span>{" "}
                {isMobile ? t("tree.deletePermanent") : t("tree.deleteRecycleBin")}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="px-3 py-1 idea-btn-default"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => void confirmDelete()}
                  className="px-3 py-1 idea-btn-primary"
                >
                  {t("common.ok")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
