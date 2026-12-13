import { useEffect, useState } from "react";
import { Minus, Plus, ChevronDown } from "lucide-react";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { getActiveShortcut } from "../../utils/keymap";
import { LocalChangesView } from "./LocalChangesView";
import { LogView } from "./LogView";
import { IdeaGitFetchIcon, IdeaRefreshIcon, IdeaToolGitIcon } from "../icons/IdeaIcons";

export function GitPanel() {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const isRepo = useGitStore((s) => s.isRepo);
  const subTab = useGitStore((s) => s.subTab);
  const logBranch = useGitStore((s) => s.logBranch);
  const currentBranch = useGitStore((s) => s.branch);
  const setSubTab = useGitStore((s) => s.setSubTab);
  const initRepo = useGitStore((s) => s.initRepo);
  const refreshStatus = useGitStore((s) => s.refreshStatus);
  const refreshBranches = useGitStore((s) => s.refreshBranches);
  const refreshTags = useGitStore((s) => s.refreshTags);
  const loadLog = useGitStore((s) => s.loadLog);
  const remoteOp = useGitStore((s) => s.remoteOp);
  const busyAction = useGitStore((s) => s.busyAction);
  const setBottomOpen = useUiStore((s) => s.setBottomOpen);
  const keybindings = useUiStore((s) => s.keybindings);
  const fetchShortcut = getActiveShortcut("fetch", keybindings);
  const [logMounted, setLogMounted] = useState(subTab === "log");

  useEffect(() => {
    setLogMounted(useGitStore.getState().subTab === "log");
  }, [rootPath]);

  useEffect(() => {
    if (subTab === "log") {
      setLogMounted(true);
    }
  }, [subTab]);

  const openLogTab = () => {
    setLogMounted(true);
    setSubTab("log");
    if (!rootPath) return;
    const { commits, selectedCommit, loadLog: doLoadLog, selectCommit } = useGitStore.getState();
    if (commits.length === 0) {
      void doLoadLog(rootPath, true);
    } else if (!selectedCommit) {
      void selectCommit(rootPath, commits[0]);
    }
  };

  const logTabLabel = logBranch
    ? `Log: ${logBranch === "HEAD" ? currentBranch || "HEAD" : logBranch}`
    : "Log";

  return (
    <div className="h-full flex flex-col bg-[#F2F2F2]">
      {/* 顶部经典 Git: Local Changes | Log 标签栏 */}
      <div className="h-[26px] px-2 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-0.5 h-full text-[12px]">
          <span className="text-[#000000] mr-2 pl-0.5">Git:</span>
          <button
            type="button"
            onClick={() => setSubTab("changes")}
            className={`relative h-full px-2.5 flex items-center transition-colors ${
              subTab === "changes"
                ? "bg-[#E2E2E2] text-[#000000] font-medium"
                : "text-[#1D1D1D] hover:bg-[#E5E5E5]"
            }`}
          >
            Local Changes
            {subTab === "changes" && (
              <span className="absolute left-0 right-0 bottom-0 h-[3px] bg-[#4083C9]" />
            )}
          </button>
          <button
            type="button"
            onClick={openLogTab}
            className={`relative h-full px-2.5 flex items-center transition-colors ${
              subTab === "log"
                ? "bg-[#E2E2E2] text-[#000000] font-medium"
                : "text-[#1D1D1D] hover:bg-[#E5E5E5]"
            }`}
          >
            {logTabLabel}
            {subTab === "log" && (
              <span className="absolute left-0 right-0 bottom-0 h-[3px] bg-[#4083C9]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setLogMounted(true);
              setSubTab("log");
              if (rootPath) void loadLog(rootPath, true);
            }}
            className="w-[22px] h-[20px] ml-1 rounded-[3px] hover:bg-[#DFDFDF] text-[#6E6E6E] flex items-center justify-center"
            title="New Log Tab"
          >
            <Plus size={12} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (subTab === "changes") {
                openLogTab();
              } else {
                setSubTab("changes");
              }
            }}
            className="w-[18px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] text-[#6E6E6E] flex items-center justify-center"
            title="Switch Git View"
          >
            <ChevronDown size={11} strokeWidth={1.6} />
          </button>
        </div>

        <div className="flex items-center gap-0.5 text-[#6E6E6E]">
          {isRepo && (
            <button
              type="button"
              disabled={!rootPath || busyAction !== null}
              onClick={() => rootPath && void remoteOp(rootPath, "fetch")}
              className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent flex items-center justify-center"
              title={fetchShortcut ? `Fetch All & Prune (${fetchShortcut})` : "Fetch All & Prune"}
            >
              <IdeaGitFetchIcon
                size={13}
                className={busyAction === "Running Git Fetch..." ? "animate-pulse" : ""}
              />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!rootPath) return;
              void refreshStatus(rootPath);
              void refreshBranches(rootPath);
              void refreshTags(rootPath);
              if (subTab === "log") void loadLog(rootPath, true);
            }}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
            title="Refresh Git Status"
          >
            <IdeaRefreshIcon size={13} />
          </button>
          <button
            type="button"
            onClick={() => setBottomOpen(false)}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
            title="Hide (Shift+Esc)"
          >
            <Minus size={13} strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* 主体 */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {!isRepo ? (
          <div className="h-full flex flex-col items-center justify-center bg-[#FFFFFF] text-[12px] text-[#787878]">
            <IdeaToolGitIcon size={26} className="mb-2" />
            <p className="mb-3">
              {rootPath
                ? "No Git repository found in current workspace"
                : "Open a workspace folder to use Git integration"}
            </p>
            {rootPath && (
              <button
                type="button"
                onClick={() => void initRepo(rootPath)}
                className="px-3 py-1 idea-btn-primary text-[12px]"
              >
                Initialize Git Repository
              </button>
            )}
          </div>
        ) : (
          <>
            <div className={subTab === "changes" ? "h-full" : "hidden"}>
              <LocalChangesView key={rootPath ?? "none"} />
            </div>
            {logMounted && (
              <div className={subTab === "log" ? "h-full" : "hidden"}>
                <LogView key={rootPath ?? "none"} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
