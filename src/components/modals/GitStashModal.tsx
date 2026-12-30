import { useEffect, useState } from "react";
import { Archive, RefreshCw, Trash2, X } from "lucide-react";
import { useT } from "../../i18n";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

export function GitStashModal() {
  const t = useT();
  const open = useUiStore((s) => s.gitStashModalOpen);
  const setOpen = useUiStore((s) => s.setGitStashModalOpen);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const currentBranch = useGitStore((s) => s.branch);
  const staged = useGitStore((s) => s.staged);
  const unstaged = useGitStore((s) => s.unstaged);
  const stashes = useGitStore((s) => s.stashes);
  const stashesLoading = useGitStore((s) => s.stashesLoading);
  const busyAction = useGitStore((s) => s.busyAction);
  const refreshStashes = useGitStore((s) => s.refreshStashes);
  const stashPush = useGitStore((s) => s.stashPush);
  const stashApply = useGitStore((s) => s.stashApply);
  const stashDrop = useGitStore((s) => s.stashDrop);

  const [message, setMessage] = useState("");
  const [includeUntracked, setIncludeUntracked] = useState(true);

  useEffect(() => {
    if (!open) return;
    setMessage("");
    setIncludeUntracked(true);
    if (rootPath) void refreshStashes(rootPath);
  }, [open, rootPath, refreshStashes]);

  if (!open || !rootPath) return null;

  const hasChangesToStash = includeUntracked
    ? staged.length + unstaged.length > 0
    : staged.length > 0 || unstaged.some((e) => !e.untracked && e.status !== "U");
  const isBusy = busyAction !== null;

  const handleStash = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!hasChangesToStash || isBusy) return;
    const ok = await stashPush(rootPath, message, includeUntracked);
    if (ok) {
      setMessage("");
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) setOpen(false);
      }}
      className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center p-4 select-none"
    >
      <div className="w-[540px] max-w-[94vw] max-h-[82vh] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl flex flex-col text-[12px] text-[#000000]">
        {/* Header */}
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5 font-semibold">
            <Archive size={13} className="text-[#2675BF]" strokeWidth={1.8} />
            <span>{t("modal.gitStash.title")}</span>
            {currentBranch && (
              <span className="font-mono text-[11px] font-normal text-[#595959]">
                ({currentBranch})
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={isBusy || stashesLoading}
              onClick={() => void refreshStashes(rootPath)}
              className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959] disabled:opacity-45"
              title={t("modal.gitStash.refreshTitle")}
            >
              <RefreshCw size={12} className={stashesLoading ? "animate-spin" : ""} />
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setOpen(false)}
              className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
            >
              <X size={13} />
            </button>
          </div>
        </div>

        {/* Stash current changes form */}
        <form onSubmit={(e) => void handleStash(e)} className="p-3 bg-white border-b border-[#D1D1D1] space-y-2 shrink-0">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#000000]">{t("modal.gitStash.currentTitle")}</span>
            <span className="text-[11px] text-[#787878]">
              {t("modal.gitStash.changedCount", { count: staged.length + unstaged.length })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={message}
              disabled={isBusy}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t("modal.gitStash.msgPlaceholder")}
              className="flex-1 min-w-0 h-[25px] px-2 bg-white border border-[#C4C4C4] rounded-[2px] text-[12px] text-[#000000] focus:outline-none focus:border-[#4F9EE3]"
            />
            <button
              type="submit"
              disabled={!hasChangesToStash || isBusy}
              className="px-3 h-[25px] idea-btn-primary disabled:opacity-45 shrink-0"
            >
              {busyAction === "Stashing changes..." ? t("modal.gitStash.stashing") : t("modal.gitStash.stash")}
            </button>
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#333333] cursor-pointer">
            <input
              type="checkbox"
              checked={includeUntracked}
              disabled={isBusy}
              onChange={(e) => setIncludeUntracked(e.target.checked)}
              className="accent-[#3672B8]"
            />
            <span>{t("modal.gitStash.includeUntracked")}</span>
          </label>
        </form>

        {/* Saved stashes list */}
        <div className="flex-1 min-h-[160px] max-h-[340px] overflow-y-auto bg-white">
          <div className="px-3 py-1.5 bg-[#F7F7F7] border-b border-[#E5E5E5] text-[11px] font-semibold text-[#595959] flex items-center justify-between">
            <span>{t("modal.gitStash.savedTitle", { count: stashes.length })}</span>
            {busyAction && <span className="font-normal text-[#2675BF]">{busyAction}</span>}
          </div>

          {stashesLoading && stashes.length === 0 ? (
            <div className="p-6 text-center text-[#787878] text-[12px]">{t("modal.gitStash.loading")}</div>
          ) : stashes.length === 0 ? (
            <div className="p-6 text-center text-[#787878] text-[12px]">
              {t("modal.gitStash.empty")}
            </div>
          ) : (
            <div className="divide-y divide-[#F0F0F0]">
              {stashes.map((s) => (
                <div
                  key={s.reference}
                  className="px-3 py-2 flex items-center gap-2 hover:bg-[#EDF5FC]"
                >
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] px-1.5 py-0.2 bg-[#E3ECF7] text-[#0032A0] rounded-[2px] shrink-0">
                        {s.reference}
                      </span>
                      {s.branch && (
                        <span className="font-mono text-[11px] px-1.5 py-0.2 bg-[#E2E2E2] text-[#333333] rounded-[2px] shrink-0">
                          {s.branch}
                        </span>
                      )}
                      {s.date && (
                        <span className="text-[11px] text-[#787878] shrink-0">{s.date}</span>
                      )}
                    </div>
                    <div className="text-[12px] text-[#000000] truncate" title={s.message}>
                      {s.message || t("modal.gitStash.noMessage")}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void stashApply(rootPath, s.index, true)}
                      className="px-2 py-0.5 text-[11px] idea-btn-primary disabled:opacity-45"
                      title={t("modal.gitStash.popTitle")}
                    >
                      {t("modal.gitStash.pop")}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void stashApply(rootPath, s.index, false)}
                      className="px-2 py-0.5 text-[11px] idea-btn-default disabled:opacity-45"
                      title={t("modal.gitStash.applyTitle")}
                    >
                      {t("common.apply")}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void stashDrop(rootPath, s.index)}
                      className="w-[22px] h-[22px] rounded-[2px] hover:bg-[#FFEBE9] text-[#787878] hover:text-[#C7222D] disabled:opacity-45 flex items-center justify-center"
                      title={t("modal.gitStash.dropTitle", { ref: s.reference })}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-3 py-2 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setOpen(false)}
            className="px-3 py-1 idea-btn-default"
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
