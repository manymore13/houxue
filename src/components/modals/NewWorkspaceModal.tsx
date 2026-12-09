import { useEffect, useRef, useState } from "react";
import { FolderPlus, X } from "lucide-react";
import { backend } from "../../services/backend";
import { usePlatform } from "../../hooks/usePlatform";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { joinFsPath } from "../../utils/pathUtils";

const INPUT_CLASS =
  "w-full px-2.5 py-1.5 border border-[#C4C4C4] rounded-[2px] text-[12px] bg-white focus:outline-none focus:border-[#2675BF]";

/**
 * Creates an empty Git repository inside the managed workspace directory.
 *
 * Mobile has no system file picker that yields a usable absolute path, so this
 * is the only way to get a working tree on the device without cloning.
 */
export function NewWorkspaceModal() {
  const open = useUiStore((s) => s.newWorkspaceModalOpen);
  const setOpen = useUiStore((s) => s.setNewWorkspaceModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const platform = usePlatform();
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);

  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const baseDir = platform.managedWorkspacesDir ?? "";

  useEffect(() => {
    if (!open) return;
    setName("");
    setError(null);
    setBusy(false);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  if (!open) return null;

  const clean = name.trim();
  const target = clean && baseDir ? joinFsPath(baseDir, clean) : "";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clean) {
      setError("Workspace name is required.");
      return;
    }
    if (/[\\/]/.test(clean)) {
      setError("Name cannot contain path separators.");
      return;
    }
    if (!baseDir) {
      setError("This platform does not expose a managed workspace directory.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      // libgit2's Repository::init creates the directory (and parents) itself,
      // so no separate mkdir is needed here.
      await backend.gitInit(target);
      await openWorkspace(target);
      pushToast("success", `Created workspace ${clean}`);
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
        className="w-[440px] max-w-[94vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]"
      >
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            <FolderPlus size={14} className="text-[#2675BF]" />
            <span>New Workspace</span>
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
          <div className="space-y-1">
            <div className="text-[11px] font-medium text-[#333333]">
              Workspace Name
            </div>
            <input
              ref={inputRef}
              type="text"
              value={name}
              spellCheck={false}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="my-notes"
              className={`${INPUT_CLASS} font-mono`}
            />
          </div>

          {target && (
            <div className="text-[11px] text-[#6E6E6E] break-all">
              Location: <span className="font-mono text-[#333333]">{target}</span>
            </div>
          )}

          <p className="text-[11px] text-[#787878]">
            An empty Git repository is initialised here. Use the editor to add
            Markdown files, then commit from the Git tool window.
          </p>

          {error && (
            <div className="text-[11px] text-[#C93B3B] whitespace-pre-wrap max-h-28 overflow-auto border border-[#E8C4C4] bg-[#FDF4F4] px-2 py-1.5 rounded-[2px]">
              {error}
            </div>
          )}
        </div>

        <div className="h-[38px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-50 font-medium"
          >
            {busy ? "Creating…" : "Create"}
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
