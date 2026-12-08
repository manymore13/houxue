import { useEffect, useRef, useState } from "react";
import { GitBranch, X } from "lucide-react";
import { useGitStore } from "../../stores/gitStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";
import { IdeaRefreshIcon, IdeaSearchIcon } from "../icons/IdeaIcons";
import { DiffViewer } from "./DiffViewer";
import { LogBranchTree } from "./LogBranchTree";

const LOG_WIDTHS_KEY = "ider_git_log_widths_v1";
const DEFAULT_BRANCH_WIDTH = 195;
const DEFAULT_COMMITS_WIDTH = 360;
const DEFAULT_FILES_WIDTH = 210;

interface LogPaneWidths {
  branchWidth: number;
  commitsWidth: number;
  filesWidth: number;
}

function loadSavedWidths(): LogPaneWidths {
  try {
    const raw = localStorage.getItem(LOG_WIDTHS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LogPaneWidths>;
      return {
        branchWidth:
          typeof parsed.branchWidth === "number" && parsed.branchWidth >= 130
            ? parsed.branchWidth
            : DEFAULT_BRANCH_WIDTH,
        commitsWidth:
          typeof parsed.commitsWidth === "number" && parsed.commitsWidth >= 200
            ? parsed.commitsWidth
            : DEFAULT_COMMITS_WIDTH,
        filesWidth:
          typeof parsed.filesWidth === "number" && parsed.filesWidth >= 140
            ? parsed.filesWidth
            : DEFAULT_FILES_WIDTH,
      };
    }
  } catch {
    // ignore
  }
  return {
    branchWidth: DEFAULT_BRANCH_WIDTH,
    commitsWidth: DEFAULT_COMMITS_WIDTH,
    filesWidth: DEFAULT_FILES_WIDTH,
  };
}

