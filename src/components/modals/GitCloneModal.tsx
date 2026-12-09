import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FolderOpen, X } from "lucide-react";
import { backend } from "../../services/backend";
import { usePlatform } from "../../hooks/usePlatform";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import {
  joinFsPath,
  parentDirectoryOf,
  repoNameFromUrl,
} from "../../utils/pathUtils";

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

/** Clone a repository into the managed workspace (mobile) or a chosen folder (desktop). */
export function GitCloneModal() {
  const open = useUiStore((s) => s.gitCloneModalOpen);
  const setOpen = useUiStore((s) => s.setGitCloneModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const platform = usePlatform();
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);

  const [url, setUrl] = useState("");
  const [branch, setBranch] = useState("");
  const [parentDir, setParentDir] = useState("");
  const [folderName, setFolderName] = useState("");
  const [folderTouched, setFolderTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const urlRef = useRef<HTMLInputElement>(null);

  // Keep the latest default target in a ref so the reset effect can stay
  // keyed on `open` alone — otherwise a late platform probe would wipe input.
  const defaultParentDirRef = useRef("");
  defaultParentDirRef.current =
    platform.managedWorkspacesDir ??
    (rootPath ? parentDirectoryOf(rootPath) : "");

  useEffect(() => {
    if (!open) return;
    setUrl("");
    setBranch("");
    setParentDir(defaultParentDirRef.current);
    setFolderName("");
    setFolderTouched(false);
    setError(null);
    setBusy(false);
    window.setTimeout(() => urlRef.current?.focus(), 20);
  }, [open]);

  const targetPath = useMemo(() => {
    const parent = parentDir.trim();
    const name = folderName.trim();
    return parent && name ? joinFsPath(parent, name) : "";
  }, [parentDir, folderName]);

  if (!open) return null;

  const handleUrlChange = (value: string) => {
    setUrl(value);
    setError(null);
    if (!folderTouched) setFolderName(repoNameFromUrl(value));
  };

  const handleFolderChange = (value: string) => {
    setFolderTouched(true);
    setFolderName(value.replace(/[/\\]/g, ""));
    setError(null);
  };

  const handleBrowse = async () => {
    try {
      const chosen = await backend.pickFolder();
      if (chosen) {
        setParentDir(chosen);
        setError(null);
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim();
    const parent = parentDir.trim();
    const name = folderName.trim();

    if (!cleanUrl) {
      setError("Repository URL is required.");
      return;
    }
    if (!parent) {
      setError("Choose a parent directory for the clone.");
      return;
    }
    if (!name) {
      setError("Folder name is required.");
      return;
    }

    const target = joinFsPath(parent, name);
    setBusy(true);
    setError(null);
    try {
      const clonedPath = (await backend.gitClone(
        cleanUrl,
        target,
        branch.trim() || undefined,
      )) || target;

      await useEditorStore.getState().saveAllDirty();
      useEditorStore.getState().clearTabs();
      await openWorkspace(clonedPath);
      pushToast("success", `Cloned into ${clonedPath}`);
      setOpen(false);
    } catch (err) {
      setError(String(err));
      setBusy(false);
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
            <span>Clone Repository</span>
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
            label="Repository URL"
            hint="HTTPS or git@ — saved credentials apply"
          >
            <input
              ref={urlRef}
              type="text"
              value={url}
              spellCheck={false}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder="https://github.com/user/repo.git"
              className={`${INPUT_CLASS} font-mono`}
            />
          </Field>

          <Field label="Branch" hint="Empty = remote default branch">
            <input
              type="text"
              value={branch}
              spellCheck={false}
              onChange={(e) => {
                setBranch(e.target.value);
                setError(null);
              }}
              placeholder="main"
              className={`${INPUT_CLASS} font-mono`}
            />
          </Field>

          <Field
            label="Parent Directory"
            hint={
              platform.isMobile
                ? "Managed workspace (fixed on this platform)"
                : "Where the repository folder is created"
            }
          >
            <div className="flex gap-1.5">
              <input
                type="text"
                value={parentDir}
                readOnly={platform.isMobile}
                spellCheck={false}
                onChange={(e) => {
                  setParentDir(e.target.value);
                  setError(null);
                }}
                placeholder="D:\\projects"
                className={`${INPUT_CLASS} font-mono`}
              />
              {!platform.isMobile && (
                <button
                  type="button"
                  onClick={() => void handleBrowse()}
                  className="shrink-0 h-[30px] px-2.5 border border-[#C4C4C4] rounded-[2px] bg-white hover:bg-[#EAEAEA] flex items-center gap-1"
                >
                  <FolderOpen size={12} strokeWidth={1.7} />
                  Browse
                </button>
              )}
            </div>
          </Field>

          <Field label="Folder Name">
            <input
              type="text"
              value={folderName}
              spellCheck={false}
              onChange={(e) => handleFolderChange(e.target.value)}
              placeholder="repo"
              className={`${INPUT_CLASS} font-mono`}
            />
          </Field>

          {targetPath && (
            <div className="text-[11px] text-[#6E6E6E] break-all">
              Target:{" "}
              <span className="font-mono text-[#333333]">{targetPath}</span>
            </div>
          )}

          {error && (
            <div className="text-[11px] text-[#C93B3B] whitespace-pre-wrap max-h-28 overflow-auto border border-[#E8C4C4] bg-[#FDF4F4] px-2 py-1.5 rounded-[2px]">
              {error}
            </div>
          )}

          {busy && (
            <div className="text-[11px] text-[#2675BF]">
              Cloning… large repositories may take a while.
            </div>
          )}
        </div>

        <div className="h-[38px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-50 font-medium"
          >
            {busy ? "Cloning…" : "Clone"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setOpen(false)}
            className="px-4 py-1 bg-white border border-[#C4C4C4] rounded-[3px] hover:bg-[#EAEAEA] disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
