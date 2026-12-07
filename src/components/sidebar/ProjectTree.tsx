import { useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Crosshair,
  ChevronsDownUp,
  ChevronsUpDown,
  RefreshCw,
  Minus,
  FilePlus,
  FolderPlus,
  Trash2,
  Pencil,
  Copy,
  FolderOpen,
} from "lucide-react";
import type { FileNode } from "../../types/models";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";

interface ContextMenuState {
  x: number;
  y: number;
  node: FileNode | null; // null means project root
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

  const statusByRel = new Map<string, "M" | "A" | "D" | "R" | "U" | "C" | "">();
  for (const f of staged) statusByRel.set(f.path.replace(/\\/g, "/"), f.status);
  for (const f of unstaged) statusByRel.set(f.path.replace(/\\/g, "/"), f.status);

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
      setStatusMessage(`文件操作失败: ${String(err)}`);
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
      setStatusMessage(`已移入回收站: ${target.name}`);
    } catch (err) {
      setStatusMessage(`删除失败: ${String(err)}`);
    }
  };

  const handleTreeKeyDown = (e: React.KeyboardEvent) => {
    if (!selectedPath || !rootPath || inlineEdit) return;
    if (e.key === "F2" && selectedPath !== rootPath) {
      e.preventDefault();
      const name = selectedPath.split(/[\\/]/).pop() || "";
      const parentDir = selectedPath.replace(/[\\/][^\\/]+$/, "");
      setInlineEdit({ mode: "rename", parentDir, targetPath: selectedPath, value: name });
    } else if (e.key === "Delete" && selectedPath !== rootPath) {
      e.preventDefault();
      const findNode = (nodes: FileNode[]): FileNode | null => {
        for (const n of nodes) {
          if (n.path === selectedPath) return n;
        }
        return null;
      };
      for (const list of Object.values(dirChildren)) {
        const found = findNode(list);
        if (found) {
          setDeleteConfirm(found);
          break;
        }
      }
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
                size={13}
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
                placeholder={inlineEdit.mode === "new-dir" ? "新建文件夹名..." : "新建文件名..."}
                className="flex-1 min-w-0 h-[18px] px-1 text-[12px] bg-white border border-accent rounded-[2px] focus:outline-none"
              />
            </div>
          )}

        {nodes.map((node) => {
          const isExpanded = !!expandedDirs[node.path];
          const isSelected = selectedPath?.toLowerCase() === node.path.toLowerCase();
          const isRenaming =
            inlineEdit?.mode === "rename" &&
            inlineEdit.targetPath?.toLowerCase() === node.path.toLowerCase();
          const gitStat = statusByRel.get(node.relativePath.replace(/\\/g, "/"));

          return (
            <div key={node.path}>
              <div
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
                  setCtxMenu({ x: e.clientX, y: e.clientY, node });
                }}
                className={`h-[22px] flex items-center gap-1 pr-2 cursor-pointer text-[12px] ${
                  isSelected
                    ? "bg-[var(--selection-active)]"
                    : "hover:bg-hover"
                }`}
              >
                <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-inkMuted">
                  {node.isDir ? (
                    isExpanded ? (
                      <ChevronDown size={12} strokeWidth={1.6} />
                    ) : (
                      <ChevronRight size={12} strokeWidth={1.6} />
                    )
                  ) : null}
                </span>

                <FileTypeIcon name={node.name} isDir={node.isDir} isOpen={isExpanded} size={13} />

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
                    className="flex-1 min-w-0 h-[18px] px-1 text-[12px] bg-white border border-accent rounded-[2px] focus:outline-none"
                  />
                ) : (
                  <span className={`truncate flex-1 ${gitStatusTextClass(gitStat)}`}>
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
      className="h-full flex flex-col bg-chrome focus:outline-none select-none"
    >
      {/* 顶部栏 Project ▾ + 操作图标 */}
      <div className="h-[26px] px-2 border-b border-subtle flex items-center justify-between shrink-0">
        <span className="text-[12px] font-semibold text-ink">Project</span>
        <div className="flex items-center gap-0.5 text-inkMuted">
          <button
            type="button"
            onClick={() => {
              if (rootPath) {
                setInlineEdit({ mode: "new-file", parentDir: rootPath, value: "" });
              }
            }}
            className="p-1 rounded-[4px] hover:bg-hover hover:text-ink"
            title="新建文件"
          >
            <FilePlus size={12} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeTabPath) void revealPathInTree(activeTabPath);
            }}
            className="p-1 rounded-[4px] hover:bg-hover hover:text-ink"
            title="定位当前打开文件"
          >
            <Crosshair size={12} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => void expandLoadedDirs()}
            className="p-1 rounded-[4px] hover:bg-hover hover:text-ink"
            title="展开一层"
          >
            <ChevronsUpDown size={12} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={collapseAllDirs}
            className="p-1 rounded-[4px] hover:bg-hover hover:text-ink"
            title="全部折叠"
          >
            <ChevronsDownUp size={12} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => void refreshExpandedDirs()}
            className="p-1 rounded-[4px] hover:bg-hover hover:text-ink"
            title="刷新目录"
          >
            <RefreshCw size={12} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => setLeftOpen(false)}
            className="p-1 rounded-[4px] hover:bg-hover hover:text-ink"
            title="隐藏面板 (Alt+1)"
          >
            <Minus size={12} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* 树内容 */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden py-1">
        {!rootPath ? (
          <div className="p-4 text-center text-inkMuted text-[12px]">
            <p className="mb-2">尚未打开任何本地目录</p>
            <button
              type="button"
              onClick={async () => {
                const chosen = await backend.pickFolder();
                if (chosen) {
                  await useWorkspaceStore.getState().openWorkspace(chosen);
                  await useGitStore.getState().refreshStatus(chosen);
                }
              }}
              className="px-3 py-1 bg-accent text-white rounded text-[12px] hover:opacity-90"
            >
              打开文件夹
            </button>
          </div>
        ) : (
          <div>
            <div
              onClick={() => {
                setSelectedPath(rootPath);
                void toggleDir(rootPath);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setSelectedPath(rootPath);
                setCtxMenu({ x: e.clientX, y: e.clientY, node: null });
              }}
              className={`h-[22px] px-1.5 flex items-center gap-1 cursor-pointer text-[12px] ${
                selectedPath === rootPath ? "bg-[var(--selection-active)]" : "hover:bg-hover"
              }`}
            >
              <span className="w-3.5 h-3.5 flex items-center justify-center text-inkMuted">
                {expandedDirs[rootPath] ? (
                  <ChevronDown size={12} strokeWidth={1.6} />
                ) : (
                  <ChevronRight size={12} strokeWidth={1.6} />
                )}
              </span>
              <FileTypeIcon name={projectName} isDir isOpen={!!expandedDirs[rootPath]} size={13} />
              <span className="font-semibold text-ink truncate">{projectName}</span>
              <span className="text-[11px] text-inkMuted truncate ml-1">{rootPath}</span>
            </div>

            {expandedDirs[rootPath] && renderNodes(rootPath, 1)}
          </div>
        )}
      </div>

      {/* 右键菜单 */}
      {ctxMenu && rootPath && (
        <div
          ref={menuRef}
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-48 bg-white border border-subtle rounded shadow-md py-1 text-[12px]"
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
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-hover"
          >
            <FilePlus size={13} strokeWidth={1.5} className="text-inkMuted" />
            <span>新建文件</span>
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
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-hover"
          >
            <FolderPlus size={13} strokeWidth={1.5} className="text-inkMuted" />
            <span>新建文件夹</span>
          </button>

          {ctxMenu.node && (
            <>
              <div className="my-1 border-t border-subtle" />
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
                className="w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-hover"
              >
                <span className="flex items-center gap-2">
                  <Pencil size={13} strokeWidth={1.5} className="text-inkMuted" />
                  <span>重命名</span>
                </span>
                <span className="text-[11px] text-inkMuted font-mono">F2</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const n = ctxMenu.node!;
                  setCtxMenu(null);
                  setDeleteConfirm(n);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-hover text-[#C93B3B]"
              >
                <span className="flex items-center gap-2">
                  <Trash2 size={13} strokeWidth={1.5} />
                  <span>删除到回收站</span>
                </span>
                <span className="text-[11px] text-inkMuted font-mono">Del</span>
              </button>
            </>
          )}

          <div className="my-1 border-t border-subtle" />
          <button
            type="button"
            onClick={() => {
              const target = ctxMenu.node?.path ?? rootPath;
              setCtxMenu(null);
              void backend.revealInExplorer(target);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-hover"
          >
            <FolderOpen size={13} strokeWidth={1.5} className="text-inkMuted" />
            <span>在资源管理器中显示</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const target = ctxMenu.node?.relativePath ?? ".";
              setCtxMenu(null);
              void navigator.clipboard?.writeText(target);
              setStatusMessage(`已复制相对路径: ${target}`);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-hover"
          >
            <Copy size={13} strokeWidth={1.5} className="text-inkMuted" />
            <span>复制相对路径</span>
          </button>
        </div>
      )}

      {/* 删除二次确认弹窗 */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center">
          <div className="w-80 bg-white border border-subtle rounded shadow-lg p-4 text-[12px]">
            <div className="font-semibold text-[13px] mb-1.5">确认删除到回收站</div>
            <p className="text-inkMuted mb-4 break-all">
              确定要将 <span className="text-ink font-medium">{deleteConfirm.name}</span>{" "}
              移入系统回收站吗？
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="px-3 py-1 rounded border border-strong bg-white hover:bg-hover"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                className="px-3 py-1 rounded bg-[#C93B3B] text-white hover:opacity-90"
              >
                移入回收站
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
