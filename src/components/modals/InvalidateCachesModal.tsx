import { useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { useT } from "../../i18n";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useLocalHistoryStore } from "../../stores/localHistoryStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

export function InvalidateCachesModal() {
  const t = useT();
  const visible = useUiStore((s) => s.invalidateCachesVisible);
  const setVisible = useUiStore((s) => s.setInvalidateCachesVisible);
  const pushToast = useUiStore((s) => s.pushToast);

  const [reloadFiles, setReloadFiles] = useState(true);
  const [refreshTreeAndGit, setRefreshTreeAndGit] = useState(true);
  const [clearLocalHistory, setClearLocalHistory] = useState(false);
  const [clearRecent, setClearRecent] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!visible) return null;

  const handleRun = async () => {
    setBusy(true);
    try {
      const rootPath = useWorkspaceStore.getState().rootPath;
      if (reloadFiles) {
        await useEditorStore.getState().reloadAllFromDisk();
      }
      if (refreshTreeAndGit && rootPath) {
        await useWorkspaceStore.getState().refreshExpandedDirs();
        await useGitStore.getState().syncWorkspace(rootPath);
      }
      if (clearLocalHistory) {
        useLocalHistoryStore.getState().clearHistory();
      }
      if (clearRecent) {
        useWorkspaceStore.getState().clearRecentWorkspaces();
      }
      setVisible(false);
      pushToast("success", t("modal.caches.done"));
    } catch (err) {
      pushToast("error", t("modal.caches.failed", { error: String(err) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setVisible(false);
      }}
      className="fixed inset-0 z-50 bg-black/25 flex items-center justify-center p-4 select-none"
    >
      <div className="w-[440px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]">
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            <RefreshCw size={13} className="text-[#2675BF]" />
            <span>{t("modal.caches.title")}</span>
          </div>
          <button
            type="button"
            onClick={() => setVisible(false)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
          >
            <X size={13} />
          </button>
        </div>

        <div className="p-4 bg-white space-y-3">
          <p className="text-[#333333] leading-relaxed">
            {t("modal.caches.desc")}
          </p>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={reloadFiles}
                onChange={(e) => setReloadFiles(e.target.checked)}
              />
              <span>{t("modal.caches.reloadFiles")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={refreshTreeAndGit}
                onChange={(e) => setRefreshTreeAndGit(e.target.checked)}
              />
              <span>{t("modal.caches.refreshTree")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={clearLocalHistory}
                onChange={(e) => setClearLocalHistory(e.target.checked)}
              />
              <span>{t("modal.caches.clearHistory")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={clearRecent}
                onChange={(e) => setClearRecent(e.target.checked)}
              />
              <span>{t("modal.caches.clearRecent")}</span>
            </label>
          </div>
        </div>

        <div className="h-[38px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRun()}
            className="px-4 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-50 font-medium"
          >
            {busy ? t("modal.caches.refreshing") : t("modal.caches.confirm")}
          </button>
          <button
            type="button"
            onClick={() => setVisible(false)}
            className="px-4 py-1 bg-white border border-[#C4C4C4] rounded-[3px] hover:bg-[#EAEAEA]"
          >
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