export function LogView() {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const commits = useGitStore((s) => s.commits);
  const logHasMore = useGitStore((s) => s.logHasMore);
  const logFilter = useGitStore((s) => s.logFilter);
  const logBranch = useGitStore((s) => s.logBranch);
  const currentBranch = useGitStore((s) => s.branch);
  const selectedCommit = useGitStore((s) => s.selectedCommit);
  const commitFiles = useGitStore((s) => s.commitFiles);
  const selectedCommitFile = useGitStore((s) => s.selectedCommitFile);
  const selectedDiff = useGitStore((s) => s.selectedDiff);

  const setLogFilter = useGitStore((s) => s.setLogFilter);
  const setLogBranch = useGitStore((s) => s.setLogBranch);
  const loadLog = useGitStore((s) => s.loadLog);
  const refreshBranches = useGitStore((s) => s.refreshBranches);
  const refreshTags = useGitStore((s) => s.refreshTags);
  const selectCommit = useGitStore((s) => s.selectCommit);
  const selectCommitFile = useGitStore((s) => s.selectCommitFile);

  const containerRef = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<LogPaneWidths>(loadSavedWidths);
  const [branchesVisible, setBranchesVisible] = useState(true);
  const [draggingPane, setDraggingPane] = useState<"branch" | "commits" | "files" | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(LOG_WIDTHS_KEY, JSON.stringify(widths));
    } catch {
      // ignore
    }
  }, [widths]);

  const startResize = (pane: "branch" | "commits" | "files") => (e: React.MouseEvent) => {
    e.preventDefault();
    setDraggingPane(pane);
    document.body.classList.add("ider-resizing-col");
    const startX = e.clientX;
    const startWidths = { ...widths };

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const totalWidth = containerRef.current?.clientWidth || window.innerWidth;
      const minDiffWidth = 140;

      setWidths((prev) => {
        if (pane === "branch") {
          const maxW = Math.max(
            160,
            Math.min(460, totalWidth - prev.commitsWidth - prev.filesWidth - minDiffWidth),
          );
          const next = Math.round(Math.min(maxW, Math.max(130, startWidths.branchWidth + dx)));
          return { ...prev, branchWidth: next };
        }
        if (pane === "commits") {
          const usedBranch = branchesVisible ? prev.branchWidth : 0;
          const maxW = Math.max(240, totalWidth - usedBranch - prev.filesWidth - minDiffWidth);
          const next = Math.round(Math.min(maxW, Math.max(200, startWidths.commitsWidth + dx)));
          return { ...prev, commitsWidth: next };
        }
        const usedBranch = branchesVisible ? prev.branchWidth : 0;
        const maxW = Math.max(160, totalWidth - usedBranch - prev.commitsWidth - minDiffWidth);
        const next = Math.round(Math.min(maxW, Math.max(140, startWidths.filesWidth + dx)));
        return { ...prev, filesWidth: next };
      });
    };

    const onUp = () => {
      setDraggingPane(null);
      document.body.classList.remove("ider-resizing-col");
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("blur", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("blur", onUp);
  };

  const activeBranchLabel =
    logBranch === "HEAD" ? (currentBranch ? `HEAD (${currentBranch})` : "HEAD") : logBranch;

  return (
    <div ref={containerRef} className="h-full flex min-h-0 overflow-hidden bg-[#FFFFFF]">
      {/* 最左栏：IntelliJ 风格分支 & 标签树 */}
      {branchesVisible && (
        <>
          <LogBranchTree width={widths.branchWidth} />
          <div
            onMouseDown={startResize("branch")}
            onDoubleClick={() => setWidths((p) => ({ ...p, branchWidth: DEFAULT_BRANCH_WIDTH }))}
            className={`ider-splitter-v ${draggingPane === "branch" ? "dragging" : ""}`}
            title="Drag to resize branch panel, double-click to reset"
          />
        </>
      )}

      {/* 左中栏：Commit 历史列表 */}
      <div
        style={{ width: `${widths.commitsWidth}px` }}
        tabIndex={0}
        className="idea-tree min-w-[200px] flex flex-col shrink-0 focus:outline-none overflow-hidden"
      >
        <div className="h-[26px] px-1.5 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setBranchesVisible((v) => !v)}
            className={`w-[20px] h-[20px] rounded-[3px] flex items-center justify-center shrink-0 ${
              branchesVisible
                ? "bg-[#DFDFDF] text-[#000000]"
                : "text-[#6E6E6E] hover:bg-[#DFDFDF]"
            }`}
            title={branchesVisible ? "Hide Branches Panel" : "Show Branches Panel"}
          >
            <GitBranch size={12} strokeWidth={1.7} />
          </button>

          <div className="idea-control-surface flex-1 min-w-0 h-[20px] px-1.5 bg-white border border-[#C4C4C4] rounded-[2px] flex items-center gap-1 focus-within:border-[#4F9EE3]">
            <IdeaSearchIcon size={12} className="shrink-0" />
            <input
              value={logFilter}
              onChange={(e) => setLogFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && rootPath) void loadLog(rootPath, true);
              }}
              placeholder="Text or hash (Enter)..."
              className="flex-1 min-w-0 bg-transparent text-[11.5px] text-[#000000] focus:outline-none"
            />
            {logFilter && (
              <button
                type="button"
                onClick={() => {
                  setLogFilter("");
                  if (rootPath) void loadLog(rootPath, true);
                }}
                className="text-[#6E6E6E] hover:text-[#000000]"
                title="Clear search"
              >
                <X size={11} />
              </button>
            )}
          </div>

          {activeBranchLabel && (
            <span
              className="inline-flex items-center gap-1 px-1.5 h-[20px] bg-[#E3ECF7] border border-[#B8D0EB] rounded-[2px] text-[11px] text-[#0032A0] shrink-0 max-w-[130px]"
              title={`Filtering by branch: ${activeBranchLabel}`}
            >
              <span className="truncate">Branch: {activeBranchLabel}</span>
              <button
                type="button"
                onClick={() => rootPath && void setLogBranch(rootPath, null)}
                className="hover:bg-[#C9DCF2] rounded-[2px] p-0.5 shrink-0"
                title="Clear branch filter (show all)"
              >
                <X size={10} />
              </button>
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              if (!rootPath) return;
              void refreshBranches(rootPath);
              void refreshTags(rootPath);
              void loadLog(rootPath, true);
            }}
            className="w-[20px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center shrink-0"
            title="Refresh Log & Branches"
          >
            <IdeaRefreshIcon size={12} />
          </button>
        </div>

        <div className="idea-tool-surface flex-1 overflow-y-auto select-none bg-[#FFFFFF] py-0.5">
          {commits.length === 0 ? (
            <div className="p-4 text-[12px] text-[#787878] text-center">No commits found</div>
          ) : (
            commits.map((c, idx) => {
              const active = selectedCommit?.hash === c.hash;
              const isFirst = idx === 0;
              const isLast = idx === commits.length - 1;
              return (
                <div
                  key={c.hash}
                  onClick={() => rootPath && void selectCommit(rootPath, c)}
                  className={`idea-tree-row relative px-2.5 py-1 cursor-pointer text-[12px] leading-[1.35] ${
                    active ? "selected" : "hover:bg-[#EDF5FC] text-[var(--text-primary)]"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {/* IntelliJ 风格紧凑垂直提交图节点 */}
                    <span className="relative w-3 h-[16px] flex items-center justify-center shrink-0">
                      {!isFirst && (
                        <span className="absolute top-[-6px] bottom-1/2 left-1/2 -translate-x-1/2 w-[1.5px] bg-[#6897BB]/70" />
                      )}
                      {!isLast && (
                        <span className="absolute top-1/2 bottom-[-18px] left-1/2 -translate-x-1/2 w-[1.5px] bg-[#6897BB]/70" />
                      )}
                      <span
                        className={`relative z-10 w-[7px] h-[7px] rounded-full ${
                          isFirst ? "bg-[#589DF6]" : "bg-[#6897BB]"
                        }`}
                      />
                    </span>
                    <span className="font-normal text-[var(--text-primary)] truncate flex-1">
                      {c.message}
                    </span>
                    {c.refs && (
                      <span className="idea-ref-badge px-1.5 py-[1px] bg-[#E3ECF7] text-[#0032A0] border border-[#B8D0EB] rounded-[2px] text-[10px] font-mono leading-tight shrink-0 max-w-[140px] truncate">
                        {c.refs}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 pl-5 flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <span className="font-mono opacity-85">{c.shortHash}</span>
                    <span className="opacity-60">·</span>
                    <span className="truncate">{c.author}</span>
                    <span className="ml-auto shrink-0 tabular-nums opacity-85">{c.date}</span>
                  </div>
                </div>
              );
            })
          )}
          {logHasMore && commits.length > 0 && (
            <button
              type="button"
              onClick={() => rootPath && void loadLog(rootPath, false)}
              className="w-full py-1.5 text-[11px] text-[#589DF6] hover:bg-[#EDF5FC]"
            >
              Load more commits...
            </button>
          )}
        </div>
      </div>

      {/* 拖拽条：Commit 列表 <-> 变更文件 */}
      <div
        onMouseDown={startResize("commits")}
        onDoubleClick={() => setWidths((p) => ({ ...p, commitsWidth: DEFAULT_COMMITS_WIDTH }))}
        className={`ider-splitter-v ${draggingPane === "commits" ? "dragging" : ""}`}
        title="Drag to resize commit list, double-click to reset"
      />

      {/* 右中栏：选中 Commit 的变更文件 */}
      <div
        style={{ width: `${widths.filesWidth}px` }}
        tabIndex={0}
        className="idea-tree idea-tool-surface min-w-[140px] flex flex-col shrink-0 bg-[#FFFFFF] focus:outline-none overflow-hidden"
      >
        <div className="h-[26px] px-2.5 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center text-[11.5px] font-medium text-[#000000] shrink-0">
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

      {/* 拖拽条：变更文件 <-> Diff */}
      <div
        onMouseDown={startResize("files")}
        onDoubleClick={() => setWidths((p) => ({ ...p, filesWidth: DEFAULT_FILES_WIDTH }))}
        className={`ider-splitter-v ${draggingPane === "files" ? "dragging" : ""}`}
        title="Drag to resize changed files panel, double-click to reset"
      />

      {/* 右栏：历史 Diff */}
      <div className="flex-1 min-w-[140px] h-full overflow-hidden">
        <DiffViewer
          diff={selectedDiff}
          oldLabel={selectedCommit ? `${selectedCommit.shortHash}^ (Parent)` : "Parent"}
          newLabel={selectedCommit ? `${selectedCommit.shortHash} (${selectedCommit.author})` : "Commit"}
        />
      </div>
    </div>
  );
}
