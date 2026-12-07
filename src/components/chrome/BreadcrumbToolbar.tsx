import { useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  ArrowDown,
  ArrowUp,
  Check,
  RotateCcw,
  GitBranch,
  Search,
  FolderOpen,
} from "lucide-react";
import type { FileNode } from "../../types/models";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon } from "../../utils/fileIcons";
import { BranchDropdown } from "./BranchDropdown";

export function BreadcrumbToolbar() {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const projectName = useWorkspaceStore((s) => s.projectName);
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const openFile = useEditorStore((s) => s.openFile);
  const activeTab = tabs.find((t) => t.path === activeTabPath);

  const isRepo = useGitStore((s) => s.isRepo);
  const branch = useGitStore((s) => s.branch);
  const ahead = useGitStore((s) => s.ahead);
  const behind = useGitStore((s) => s.behind);
  const remoteOp = useGitStore((s) => s.remoteOp);
  const selectedChange = useGitStore((s) => s.selectedChange);
  const rollbackFiles = useGitStore((s) => s.rollbackFiles);

  const openGitAndFocusCommit = useUiStore((s) => s.openGitAndFocusCommit);
  const setQuickOpenVisible = useUiStore((s) => s.setQuickOpenVisible);
  const setGlobalSearchVisible = useUiStore((s) => s.setGlobalSearchVisible);

  const [crumbPopupIdx, setCrumbPopupIdx] = useState<number | null>(null);
  const [crumbSiblings, setCrumbSiblings] = useState<FileNode[]>([]);
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (crumbPopupIdx === null) return;
    const onDown = (e: MouseEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) {
        setCrumbPopupIdx(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [crumbPopupIdx]);

  const relSegments = activeTab?.relativePath
    ? activeTab.relativePath.split("/").filter(Boolean)
    : [];

  const handleBreadcrumbClick = async (segIdx: number) => {
    if (!rootPath) return;
    if (crumbPopupIdx === segIdx) {
      setCrumbPopupIdx(null);
      return;
    }
    const dirSegments = segIdx === -1 ? [] : relSegments.slice(0, segIdx + 1);
    // If clicking the file itself (last segment), list its parent dir
    const isFileSeg = segIdx === relSegments.length - 1;
    const targetSegments = isFileSeg ? relSegments.slice(0, -1) : dirSegments;
    const targetDir =
      targetSegments.length === 0
        ? rootPath
        : `${rootPath}\\${targetSegments.join("\\")}`;

    const children = await backend.readDir(targetDir, rootPath);
    setCrumbSiblings(children);
    setCrumbPopupIdx(segIdx);
  };

  const handleOpenFolder = async () => {
    const chosen = await backend.pickFolder();
    if (chosen) {
      await useEditorStore.getState().saveAllDirty();
      useEditorStore.getState().clearTabs();
      await openWorkspace(chosen);
      await useGitStore.getState().refreshStatus(chosen);
      await useGitStore.getState().loadLog(chosen, true);
    }
  };

  return (
    <div className="h-[28px] bg-chrome border-b border-subtle flex items-center justify-between px-2 text-[12px] shrink-0 select-none">
      {/* 左侧路径面包屑 */}
      <div ref={popupRef} className="flex items-center min-w-0 overflow-visible gap-0.5">
        <button
          type="button"
          onClick={() => void handleOpenFolder()}
          className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink mr-1"
          title="打开本地目录"
        >
          <FolderOpen size={13} strokeWidth={1.5} />
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => void handleBreadcrumbClick(-1)}
            className="px-1.5 py-0.5 rounded-[4px] hover:bg-hover font-medium text-ink truncate max-w-[160px]"
          >
            {projectName}
          </button>
          {crumbPopupIdx === -1 && (
            <div className="absolute left-0 top-full mt-0.5 w-56 max-h-64 overflow-y-auto bg-white border border-subtle rounded shadow-md py-1 z-50">
              {crumbSiblings.map((node) => (
                <button
                  key={node.path}
                  type="button"
                  onClick={() => {
                    setCrumbPopupIdx(null);
                    if (!node.isDir) void openFile(node.path, rootPath);
                    else void useWorkspaceStore.getState().revealPathInTree(node.path);
                  }}
                  className="w-full px-2.5 py-1 text-left flex items-center gap-2 hover:bg-hover text-[12px]"
                >
                  <FileTypeIcon name={node.name} isDir={node.isDir} size={13} />
                  <span className="truncate">{node.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {relSegments.map((seg, idx) => {
          const isLast = idx === relSegments.length - 1;
          return (
            <div key={`${seg}-${idx}`} className="relative flex items-center">
              <ChevronRight size={12} strokeWidth={1.5} className="text-inkMuted mx-0.5" />
              <button
                type="button"
                onClick={() => void handleBreadcrumbClick(idx)}
                className={`px-1.5 py-0.5 rounded-[4px] hover:bg-hover flex items-center gap-1 truncate max-w-[180px] ${
                  isLast ? "text-ink font-medium" : "text-inkMuted"
                }`}
              >
                {isLast && <FileTypeIcon name={seg} size={12} />}
                <span className="truncate">{seg}</span>
              </button>
              {crumbPopupIdx === idx && (
                <div className="absolute left-2 top-full mt-0.5 w-56 max-h-64 overflow-y-auto bg-white border border-subtle rounded shadow-md py-1 z-50">
                  {crumbSiblings.map((node) => (
                    <button
                      key={node.path}
                      type="button"
                      onClick={() => {
                        setCrumbPopupIdx(null);
                        if (!node.isDir) void openFile(node.path, rootPath);
                        else void useWorkspaceStore.getState().revealPathInTree(node.path);
                      }}
                      className="w-full px-2.5 py-1 text-left flex items-center gap-2 hover:bg-hover text-[12px]"
                    >
                      <FileTypeIcon name={node.name} isDir={node.isDir} size={13} />
                      <span className="truncate">{node.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 右侧紧凑 Git: 工具条 + 分支微胶囊 + 搜索 */}
      <div className="flex items-center gap-1 shrink-0">
        {isRepo && (
          <div className="flex items-center gap-0.5 pr-1.5 border-r border-subtle">
            <span className="text-[11px] text-inkMuted mr-1">Git:</span>
            <button
              type="button"
              onClick={() => rootPath && void remoteOp(rootPath, "pull")}
              className="p-1 rounded-[4px] hover:bg-hover text-[#0B57D0]"
              title="Pull / Update Project"
            >
              <ArrowDown size={13} strokeWidth={1.7} />
            </button>
            <button
              type="button"
              onClick={openGitAndFocusCommit}
              className="p-1 rounded-[4px] hover:bg-hover text-[#067D17]"
              title="Commit (Ctrl+K)"
            >
              <Check size={14} strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => rootPath && void remoteOp(rootPath, "push")}
              className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
              title="Push"
            >
              <ArrowUp size={13} strokeWidth={1.6} />
            </button>
            <button
              type="button"
              onClick={() => {
                if (rootPath && selectedChange && !selectedChange.staged) {
                  void rollbackFiles(
                    rootPath,
                    selectedChange.untracked ? [] : [selectedChange.path],
                    selectedChange.untracked ? [selectedChange.path] : [],
                  );
                }
              }}
              className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
              title="Rollback 选中未暂存文件"
            >
              <RotateCcw size={12} strokeWidth={1.5} />
            </button>

            <BranchDropdown
              align="right"
              direction="down"
              trigger={({ onClick }) => (
                <button
                  type="button"
                  onClick={onClick}
                  className="ml-1 px-2 py-0.5 rounded-[4px] bg-[#EDF0F5] hover:bg-[#E2E6EE] text-ink flex items-center gap-1 text-[11px] font-medium"
                  title="切换或新建分支"
                >
                  <GitBranch size={11} strokeWidth={1.6} className="text-inkMuted" />
                  <span className="max-w-[110px] truncate">{branch}</span>
                  {(ahead > 0 || behind > 0) && (
                    <span className="text-[10px] text-[#0B57D0] font-mono">
                      {ahead > 0 ? `↑${ahead}` : ""}
                      {behind > 0 ? ` ↓${behind}` : ""}
                    </span>
                  )}
                </button>
              )}
            />
          </div>
        )}

        <button
          type="button"
          onClick={() => setQuickOpenVisible(true)}
          className="px-1.5 py-0.5 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink flex items-center gap-1 text-[11px]"
          title="快速打开文件 (Ctrl+P)"
        >
          <Search size={13} strokeWidth={1.5} />
          <span className="hidden sm:inline">Ctrl+P</span>
        </button>
        <button
          type="button"
          onClick={() => setGlobalSearchVisible(true)}
          className="px-1.5 py-0.5 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink text-[11px]"
          title="工作区全文搜索 (Ctrl+Shift+F)"
        >
          全文搜
        </button>
      </div>
    </div>
  );
}
