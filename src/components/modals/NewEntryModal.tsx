import { useEffect, useMemo, useRef, useState } from "react";
import { FilePlus, FileText, FolderPlus, X } from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { dirname, isSamePath, normalizePath, pathKey } from "../../utils/pathUtils";

function resolveTargetParent(
  rootPath: string,
  selectedPath: string | null,
  dirChildren: Record<string, { path: string; isDir: boolean }[]>,
): string {
  if (!selectedPath) return rootPath;
  const normRoot = normalizePath(rootPath);
  const normSel = normalizePath(selectedPath);
  if (isSamePath(normSel, normRoot)) return normRoot;
  // Check if selectedPath is a known directory
  if (dirChildren[normSel]) return normSel;
  for (const list of Object.values(dirChildren)) {
    const match = list.find((n) => pathKey(n.path) === pathKey(normSel));
    if (match) {
      return match.isDir ? match.path : dirname(match.path);
    }
  }
  return dirname(normSel) || normRoot;
}

export function NewEntryModal() {
  const t = useT();
  const mode = useUiStore((s) => s.newEntryModalMode);
  const setMode = useUiStore((s) => s.setNewEntryModalMode);
  const pushToast = useUiStore((s) => s.pushToast);

  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const selectedPath = useWorkspaceStore((s) => s.selectedPath);
  const dirChildren = useWorkspaceStore((s) => s.dirChildren);
  const expandDir = useWorkspaceStore((s) => s.expandDir);
  const refreshDir = useWorkspaceStore((s) => s.refreshDir);
  const setSelectedPath = useWorkspaceStore((s) => s.setSelectedPath);

  const openFile = useEditorStore((s) => s.openFile);

  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const targetDir = useMemo(() => {
    if (!rootPath) return "";
    return resolveTargetParent(rootPath, selectedPath, dirChildren);
  }, [rootPath, selectedPath, dirChildren]);

  useEffect(() => {
    if (mode) {
      setName("");
      setError(null);
      setBusy(false);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [mode]);

  if (!mode || !rootPath) return null;

  const title =
    mode === "directory"
      ? t("modal.newEntry.dirTitle")
      : mode === "markdown"
        ? t("modal.newEntry.mdTitle")
        : t("modal.newEntry.fileTitle");

  const placeholder =
    mode === "directory"
      ? "folder-name"
      : mode === "markdown"
        ? "notes.md"
        : "filename.txt";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let finalName = name.trim();
    if (!finalName) {
      setError(t("modal.newEntry.emptyError"));
      return;
    }
    if (mode === "markdown" && !/\.(md|markdown)$/i.test(finalName)) {
      finalName = `${finalName}.md`;
    }

    setBusy(true);
    setError(null);
    try {
      const isDir = mode === "directory";
      const createdPath = await backend.createEntry(targetDir, finalName, isDir);
      await expandDir(targetDir);
      await refreshDir(targetDir);
      setSelectedPath(createdPath);
      setMode(null);
      if (!isDir) {
        await openFile(createdPath, rootPath);
      }
      pushToast(
        "success",
        t(isDir ? "modal.newEntry.createdDir" : "modal.newEntry.createdFile", { name: finalName }),
      );
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setMode(null);
      }}
      className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center p-4 select-none"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-[400px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]"
      >
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            {mode === "directory" ? (
              <FolderPlus size={14} className="text-[#6E6E6E]" />
            ) : mode === "markdown" ? (
              <FileText size={14} className="text-[#2675BF]" />
            ) : (
              <FilePlus size={14} className="text-[#6E6E6E]" />
            )}
            <span>{title}</span>
          </div>
          <button
            type="button"
            onClick={() => setMode(null)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
          >
            <X size={13} />
          </button>
        </div>

        <div className="p-3.5 bg-white space-y-2.5">
          <div className="text-[11px] text-[#6E6E6E] truncate" title={targetDir}>
            {t("modal.newEntry.location")} <span className="font-mono text-[#333333]">{targetDir}</span>
          </div>
          <input
            ref={inputRef}
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            placeholder={placeholder}
            className="w-full px-2.5 py-1.5 border border-[#C4C4C4] rounded-[2px] text-[12px] focus:outline-none focus:border-[#2675BF]"
          />
          {error && <div className="text-[11px] text-[#C93B3B]">{error}</div>}
        </div>

        <div className="h-[38px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-50 font-medium"
          >
            {t("modal.newEntry.create")}
          </button>
          <button
            type="button"
            onClick={() => setMode(null)}
            className="px-4 py-1 bg-white border border-[#C4C4C4] rounded-[3px] hover:bg-[#EAEAEA]"
          >
            {t("common.cancel")}
          </button>
        </div>
      </form>
    </div>
  );
}
