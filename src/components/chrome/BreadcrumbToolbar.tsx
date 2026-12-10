import { useEffect, useRef, useState } from "react";
import { ChevronRight, ChevronDown, FileSearch } from "lucide-react";
import type { FileNode } from "../../types/models";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";
import { joinPath } from "../../utils/pathUtils";
import {
  IdeaBuildHammerIcon,
  IdeaRunIcon,
  IdeaDebugIcon,
  IdeaStopIcon,
  IdeaGitUpdateIcon,
  IdeaGitCommitIcon,
  IdeaGitPushIcon,
  IdeaHistoryIcon,
  IdeaRollbackIcon,
  IdeaSearchIcon,
} from "../icons/IdeaIcons";

export function BreadcrumbToolbar() {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const projectName = useWorkspaceStore((s) => s.projectName);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const openFile = useEditorStore((s) => s.openFile);
  const activeTab = tabs.find((t) => t.path === activeTabPath);

  const isRepo = useGitStore((s) => s.isRepo);
  const staged = useGitStore((s) => s.staged);
  const unstaged = useGitStore((s) => s.unstaged);
  const remoteOp = useGitStore((s) => s.remoteOp);
  const selectedChange = useGitStore((s) => s.selectedChange);
  const rollbackFiles = useGitStore((s) => s.rollbackFiles);
  const setSubTab = useGitStore((s) => s.setSubTab);
  const loadLog = useGitStore((s) => s.loadLog);

  const openGitAndFocusCommit = useUiStore((s) => s.openGitAndFocusCommit);
  const setQuickOpenVisible = useUiStore((s) => s.setQuickOpenVisible);
  const setGlobalSearchVisible = useUiStore((s) => s.setGlobalSearchVisible);
  const setBottomOpen = useUiStore((s) => s.setBottomOpen);
  const toggleBottomTab = useUiStore((s) => s.toggleBottomTab);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);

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
    const onEscape = () => setCrumbPopupIdx(null);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("houxue:escape", onEscape);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("houxue:escape", onEscape);
    };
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
    const isFileSeg = segIdx === relSegments.length - 1;
    const targetSegments = isFileSeg ? relSegments.slice(0, -1) : dirSegments;
    const targetDir =
      targetSegments.length === 0 ? rootPath : joinPath(rootPath, ...targetSegments);

    try {
      const children = await backend.readDir(targetDir, rootPath);
      setCrumbSiblings(children);
      setCrumbPopupIdx(segIdx);
    } catch (err) {
      useUiStore.getState().pushToast("warning", `Failed to read directory: ${String(err)}`);
    }
  };

  return (
    <div className="h-[30px] bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between px-2 text-[12px] shrink-0 select-none">
      {/* 左侧导航面包屑 (wx-card > AGENTS.md) */}
      <div ref={popupRef} className="flex items-center min-w-0 overflow-visible gap-0.5">
        <div className="relative">
          <button
            type="button"
            onClick={() => void handleBreadcrumbClick(-1)}
            className="px-1.5 py-0.5 rounded-[3px] hover:bg-[#DFDFDF] font-semibold text-[#000000] truncate max-w-[160px]"
          >
            {projectName}
          </button>
          {crumbPopupIdx === -1 && (
            <div className="absolute left-0 top-full mt-0.5 w-56 max-h-64 overflow-y-auto bg-white border border-[#C4C4C4] shadow-md py-1 z-50">
              {crumbSiblings.map((node) => (
                <button
                  key={node.path}
                  type="button"
                  onClick={() => {
                    setCrumbPopupIdx(null);
                    if (!node.isDir) void openFile(node.path, rootPath);
                    else void useWorkspaceStore.getState().revealPathInTree(node.path);
                  }}
                  className="w-full px-2.5 py-1 text-left flex items-center gap-2 hover:bg-[#2675BF] hover:text-white text-[12px]"
                >
                  <FileTypeIcon name={node.name} isDir={node.isDir} size={14} />
                  <span className="truncate">{node.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {relSegments.map((seg, idx) => {
          const isLast = idx === relSegments.length - 1;
          const activeRelNorm = activeTab?.relativePath.replace(/\\/g, "/");
          const activeGitEntry =
            isLast && activeRelNorm
              ? unstaged.find((f) => f.path.replace(/\\/g, "/") === activeRelNorm) ??
                staged.find((f) => f.path.replace(/\\/g, "/") === activeRelNorm)
              : undefined;
          return (
            <div key={`${seg}-${idx}`} className="relative flex items-center">
              <ChevronRight size={12} strokeWidth={1.6} className="text-[#787878] mx-0.5" />
              <button
                type="button"
                onClick={() => void handleBreadcrumbClick(idx)}
                className={`px-1.5 py-0.5 rounded-[3px] hover:bg-[#DFDFDF] flex items-center gap-1.5 truncate max-w-[180px] ${
                  isLast
                    ? gitStatusTextClass(activeGitEntry?.status, {
                        untracked: activeGitEntry?.untracked,
                      })
                    : "text-[#000000]"
                }`}
              >
                {isLast ? (
                  <FileTypeIcon name={seg} size={14} />
                ) : (
                  <FileTypeIcon name={seg} isDir size={14} />
                )}
                <span className="truncate">{seg}</span>
              </button>
              {crumbPopupIdx === idx && (
                <div className="absolute left-2 top-full mt-0.5 w-56 max-h-64 overflow-y-auto bg-white border border-[#C4C4C4] shadow-md py-1 z-50">
                  {crumbSiblings.map((node) => (
                    <button
                      key={node.path}
                      type="button"
                      onClick={() => {
                        setCrumbPopupIdx(null);
                        if (!node.isDir) void openFile(node.path, rootPath);
                        else void useWorkspaceStore.getState().revealPathInTree(node.path);
                      }}
                      className="w-full px-2.5 py-1 text-left flex items-center gap-2 hover:bg-[#2675BF] hover:text-white text-[12px]"
                    >
                      <FileTypeIcon name={node.name} isDir={node.isDir} size={14} />
                      <span className="truncate">{node.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 右侧 IntelliJ IDEA 2024.3 Classic 主工具栏 */}
      <div className="flex items-center gap-1 shrink-0">
        {/* Build + Run Config 组 */}
        <button
          type="button"
          onClick={() => setStatusMessage("Build Project: up to date")}
          className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title="Build Project (Ctrl+F9)"
        >
          <IdeaBuildHammerIcon size={15} />
        </button>

        <button
          type="button"
          onClick={() => toggleBottomTab("terminal")}
          className="idea-control-surface h-[22px] px-2 bg-white border border-[#C4C4C4] hover:border-[#87AFDA] rounded-[3px] flex items-center gap-2 text-[11.5px] text-[#000000]"
          title="Current File Configuration"
        >
          <span>Current File</span>
          <ChevronDown size={11} className="text-[#6E6E6E]" />
        </button>

        <button
          type="button"
          onClick={() => toggleBottomTab("terminal")}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title="Run 'Current File'"
        >
          <IdeaRunIcon size={14} disabled />
        </button>
        <button
          type="button"
          disabled
          className="w-[22px] h-[22px] rounded-[3px] flex items-center justify-center opacity-60 cursor-default"
          title="Debug (Not configured)"
        >
          <IdeaDebugIcon size={14} disabled />
        </button>
        <button
          type="button"
          disabled
          className="w-[22px] h-[22px] rounded-[3px] flex items-center justify-center opacity-60 cursor-default"
          title="Stop (No running process)"
        >
          <IdeaStopIcon size={13} disabled />
        </button>

        <div className="h-[16px] w-[1px] bg-[#D1D1D1] mx-1" />

        {/* Classic Git: 工具组 */}
        {isRepo && (
          <>
            <span className="text-[12px] text-[#000000] mr-0.5">Git:</span>
            <button
              type="button"
              onClick={() => rootPath && void remoteOp(rootPath, "pull")}
              className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
              title="Update Project / Pull (Ctrl+T)"
            >
              <IdeaGitUpdateIcon size={15} />
            </button>
            <button
              type="button"
              onClick={openGitAndFocusCommit}
              className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
              title="Commit... (Ctrl+K)"
            >
              <IdeaGitCommitIcon size={15} />
            </button>
            <button
              type="button"
              onClick={() => rootPath && useUiStore.getState().setGitPushModalOpen(true)}
              className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
              title="Push... (Ctrl+Shift+K)"
            >
              <IdeaGitPushIcon size={15} />
            </button>
            <button
              type="button"
              onClick={() => {
                setBottomOpen(true);
                useUiStore.getState().toggleBottomTab("git");
                useUiStore.getState().setBottomOpen(true);
                setSubTab("log");
                if (rootPath) void loadLog(rootPath, true);
              }}
              className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
              title="Show History (Git Log)"
            >
              <IdeaHistoryIcon size={15} />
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
                } else {
                  setStatusMessage("Select an unstaged file in Git Local Changes to rollback");
                }
              }}
              className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
              title="Rollback..."
            >
              <IdeaRollbackIcon size={15} />
            </button>

            <div className="h-[16px] w-[1px] bg-[#D1D1D1] mx-1" />
          </>
        )}

        {/* Search Everywhere + Find in Files + Settings */}
        <button
          type="button"
          onClick={() => setQuickOpenVisible(true)}
          className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title="Search Everywhere (Ctrl+P)"
        >
          <IdeaSearchIcon size={15} />
        </button>
        <button
          type="button"
          onClick={() => setGlobalSearchVisible(true)}
          className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] flex items-center justify-center"
          title="Find in Files (Ctrl+Shift+F)"
        >
          <FileSearch size={14} strokeWidth={1.6} />
        </button>
      </div>
    </div>
  );
}
