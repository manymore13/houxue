import { useEffect, useMemo, useState } from "react";
import { GitCommitHorizontal, X } from "lucide-react";
import { useT } from "../../i18n";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

export function GitRebaseModal() {
  const t = useT();
  const open = useUiStore((s) => s.gitRebaseModalOpen);
  const setOpen = useUiStore((s) => s.setGitRebaseModalOpen);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const branches = useGitStore((s) => s.branches);
  const currentBranch = useGitStore((s) => s.branch);
  const operationState = useGitStore((s) => s.operationState);
  const refreshBranches = useGitStore((s) => s.refreshBranches);
  const rebaseBranch = useGitStore((s) => s.rebaseBranch);

  const [onto, setOnto] = useState("");
  const [autostash, setAutostash] = useState(false);
  const [busy, setBusy] = useState(false);

  const localCandidates = useMemo(
    () => branches.filter((b) => !b.remote && !b.current),
    [branches],
  );
  const remoteCandidates = useMemo(() => branches.filter((b) => b.remote), [branches]);

  useEffect(() => {
    if (!open) return;
    if (rootPath) void refreshBranches(rootPath);
    setAutostash(false);
    setBusy(false);
  }, [open, rootPath, refreshBranches]);

  useEffect(() => {
    if (!open) return;
    const all = [...localCandidates, ...remoteCandidates];
    if (all.length === 0) {
      setOnto("");
      return;
    }
    if (!onto || !all.some((b) => b.name === onto)) {
      const preferred =
        localCandidates.find((b) => b.name === "main" || b.name === "master") ?? all[0];
      setOnto(preferred.name);
    }
  }, [open, localCandidates, remoteCandidates, onto]);

  if (!open || !rootPath) return null;

  const isDetached = !currentBranch || currentBranch === "HEAD" || currentBranch === "(detached)";
  const blocked = operationState !== "none" || isDetached;

  const cmdPreview = ["git rebase", autostash ? "--autostash" : "", onto || "<branch>"]
    .filter(Boolean)
    .join(" ");

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!onto || blocked) return;
    setBusy(true);
    const result = await rebaseBranch(rootPath, onto, autostash);
    setBusy(false);
    if (result !== "error") {
      setOpen(false);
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
        className="w-[460px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]"
      >
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            <GitCommitHorizontal size={14} className="text-[#2675BF]" strokeWidth={1.8} />
            <span>{t("modal.gitRebase.title", { branch: currentBranch || "HEAD" })}</span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setOpen(false)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
          >
            <X size={13} />
          </button>
        </div>

        <div className="p-3.5 bg-white space-y-3">
          {blocked && (
            <div className="px-2.5 py-1.5 bg-[#FFF7E6] border border-[#F0C674] text-[#8A5300] text-[11.5px] rounded-[2px]">
              {operationState !== "none"
                ? t("modal.git.opInProgress", { op: operationState })
                : t("modal.git.detachedRebase")}
            </div>
          )}

          {/* Onto branch */}
          <div className="flex items-center gap-2">
            <label htmlFor="git-rebase-onto" className="w-[96px] shrink-0 text-[#000000]">
              {t("modal.gitRebase.ontoLabel")}
            </label>
            <select
              id="git-rebase-onto"
              value={onto}
              onChange={(e) => setOnto(e.target.value)}
              disabled={busy || blocked || (localCandidates.length === 0 && remoteCandidates.length === 0)}
              className="flex-1 min-w-0 h-[24px] px-2 bg-white border border-[#C4C4C4] rounded-[2px] font-mono text-[12px] text-[#000000] focus:outline-none focus:border-[#4F9EE3]"
            >
              {localCandidates.length === 0 && remoteCandidates.length === 0 ? (
                <option value="">{t("modal.git.noOtherBranches")}</option>
              ) : (
                <>
                  {localCandidates.length > 0 && (
                    <optgroup label={t("modal.git.localBranches")}>
                      {localCandidates.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {remoteCandidates.length > 0 && (
                    <optgroup label={t("modal.git.remoteBranches")}>
                      {remoteCandidates.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </>
              )}
            </select>
          </div>

          {/* Autostash option */}
          <div className="flex items-center gap-2 pl-[104px]">
            <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#000000] cursor-pointer">
              <input
                type="checkbox"
                checked={autostash}
                disabled={busy}
                onChange={(e) => setAutostash(e.target.checked)}
                className="accent-[#3672B8]"
              />
              <span>
                <span className="font-mono">--autostash</span> {t("modal.gitRebase.autostash")}
              </span>
            </label>
          </div>

          {/* Command preview */}
          <div className="flex items-center gap-2 text-[11px]">
            <span className="w-[96px] shrink-0 text-[#595959]">{t("modal.git.command")}</span>
            <code className="flex-1 min-w-0 truncate px-2 py-1 bg-[#F7F7F7] border border-[#E0E0E0] rounded-[2px] text-[#333333]">
              {cmdPreview}
            </code>
          </div>
        </div>

        <div className="px-3 py-2 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setOpen(false)}
            className="px-3 py-1 idea-btn-default"
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            disabled={busy || blocked || !onto}
            className="px-3 py-1 idea-btn-primary disabled:opacity-50"
          >
            {busy ? t("modal.gitRebase.rebasing") : t("modal.gitRebase.rebase")}
          </button>
        </div>
      </form>
    </div>
  );
}
