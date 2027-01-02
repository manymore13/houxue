import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  Download,
  GitBranch,
  GitCommitHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Upload,
} from "lucide-react";
import type { CommitEntry, GitFileEntry } from "../../types/models";
import { useT } from "../../i18n";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon } from "../../utils/fileIcons";
import { triggerHaptic } from "../../utils/haptics";
import type { MobileGitRoute } from "../../utils/mobileNav";
import { joinPath } from "../../utils/pathUtils";
import { DiffViewer } from "../git/DiffViewer";
import { MobilePage } from "./MobilePage";
import { MobileSheet } from "./MobileSheet";

const COMMIT_PREFIXES = ["feat: ", "fix: ", "docs: ", "refactor: ", "chore: "];

function statusColor(status: string, untracked?: boolean): string {
  if (untracked || status === "U" || status === "A") return "var(--m-success)";
  if (status === "D" || status === "C") return "var(--m-danger)";
  return "var(--m-accent)";
}

interface SwipeableGitRowProps {
  entry: GitFileEntry;
  stageLabel: string;
  unstageLabel: string;
  rollbackLabel: string;
  onToggleStage: (entry: GitFileEntry) => void;
  onRequestRollback: (entry: GitFileEntry) => void;
  onOpenDiff: (entry: GitFileEntry) => void;
}

function SwipeableGitRow({
  entry,
  stageLabel,
  unstageLabel,
  rollbackLabel,
  onToggleStage,
  onRequestRollback,
  onOpenDiff,
}: SwipeableGitRowProps) {
  const canRollback = !entry.untracked && entry.status !== "U";
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; locked: "h" | "v" | null } | null>(null);
  const hapticFiredRef = useRef(false);
  const didSwipeRef = useRef(false);

  const THRESHOLD = 74;

  return (
    <div
      className="relative overflow-hidden"
      style={{ borderColor: "var(--m-border)" }}
    >
      {/* Left reveal background (Swipe right -> Stage / Unstage) */}
      {offsetX > 0 && (
        <div
          className="absolute inset-y-0 left-0 flex items-center gap-1.5 pl-4 text-white text-[12.5px] font-semibold"
          style={{
            width: Math.max(offsetX + 16, 96),
            backgroundColor: entry.staged ? "var(--m-warning)" : "var(--m-success)",
          }}
        >
          {entry.staged ? <RotateCcw size={15} /> : <Check size={16} strokeWidth={2.5} />}
          <span>{entry.staged ? unstageLabel : stageLabel}</span>
        </div>
      )}

      {/* Right reveal background (Swipe left -> Rollback) */}
      {offsetX < 0 && canRollback && (
        <div
          className="absolute inset-y-0 right-0 flex items-center justify-end gap-1.5 pr-4 text-white text-[12.5px] font-semibold"
          style={{
            width: Math.max(-offsetX + 16, 96),
            backgroundColor: "var(--m-danger)",
          }}
        >
          <span>{rollbackLabel}</span>
          <RotateCcw size={15} />
        </div>
      )}

      {/* Foreground interactive row */}
      <div
        onTouchStart={(e) => {
          const touch = e.touches[0];
          startRef.current = { x: touch.clientX, y: touch.clientY, locked: null };
          hapticFiredRef.current = false;
          didSwipeRef.current = false;
        }}
        onTouchMove={(e) => {
          const s = startRef.current;
          if (!s) return;
          const touch = e.touches[0];
          const dx = touch.clientX - s.x;
          const dy = touch.clientY - s.y;
          if (s.locked === null) {
            if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
              s.locked = "h";
              setDragging(true);
              didSwipeRef.current = true;
            } else if (Math.abs(dy) > 10) {
              s.locked = "v";
              return;
            } else {
              return;
            }
          }
          if (s.locked !== "h") return;
          const clamped = canRollback
            ? Math.max(-116, Math.min(116, dx))
            : Math.max(0, Math.min(116, dx));
          setOffsetX(clamped);
          if (!hapticFiredRef.current && Math.abs(clamped) >= THRESHOLD) {
            hapticFiredRef.current = true;
            triggerHaptic("light");
          }
        }}
        onTouchEnd={() => {
          const finalOffset = offsetX;
          startRef.current = null;
          setDragging(false);
          setOffsetX(0);
          if (finalOffset >= THRESHOLD) {
            onToggleStage(entry);
          } else if (finalOffset <= -THRESHOLD && canRollback) {
            onRequestRollback(entry);
          }
        }}
        onTouchCancel={() => {
          startRef.current = null;
          setDragging(false);
          setOffsetX(0);
        }}
        onClick={() => {
          if (didSwipeRef.current) {
            didSwipeRef.current = false;
            return;
          }
          onOpenDiff(entry);
        }}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: dragging ? "none" : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
          backgroundColor: "var(--m-surface)",
        }}
        className="relative min-h-[50px] pl-2 pr-3 py-2 flex items-center gap-2.5 cursor-pointer"
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleStage(entry);
          }}
          className="m-pressable w-[36px] h-[36px] rounded-[10px] flex items-center justify-center shrink-0"
          style={{
            backgroundColor: entry.staged
              ? "var(--m-accent)"
              : "var(--m-surface-subtle)",
            color: entry.staged ? "#FFFFFF" : "var(--m-text-secondary)",
          }}
          aria-label={entry.staged ? unstageLabel : stageLabel}
        >
          {entry.staged ? <Check size={16} strokeWidth={2.4} /> : <Plus size={16} />}
        </button>

        <FileTypeIcon name={entry.name} size={18} />

        <div className="flex-1 min-w-0">
          <div className="text-[14px] font-medium truncate">{entry.name}</div>
          {entry.dir && (
            <div
              className="text-[11.5px] truncate"
              style={{ color: "var(--m-text-secondary)" }}
            >
              {entry.dir}
            </div>
          )}
        </div>

        <span
          className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded-[5px] shrink-0"
          style={{
            color: statusColor(entry.status, entry.untracked),
            backgroundColor: "var(--m-surface-subtle)",
          }}
        >
          {entry.untracked ? "U" : entry.status || "M"}
        </span>
        <ChevronRight
          size={15}
          style={{ color: "var(--m-text-secondary)" }}
          className="shrink-0"
        />
      </div>
    </div>
  );
}

