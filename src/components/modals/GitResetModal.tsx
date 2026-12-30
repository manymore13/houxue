import { useEffect, useState } from "react";
import { AlertTriangle, RotateCcw, X } from "lucide-react";
import { useT, type MessageKey } from "../../i18n";
import type { GitResetMode } from "../../types/models";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

const RESET_MODES: {
  id: GitResetMode;
  titleKey: MessageKey;
  descKey: MessageKey;
}[] = [
  {
    id: "soft",
    titleKey: "modal.gitReset.soft",
    descKey: "modal.gitReset.softDesc",
  },
  {
    id: "mixed",
    titleKey: "modal.gitReset.mixed",
    descKey: "modal.gitReset.mixedDesc",
  },
  {
    id: "hard",
    titleKey: "modal.gitReset.hard",
    descKey: "modal.gitReset.hardDesc",
  },
];

export function GitResetModal() {
  const t = useT();
  const resetTarget = useUiStore((s) => s.gitResetTarget);
  const setResetTarget = useUiStore((s) => s.setGitResetTarget);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const currentBranch = useGitStore((s) => s.branch);
  const resetBranch = useGitStore((s) => s.resetBranch);

  const [mode, setMode] = useState<GitResetMode>("mixed");
  const [confirmHard, setConfirmHard] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!resetTarget) return;
    setMode("mixed");
    setConfirmHard(false);
    setBusy(false);
  }, [resetTarget]);

  if (!resetTarget || !rootPath) return null;

  const isDetached = !currentBranch || currentBranch === "HEAD" || currentBranch === "(detached)";
  const branchLabel = isDetached ? "HEAD" : currentBranch;
  const canSubmit = !busy && (mode !== "hard" || confirmHard);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    const ok = await resetBranch(rootPath, resetTarget.target, mode);
    setBusy(false);
    if (ok) {
      setResetTarget(null);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) setResetTarget(null);
      }}
      className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center p-4 select-none"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-[460px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]"
      >
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            <RotateCcw size={13} className="text-[#2675BF]" strokeWidth={1.8} />
            <span>{t("modal.gitReset.title")}</span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setResetTarget(null)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
          >
            <X size={13} />
          </button>
        </div>

        <div className="p-3.5 bg-white space-y-3">
          {/* Target summary */}
          <div className="px-2.5 py-2 bg-[#F2F7FC] border border-[#CFE0F0] rounded-[2px] space-y-1">
            <div className="flex items-center gap-1.5 text-[12px]">
              <span className="text-[#595959]">{t("modal.gitReset.reset")}</span>
              <span className="font-semibold font-mono text-[#000000]">{branchLabel}</span>
              <span className="text-[#595959]">{t("modal.gitReset.to")}</span>
              <span className="font-semibold font-mono text-[#0032A0] truncate">
                {resetTarget.label}
              </span>
            </div>
            {resetTarget.message && (
              <div className="text-[11px] text-[#595959] truncate">
                {resetTarget.shortHash ? `${resetTarget.shortHash} · ` : ""}
                {resetTarget.message}
              </div>
            )}
          </div>

          {/* Mode radio list */}
          <div className="space-y-1.5">
            {RESET_MODES.map((opt) => {
              const selected = mode === opt.id;
              return (
                <label
                  key={opt.id}
                  className={`flex items-start gap-2 p-2 rounded-[2px] border cursor-pointer transition-colors ${
                    selected
                      ? opt.id === "hard"
                        ? "bg-[#FFF5F5] border-[#E8C4C4]"
                        : "bg-[#EDF5FC] border-[#B8D0EB]"
                      : "bg-white border-[#E5E5E5] hover:bg-[#F2F2F2]"
                  }`}
                >
                  <input
                    type="radio"
                    name="git-reset-mode"
                    value={opt.id}
                    checked={selected}
                    disabled={busy}
                    onChange={() => {
                      setMode(opt.id);
                      if (opt.id !== "hard") setConfirmHard(false);
                    }}
                    className="mt-0.5 accent-[#3672B8]"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`font-semibold text-[12px] ${
                        opt.id === "hard" ? "text-[#B91C1C]" : "text-[#000000]"
                      }`}
                    >
                      {t(opt.titleKey)}
                    </div>
                    <div className="text-[11px] text-[#595959] leading-[1.4]">{t(opt.descKey)}</div>
                  </div>
                </label>
              );
            })}
          </div>

          {/* Hard warning confirmation */}
          {mode === "hard" && (
            <div className="px-2.5 py-2 bg-[#FFF5F5] border border-[#E8C4C4] rounded-[2px] space-y-1.5 text-[11.5px] text-[#991B1B]">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle size={13} className="shrink-0 text-[#C7222D]" strokeWidth={2} />
                <span>{t("modal.gitReset.hardWarn")}</span>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#7F1D1D]">
                <input
                  type="checkbox"
                  checked={confirmHard}
                  disabled={busy}
                  onChange={(e) => setConfirmHard(e.target.checked)}
                  className="accent-[#C7222D]"
                />
                <span>{t("modal.gitReset.hardConfirm")}</span>
              </label>
            </div>
          )}

          {/* Command preview */}
          <div className="flex items-center gap-2 text-[11px]">
            <span className="w-[62px] shrink-0 text-[#595959]">{t("modal.git.command")}</span>
            <code className="flex-1 min-w-0 truncate px-2 py-1 bg-[#F7F7F7] border border-[#E0E0E0] rounded-[2px] text-[#333333]">
              {`git reset --${mode} ${resetTarget.target}`}
            </code>
          </div>
        </div>

        <div className="px-3 py-2 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setResetTarget(null)}
            className="px-3 py-1 idea-btn-default"
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className={`px-3 py-1 rounded-[3px] font-medium text-[12px] disabled:opacity-45 ${
              mode === "hard"
                ? "bg-[#C7222D] hover:bg-[#A61B24] text-white border border-[#991B1B]"
                : "idea-btn-primary"
            }`}
          >
            {busy ? t("modal.gitReset.resetting") : t("common.reset")}
          </button>
        </div>
      </form>
    </div>
  );
}
