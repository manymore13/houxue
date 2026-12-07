import { useEffect } from "react";
import { GitCommitHorizontal } from "lucide-react";
import { useGitStore } from "../../stores/gitStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";
import { IdeaSearchIcon } from "../icons/IdeaIcons";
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
    <div className="h-full flex min-h-0 overflow-hidden bg-[#FFFFFF]">
      {/* 左栏：Commit 历史列表 */}
      <div
        tabIndex={0}
        className="idea-tree w-[340px] min-w-[230px] border-r border-[#D1D1D1] flex flex-col shrink-0 focus:outline-none"
      >
        <div className="h-[26px] px-2 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center gap-1.5">
          <IdeaSearchIcon size={13} className="shrink-0" />
          <input
            value={logFilter}
            onChange={(e) => setLogFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && rootPath) void loadLog(rootPath, true);
            }}
            placeholder="Text or hash (Enter to filter)..."
            className="flex-1 bg-transparent text-[12px] text-[#000000] focus:outline-none"
          />
        </div>

        <div className="flex-1 overflow-y-auto select-none bg-[#FFFFFF]">
          {commits.length === 0 ? (
            <div className="p-4 text-[12px] text-[#787878] text-center">No commits found</div>
          ) : (
            commits.map((c) => {
              const active = selectedCommit?.hash === c.hash;
              return (
                <div
                  key={c.hash}
                  onClick={() => rootPath && void selectCommit(rootPath, c)}
                  className={`idea-tree-row px-2.5 py-1.5 border-b border-[#EBEBEB] cursor-pointer text-[12px] ${
                    active ? "selected" : "hover:bg-[#EDF5FC]"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <GitCommitHorizontal size={12} className="text-[#4083C9] shrink-0" />
                    <span className="font-medium truncate flex-1">{c.message}</span>
                    {c.refs && (
                      <span className="idea-ref-badge px-1.5 py-0.2 bg-[#E3ECF7] text-[#0032A0] border border-[#B8D0EB] rounded-[2px] text-[10px] font-mono shrink-0">
                        {c.refs}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 pl-4 flex items-center gap-2 text-[11px] text-[#787878]">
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
              className="w-full py-1.5 text-[11px] text-[#2675BF] hover:bg-[#EDF5FC]"
            >
              Load more commits...
            </button>
          )}
        </div>
      </div>

      {/* 中栏：选中 Commit 的变更文件 */}
      <div
        tabIndex={0}
        className="idea-tree w-[200px] min-w-[150px] border-r border-[#D1D1D1] flex flex-col shrink-0 bg-[#FFFFFF] focus:outline-none"
      >
        <div className="h-[26px] px-2.5 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center text-[11.5px] font-medium text-[#000000]">
          Changed Files ({commitFiles.length})
        </div>
        <div className="flex-1 overflow-y-auto py-0.5 select-none">
          {commitFiles.map((f) => {
            const active = selectedCommitFile?.path === f.path;
            return (
              <div
                key={f.path}
                onClick={() => rootPath && void selectCommitFile(rootPath, f)}
                className={`idea-tree-row h-[22px] px-2 flex items-center gap-1.5 cursor-pointer text-[12px] ${
                  active ? "selected" : "hover:bg-[#EDF5FC]"
                }`}
              >
                <FileTypeIcon name={f.name} size={14} />
                <span className={`truncate ${gitStatusTextClass(f.status)}`}>{f.name}</span>
                {f.dir && (
                  <span className="text-[11px] text-[#787878] truncate ml-auto">{f.dir}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 右栏：历史 Diff */}
      <div className="flex-1 min-w-0 h-full overflow-hidden">
        <DiffViewer
          diff={selectedDiff}
          oldLabel={selectedCommit ? `${selectedCommit.shortHash}^ (Parent)` : "Parent"}
          newLabel={selectedCommit ? `${selectedCommit.shortHash} (${selectedCommit.author})` : "Commit"}
        />
      </div>
    </div>
  );
}
