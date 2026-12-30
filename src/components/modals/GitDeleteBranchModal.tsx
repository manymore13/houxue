import { useEffect, useState } from "react";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { useT } from "../../i18n";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

export function GitDeleteBranchModal() {
  const t = useT();
  const target = useUiStore((s) => s.gitDeleteBranchTarget);
  const setTarget = useUiStore((s) => s.setGitDeleteBranchTarget);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const branches = useGitStore((s) => s.branches);
  const deleteBranch = useGitStore((s) => s.deleteBranch);

  const [force, setForce] = useState(false);
  const [deleteRemote, setDeleteRemote] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) {
      setForce(false);
      setDeleteRemote(false);
      setBusy(false);
    }
  }, [target]);

  if (!target || !rootPath) return null;

  const matchingRemote = !target.remote
    ? branches.find((b) => b.remote && b.name.endsWith(`/${target.name}`))
    : undefined;

  const handleConfirm = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    const ok = await deleteBranch(rootPath, target.name, target.remote, force, deleteRemote);
    setBusy(false);
    if (ok) {
      setTarget(null);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) setTarget(null);
      }}
      className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center p-4 select-none"
    >
      <form
        onSubmit={(e) => void handleConfirm(e)}
        className="w-[420px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]"
      >
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            <Trash2 size={13} className="text-[#C7222D]" strokeWidth={1.7} />
            <span>
              {target.remote
                ? t("modal.gitDeleteBranch.remoteTitle")
                : t("modal.gitDeleteBranch.localTitle")}
            </span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setTarget(null)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
          >
            <X size={13} />
          </button>
        </div>

        <div className="p-4 bg-white space-y-3">
          <p className="leading-[1.5]">
            {target.remote
              ? t("modal.gitDeleteBranch.deleteRemoteLabel")
              : t("modal.gitDeleteBranch.deleteLocalLabel")}{" "}
            <span className="px-1.5 py-0.5 rounded-[2px] bg-[#E3ECF7] text-[#0032A0] border border-[#B8D0EB] font-mono text-[11px]">
              {target.name}
            </span>
            ?
          </p>

          {target.remote ? (
            <div className="px-2.5 py-2 bg-[#FFF5F5] border border-[#E8C4C4] rounded-[2px] flex items-start gap-1.5 text-[11.5px] text-[#991B1B]">
              <AlertTriangle size={13} className="shrink-0 mt-0.5 text-[#C7222D]" strokeWidth={2} />
              <span>{t("modal.gitDeleteBranch.remoteWarn")}</span>
            </div>
          ) : (
            <div className="space-y-2">
              <label className="flex items-center gap-1.5 text-[11.5px] text-[#000000] cursor-pointer">
                <input
                  type="checkbox"
                  checked={force}
                  disabled={busy}
                  onChange={(e) => setForce(e.target.checked)}
                  className="accent-[#C7222D]"
                />
                <span>{t("modal.gitDeleteBranch.force")}</span>
              </label>

              {matchingRemote && (
                <label className="flex items-center gap-1.5 text-[11.5px] text-[#000000] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteRemote}
                    disabled={busy}
                    onChange={(e) => setDeleteRemote(e.target.checked)}
                    className="accent-[#3672B8]"
                  />
                  <span>{t("modal.gitDeleteBranch.alsoRemote", { name: matchingRemote.name })}</span>
                </label>
              )}
            </div>
          )}
        </div>

        <div className="px-3 py-2 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setTarget(null)}
            className="px-3 py-1 idea-btn-default"
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-3 py-1 rounded-[3px] font-medium text-[12px] bg-[#C7222D] hover:bg-[#A61B24] text-white border border-[#991B1B] disabled:opacity-45"
          >
            {busy ? t("modal.gitDeleteBranch.deleting") : t("common.delete")}
          </button>
        </div>
      </form>
    </div>
  );
}
