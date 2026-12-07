import { useEffect, useRef, useState } from "react";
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
  FolderOpen,
} from "lucide-react";
import type { FileNode, GitFileStatusKind } from "../../types/models";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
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

interface ContextMenuState {
  x: number;
  y: number;
  node: FileNode | null;
}

interface InlineEditState {
  mode: "new-file" | "new-dir" | "rename";
  parentDir: string;
  targetPath?: string;
  value: string;
}

export function ProjectTree() {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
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

  const staged = useGitStore((s) => s.staged);
  const unstaged = useGitStore((s) => s.unstaged);

  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [inlineEdit, setInlineEdit] = useState<InlineEditState | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<FileNode | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const treeScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onEscape = () => {
      setCtxMenu(null);
      setInlineEdit(null);
      setDeleteConfirm(null);
    };
    window.addEventListener("ider:escape", onEscape);
    return () => window.removeEventListener("ider:escape", onEscape);
  }, []);

  useEffect(() => {
    if (!ctxMenu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setCtxMenu(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [ctxMenu]);

  const statusByRel = new Map<string, { status: GitFileStatusKind; untracked?: boolean }>();
  for (const f of staged) {
    statusByRel.set(f.path.replace(/\\/g, "/"), { status: f.status, untracked: false });
  }
  for (const f of unstaged) {
    statusByRel.set(f.path.replace(/\\/g, "/"), { status: f.status, untracked: f.untracked });
  }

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
      setStatusMessage(`File operation failed: ${String(err)}`);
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
      setStatusMessage(`Moved to Recycle Bin: ${target.name}`);
    } catch (err) {
      setStatusMessage(`Delete failed: ${String(err)}`);
    }
  };

  const collectVisibleItems = (): Array<{
    path: string;
    isDir: boolean;
    parentDir: string | null;
    node: FileNode | null;
  }> => {
    if (!rootPath) return [];
    const items: Array<{
      path: string;
      isDir: boolean;
      parentDir: string | null;
      node: FileNode | null;
    }> = [{ path: rootPath, isDir: true, parentDir: null, node: null }];

    const walk = (dirPath: string) => {
      if (!expandedDirs[dirPath]) return;
      const children = dirChildren[dirPath] ?? [];
      for (const child of children) {
        items.push({ path: child.path, isDir: child.isDir, parentDir: dirPath, node: child });
        if (child.isDir && expandedDirs[child.path]) {
          walk(child.path);
        }
      }
    };
    walk(rootPath);
    return items;
  };

  const selectAndScrollTo = (path: string) => {
    setSelectedPath(path);
    requestAnimationFrame(() => {
      const container = treeScrollRef.current;
      if (!container) return;
      const rows = container.querySelectorAll<HTMLElement>("[data-tree-path]");
      for (const row of rows) {
        if (row.dataset.treePath?.toLowerCase() === path.toLowerCase()) {
          row.scrollIntoView({ block: "nearest" });
          break;
        }
      }
    });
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

    const visible = collectVisibleItems();
    if (visible.length === 0) return;

    const currentIdx = selectedPath
      ? visible.findIndex((it) => it.path.toLowerCase() === selectedPath.toLowerCase())
      : -1;
    const current = currentIdx >= 0 ? visible[currentIdx] : visible[0];

    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = visible[Math.min(visible.length - 1, currentIdx < 0 ? 0 : currentIdx + 1)];
      if (next) selectAndScrollTo(next.path);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = visible[Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1)];
      if (prev) selectAndScrollTo(prev.path);
      return;
    }
    if (e.key === "Home") {
      e.preventDefault();
      selectAndScrollTo(visible[0].path);
      return;
    }
    if (e.key === "End") {
      e.preventDefault();
      selectAndScrollTo(visible[visible.length - 1].path);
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

  const renderNodes = (dirPath: string, depth: number): React.ReactNode => {
    const nodes = dirChildren[dirPath] ?? [];
    return (
      <>
        {inlineEdit &&
          (inlineEdit.mode === "new-file" || inlineEdit.mode === "new-dir") &&
          inlineEdit.parentDir.toLowerCase() === dirPath.toLowerCase() && (
            <div
              style={{ paddingLeft: `${depth * 14 + 10}px` }}
              className="h-[22px] flex items-center gap-1.5 pr-2"
            >
              <FileTypeIcon
                name={inlineEdit.value || "new"}
                isDir={inlineEdit.mode === "new-dir"}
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
                placeholder={inlineEdit.mode === "new-dir" ? "New folder..." : "New file..."}
                className="flex-1 min-w-0 h-[18px] px-1 text-[12px] bg-white border border-[#4F9EE3] rounded-[2px] focus:outline-none"
              />
            </div>
          )}

        {nodes.map((node) => {
          const isExpanded = !!expandedDirs[node.path];
          const isSelected = selectedPath?.toLowerCase() === node.path.toLowerCase();
          const isRenaming =
            inlineEdit?.mode === "rename" &&
            inlineEdit.targetPath?.toLowerCase() === node.path.toLowerCase();
          const gitInfo = statusByRel.get(node.relativePath.replace(/\\/g, "/"));
          const isIgnored = node.isDir && isIgnoredDirName(node.name);

          return (
            <div key={node.path}>
              <div
                data-tree-path={node.path}
                style={{ paddingLeft: `${depth * 14 + 6}px` }}
                onClick={() => {
                  setSelectedPath(node.path);
                  if (node.isDir) {
                    void toggleDir(node.path);
                  } else {
                    void openFile(node.path, rootPath);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setSelectedPath(node.path);
                  setCtxMenu({
                    x: Math.min(e.clientX, window.innerWidth - 220),
                    y: Math.min(e.clientY, window.innerHeight - 220),
                    node,
                  });
                }}
                className={`idea-tree-row h-[22px] flex items-center gap-1 pr-2 cursor-pointer text-[12px] ${
                  isSelected ? "selected" : "hover:bg-[#EDF5FC]"
                }`}
              >
                <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-[#6E6E6E]">
                  {node.isDir ? (
                    isExpanded ? (
                      <ChevronDown size={12} strokeWidth={1.6} />
                    ) : (
                      <ChevronRight size={12} strokeWidth={1.6} />
                    )
                  ) : null}
                </span>

                <FileTypeIcon name={node.name} isDir={node.isDir} isOpen={isExpanded} size={15} />

                {isRenaming ? (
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
                    className="flex-1 min-w-0 h-[18px] px-1 text-[12px] bg-white text-[#000000] border border-[#4F9EE3] rounded-[2px] focus:outline-none"
                  />
                ) : (
                  <span
                    className={`truncate flex-1 ${gitStatusTextClass(gitInfo?.status, {
                      untracked: gitInfo?.untracked,
                      isIgnored,
                    })}`}
                  >
                    {node.name}
                  </span>
                )}
              </div>
              {node.isDir && isExpanded && renderNodes(node.path, depth + 1)}
            </div>
          );
        })}
      </>
    );
  };

  return (
    <div
      tabIndex={0}
      onKeyDown={handleTreeKeyDown}
      className="idea-tree h-full flex flex-col bg-[#FFFFFF] focus:outline-none select-none"
    >
      {/* 顶部栏 Project ▾ + 经典 IntelliJ 操作图标 */}
      <div className="h-[26px] px-2 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#000000]">
          <IdeaFolderIcon size={14} />
          <span>Project</span>
          <ChevronDown size={11} className="text-[#6E6E6E]" />
        </div>
        <div className="flex items-center gap-0.5 text-[#6E6E6E]">
          <button
            type="button"
            onClick={() => {
              if (activeTabPath) void revealPathInTree(activeTabPath);
            }}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
            title="Select Opened File"
          >
            <IdeaLocateIcon size={14} />
          </button>
          <button
            type="button"
            onClick={() => void expandLoadedDirs()}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
            title="Expand All"
          >
            <ChevronsUpDown size={13} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={collapseAllDirs}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
            title="Collapse All"
          >
            <ChevronsDownUp size={13} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => void refreshExpandedDirs()}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
            title="Reload from Disk"
          >
            <IdeaRefreshIcon size={13} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (rootPath) {
                setInlineEdit({ mode: "new-file", parentDir: rootPath, value: "" });
              }
            }}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
            title="New File"
          >
            <FilePlus size={13} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => setLeftOpen(false)}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
            title="Hide (Shift+Esc)"
          >
            <Minus size={13} strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* 纯白树内容区 */}
      <div
        ref={treeScrollRef}
        className="flex-1 overflow-y-auto overflow-x-hidden py-0.5 bg-[#FFFFFF]"
      >
        {!rootPath ? (
          <div className="p-4 text-center text-[#787878] text-[12px]">
            <p className="mb-2">No project directory opened</p>
            <button
              type="button"
              onClick={async () => {
                const chosen = await backend.pickFolder();
                if (chosen) {
                  await useWorkspaceStore.getState().openWorkspace(chosen);
                  await useGitStore.getState().refreshStatus(chosen);
                }
              }}
              className="px-3 py-1 idea-btn-primary text-[12px]"
            >
              Open Folder...
            </button>
          </div>
        ) : (
          <div>
            <div
              data-tree-path={rootPath}
              onClick={() => {
                setSelectedPath(rootPath);
                void toggleDir(rootPath);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setSelectedPath(rootPath);
                setCtxMenu({
                  x: Math.min(e.clientX, window.innerWidth - 220),
                  y: Math.min(e.clientY, window.innerHeight - 160),
                  node: null,
                });
              }}
              className={`idea-tree-row h-[22px] px-1.5 flex items-center gap-1 cursor-pointer text-[12px] ${
                selectedPath === rootPath ? "selected" : "hover:bg-[#EDF5FC]"
              }`}
            >
              <span className="w-3.5 h-3.5 flex items-center justify-center text-[#6E6E6E]">
                {expandedDirs[rootPath] ? (
                  <ChevronDown size={12} strokeWidth={1.6} />
                ) : (
                  <ChevronRight size={12} strokeWidth={1.6} />
                )}
              </span>
              <FileTypeIcon name={projectName} isDir isOpen={!!expandedDirs[rootPath]} size={15} />
              <span className="font-semibold text-[#000000] truncate">{projectName}</span>
              <span className="text-[11px] text-[#787878] truncate ml-1">{rootPath}</span>
            </div>

            {expandedDirs[rootPath] && renderNodes(rootPath, 1)}
          </div>
        )}
      </div>

      {/* 经典右键菜单 */}
      {ctxMenu && rootPath && (
        <div
          ref={menuRef}
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-52 bg-white border border-[#C4C4C4] shadow-md py-1 text-[12px]"
        >
          <button
            type="button"
            onClick={async () => {
              const targetDir = ctxMenu.node
                ? ctxMenu.node.isDir
                  ? ctxMenu.node.path
                  : ctxMenu.node.path.replace(/[\\/][^\\/]+$/, "")
                : rootPath;
              setCtxMenu(null);
              await expandDir(targetDir);
              setInlineEdit({ mode: "new-file", parentDir: targetDir, value: "" });
            }}
            className="w-full px-3 py-1 text-left flex items-center gap-2 hover:bg-[#2675BF] hover:text-white"
          >
            <FilePlus size={13} strokeWidth={1.5} />
            <span>New File</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              const targetDir = ctxMenu.node
                ? ctxMenu.node.isDir
                  ? ctxMenu.node.path
                  : ctxMenu.node.path.replace(/[\\/][^\\/]+$/, "")
                : rootPath;
              setCtxMenu(null);
              await expandDir(targetDir);
              setInlineEdit({ mode: "new-dir", parentDir: targetDir, value: "" });
            }}
            className="w-full px-3 py-1 text-left flex items-center gap-2 hover:bg-[#2675BF] hover:text-white"
          >
            <FolderPlus size={13} strokeWidth={1.5} />
            <span>New Directory</span>
          </button>

          {ctxMenu.node && (
            <>
              <div className="my-1 border-t border-[#E5E5E5]" />
              <button
                type="button"
                onClick={() => {
                  const n = ctxMenu.node!;
                  setCtxMenu(null);
                  setInlineEdit({
                    mode: "rename",
                    parentDir: n.path.replace(/[\\/][^\\/]+$/, ""),
                    targetPath: n.path,
                    value: n.name,
                  });
                }}
                className="group w-full px-3 py-1 text-left flex items-center justify-between hover:bg-[#2675BF] hover:text-white"
              >
                <span className="flex items-center gap-2">
                  <Pencil size={13} strokeWidth={1.5} />
                  <span>Rename...</span>
                </span>
                <span className="text-[11px] text-[#787878] group-hover:text-white/90 font-mono">
                  F2
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const n = ctxMenu.node!;
                  setCtxMenu(null);
                  setDeleteConfirm(n);
                }}
                className="group w-full px-3 py-1 text-left flex items-center justify-between hover:bg-[#2675BF] hover:text-white text-[#D51010]"
              >
                <span className="flex items-center gap-2">
                  <Trash2 size={13} strokeWidth={1.5} />
                  <span>Delete...</span>
                </span>
                <span className="text-[11px] text-[#787878] group-hover:text-white/90 font-mono">
                  Del
                </span>
              </button>
            </>
          )}

          <div className="my-1 border-t border-[#E5E5E5]" />
          <button
            type="button"
            onClick={() => {
              const target = ctxMenu.node?.path ?? rootPath;
              setCtxMenu(null);
              void backend.revealInExplorer(target);
            }}
            className="w-full px-3 py-1 text-left flex items-center gap-2 hover:bg-[#2675BF] hover:text-white"
          >
            <FolderOpen size={13} strokeWidth={1.5} />
            <span>Open In Explorer</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const target = ctxMenu.node?.relativePath ?? ".";
              setCtxMenu(null);
              void navigator.clipboard?.writeText(target);
              setStatusMessage(`Copied relative path: ${target}`);
            }}
            className="w-full px-3 py-1 text-left flex items-center gap-2 hover:bg-[#2675BF] hover:text-white"
          >
            <Copy size={13} strokeWidth={1.5} />
            <span>Copy Path/Reference</span>
          </button>
        </div>
      )}

      {/* 删除二次确认弹窗 */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center">
          <div className="w-80 bg-[#F2F2F2] border border-[#C4C4C4] shadow-lg overflow-hidden text-[12px]">
            <div className="px-3 py-2 bg-[#F2F2F2] border-b border-[#D1D1D1] font-semibold text-[#000000]">
              Delete
            </div>
            <div className="p-4 bg-white">
              <p className="text-[#1D1D1D] mb-4 break-all">
                Delete <span className="font-semibold">{deleteConfirm.name}</span> to Recycle Bin?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="px-3 py-1 idea-btn-default"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void confirmDelete()}
                  className="px-3 py-1 idea-btn-primary"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
