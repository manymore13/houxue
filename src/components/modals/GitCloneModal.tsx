import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Download, FolderOpen, Loader2, X } from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { usePlatform } from "../../hooks/usePlatform";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import type { GitClonePhase, GitCloneProgressEvent } from "../../types/models";
import {
  classifyCloneError,
  formatCloneBytes,
  formatElapsedSeconds,
  isCloneCancelledError,
  isCloneStalled,
} from "../../utils/gitClone";
import { requestOpenProject } from "../../utils/openProject";
import { dirname, joinPath, repoNameFromUrl } from "../../utils/pathUtils";

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-medium text-[#333333]">{label}</span>
        {hint && (
          <span className="text-[10px] text-[#8A8A8A] truncate" title={hint}>
            {hint}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

const INPUT_CLASS =
  "w-full px-2.5 py-1.5 border border-[#C4C4C4] rounded-[2px] text-[12px] bg-white focus:outline-none focus:border-[#2675BF] disabled:bg-[#F2F2F2] disabled:text-[#6E6E6E]";

function makeJobId(): string {
  return `clone-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Clone a repository into the managed workspace (mobile) or a chosen folder (desktop). */
export function GitCloneModal() {
  const t = useT();
  const open = useUiStore((s) => s.gitCloneModalOpen);
  const setOpen = useUiStore((s) => s.setGitCloneModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const platform = usePlatform();
  const rootPath = useWorkspaceStore((s) => s.rootPath);

  const [url, setUrl] = useState("");
  const [branch, setBranch] = useState("");
  const [parentDir, setParentDir] = useState("");
  const [folderName, setFolderName] = useState("");
  const [folderTouched, setFolderTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState<GitCloneProgressEvent | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [stalledSec, setStalledSec] = useState(0);

  const urlRef = useRef<HTMLInputElement>(null);
  const jobIdRef = useRef<string | null>(null);
  const startedAtRef = useRef<number>(0);
  const lastProgressAtRef = useRef<number>(0);

  // Keep the latest default target in a ref so the reset effect can stay
  // keyed on `open` alone — otherwise a late platform probe would wipe input.
  const defaultParentDirRef = useRef("");
  defaultParentDirRef.current =
    platform.managedWorkspacesDir ??
    (rootPath ? dirname(rootPath) : "");

  useEffect(() => {
    if (!open) return;
    setUrl("");
    setBranch("");
    setParentDir(defaultParentDirRef.current);
    setFolderName("");
    setFolderTouched(false);
    setError(null);
    setCancelledNotice(false);
    setBusy(false);
    setCancelling(false);
    setProgress(null);
    setElapsedSec(0);
    setStalledSec(0);
    jobIdRef.current = null;
    window.setTimeout(() => urlRef.current?.focus(), 20);
  }, [open]);

  // Elapsed timer + stall detection while a clone is running.
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setElapsedSec(Math.floor((now - startedAtRef.current) / 1000));
      setStalledSec(Math.floor((now - lastProgressAtRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [busy]);

  // Subscribe to backend clone progress events for the active job.
  useEffect(() => {
    if (!open) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void backend
      .onGitCloneProgress((event) => {
        if (!active) return;
        if (!jobIdRef.current || event.jobId !== jobIdRef.current) return;
        lastProgressAtRef.current = Date.now();
        setStalledSec(0);
        setProgress(event);
      })
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [open]);

  const targetPath = useMemo(() => {
    const parent = parentDir.trim();
    const name = folderName.trim();
    return parent && name ? joinPath(parent, name) : "";
  }, [parentDir, folderName]);

  const errorSummary = useMemo(() => {
    if (!error) return null;
    const cat = classifyCloneError(error);
    switch (cat) {
      case "dns":
        return t("modal.gitClone.errDns");
      case "network":
        return t("modal.gitClone.errNetwork");
      case "proxy":
        return t("modal.gitClone.errProxy");
      case "tls":
        return t("modal.gitClone.errTls");
      case "auth":
        return t("modal.gitClone.errAuth");
      case "notFound":
        return t("modal.gitClone.errNotFound");
      case "branchNotFound":
        return t("modal.gitClone.errBranch");
      case "nonEmpty":
        return t("modal.gitClone.errNonEmpty");
      default:
        return null;
    }
  }, [error, t]);

  if (!open) return null;

  const phaseLabel = (phase: GitClonePhase | undefined): string => {
    if (cancelling) return t("modal.gitClone.cancelling");
    switch (phase) {
      case "counting":
        return t("modal.gitClone.phaseCounting");
      case "compressing":
        return t("modal.gitClone.phaseCompressing");
      case "receiving":
        return t("modal.gitClone.phaseReceiving");
      case "resolving":
        return t("modal.gitClone.phaseResolving");
      case "checking-out":
        return t("modal.gitClone.phaseCheckingOut");
      case "done":
        return t("modal.gitClone.phaseDone");
      case "connecting":
      default:
        return t("modal.gitClone.phaseConnecting");
    }
  };

  const progressDetail = (() => {
    if (!progress) return "";
    const parts: string[] = [];
    if (progress.current !== null && progress.total !== null && progress.total > 0) {
      parts.push(
        progress.phase === "checking-out"
          ? t("modal.gitClone.filesCount", {
              current: progress.current,
              total: progress.total,
            })
          : t("modal.gitClone.objectsCount", {
              current: progress.current,
              total: progress.total,
            }),
      );
    }
    if (progress.receivedBytes !== null && progress.receivedBytes > 0) {
      parts.push(formatCloneBytes(progress.receivedBytes));
    }
    if (parts.length > 0) return parts.join(" · ");
    return progress.message;
  })();

  const isStalled = busy && !cancelling && isCloneStalled(stalledSec * 1000);
  const percent = progress?.percent ?? null;

  const handleUrlChange = (value: string) => {
    setUrl(value);
    setError(null);
    setCancelledNotice(false);
    if (!folderTouched) setFolderName(repoNameFromUrl(value));
  };

  const handleFolderChange = (value: string) => {
    setFolderTouched(true);
    setFolderName(value.replace(/[/\\]/g, ""));
    setError(null);
    setCancelledNotice(false);
  };

  const handleBrowse = async () => {
    try {
      const chosen = await backend.pickFolder();
      if (chosen) {
        setParentDir(chosen);
        setError(null);
        setCancelledNotice(false);
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const handleCancel = async () => {
    if (!busy) {
      setOpen(false);
      return;
    }
    const activeJobId = jobIdRef.current;
    if (!activeJobId || cancelling) return;
    setCancelling(true);
    try {
      await backend.gitCancelClone(activeJobId);
    } catch {
      // Backend may have already finished/rejected; let handleSubmit settle state.
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim();
    const parent = parentDir.trim();
    const name = folderName.trim();

    if (!cleanUrl) {
      setError(t("modal.gitClone.urlRequired"));
      return;
    }
    if (!parent) {
      setError(t("modal.gitClone.parentRequired"));
      return;
    }
    if (!name) {
      setError(t("modal.gitClone.folderRequired"));
      return;
    }

    const target = joinPath(parent, name);
    const jobId = makeJobId();
    const now = Date.now();
    jobIdRef.current = jobId;
    startedAtRef.current = now;
    lastProgressAtRef.current = now;

    setBusy(true);
    setCancelling(false);
    setError(null);
    setCancelledNotice(false);
    setElapsedSec(0);
    setStalledSec(0);
    setProgress({
      jobId,
      phase: "connecting",
      percent: null,
      current: null,
      total: null,
      receivedBytes: null,
      message: t("modal.gitClone.phaseConnecting"),
    });

    try {
      const clonedPath =
        (await backend.gitCloneWithProgress(
          cleanUrl,
          target,
          jobId,
          branch.trim() || undefined,
        )) || target;

      pushToast("success", t("modal.gitClone.cloned", { path: clonedPath }));
      setOpen(false);
      await requestOpenProject(clonedPath, { title: "New Project" });
    } catch (err) {
      const message = String(err);
      if (isCloneCancelledError(message)) {
        setCancelledNotice(true);
        setError(null);
      } else {
        setError(message);
      }
      setBusy(false);
      setCancelling(false);
      setProgress(null);
      jobIdRef.current = null;
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) setOpen(false);
      }}
      className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center p-4 select-none"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-[480px] max-w-[94vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]"
      >
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            <Download size={14} className="text-[#2675BF]" />
            <span>{t("modal.gitClone.title")}</span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setOpen(false)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959] disabled:opacity-40"
          >
            <X size={13} />
          </button>
        </div>

        <div className="p-3.5 bg-white space-y-3">
          <Field
            label={t("modal.gitClone.urlLabel")}
            hint={t("modal.gitClone.urlHint")}
          >
            <input
              ref={urlRef}
              type="text"
              value={url}
              disabled={busy}
              spellCheck={false}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder="https://github.com/user/repo.git"
              className={`${INPUT_CLASS} font-mono`}
            />
          </Field>

          <Field
            label={t("modal.gitClone.branchLabel")}
            hint={t("modal.gitClone.branchHint")}
          >
            <input
              type="text"
              value={branch}
              disabled={busy}
              spellCheck={false}
              onChange={(e) => {
                setBranch(e.target.value);
                setError(null);
                setCancelledNotice(false);
              }}
              placeholder="main"
              className={`${INPUT_CLASS} font-mono`}
            />
          </Field>

          <Field
            label={t("modal.gitClone.parentLabel")}
            hint={
              platform.isMobile
                ? t("modal.gitClone.parentHintMobile")
                : t("modal.gitClone.parentHintDesktop")
            }
          >
            <div className="flex gap-1.5">
              <input
                type="text"
                value={parentDir}
                disabled={busy}
                readOnly={platform.isMobile}
                spellCheck={false}
                onChange={(e) => {
                  setParentDir(e.target.value);
                  setError(null);
                  setCancelledNotice(false);
                }}
                placeholder="D:\\projects"
                className={`${INPUT_CLASS} font-mono`}
              />
              {!platform.isMobile && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBrowse()}
                  className="shrink-0 h-[30px] px-2.5 border border-[#C4C4C4] rounded-[2px] bg-white hover:bg-[#EAEAEA] disabled:opacity-50 flex items-center gap-1"
                >
                  <FolderOpen size={12} strokeWidth={1.7} />
                  {t("modal.gitClone.browse")}
                </button>
              )}
            </div>
          </Field>

          <Field label={t("modal.gitClone.folderLabel")}>
            <input
              type="text"
              value={folderName}
              disabled={busy}
              spellCheck={false}
              onChange={(e) => handleFolderChange(e.target.value)}
              placeholder="repo"
              className={`${INPUT_CLASS} font-mono`}
            />
          </Field>

          {targetPath && (
            <div className="text-[11px] text-[#6E6E6E] break-all">
              {t("modal.gitClone.target")}{" "}
              <span className="font-mono text-[#333333]">{targetPath}</span>
            </div>
          )}

          {busy && (
            <div className="p-2.5 bg-[#F2F7FC] border border-[#CFE0F0] rounded-[2px] space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 text-[#2675BF] font-medium min-w-0">
                  <Loader2 size={12} className="animate-spin shrink-0" />
                  <span className="truncate">{phaseLabel(progress?.phase)}</span>
                </div>
                <div className="flex items-center gap-2 font-mono text-[#595959] shrink-0 tabular-nums">
                  {percent !== null && <span>{Math.round(percent)}%</span>}
                  <span>{formatElapsedSeconds(elapsedSec)}</span>
                </div>
              </div>

              <div className="h-[6px] w-full bg-[#E5E5E5] rounded-[2px] overflow-hidden">
                {percent !== null ? (
                  <div
                    className="h-full bg-[#2675BF] transition-all duration-150"
                    style={{ width: `${Math.max(4, Math.min(100, percent))}%` }}
                  />
                ) : (
                  <div className="h-full bg-[#2675BF] git-clone-indeterminate" />
                )}
              </div>

              {progressDetail && (
                <div className="text-[10px] font-mono text-[#6E6E6E] truncate" title={progressDetail}>
                  {progressDetail}
                </div>
              )}

              {isStalled && (
                <div className="mt-1 flex items-start gap-1.5 p-2 bg-[#FFFBEB] border border-[#E5C98B] rounded-[2px] text-[11px] text-[#8A5A00]">
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  <span className="leading-[1.4]">
                    {t("modal.gitClone.stalledWarn", { seconds: stalledSec })}
                  </span>
                </div>
              )}
            </div>
          )}

          {cancelledNotice && !busy && !error && (
            <div className="text-[11px] text-[#595959] bg-[#F2F2F2] border border-[#D1D1D1] px-2.5 py-1.5 rounded-[2px]">
              {t("modal.gitClone.cancelled")}
            </div>
          )}

          {error && (
            <div className="border border-[#E8C4C4] bg-[#FDF4F4] px-2.5 py-2 rounded-[2px] space-y-1">
              {errorSummary && (
                <div className="text-[11px] font-medium text-[#C93B3B] flex items-start gap-1.5">
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  <span className="leading-[1.4]">{errorSummary}</span>
                </div>
              )}
              <div className="text-[10.5px] font-mono text-[#C93B3B] whitespace-pre-wrap max-h-24 overflow-auto select-text leading-[1.45]">
                {error}
              </div>
            </div>
          )}
        </div>

        <div className="h-[38px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-50 font-medium"
          >
            {busy
              ? cancelling
                ? t("modal.gitClone.cancelling")
                : t("modal.gitClone.cloning")
              : t("modal.gitClone.clone")}
          </button>
          <button
            type="button"
            disabled={cancelling}
            onClick={() => void handleCancel()}
            className="px-4 py-1 bg-white border border-[#C4C4C4] rounded-[3px] hover:bg-[#EAEAEA] disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
        </div>
      </form>
    </div>
  );
}
