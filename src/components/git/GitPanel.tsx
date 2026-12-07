import { Minus, GitBranch } from "lucide-react";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { LocalChangesView } from "./LocalChangesView";
import { LogView } from "./LogView";

export function GitPanel() {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const isRepo = useGitStore((s) => s.isRepo);
  const subTab = useGitStore((s) => s.subTab);
  const setSubTab = useGitStore((s) => s.setSubTab);
  const initRepo = useGitStore((s) => s.initRepo);
  const loadLog = useGitStore((s) => s.loadLog);
  const setBottomOpen = useUiStore((s) => s.setBottomOpen);

  return (
    <div className="h-full flex flex-col bg-chrome">
      {/* 顶部经典 Git: Local Changes | Log 标签栏 */}
      <div className="h-[26px] px-2.5 border-b border-subtle flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-3 h-full text-[12px]">
          <span className="font-semibold text-ink">Git:</span>
          <button
            type="button"
            onClick={() => setSubTab("changes")}
            className={`relative h-full px-1 flex items-center ${
              subTab === "changes" ? "text-ink font-semibold" : "text-inkMuted hover:text-ink"
            }`}
          >
            Local Changes
            {subTab === "changes" && (
              <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-accent" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab("log");
              if (rootPath) void loadLog(rootPath, true);
            }}
            className={`relative h-full px-1 flex items-center ${
              subTab === "log" ? "text-ink font-semibold" : "text-inkMuted hover:text-ink"
            }`}
          >
            Log
            {subTab === "log" && (
              <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-accent" />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setBottomOpen(false)}
          className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
          title="隐藏 Git 面板 (Alt+9)"
        >
          <Minus size={12} strokeWidth={1.5} />
        </button>
      </div>

      {/* 主体 */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {!isRepo ? (
          <div className="h-full flex flex-col items-center justify-center bg-editor text-[12px] text-inkMuted">
            <GitBranch size={24} strokeWidth={1.4} className="mb-2 text-inkMuted" />
            <p className="mb-3">当前目录尚未初始化 Git 仓库</p>
            <button
              type="button"
              onClick={() => rootPath && void initRepo(rootPath)}
              className="px-3 py-1.5 rounded bg-accent text-white font-medium hover:opacity-90"
            >
              Initialize Git Repository
            </button>
          </div>
        ) : subTab === "changes" ? (
          <LocalChangesView />
        ) : (
          <LogView />
        )}
      </div>
    </div>
  );
}
