import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, FileSearch, Maximize2, Minimize2 } from "lucide-react";
import type { FileNode } from "../../types/models";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { usePlatform } from "../../hooks/usePlatform";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";
import { getActiveShortcut } from "../../utils/keymap";
import { joinPath } from "../../utils/pathUtils";
import {
  IdeaGitUpdateIcon,
  IdeaGitCommitIcon,
  IdeaGitPushIcon,
  IdeaHistoryIcon,
  IdeaRollbackIcon,
  IdeaSearchIcon,
  IdeaToolTerminalIcon,
} from "../icons/IdeaIcons";

export function BreadcrumbToolbar() {
  const t = useT();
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
  const busyAction = useGitStore((s) => s.busyAction);
  const selectedChange = useGitStore((s) => s.selectedChange);
  const rollbackFiles = useGitStore((s) => s.rollbackFiles);
  const setSubTab = useGitStore((s) => s.setSubTab);
  const loadLog = useGitStore((s) => s.loadLog);

  const { supportsTerminal } = usePlatform();
  const openGitAndFocusCommit = useUiStore((s) => s.openGitAndFocusCommit);
  const setQuickOpenVisible = useUiStore((s) => s.setQuickOpenVisible);
  const setGlobalSearchVisible = useUiStore((s) => s.setGlobalSearchVisible);
  const setBottomOpen = useUiStore((s) => s.setBottomOpen);
  const bottomOpen = useUiStore((s) => s.bottomOpen);
  const bottomTab = useUiStore((s) => s.bottomTab);
  const toggleBottomTab = useUiStore((s) => s.toggleBottomTab);
  const zenMode = useUiStore((s) => s.zenMode);
  const toggleZenMode = useUiStore((s) => s.toggleZenMode);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);
  const keybindings = useUiStore((s) => s.keybindings);
  const pullShortcut = getActiveShortcut("pull", keybindings);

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
      useUiStore.getState().pushToast("warning", t("status.readDirFailed", { error: String(err) }));
    }
  };

  const statusByRel = useMemo(() => {
    const map = new Map<string, { status: "M" | "A" | "D" | "R" | "U" | "C" | ""; untracked?: boolean }>();
    for (const f of staged) map.set(f.path.replace(/\\/g, "/"), { status: f.status });
    for (const f of unstaged) map.set(f.path.replace(/\\/g, "/"), { status: f.status, untracked: f.untracked });
    return map;
  }, [staged, unstaged]);

  const activeRelNorm = activeTab?.relativePath.replace(/\\/g, "/");
  const activeGitEntry = activeRelNorm ? statusByRel.get(activeRelNorm) : undefined;

  return (
    <div className="h-[30px] bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between px-2 gap-1 text-[12px] shrink-0 select-none">
      {/* 左侧导航面包屑 (wx-card > AGENTS.md) */}
      <div ref={popupRef} className="flex items-center min-w-0 flex-1 overflow-visible gap-0.5">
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

      {/* 右侧精简实用工具栏：Git + Workbench 快捷入口 */}
      <div className="flex items-center gap-1 shrink-0">
        {/* Classic Git: 工具组 */}
        {isRepo && (
          <>
            <span className="text-[12px] text-[#000000] mr-0.5">{t("toolbar.gitPrefix")}</span>
            <button
              type="button"
              disabled={!rootPath || busyAction !== null}
              onClick={() => rootPath && void remoteOp(rootPath, "pull")}
              className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent flex items-center justify-center"
              title={pullShortcut ? `${t("toolbar.pull")} (${pullShortcut})` : t("toolbar.pull")}
            >
              <IdeaGitUpdateIcon size={15} />
            </button>
            <button
              type="button"
              onClick={openGitAndFocusCommit}
              className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
              title={t("toolbar.commit")}
            >
              <IdeaGitCommitIcon size={15} />
            </button>
            <button
              type="button"
              onClick={() => rootPath && useUiStore.getState().setGitPushModalOpen(true)}
              className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
              title={t("toolbar.push")}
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
                if (rootPath) {
                  const { commits, selectedCommit, selectCommit } = useGitStore.getState();
                  if (commits.length === 0) {
                    void loadLog(rootPath, true);
                  } else if (!selectedCommit) {
                    void selectCommit(rootPath, commits[0]);
                  }
                }
              }}
              className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
              title={t("toolbar.history")}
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
                  setStatusMessage(t("status.selectUnstagedToRollback"));
                }
              }}
              className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
              title={t("toolbar.rollback")}
            >
              <IdeaRollbackIcon size={15} />
            </button>

            <div className="h-[16px] w-[1px] bg-[#D1D1D1] mx-1" />
          </>
        )}

        {/* Terminal + Zen Mode + Search Everywhere + Find in Files */}
        {supportsTerminal && (
          <button
            type="button"
            onClick={() => toggleBottomTab("terminal")}
            className={`w-[24px] h-[22px] rounded-[3px] flex items-center justify-center ${
              bottomOpen && bottomTab === "terminal"
                ? "bg-[#DFDFDF]"
                : "hover:bg-[#DFDFDF]"
            }`}
            title={t("toolbar.toggleTerminal")}
          >
            <IdeaToolTerminalIcon size={14} />
          </button>
        )}
        <button
          type="button"
          onClick={() => toggleZenMode()}
          className={`w-[24px] h-[22px] rounded-[3px] text-[#595959] flex items-center justify-center ${
            zenMode ? "bg-[#DFDFDF]" : "hover:bg-[#DFDFDF]"
          }`}
          title={zenMode ? t("toolbar.exitZen") : t("toolbar.enterZen")}
        >
          {zenMode ? (
            <Minimize2 size={13} strokeWidth={1.7} />
          ) : (
            <Maximize2 size={13} strokeWidth={1.7} />
          )}
        </button>
        <button
          type="button"
          onClick={() => setQuickOpenVisible(true)}
          className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title={t("toolbar.searchEverywhere")}
        >
          <IdeaSearchIcon size={15} />
        </button>
        <button
          type="button"
          onClick={() => setGlobalSearchVisible(true)}
          className="w-[24px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] flex items-center justify-center"
          title={t("toolbar.findInFiles")}
        >
          <FileSearch size={14} strokeWidth={1.6} />
        </button>
      </div>
    </div>
  );
}
