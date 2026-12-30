import { useEffect, useState } from "react";
import { Trash2, X } from "lucide-react";
import { useT } from "../../i18n";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

export function GitDeleteTagModal() {
  const t = useT();
  const tagName = useUiStore((s) => s.gitDeleteTagName);
  const setTagName = useUiStore((s) => s.setGitDeleteTagName);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const deleteTag = useGitStore((s) => s.deleteTag);

  const [deleteRemote, setDeleteRemote] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (tagName) {
      setDeleteRemote(false);
      setBusy(false);
    }
  }, [tagName]);

  if (!tagName || !rootPath) return null;

  const handleConfirm = async () => {
    setBusy(true);
    const ok = await deleteTag(rootPath, tagName, deleteRemote);
    setBusy(false);
    if (ok) {
      setTagName(null);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) setTagName(null);
      }}
      className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center p-4 select-none"
    >
      <div className="w-[400px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]">
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            <Trash2 size={13} className="text-[#C7222D]" strokeWidth={1.7} />
            <span>{t("modal.gitDeleteTag.title")}</span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setTagName(null)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
          >
            <X size={13} />
          </button>
        </div>

        <div className="p-4 bg-white space-y-3">
          <p className="leading-[1.45]">
            {t("modal.gitDeleteTag.body")}{" "}
            <span className="px-1.5 py-0.5 rounded-[2px] bg-[#FEF3C7] text-[#92400E] border border-[#E7C675] font-mono text-[11px]">
              {tagName}
            </span>{" "}
            {t("modal.gitDeleteTag.fromLocal")}
          </p>

          <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#000000] cursor-pointer">
            <input
              type="checkbox"
              checked={deleteRemote}
              onChange={(e) => setDeleteRemote(e.target.checked)}
              className="accent-[#3672B8]"
            />
            <span>{t("modal.gitDeleteTag.alsoRemote")}</span>
          </label>
        </div>

        <div className="px-3 py-2 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setTagName(null)}
            className="px-3 py-1 idea-btn-default"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirm()}
            className="px-3 py-1 idea-btn-primary disabled:opacity-50"
          >
            {busy ? t("modal.gitDeleteTag.deleting") : t("common.delete")}
          </button>
        </div>
      </div>
    </div>
  );
}
