import { useEffect, useRef, useState } from "react";
import {
  Copy,
  FileDiff,
  FileText,
  FolderOpen,
  Plus,
  Minus,
  ChevronDown,
  ChevronRight,
  RotateCcw,
} from "lucide-react";
import { backend } from "../../services/backend";
import type { GitFileEntry } from "../../types/models";
import { openContextMenu } from "../../stores/contextMenuStore";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";
import {
  IdeaRefreshIcon,
  IdeaGitCommitIcon,
  IdeaRollbackIcon,
} from "../icons/IdeaIcons";
import { DiffViewer } from "./DiffViewer";

export function LocalChangesView() {
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const staged = useGitStore((s) => s.staged);
  const unstaged = useGitStore((s) => s.unstaged);
  const selectedChange = useGitStore((s) => s.selectedChange);
  const selectedDiff = useGitStore((s) => s.selectedDiff);
  const refreshStatus = useGitStore((s) => s.refreshStatus);
  const selectChangeFile = useGitStore((s) => s.selectChangeFile);
  const stageFiles = useGitStore((s) => s.stageFiles);
  const unstageFiles = useGitStore((s) => s.unstageFiles);
  const rollbackFiles = useGitStore((s) => s.rollbackFiles);
  const commit = useGitStore((s) => s.commit);

  const commitFocusTrigger = useUiStore((s) => s.commitFocusTrigger);

  const [stagedOpen, setStagedOpen] = useState(true);
  const [changesOpen, setChangesOpen] = useState(true);
  const [unversionedOpen, setUnversionedOpen] = useState(true);
  const [commitMessage, setCommitMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const [leftWidth, setLeftWidth] = useState(() => {
    try {
      const raw = localStorage.getItem("ider_git_changes_left_width_v1");
      const n = raw ? Number(raw) : NaN;
      if (!Number.isNaN(n) && n >= 180) return n;
    } catch {
      // ignore
    }
    return 340;
  });
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [confirmRollback, setConfirmRollback] = useState<GitFileEntry | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const msgInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem("ider_git_changes_left_width_v1", String(leftWidth));
    } catch {
      // ignore
    }
  }, [leftWidth]);

  useEffect(() => {
    const onEscape = () => setConfirmRollback(null);
    window.addEventListener("ider:escape", onEscape);
    return () => window.removeEventListener("ider:escape", onEscape);
  }, []);

  useEffect(() => {
    if (commitFocusTrigger > 0) {
      msgInputRef.current?.focus();
    }
  }, [commitFocusTrigger]);

  const trackedUnstaged = unstaged.filter((e) => !e.untracked && e.status !== "U");
  const unversionedFiles = unstaged.filter((e) => e.untracked || e.status === "U");

  const handleAmendToggle = async (checked: boolean) => {
    setAmend(checked);
    if (checked && !commitMessage.trim() && rootPath) {
      try {
        const last = await backend.gitLastCommitMessage(rootPath);
        if (last) setCommitMessage(last);
      } catch {
        // ignore
      }
    }
  };

  const handleCommit = async (pushAfter = false) => {
    if (!rootPath) return;
    if (staged.length === 0 && unstaged.length > 0) {
      await stageFiles(
        rootPath,
        unstaged.map((f) => f.path),
      );
    }
    const ok = await commit(rootPath, commitMessage, amend, pushAfter);
    if (ok) {
      setCommitMessage("");
      setAmend(false);
    }
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setDraggingSplit(true);
    document.body.classList.add("ider-resizing-col");
    const startX = e.clientX;
    const startW = leftWidth;
    const onMove = (ev: MouseEvent) => {
      const totalWidth = containerRef.current?.clientWidth || window.innerWidth;
      const maxW = Math.max(260, totalWidth - 220);
      setLeftWidth(Math.round(Math.min(maxW, Math.max(180, startW + (ev.clientX - startX)))));
    };
    const onUp = () => {
      setDraggingSplit(false);
      document.body.classList.remove("ider-resizing-col");
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("blur", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("blur", onUp);
  };

  const renderEntryRow = (entry: GitFileEntry) => {
    const isSelected =
      selectedChange?.path === entry.path && selectedChange?.staged === entry.staged;

    const fullPath = rootPath
      ? `${rootPath.replace(/[\\/]+$/, "")}\\${entry.path.replace(/\//g, "\\")}`
      : entry.path;

    return (
      <div
        key={`${entry.staged ? "S" : "U"}-${entry.path}`}
        onClick={() => rootPath && void selectChangeFile(rootPath, entry)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (rootPath) {
            void selectChangeFile(rootPath, entry);
          }
          openContextMenu(e.clientX, e.clientY, [
            {
              label: "Show Diff",
              icon: <FileDiff size={13} strokeWidth={1.6} />,
              onClick: () => {
                if (rootPath) void selectChangeFile(rootPath, entry);
              },
            },
            {
              label: "Jump to Source",
              icon: <FileText size={13} strokeWidth={1.6} />,
              disabled: !rootPath || entry.status === "D",
              onClick: () => {
                if (rootPath) void useEditorStore.getState().openFile(fullPath, rootPath);
              },
            },
            { divider: true },
            entry.staged
              ? {
                  label: "Unstage",
                  icon: <Minus size={13} strokeWidth={1.7} />,
                  onClick: () => {
                    if (rootPath) void unstageFiles(rootPath, [entry.path]);
                  },
                }
              : {
                  label: "Stage",
                  icon: <Plus size={13} strokeWidth={1.7} />,
                  onClick: () => {
                    if (rootPath) void stageFiles(rootPath, [entry.path]);
                  },
                },
            {
              label: entry.untracked ? "Delete Untracked File..." : "Rollback...",
              icon: <RotateCcw size={13} strokeWidth={1.6} />,
              danger: true,
              onClick: () => setConfirmRollback(entry),
            },
            { divider: true },
            {
              label: "Copy Path/Reference",
              icon: <Copy size={13} strokeWidth={1.6} />,
              children: [
                {
                  label: "Path From Content Root",
                  onClick: () => {
                    void navigator.clipboard?.writeText(entry.path);
                    useUiStore.getState().setStatusMessage(`Copied relative path: ${entry.path}`);
                  },
                },
                {
                  label: "Absolute Path",
                  onClick: () => {
                    void navigator.clipboard?.writeText(fullPath);
                    useUiStore.getState().setStatusMessage(`Copied path: ${fullPath}`);
                  },
                },
                {
                  label: "File Name",
                  onClick: () => {
                    void navigator.clipboard?.writeText(entry.name);
                    useUiStore.getState().setStatusMessage(`Copied file name: ${entry.name}`);
                  },
                },
              ],
            },
            {
              label: "Open In Explorer",
              icon: <FolderOpen size={13} strokeWidth={1.6} />,
              disabled: !rootPath,
              onClick: () => void backend.revealInExplorer(fullPath),
            },
          ]);
        }}
        className={`idea-tree-row group h-[22px] pl-6 pr-2 flex items-center gap-1.5 cursor-pointer text-[12px] ${
          isSelected ? "selected" : "hover:bg-[#EDF5FC]"
        }`}
      >
        <FileTypeIcon name={entry.name} size={14} />
        <span
          className={`truncate ${gitStatusTextClass(entry.status, {
            untracked: entry.untracked,
          })}`}
        >
          {entry.name}
        </span>
        {entry.dir && (
          <span className="text-[11px] text-[#787878] truncate flex-1">
            {entry.dir.replace(/\//g, "\\")}
          </span>
        )}
        {!entry.dir && <span className="flex-1" />}

        {/* 悬停才浮现的行内操作图标 */}
        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
          {entry.staged ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (rootPath) void unstageFiles(rootPath, [entry.path]);
              }}
              className="idea-row-action p-0.5 rounded-[2px] hover:bg-[#DFDFDF] text-[#595959] hover:text-[#000000]"
              title="Unstage"
            >
              <Minus size={11} strokeWidth={1.8} />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (rootPath) void stageFiles(rootPath, [entry.path]);
                }}
                className="idea-row-action p-0.5 rounded-[2px] hover:bg-[#DFDFDF] text-[#0A7700]"
                title="Stage"
              >
                <Plus size={11} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmRollback(entry);
                }}
                className="idea-row-action p-0.5 rounded-[2px] hover:bg-[#DFDFDF] text-[#D51010]"
                title="Rollback"
              >
                <RotateCcw size={11} strokeWidth={1.6} />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div ref={containerRef} className="h-full flex min-h-0 overflow-hidden bg-[#F2F2F2]">
      {/* 最左侧竖排经典 IntelliJ 工具条 */}
      <div className="w-[26px] border-r border-[#D1D1D1] flex flex-col items-center py-1 gap-1 shrink-0 bg-[#F2F2F2]">
        <button
          type="button"
          onClick={() => rootPath && void refreshStatus(rootPath)}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title="Refresh"
        >
          <IdeaRefreshIcon size={14} blue />
        </button>
        <button
          type="button"
          onClick={() => msgInputRef.current?.focus()}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title="Commit (Ctrl+K)"
        >
          <IdeaGitCommitIcon size={15} />
        </button>
        <button
          type="button"
          onClick={() => {
            if (selectedChange && !selectedChange.staged) {
              setConfirmRollback(selectedChange);
            }
          }}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title="Rollback Selected"
        >
          <IdeaRollbackIcon size={14} />
        </button>
        <div className="w-[14px] h-[1px] bg-[#D1D1D1] my-0.5" />
        <button
          type="button"
          onClick={() => {
            if (rootPath && unstaged.length > 0) {
              void stageFiles(
                rootPath,
                unstaged.map((f) => f.path),
              );
            }
          }}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] hover:text-[#000000] flex items-center justify-center"
          title="Stage All"
        >
          <Plus size={13} strokeWidth={1.7} />
        </button>
        <button
          type="button"
          onClick={() => {
            if (rootPath && staged.length > 0) {
              void unstageFiles(
                rootPath,
                staged.map((f) => f.path),
              );
            }
          }}
          className="w-[22px] h-[22px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] hover:text-[#000000] flex items-center justify-center"
          title="Unstage All"
        >
          <Minus size={13} strokeWidth={1.7} />
        </button>
      </div>

      {/* 左栏：Changes / Unversioned Files 分组树 + 底部 Commit 区域 */}
      <div
        style={{ width: `${leftWidth}px` }}
        tabIndex={0}
        className="idea-tree idea-tool-surface flex flex-col min-w-[180px] shrink-0 bg-[#FFFFFF] focus:outline-none overflow-hidden"
      >
        <div className="flex-1 min-h-0 overflow-y-auto py-0.5 select-none">
          {/* Staged Changes */}
          {staged.length > 0 && (
            <div>
              <div
                onClick={() => setStagedOpen((v) => !v)}
                className="h-[22px] px-2 flex items-center gap-1.5 cursor-pointer hover:bg-[#EDF5FC] text-[12px]"
              >
                <span className="text-[#6E6E6E]">
                  {stagedOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </span>
                <span className="font-semibold text-[#000000]">Staged</span>
                <span className="text-[11px] text-[#787878]">
                  {staged.length} {staged.length === 1 ? "file" : "files"}
                </span>
              </div>
              {stagedOpen && staged.map(renderEntryRow)}
            </div>
          )}

          {/* Changes (tracked modified/deleted/added) */}
          <div>
            <div
              onClick={() => setChangesOpen((v) => !v)}
              className="h-[22px] px-2 flex items-center gap-1.5 cursor-pointer hover:bg-[#EDF5FC] text-[12px]"
            >
              <span className="text-[#6E6E6E]">
                {changesOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              </span>
              <span className="font-semibold text-[#000000]">Changes</span>
              <span className="text-[11px] text-[#787878]">
                {trackedUnstaged.length} {trackedUnstaged.length === 1 ? "file" : "files"}
              </span>
            </div>
            {changesOpen &&
              (trackedUnstaged.length === 0 ? (
                <div className="pl-7 py-1 text-[11px] text-[#787878]">No modified tracked files</div>
              ) : (
                trackedUnstaged.map(renderEntryRow)
              ))}
          </div>

          {/* Unversioned Files (exact IntelliJ IDEA Classic grouping!) */}
          {unversionedFiles.length > 0 && (
            <div className="mt-0.5">
              <div
                onClick={() => setUnversionedOpen((v) => !v)}
                className="h-[22px] px-2 flex items-center gap-1.5 cursor-pointer hover:bg-[#EDF5FC] text-[12px]"
              >
                <span className="text-[#6E6E6E]">
                  {unversionedOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </span>
                <span className="font-semibold text-[#000000]">Unversioned Files</span>
                <span className="text-[11px] text-[#787878]">
                  {unversionedFiles.length} {unversionedFiles.length === 1 ? "file" : "files"}
                </span>
              </div>
              {unversionedOpen && unversionedFiles.map(renderEntryRow)}
            </div>
          )}
        </div>

        {/* 经典 Commit 框 */}
        <div className="p-1.5 border-t border-[#D1D1D1] bg-[#F2F2F2] shrink-0">
          <textarea
            ref={msgInputRef}
            rows={2}
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                void handleCommit(false);
              }
            }}
            placeholder="Commit Message... (Ctrl+Enter)"
            className="w-full px-2 py-1 text-[12px] leading-[1.35] bg-white text-[#000000] border border-[#C4C4C4] rounded-[2px] resize-none focus:outline-none focus:border-[#4F9EE3]"
          />
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <label className="inline-flex items-center gap-1.5 text-[#000000] cursor-pointer">
              <input
                type="checkbox"
                checked={amend}
                onChange={(e) => void handleAmendToggle(e.target.checked)}
                className="accent-[#3672B8]"
              />
              <span>Amend</span>
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCommit(false)}
                className="px-3 py-0.5 idea-btn-primary font-medium"
              >
                Commit
              </button>
              <button
                type="button"
                onClick={() => void handleCommit(true)}
                className="px-2.5 py-0.5 idea-btn-default"
              >
                Commit and Push...
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 拖拽条 */}
      <div
        onMouseDown={startResize}
        onDoubleClick={() => setLeftWidth(340)}
        className={`ider-splitter-v ${draggingSplit ? "dragging" : ""}`}
        title="Drag to resize, double-click to reset"
      />

      {/* 右栏：Diff 对比视图 */}
      <div className="flex-1 min-w-0 h-full overflow-hidden">
        <DiffViewer diff={selectedDiff} />
      </div>

      {/* Rollback 确认弹窗 */}
      {confirmRollback && (
        <div className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center">
          <div className="w-80 bg-[#F2F2F2] border border-[#C4C4C4] shadow-lg overflow-hidden text-[12px]">
            <div className="px-3 py-2 bg-[#F2F2F2] border-b border-[#D1D1D1] font-semibold text-[#000000]">
              Rollback Changes
            </div>
            <div className="p-4 bg-white">
              <p className="text-[#1D1D1D] mb-4 break-all">
                Discard local changes in{" "}
                <span className="font-semibold">{confirmRollback.path}</span>? This cannot be undone.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmRollback(null)}
                  className="px-3 py-1 idea-btn-default"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const target = confirmRollback;
                    setConfirmRollback(null);
                    if (rootPath) {
                      await rollbackFiles(
                        rootPath,
                        target.untracked ? [] : [target.path],
                        target.untracked ? [target.path] : [],
                      );
                    }
                  }}
                  className="px-3 py-1 idea-btn-primary"
                >
                  Rollback
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
