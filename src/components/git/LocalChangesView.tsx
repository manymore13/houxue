import { useEffect, useRef, useState } from "react";
import {
  RefreshCw,
  Check,
  RotateCcw,
  Plus,
  Minus,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { backend } from "../../services/backend";
import type { GitFileEntry } from "../../types/models";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";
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
  const [unstagedOpen, setUnstagedOpen] = useState(true);
  const [commitMessage, setCommitMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const [leftWidth, setLeftWidth] = useState(340);
  const [confirmRollback, setConfirmRollback] = useState<GitFileEntry | null>(null);
  const msgInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (commitFocusTrigger > 0) {
      msgInputRef.current?.focus();
    }
  }, [commitFocusTrigger]);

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
    // If nothing is staged, auto-stage unstaged files for IDEA-like convenience?
    // Keep explicit staging unless user has staged items; if staged is empty and unstaged > 0, stage all first.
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
    const startX = e.clientX;
    const startW = leftWidth;
    const onMove = (ev: MouseEvent) => {
      setLeftWidth(Math.min(560, Math.max(240, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const renderEntryRow = (entry: GitFileEntry) => {
    const isSelected =
      selectedChange?.path === entry.path && selectedChange?.staged === entry.staged;

    return (
      <div
        key={`${entry.staged ? "S" : "U"}-${entry.path}`}
        onClick={() => rootPath && void selectChangeFile(rootPath, entry)}
        className={`group h-[22px] px-2 flex items-center gap-1.5 cursor-pointer text-[12px] ${
          isSelected ? "bg-[var(--selection-active)]" : "hover:bg-hover"
        }`}
      >
        <FileTypeIcon name={entry.name} size={13} />
        <span className={`truncate font-medium ${gitStatusTextClass(entry.status)}`}>
          {entry.name}
        </span>
        {entry.dir && (
          <span className="text-[11px] text-inkMuted truncate flex-1">{entry.dir}</span>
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
              className="p-0.5 rounded-[3px] hover:bg-[#DFE3EB] text-inkMuted hover:text-ink"
              title="取消暂存 (Unstage)"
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
                className="p-0.5 rounded-[3px] hover:bg-[#DFE3EB] text-[#067D17]"
                title="暂存 (Stage)"
              >
                <Plus size={11} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmRollback(entry);
                }}
                className="p-0.5 rounded-[3px] hover:bg-[#DFE3EB] text-[#C93B3B]"
                title="还原变更 (Rollback)"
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
    <div className="h-full flex min-h-0 overflow-hidden bg-chrome">
      {/* 最左侧竖排迷你操作栏 */}
      <div className="w-[26px] border-r border-subtle flex flex-col items-center py-1 gap-1 shrink-0 bg-chrome">
        <button
          type="button"
          onClick={() => rootPath && void refreshStatus(rootPath)}
          className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
          title="刷新状态"
        >
          <RefreshCw size={12} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={() => msgInputRef.current?.focus()}
          className="p-1 rounded-[4px] hover:bg-hover text-[#067D17]"
          title="聚焦提交框 (Ctrl+K)"
        >
          <Check size={13} strokeWidth={2} />
        </button>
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
          className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
          title="全部暂存 (Stage All)"
        >
          <Plus size={12} strokeWidth={1.6} />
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
          className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
          title="全部取消暂存 (Unstage All)"
        >
          <Minus size={12} strokeWidth={1.6} />
        </button>
      </div>

      {/* 左栏：Changes 分组列表 + 底部 Commit 区域 */}
      <div
        style={{ width: `${leftWidth}px` }}
        className="flex flex-col min-w-[240px] shrink-0 bg-editor border-r border-subtle"
      >
        <div className="flex-1 min-h-0 overflow-y-auto py-1 select-none">
          {/* Staged Changes */}
          <div>
            <div
              onClick={() => setStagedOpen((v) => !v)}
              className="h-[22px] px-2 flex items-center justify-between cursor-pointer hover:bg-hover text-[12px]"
            >
              <div className="flex items-center gap-1 font-semibold text-ink">
                {stagedOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <span>Staged Changes</span>
                <span className="text-[11px] font-normal text-inkMuted">
                  {staged.length} files
                </span>
              </div>
            </div>
            {stagedOpen &&
              (staged.length === 0 ? (
                <div className="pl-7 py-1 text-[11px] text-inkMuted">暂无已暂存文件</div>
              ) : (
                staged.map(renderEntryRow)
              ))}
          </div>

          {/* Unstaged Changes */}
          <div className="mt-1">
            <div
              onClick={() => setUnstagedOpen((v) => !v)}
              className="h-[22px] px-2 flex items-center justify-between cursor-pointer hover:bg-hover text-[12px]"
            >
              <div className="flex items-center gap-1 font-semibold text-ink">
                {unstagedOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <span>Changes</span>
                <span className="text-[11px] font-normal text-inkMuted">
                  {unstaged.length} files
                </span>
              </div>
            </div>
            {unstagedOpen &&
              (unstaged.length === 0 ? (
                <div className="pl-7 py-1 text-[11px] text-inkMuted">工作区干净，无未提交变更</div>
              ) : (
                unstaged.map(renderEntryRow)
              ))}
          </div>
        </div>

        {/* 精简 Commit 框 */}
        <div className="p-2 border-t border-subtle bg-chrome shrink-0">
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
            placeholder="Commit Message... (Ctrl+Enter 提交)"
            className="w-full px-2 py-1 text-[12px] bg-white border border-strong rounded-[3px] resize-none focus:outline-none focus:border-accent"
          />
          <div className="mt-1.5 flex items-center justify-between text-[11px]">
            <label className="inline-flex items-center gap-1.5 text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={amend}
                onChange={(e) => void handleAmendToggle(e.target.checked)}
                className="accent-accent"
              />
              <span>Amend</span>
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCommit(false)}
                className="px-2.5 py-1 rounded-[3px] bg-accent text-white font-medium hover:opacity-90"
              >
                Commit
              </button>
              <button
                type="button"
                onClick={() => void handleCommit(true)}
                className="px-2 py-1 rounded-[3px] bg-white border border-strong text-ink hover:bg-hover"
              >
                Commit & Push
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 拖拽条 */}
      <div
        onMouseDown={startResize}
        onDoubleClick={() => setLeftWidth(340)}
        className="ider-splitter-v"
        title="拖拽调整宽度，双击还原"
      />

      {/* 右栏：Diff 对比视图 */}
      <div className="flex-1 min-w-0 h-full overflow-hidden">
        <DiffViewer diff={selectedDiff} />
      </div>

      {/* Rollback 确认弹窗 */}
      {confirmRollback && (
        <div className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center">
          <div className="w-80 bg-white border border-subtle rounded shadow-lg p-4 text-[12px]">
            <div className="font-semibold text-[13px] mb-1.5">确认还原变更</div>
            <p className="text-inkMuted mb-4 break-all">
              确定要丢弃 <span className="text-ink font-medium">{confirmRollback.path}</span> 的本地修改吗？此操作不可撤销。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRollback(null)}
                className="px-3 py-1 rounded border border-strong bg-white hover:bg-hover"
              >
                取消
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
                className="px-3 py-1 rounded bg-[#C93B3B] text-white hover:opacity-90"
              >
                确定还原
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
