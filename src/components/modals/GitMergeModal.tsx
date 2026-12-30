import { useEffect, useMemo, useState } from "react";
import { GitMerge, X } from "lucide-react";
import { useT } from "../../i18n";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

export function GitMergeModal() {
  const t = useT();
  const open = useUiStore((s) => s.gitMergeModalOpen);
  const setOpen = useUiStore((s) => s.setGitMergeModalOpen);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const branches = useGitStore((s) => s.branches);
  const currentBranch = useGitStore((s) => s.branch);
  const operationState = useGitStore((s) => s.operationState);
  const refreshBranches = useGitStore((s) => s.refreshBranches);
  const mergeBranch = useGitStore((s) => s.mergeBranch);

  const [source, setSource] = useState("");
  const [noFf, setNoFf] = useState(false);
  const [squash, setSquash] = useState(false);
  const [noCommit, setNoCommit] = useState(false);
  const [ffOnly, setFfOnly] = useState(false);
  const [busy, setBusy] = useState(false);

  const localCandidates = useMemo(
    () => branches.filter((b) => !b.remote && !b.current),
    [branches],
  );
  const remoteCandidates = useMemo(() => branches.filter((b) => b.remote), [branches]);

  useEffect(() => {
    if (!open) return;
    if (rootPath) void refreshBranches(rootPath);
    setNoFf(false);
    setSquash(false);
    setNoCommit(false);
    setFfOnly(false);
    setBusy(false);
  }, [open, rootPath, refreshBranches]);

  useEffect(() => {
    if (!open) return;
    const all = [...localCandidates, ...remoteCandidates];
    if (all.length === 0) {
      setSource("");
      return;
    }
    if (!source || !all.some((b) => b.name === source)) {
      const preferred =
        localCandidates.find((b) => b.name === "main" || b.name === "master") ?? all[0];
      setSource(preferred.name);
    }
  }, [open, localCandidates, remoteCandidates, source]);

  if (!open || !rootPath) return null;

  const isDetached = !currentBranch || currentBranch === "HEAD" || currentBranch === "(detached)";
  const blocked = operationState !== "none" || isDetached;

  const cmdPreview = [
    "git merge",
    noFf ? "--no-ff" : "",
    squash ? "--squash" : "",
    noCommit ? "--no-commit" : "",
    ffOnly ? "--ff-only" : "",
    source || "<branch>",
  ]
    .filter(Boolean)
    .join(" ");

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!source || blocked) return;
    setBusy(true);
    const result = await mergeBranch(rootPath, source, {
      noFf,
      squash,
      noCommit,
      ffOnly,
    });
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
            <GitMerge size={14} className="text-[#2675BF]" strokeWidth={1.8} />
            <span>{t("modal.gitMerge.title", { branch: currentBranch || "HEAD" })}</span>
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
                : t("modal.git.detachedMerge")}
            </div>
          )}

          {/* Branch to merge */}
          <div className="flex items-center gap-2">
            <label htmlFor="git-merge-source" className="w-[96px] shrink-0 text-[#000000]">
              {t("modal.gitMerge.sourceLabel")}
            </label>
            <select
              id="git-merge-source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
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

          {/* Options */}
          <div className="flex items-start gap-2">
            <span className="w-[96px] shrink-0 pt-0.5 text-[#595959]">{t("modal.gitMerge.optionsLabel")}</span>
            <div className="flex-1 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11.5px]">
              <label className={`inline-flex items-center gap-1.5 ${ffOnly ? "opacity-50" : "cursor-pointer"}`}>
                <input
                  type="checkbox"
                  checked={noFf}
                  disabled={ffOnly || busy}
                  onChange={(e) => setNoFf(e.target.checked)}
                  className="accent-[#3672B8]"
                />
                <span className="font-mono">--no-ff</span>
              </label>

              <label className={`inline-flex items-center gap-1.5 ${ffOnly ? "opacity-50" : "cursor-pointer"}`}>
                <input
                  type="checkbox"
                  checked={squash}
                  disabled={ffOnly || busy}
                  onChange={(e) => setSquash(e.target.checked)}
                  className="accent-[#3672B8]"
                />
                <span className="font-mono">--squash</span>
              </label>

              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={noCommit}
                  disabled={busy}
                  onChange={(e) => setNoCommit(e.target.checked)}
                  className="accent-[#3672B8]"
                />
                <span className="font-mono">--no-commit</span>
              </label>

              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ffOnly}
                  disabled={busy}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setFfOnly(checked);
                    if (checked) {
                      setNoFf(false);
                      setSquash(false);
                    }
                  }}
                  className="accent-[#3672B8]"
                />
                <span className="font-mono">--ff-only</span>
              </label>
            </div>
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
            disabled={busy || blocked || !source}
            className="px-3 py-1 idea-btn-primary disabled:opacity-50"
          >
            {busy ? t("modal.gitMerge.merging") : t("modal.gitMerge.merge")}
          </button>
        </div>
      </form>
    </div>
  );
}
