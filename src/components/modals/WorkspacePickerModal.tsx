import { useEffect, useState } from "react";
import { FolderOpen, FolderPlus, X } from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { usePlatform } from "../../hooks/usePlatform";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { isSamePath } from "../../utils/pathUtils";
import type { FileNode } from "../../types/models";

/**
 * Mobile stand-in for the native folder picker.
 *
 * The system picker returns a content:// URI, which no workspace fs command can
 * address, so "Open Folder" instead offers the repositories that already exist
 * inside the app-managed workspace directory. Desktop never opens this dialog.
 */
export function WorkspacePickerModal() {
  const t = useT();
  const open = useUiStore((s) => s.workspacePickerOpen);
  const setOpen = useUiStore((s) => s.setWorkspacePickerOpen);
  const setNewWorkspaceModalOpen = useUiStore((s) => s.setNewWorkspaceModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const platform = usePlatform();
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);
  const rootPath = useWorkspaceStore((s) => s.rootPath);

  const [entries, setEntries] = useState<FileNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const baseDir = platform.managedWorkspacesDir ?? "";
  const currentPath = entries.find((n) => rootPath && isSamePath(n.path, rootPath))?.path ?? null;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const load = async () => {
      if (!baseDir) {
        setError(t("modal.newWs.noDir"));
        setEntries([]);
        setLoading(false);
        return;
      }
      try {
        const nodes = await backend.readDir(baseDir, baseDir);
        if (cancelled) return;
        setEntries(
          nodes
            .filter((n) => n.isDir)
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      } catch (err) {
        if (cancelled) return;
        // A fresh install has no workspace directory yet; that is not an error.
        setEntries([]);
        setError(null);
        void err;
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, baseDir]);

  if (!open) return null;

  const handlePick = async (node: FileNode) => {
    if (rootPath && isSamePath(node.path, rootPath)) {
      setOpen(false);
      return;
    }
    try {
      // Mirror the desktop File -> Open... path: flush dirty buffers before the
      // root changes, otherwise a tab from the old workspace stays editable
      // while writes resolve against the new workspace root.
      await useEditorStore.getState().saveAllDirty();
      useEditorStore.getState().clearTabs();
      setOpen(false);
      await openWorkspace(node.path);
      useUiStore.getState().setStatusMessage(t("modal.wsPicker.opened", { name: node.name }));
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
      className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center p-4 select-none"
    >
      <div className="w-[460px] max-w-[94vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000] flex flex-col max-h-[80vh]">
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5 font-semibold">
            <FolderOpen size={14} className="text-[#2675BF]" />
            <span>{t("modal.wsPicker.title")}</span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
          >
            <X size={13} />
          </button>
        </div>

        <div className="px-3 py-1.5 text-[11px] text-[#6E6E6E] break-all border-b border-[#E4E4E4] bg-white shrink-0">
          {baseDir || "—"}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto bg-white">
          {loading && (
            <div className="px-3 py-4 text-[11px] text-[#6E6E6E]">{t("modal.wsPicker.reading")}</div>
          )}
          {!loading && entries.length === 0 && (
            <div className="px-3 py-4 text-[11px] text-[#6E6E6E] leading-relaxed">
              {t("modal.wsPicker.emptyLine1")}
              <br />
              {t("modal.wsPicker.emptyLine2")}
            </div>
          )}
          {!loading &&
            entries.map((node) => (
              <button
                key={node.path}
                type="button"
                onClick={() => void handlePick(node)}
                className={`w-full text-left px-3 py-2 flex items-center gap-2 border-b border-[#F0F0F0] hover:bg-[#EAF3FB] ${
                  currentPath === node.path ? "bg-[#DCEBFA]" : ""
                }`}
              >
                <FolderOpen size={13} strokeWidth={1.6} className="text-[#6E6E6E]" />
                <span className="font-mono truncate">{node.name}</span>
                {currentPath === node.path && (
                  <span className="ml-auto text-[10px] text-[#2675BF]">{t("modal.wsPicker.current")}</span>
                )}
              </button>
            ))}
        </div>

        {error && (
          <div className="px-3 py-2 text-[11px] text-[#C93B3B] border-t border-[#E8C4C4] bg-[#FDF4F4] shrink-0">
            {error}
          </div>
        )}

        <div className="h-[38px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setNewWorkspaceModalOpen(true);
            }}
            className="px-2.5 py-1 flex items-center gap-1.5 bg-white border border-[#C4C4C4] rounded-[3px] hover:bg-[#EAEAEA]"
          >
            <FolderPlus size={12} strokeWidth={1.6} />
            {t("modal.wsPicker.newWorkspace")}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="px-4 py-1 bg-white border border-[#C4C4C4] rounded-[3px] hover:bg-[#EAEAEA]"
          >
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