interface MobileGitViewProps {
  gitStack: MobileGitRoute[];
  onPushGit: (route: MobileGitRoute) => void;
  onPopGit: () => void;
  onOpenBranchSheet: () => void;
  onOpenEditor: () => void;
  orientation: "portrait" | "landscape";
}

export function MobileGitView({
  gitStack,
  onPushGit,
  onPopGit,
  onOpenBranchSheet,
  onOpenEditor,
  orientation,
}: MobileGitViewProps) {
  const t = useT();
  const rootPath = useWorkspaceStore((s) => s.rootPath);

  const isRepo = useGitStore((s) => s.isRepo);
  const branch = useGitStore((s) => s.branch);
  const ahead = useGitStore((s) => s.ahead);
  const behind = useGitStore((s) => s.behind);
  const staged = useGitStore((s) => s.staged);
  const unstaged = useGitStore((s) => s.unstaged);
  const operationState = useGitStore((s) => s.operationState);
  const busyAction = useGitStore((s) => s.busyAction);
  const subTab = useGitStore((s) => s.subTab);
  const setSubTab = useGitStore((s) => s.setSubTab);
  const selectedChange = useGitStore((s) => s.selectedChange);
  const selectedDiff = useGitStore((s) => s.selectedDiff);
  const commits = useGitStore((s) => s.commits);
  const logHasMore = useGitStore((s) => s.logHasMore);
  const selectedCommit = useGitStore((s) => s.selectedCommit);
  const commitFiles = useGitStore((s) => s.commitFiles);
  const commitDiff = useGitStore((s) => s.commitDiff);
  const commitDiffLoading = useGitStore((s) => s.commitDiffLoading);

  const initRepo = useGitStore((s) => s.initRepo);
  const refreshStatus = useGitStore((s) => s.refreshStatus);
  const refreshBranches = useGitStore((s) => s.refreshBranches);
  const refreshTags = useGitStore((s) => s.refreshTags);
  const selectChangeFile = useGitStore((s) => s.selectChangeFile);
  const stageFiles = useGitStore((s) => s.stageFiles);
  const unstageFiles = useGitStore((s) => s.unstageFiles);
  const rollbackFiles = useGitStore((s) => s.rollbackFiles);
  const commit = useGitStore((s) => s.commit);
  const loadLog = useGitStore((s) => s.loadLog);
  const selectCommit = useGitStore((s) => s.selectCommit);
  const selectCommitFile = useGitStore((s) => s.selectCommitFile);
  const remoteOp = useGitStore((s) => s.remoteOp);
  const mergeAction = useGitStore((s) => s.mergeAction);
  const rebaseAction = useGitStore((s) => s.rebaseAction);
  const cherryPickAction = useGitStore((s) => s.cherryPickAction);
  const revertAction = useGitStore((s) => s.revertAction);
  const resolveConflict = useGitStore((s) => s.resolveConflict);

  const setGitPushModalOpen = useUiStore((s) => s.setGitPushModalOpen);
  const setGitStashModalOpen = useUiStore((s) => s.setGitStashModalOpen);

  const [commitSheetOpen, setCommitSheetOpen] = useState(false);
  const [commitMsg, setCommitMsg] = useState("");
  const [amend, setAmend] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [confirmRollbackFile, setConfirmRollbackFile] = useState<GitFileEntry | null>(null);
  const openFile = useEditorStore((s) => s.openFile);

  const conflictEntries = useMemo(
    () => unstaged.filter((e) => e.status === "C"),
    [unstaged],
  );
  const trackedUnstaged = useMemo(
    () => unstaged.filter((e) => !e.untracked && e.status !== "U" && e.status !== "C"),
    [unstaged],
  );
  const untrackedFiles = useMemo(
    () => unstaged.filter((e) => e.untracked || e.status === "U"),
    [unstaged],
  );
  const totalChanges = staged.length + unstaged.length;

  const currentRoute = gitStack[gitStack.length - 1] ?? { screen: "root" };

  const handleRefreshAll = async () => {
    if (!rootPath) return;
    await Promise.all([
      refreshStatus(rootPath),
      refreshBranches(rootPath),
      refreshTags(rootPath),
    ]);
    if (subTab === "log") {
      await loadLog(rootPath, true);
    }
    triggerHaptic("light");
  };

  const handleToggleStage = async (entry: GitFileEntry) => {
    if (!rootPath) return;
    if (entry.staged) {
      await unstageFiles(rootPath, [entry.path]);
    } else {
      await stageFiles(rootPath, [entry.path]);
    }
    triggerHaptic("light");
  };

  const handleOpenDiff = (entry: GitFileEntry) => {
    if (!rootPath) return;
    void selectChangeFile(rootPath, entry);
    onPushGit({ screen: "diff", filePath: entry.path });
  };

  const handleOpenCommit = (c: CommitEntry) => {
    if (!rootPath) return;
    void selectCommit(rootPath, c);
    onPushGit({ screen: "commit", commitHash: c.hash });
  };

  const handleDoCommit = async (pushAfter: boolean) => {
    if (!rootPath || !commitMsg.trim() || committing) return;
    setCommitting(true);
    try {
      // If nothing is staged yet, stage all tracked+untracked changes automatically on mobile
      if (staged.length === 0 && unstaged.length > 0) {
        await stageFiles(
          rootPath,
          unstaged.map((f) => f.path),
        );
      }
      const ok = await commit(rootPath, commitMsg.trim(), amend, pushAfter);
      if (ok) {
        setCommitMsg("");
        setAmend(false);
        setCommitSheetOpen(false);
        triggerHaptic("success");
      }
    } finally {
      setCommitting(false);
    }
  };

  // Sub-screen 1: Working Tree File Unified Diff
  if (currentRoute.screen === "diff") {
    const activeEntry =
      [...staged, ...unstaged].find((e) => e.path === currentRoute.filePath) ?? selectedChange;
    return (
      <MobilePage
        title={activeEntry?.name ?? currentRoute.filePath}
        subtitle={activeEntry?.dir || undefined}
        onBack={onPopGit}
        rightSlot={
          activeEntry ? (
            <div className="flex items-center gap-1.5">
              {activeEntry.status !== "D" && rootPath && (
                <button
                  type="button"
                  onClick={() => {
                    const fullPath = joinPath(rootPath, activeEntry.path);
                    void openFile(fullPath, rootPath);
                    triggerHaptic("light");
                    onOpenEditor();
                  }}
                  className="m-pressable h-[34px] px-2.5 rounded-[8px] text-[12px] font-medium flex items-center gap-1"
                  style={{
                    backgroundColor: "var(--m-surface-subtle)",
                    color: "var(--m-text)",
                  }}
                  title={t("mobile.git.editFile")}
                  aria-label={t("mobile.git.editFile")}
                >
                  <Pencil size={13} />
                  <span className="hidden min-[380px]:inline">{t("mobile.git.editFile")}</span>
                </button>
              )}
              {!activeEntry.untracked && activeEntry.status !== "U" && (
                <button
                  type="button"
                  onClick={() => setConfirmRollbackFile(activeEntry)}
                  className="m-pressable h-[34px] px-2.5 rounded-[8px] text-[12px] font-medium flex items-center gap-1"
                  style={{
                    backgroundColor: "var(--m-danger-soft)",
                    color: "var(--m-danger)",
                  }}
                >
                  <RotateCcw size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleToggleStage(activeEntry)}
                className="m-pressable h-[34px] px-3 rounded-[8px] text-[12.5px] font-medium"
                style={{
                  backgroundColor: activeEntry.staged
                    ? "var(--m-surface-subtle)"
                    : "var(--m-accent)",
                  color: activeEntry.staged ? "var(--m-text)" : "#FFFFFF",
                }}
              >
                {activeEntry.staged ? t("mobile.git.unstage") : t("mobile.git.stage")}
              </button>
            </div>
          ) : undefined
        }
      >
        <div className="flex-1 min-h-0 overflow-hidden">
          <DiffViewer diff={selectedDiff} />
        </div>

        {/* Rollback confirmation sheet */}
        <MobileSheet
          open={confirmRollbackFile !== null}
          onClose={() => setConfirmRollbackFile(null)}
          title={t("git.changes.rollbackTitle")}
        >
          {confirmRollbackFile && (
            <div className="p-4 space-y-4">
              <p className="text-[14px] break-all">
                {t("git.changes.rollbackSingle")}{" "}
                <span className="font-semibold">{confirmRollbackFile.path}</span>?{" "}
                {t("git.changes.rollbackUndoHint")}
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmRollbackFile(null)}
                  className="m-pressable h-[44px] rounded-[10px] font-medium text-[14px]"
                  style={{ backgroundColor: "var(--m-surface-subtle)" }}
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const target = confirmRollbackFile;
                    setConfirmRollbackFile(null);
                    if (rootPath) {
                      await rollbackFiles(rootPath, [target.path], []);
                      triggerHaptic("medium");
                      onPopGit();
                    }
                  }}
                  className="m-pressable h-[44px] rounded-[10px] font-medium text-[14px]"
                  style={{ backgroundColor: "var(--m-danger)", color: "#FFFFFF" }}
                >
                  {t("git.changes.rollbackBtn")}
                </button>
              </div>
            </div>
          )}
        </MobileSheet>
      </MobilePage>
    );
  }

  // Sub-screen 2: Commit Single-File Diff
  if (currentRoute.screen === "commit-diff") {
    return (
      <MobilePage
        title={currentRoute.filePath.split("/").pop() || currentRoute.filePath}
        subtitle={currentRoute.filePath}
        onBack={onPopGit}
      >
        <div className="flex-1 min-h-0 overflow-hidden">
          <DiffViewer diff={commitDiff} loading={commitDiffLoading} />
        </div>
      </MobilePage>
    );
  }

  // Sub-screen 3: Commit Detail Page
  if (currentRoute.screen === "commit") {
    const c =
      selectedCommit?.hash === currentRoute.commitHash
        ? selectedCommit
        : commits.find((item) => item.hash === currentRoute.commitHash) ?? selectedCommit;

    return (
      <MobilePage
        title={c?.shortHash ?? currentRoute.commitHash.slice(0, 8)}
        subtitle={c?.author}
        onBack={onPopGit}
      >
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
          {c && (
            <div className="m-card p-3.5 space-y-2">
              <div className="text-[15px] font-semibold leading-snug">{c.message}</div>
              {c.body && (
                <pre
                  className="text-[12.5px] whitespace-pre-wrap font-sans leading-relaxed"
                  style={{ color: "var(--m-text-secondary)" }}
                >
                  {c.body}
                </pre>
              )}
              <div
                className="flex items-center justify-between text-[12px] pt-1"
                style={{
                  color: "var(--m-text-secondary)",
                  borderTop: "1px solid var(--m-border)",
                }}
              >
                <span>{c.author}</span>
                <span>{c.date}</span>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div
              className="px-1 text-[11.5px] font-semibold uppercase tracking-wide"
              style={{ color: "var(--m-text-secondary)" }}
            >
              {t("git.changes.filesCount", { count: commitFiles.length })}
            </div>
            <div className="m-card divide-y" style={{ borderColor: "var(--m-border)" }}>
              {commitFiles.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => {
                    if (rootPath) void selectCommitFile(rootPath, file);
                    onPushGit({
                      screen: "commit-diff",
                      commitHash: currentRoute.commitHash,
                      filePath: file.path,
                    });
                  }}
                  className="m-pressable w-full min-h-[48px] px-3.5 py-2 flex items-center gap-3 text-left"
                  style={{ borderColor: "var(--m-border)" }}
                >
                  <FileTypeIcon name={file.name} size={18} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-medium truncate">{file.name}</div>
                    {file.dir && (
                      <div
                        className="text-[11.5px] truncate"
                        style={{ color: "var(--m-text-secondary)" }}
                      >
                        {file.dir}
                      </div>
                    )}
                  </div>
                  <span
                    className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded-[5px]"
                    style={{
                      color: statusColor(file.status),
                      backgroundColor: "var(--m-surface-subtle)",
                    }}
                  >
                    {file.status || "M"}
                  </span>
                  <ChevronRight size={15} style={{ color: "var(--m-text-secondary)" }} />
                </button>
              ))}
            </div>
          </div>
        </div>
      </MobilePage>
    );
  }

  const renderFileCardGroup = (
    title: string,
    entries: GitFileEntry[],
    actionLabel?: string,
    onGroupAction?: () => void,
  ) => {
    if (entries.length === 0) return null;
    return (
      <section className="space-y-1.5">
        <div className="flex items-center justify-between px-1">
          <span
            className="text-[11.5px] font-semibold uppercase tracking-wide"
            style={{ color: "var(--m-text-secondary)" }}
          >
            {title} ({entries.length})
          </span>
          {actionLabel && onGroupAction && (
            <button
              type="button"
              onClick={onGroupAction}
              className="m-pressable text-[12px] font-medium px-2 py-0.5 rounded-[6px]"
              style={{ color: "var(--m-accent)" }}
            >
              {actionLabel}
            </button>
          )}
        </div>
        <div className="m-card divide-y" style={{ borderColor: "var(--m-border)" }}>
          {entries.map((entry) => (
            <SwipeableGitRow
              key={`${entry.staged ? "S" : "U"}:${entry.path}`}
              entry={entry}
              stageLabel={t("mobile.git.stage")}
              unstageLabel={t("mobile.git.unstage")}
              rollbackLabel={t("mobile.git.rollbackShort")}
              onToggleStage={(e) => void handleToggleStage(e)}
              onRequestRollback={(e) => setConfirmRollbackFile(e)}
              onOpenDiff={handleOpenDiff}
            />
          ))}
        </div>
      </section>
    );
  };

  const headerHeight = orientation === "landscape" ? "h-[44px]" : "h-[52px]";

  return (
    <div
      className="h-full w-full flex flex-col overflow-hidden select-none"
      style={{ backgroundColor: "var(--m-bg)", color: "var(--m-text)" }}
    >
      {/* Top Header */}
      <header
        className={`m-glass-bar ${headerHeight} px-3 flex items-center justify-between gap-2 shrink-0`}
        style={{
          borderBottom: "1px solid var(--m-border)",
        }}
      >
        <span className="text-[17px] font-bold">Git</span>
        <button
          type="button"
          onClick={() => void handleRefreshAll()}
          className="m-pressable w-[40px] h-[40px] rounded-full flex items-center justify-center"
          style={{ color: "var(--m-text-secondary)" }}
          aria-label={t("git.panel.refreshTitle")}
        >
          <RefreshCw size={18} className={busyAction ? "animate-spin" : ""} />
        </button>
      </header>

      {!isRepo ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center"
            style={{ backgroundColor: "var(--m-accent-soft)", color: "var(--m-accent)" }}
          >
            <GitBranch size={26} />
          </div>
          <p className="text-[14px]" style={{ color: "var(--m-text-secondary)" }}>
            {rootPath ? t("git.panel.noRepo") : t("git.panel.openWorkspaceHint")}
          </p>
          {rootPath && (
            <button
              type="button"
              onClick={() => void initRepo(rootPath)}
              className="m-pressable h-[42px] px-5 rounded-[10px] text-[14px] font-medium"
              style={{ backgroundColor: "var(--m-accent)", color: "#FFFFFF" }}
            >
              {t("git.panel.initRepo")}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Scrollable Body */}
          <div className="flex-1 min-h-0 overflow-y-auto px-3 pt-3 pb-4 space-y-3">
            {/* Repository Status Card */}
            <div className="m-card p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onOpenBranchSheet}
                  className="m-pressable min-w-0 flex items-center gap-2 h-[36px] px-3 rounded-full"
                  style={{
                    backgroundColor: "var(--m-accent-soft)",
                    color: "var(--m-accent)",
                  }}
                >
                  <GitBranch size={15} className="shrink-0" />
                  <span className="text-[13.5px] font-semibold truncate">
                    {branch || "HEAD"}
                  </span>
                  <ChevronDown size={14} className="shrink-0" />
                </button>

                <div className="flex items-center gap-1.5 text-[12px] font-mono shrink-0">
                  {ahead > 0 && (
                    <span
                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full font-semibold"
                      style={{
                        backgroundColor: "var(--m-success-soft)",
                        color: "var(--m-success)",
                      }}
                    >
                      <ArrowUp size={11} />
                      {ahead}
                    </span>
                  )}
                  {behind > 0 && (
                    <span
                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full font-semibold"
                      style={{
                        backgroundColor: "var(--m-warning-soft)",
                        color: "var(--m-warning)",
                      }}
                    >
                      <ArrowDown size={11} />
                      {behind}
                    </span>
                  )}
                </div>
              </div>

              {/* Quick Remote Action Pills */}
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  disabled={!rootPath || busyAction !== null}
                  onClick={() => rootPath && void remoteOp(rootPath, "pull")}
                  className="m-pressable h-[36px] rounded-[9px] text-[12px] font-medium flex items-center justify-center gap-1 disabled:opacity-40"
                  style={{ backgroundColor: "var(--m-surface-subtle)" }}
                >
                  <Download size={13} style={{ color: "var(--m-accent)" }} />
                  <span>{t("mobile.git.pull")}</span>
                </button>
                <button
                  type="button"
                  disabled={!rootPath || busyAction !== null}
                  onClick={() => setGitPushModalOpen(true)}
                  className="m-pressable h-[36px] rounded-[9px] text-[12px] font-medium flex items-center justify-center gap-1 disabled:opacity-40"
                  style={{ backgroundColor: "var(--m-surface-subtle)" }}
                >
                  <Upload size={13} style={{ color: "var(--m-accent)" }} />
                  <span>{t("mobile.git.push")}</span>
                </button>
                <button
                  type="button"
                  disabled={!rootPath || busyAction !== null}
                  onClick={() => rootPath && void remoteOp(rootPath, "fetch")}
                  className="m-pressable h-[36px] rounded-[9px] text-[12px] font-medium flex items-center justify-center gap-1 disabled:opacity-40"
                  style={{ backgroundColor: "var(--m-surface-subtle)" }}
                >
                  <CloudDownload size={13} style={{ color: "var(--m-accent)" }} />
                  <span>{t("mobile.git.fetch")}</span>
                </button>
                <button
                  type="button"
                  disabled={!rootPath}
                  onClick={() => setGitStashModalOpen(true)}
                  className="m-pressable h-[36px] rounded-[9px] text-[12px] font-medium flex items-center justify-center gap-1 disabled:opacity-40"
                  style={{ backgroundColor: "var(--m-surface-subtle)" }}
                >
                  <Archive size={13} style={{ color: "var(--m-accent)" }} />
                  <span>{t("mobile.git.stash")}</span>
                </button>
              </div>

              {busyAction && (
                <div
                  className="text-[12px] px-2.5 py-1.5 rounded-[8px] flex items-center gap-2"
                  style={{
                    backgroundColor: "var(--m-accent-soft)",
                    color: "var(--m-accent)",
                  }}
                >
                  <RefreshCw size={13} className="animate-spin shrink-0" />
                  <span className="truncate">{busyAction}</span>
                </div>
              )}
            </div>

            {/* Conflict & In-progress Git Operation Banner */}
            {operationState !== "none" && (
              <div
                className="m-card p-3 space-y-2.5"
                style={{
                  borderColor: "var(--m-warning)",
                  backgroundColor: "var(--m-warning-soft)",
                }}
              >
                <div className="flex items-center gap-2 font-semibold text-[13.5px]">
                  <AlertTriangle size={16} style={{ color: "var(--m-warning)" }} />
                  <span>
                    {operationState === "merging"
                      ? t("git.changes.merging")
                      : operationState === "rebasing"
                        ? t("git.changes.rebasing")
                        : operationState === "cherry-picking"
                          ? t("git.changes.cherryPicking")
                          : t("git.changes.reverting")}
                  </span>
                </div>

                {conflictEntries.length > 0 && (
                  <div className="space-y-1.5">
                    {conflictEntries.map((ce) => (
                      <div
                        key={ce.path}
                        className="p-2.5 rounded-[10px] flex items-center justify-between gap-2"
                        style={{ backgroundColor: "var(--m-surface)" }}
                      >
                        <span className="text-[13px] font-medium truncate flex-1">
                          {ce.name}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => rootPath && void resolveConflict(rootPath, ce.path, "ours")}
                            className="m-pressable h-[30px] px-2.5 rounded-[7px] text-[11.5px] font-medium"
                            style={{
                              backgroundColor: "var(--m-accent-soft)",
                              color: "var(--m-accent)",
                            }}
                          >
                            {t("mobile.git.useOurs")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              rootPath && void resolveConflict(rootPath, ce.path, "theirs")
                            }
                            className="m-pressable h-[30px] px-2.5 rounded-[7px] text-[11.5px] font-medium"
                            style={{ backgroundColor: "var(--m-surface-subtle)" }}
                          >
                            {t("mobile.git.useTheirs")}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!rootPath) return;
                      if (operationState === "merging") void mergeAction(rootPath, "continue");
                      else if (operationState === "rebasing") void rebaseAction(rootPath, "continue");
                      else if (operationState === "cherry-picking")
                        void cherryPickAction(rootPath, "continue");
                      else if (operationState === "reverting") void revertAction(rootPath, "continue");
                    }}
                    className="m-pressable flex-1 h-[36px] rounded-[8px] text-[13px] font-medium"
                    style={{ backgroundColor: "var(--m-accent)", color: "#FFFFFF" }}
                  >
                    {t("common.ok")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!rootPath) return;
                      if (operationState === "merging") void mergeAction(rootPath, "abort");
                      else if (operationState === "rebasing") void rebaseAction(rootPath, "abort");
                      else if (operationState === "cherry-picking")
                        void cherryPickAction(rootPath, "abort");
                      else if (operationState === "reverting") void revertAction(rootPath, "abort");
                    }}
                    className="m-pressable flex-1 h-[36px] rounded-[8px] text-[13px] font-medium"
                    style={{ backgroundColor: "var(--m-danger)", color: "#FFFFFF" }}
                  >
                    {t("common.cancel")}
                  </button>
                </div>
              </div>
            )}

            {/* Segmented Control: Changes | History */}
            <div
              className="h-[40px] p-1 rounded-[12px] grid grid-cols-2 gap-1"
              style={{ backgroundColor: "var(--m-surface-subtle)" }}
            >
              <button
                type="button"
                onClick={() => setSubTab("changes")}
                className="m-pressable rounded-[9px] text-[13.5px] font-semibold"
                style={{
                  backgroundColor: subTab === "changes" ? "var(--m-surface)" : "transparent",
                  color: subTab === "changes" ? "var(--m-text)" : "var(--m-text-secondary)",
                  boxShadow: subTab === "changes" ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
                }}
              >
                {t("mobile.git.changesTab", { count: totalChanges })}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubTab("log");
                  if (rootPath && commits.length === 0) void loadLog(rootPath, true);
                }}
                className="m-pressable rounded-[9px] text-[13.5px] font-semibold"
                style={{
                  backgroundColor: subTab === "log" ? "var(--m-surface)" : "transparent",
                  color: subTab === "log" ? "var(--m-text)" : "var(--m-text-secondary)",
                  boxShadow: subTab === "log" ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
                }}
              >
                {t("mobile.git.historyTab")}
              </button>
            </div>

            {subTab === "changes" ? (
              totalChanges === 0 ? (
                <div className="m-card py-10 px-4 text-center space-y-2">
                  <Check
                    size={28}
                    className="mx-auto"
                    style={{ color: "var(--m-success)" }}
                  />
                  <div
                    className="text-[14px] font-medium"
                    style={{ color: "var(--m-text-secondary)" }}
                  >
                    {t("mobile.git.noChanges")}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {renderFileCardGroup(
                    t("git.changes.groupStaged"),
                    staged,
                    t("mobile.git.unstageAll"),
                    () =>
                      rootPath &&
                      void unstageFiles(
                        rootPath,
                        staged.map((f) => f.path),
                      ),
                  )}
                  {renderFileCardGroup(
                    t("git.changes.groupChanges"),
                    trackedUnstaged,
                    t("mobile.git.stageAll"),
                    () =>
                      rootPath &&
                      void stageFiles(
                        rootPath,
                        trackedUnstaged.map((f) => f.path),
                      ),
                  )}
                  {renderFileCardGroup(
                    t("git.changes.groupUnversioned"),
                    untrackedFiles,
                    t("mobile.git.stageAll"),
                    () =>
                      rootPath &&
                      void stageFiles(
                        rootPath,
                        untrackedFiles.map((f) => f.path),
                      ),
                  )}
                </div>
              )
            ) : (
              /* History Cards */
              <div className="space-y-2">
                {commits.length === 0 ? (
                  <div
                    className="m-card py-10 text-center text-[13.5px]"
                    style={{ color: "var(--m-text-secondary)" }}
                  >
                    {t("git.log.empty")}
                  </div>
                ) : (
                  <div className="m-card divide-y" style={{ borderColor: "var(--m-border)" }}>
                    {commits.map((c) => {
                      const initial = (c.author || "?").trim().charAt(0).toUpperCase();
                      return (
                        <button
                          key={c.hash}
                          type="button"
                          onClick={() => handleOpenCommit(c)}
                          className="m-pressable w-full px-3.5 py-3 flex items-start gap-3 text-left"
                          style={{ borderColor: "var(--m-border)" }}
                        >
                          <div
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[13px] font-bold shrink-0 mt-0.5"
                            style={{
                              backgroundColor: "var(--m-accent-soft)",
                              color: "var(--m-accent)",
                            }}
                          >
                            {initial}
                          </div>
                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="text-[14px] font-medium leading-snug line-clamp-2">
                              {c.message}
                            </div>
                            <div
                              className="flex items-center gap-2 text-[11.5px] flex-wrap"
                              style={{ color: "var(--m-text-secondary)" }}
                            >
                              <span className="truncate max-w-[130px]">{c.author}</span>
                              <span>·</span>
                              <span className="font-mono">{c.shortHash}</span>
                              <span>·</span>
                              <span>{c.date}</span>
                            </div>
                          </div>
                          <ChevronRight
                            size={16}
                            style={{ color: "var(--m-text-secondary)" }}
                            className="shrink-0 mt-1"
                          />
                        </button>
                      );
                    })}
                  </div>
                )}

                {logHasMore && commits.length > 0 && (
                  <button
                    type="button"
                    onClick={() => rootPath && void loadLog(rootPath, false)}
                    className="m-pressable w-full h-[42px] rounded-[12px] text-[13.5px] font-medium"
                    style={{
                      backgroundColor: "var(--m-surface)",
                      border: "1px solid var(--m-border)",
                      color: "var(--m-accent)",
                    }}
                  >
                    {t("git.log.loadMore")}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Sticky Bottom Commit Bar (when on Changes tab and there are changes) */}
          {subTab === "changes" && totalChanges > 0 && (
            <div
              className="px-3 py-2 shrink-0 flex items-center gap-2"
              style={{
                backgroundColor: "var(--m-surface)",
                borderTop: "1px solid var(--m-border)",
              }}
            >
              <button
                type="button"
                onClick={() => setCommitSheetOpen(true)}
                className="m-pressable flex-1 h-[42px] px-3.5 rounded-[10px] text-left text-[14px] truncate flex items-center gap-2"
                style={{
                  backgroundColor: "var(--m-surface-subtle)",
                  color: commitMsg ? "var(--m-text)" : "var(--m-text-secondary)",
                }}
              >
                <GitCommitHorizontal size={16} style={{ color: "var(--m-accent)" }} />
                <span className="truncate">
                  {commitMsg || t("mobile.git.commitPlaceholder")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setCommitSheetOpen(true)}
                className="m-pressable h-[42px] px-4 rounded-[10px] text-[13.5px] font-semibold shrink-0 flex items-center gap-1.5"
                style={{ backgroundColor: "var(--m-accent)", color: "#FFFFFF" }}
              >
                <Send size={14} />
                <span>{t("mobile.git.commitBtn")}</span>
              </button>
            </div>
          )}

          {/* Commit Composer Sheet */}
          <MobileSheet
            open={commitSheetOpen}
            onClose={() => setCommitSheetOpen(false)}
            title={t("mobile.git.commitTitle")}
            initialSnap="full"
          >
            <div className="p-4 space-y-4">
              {/* Conventional Commit prefix pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto m-no-scrollbar">
                {COMMIT_PREFIXES.map((prefix) => (
                  <button
                    key={prefix}
                    type="button"
                    onClick={() =>
                      setCommitMsg((prev) => (prev.startsWith(prefix) ? prev : `${prefix}${prev}`))
                    }
                    className="m-pressable h-[32px] px-3 rounded-full text-[12.5px] font-mono font-medium shrink-0"
                    style={{
                      backgroundColor: "var(--m-accent-soft)",
                      color: "var(--m-accent)",
                    }}
                  >
                    {prefix.trim()}
                  </button>
                ))}
              </div>

              {/* Message Textarea */}
              <div className="space-y-1">
                <textarea
                  autoFocus
                  rows={4}
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  placeholder={t("mobile.git.commitPlaceholder")}
                  className="w-full p-3 rounded-[12px] text-[15px] focus:outline-none resize-none"
                  style={{
                    backgroundColor: "var(--m-surface-subtle)",
                    border: "1px solid var(--m-border)",
                    color: "var(--m-text)",
                  }}
                />
                <div
                  className="text-right text-[11.5px]"
                  style={{ color: "var(--m-text-secondary)" }}
                >
                  {commitMsg.trim().length} chars
                </div>
              </div>

              {/* Amend toggle */}
              <label className="flex items-center gap-2.5 text-[14px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={amend}
                  onChange={(e) => setAmend(e.target.checked)}
                />
                <span>{t("mobile.git.amend")}</span>
              </label>

              {/* Recent Commit Messages */}
              {commits.length > 0 && (
                <div className="space-y-1.5">
                  <div
                    className="text-[11.5px] font-semibold uppercase tracking-wide"
                    style={{ color: "var(--m-text-secondary)" }}
                  >
                    {t("mobile.git.recentMessages")}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {commits.slice(0, 4).map((c) => (
                      <button
                        key={c.hash}
                        type="button"
                        onClick={() => setCommitMsg(c.message)}
                        className="m-pressable max-w-full px-2.5 py-1.5 rounded-[8px] text-[12px] truncate"
                        style={{
                          backgroundColor: "var(--m-surface-subtle)",
                          color: "var(--m-text-secondary)",
                        }}
                      >
                        {c.message}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Primary Commit Buttons */}
              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={!commitMsg.trim() || committing}
                  onClick={() => void handleDoCommit(false)}
                  className="m-pressable h-[46px] rounded-[12px] font-semibold text-[14.5px] disabled:opacity-40"
                  style={{ backgroundColor: "var(--m-accent)", color: "#FFFFFF" }}
                >
                  {t("mobile.git.commitBtn")}
                </button>
                <button
                  type="button"
                  disabled={!commitMsg.trim() || committing}
                  onClick={() => void handleDoCommit(true)}
                  className="m-pressable h-[46px] rounded-[12px] font-semibold text-[14.5px] disabled:opacity-40"
                  style={{
                    backgroundColor: "var(--m-accent-soft)",
                    color: "var(--m-accent)",
                  }}
                >
                  {t("mobile.git.commitAndPush")}
                </button>
              </div>
            </div>
          </MobileSheet>
        </>
      )}
    </div>
  );
}
