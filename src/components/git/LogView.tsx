import { useEffect } from "react";
import { Search, GitCommitHorizontal } from "lucide-react";
import { useGitStore } from "../../stores/gitStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";
import { DiffViewer } from "./DiffViewer";

export function LogView() {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const commits = useGitStore((s) => s.commits);
  const logHasMore = useGitStore((s) => s.logHasMore);
  const logFilter = useGitStore((s) => s.logFilter);
  const selectedCommit = useGitStore((s) => s.selectedCommit);
  const commitFiles = useGitStore((s) => s.commitFiles);
  const selectedCommitFile = useGitStore((s) => s.selectedCommitFile);
  const selectedDiff = useGitStore((s) => s.selectedDiff);

  const setLogFilter = useGitStore((s) => s.setLogFilter);
  const loadLog = useGitStore((s) => s.loadLog);
  const selectCommit = useGitStore((s) => s.selectCommit);
  const selectCommitFile = useGitStore((s) => s.selectCommitFile);

  useEffect(() => {
    if (rootPath && commits.length === 0) {
      void loadLog(rootPath, true);
    }
  }, [rootPath, commits.length, loadLog]);

  return (
    <div className="h-full flex min-h-0 overflow-hidden bg-editor">
      {/* 左栏：Commit 历史列表 */}
      <div className="w-[340px] min-w-[230px] border-r border-subtle flex flex-col shrink-0">
        <div className="h-[26px] px-2 bg-chrome border-b border-subtle flex items-center gap-1.5">
          <Search size={12} strokeWidth={1.5} className="text-inkMuted shrink-0" />
          <input
            value={logFilter}
            onChange={(e) => setLogFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && rootPath) void loadLog(rootPath, true);
            }}
            placeholder="过滤提交信息或作者 (回车检索)..."
            className="flex-1 bg-transparent text-[12px] text-ink focus:outline-none"
          />
        </div>

        <div className="flex-1 overflow-y-auto select-none">
          {commits.length === 0 ? (
            <div className="p-4 text-[12px] text-inkMuted text-center">暂无提交历史</div>
          ) : (
            commits.map((c) => {
              const active = selectedCommit?.hash === c.hash;
              return (
                <div
                  key={c.hash}
                  onClick={() => rootPath && void selectCommit(rootPath, c)}
                  className={`px-2.5 py-1.5 border-b border-[#F2F3F7] cursor-pointer text-[12px] ${
                    active ? "bg-[var(--selection-active)]" : "hover:bg-hover"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <GitCommitHorizontal size={12} className="text-accent shrink-0" />
                    <span className="font-medium text-ink truncate flex-1">{c.message}</span>
                    {c.refs && (
                      <span className="px-1.5 py-0.2 bg-[#E6EEFE] text-[#0B57D0] rounded-[3px] text-[10px] font-mono shrink-0">
                        {c.refs}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 pl-4 flex items-center gap-2 text-[11px] text-inkMuted">
                    <span className="font-mono">{c.shortHash}</span>
                    <span>·</span>
                    <span>{c.author}</span>
                    <span className="ml-auto">{c.date}</span>
                  </div>
                </div>
              );
            })
          )}
          {logHasMore && commits.length > 0 && (
            <button
              type="button"
              onClick={() => rootPath && void loadLog(rootPath, false)}
              className="w-full py-1.5 text-[11px] text-accent hover:bg-hover"
            >
              加载更多提交记录...
            </button>
          )}
        </div>
      </div>

      {/* 中栏：选中 Commit 的变更文件 */}
      <div className="w-[190px] min-w-[150px] border-r border-subtle flex flex-col shrink-0 bg-chrome">
        <div className="h-[26px] px-2.5 border-b border-subtle flex items-center text-[11px] font-semibold text-ink">
          变更文件 ({commitFiles.length})
        </div>
        <div className="flex-1 overflow-y-auto py-1 select-none">
          {commitFiles.map((f) => {
            const active = selectedCommitFile?.path === f.path;
            return (
              <div
                key={f.path}
                onClick={() => rootPath && void selectCommitFile(rootPath, f)}
                className={`h-[22px] px-2 flex items-center gap-1.5 cursor-pointer text-[12px] ${
                  active ? "bg-[var(--selection-active)]" : "hover:bg-hover"
                }`}
              >
                <FileTypeIcon name={f.name} size={13} />
                <span className={`truncate ${gitStatusTextClass(f.status)}`}>{f.name}</span>
                {f.dir && (
                  <span className="text-[11px] text-inkMuted truncate ml-auto">{f.dir}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 右栏：历史 Diff */}
      <div className="flex-1 min-w-0 h-full overflow-hidden">
        <DiffViewer diff={selectedDiff} />
      </div>
    </div>
  );
}
