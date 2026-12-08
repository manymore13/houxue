import { useEffect, useRef, useState } from "react";
import { Check, Plus } from "lucide-react";
import { useGitStore } from "../../stores/gitStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { IdeaToolGitIcon } from "../icons/IdeaIcons";

export function BranchDropdown({
  align = "right",
  direction = "down",
  trigger,
}: {
  align?: "left" | "right";
  direction?: "up" | "down";
  trigger: (props: { onClick: () => void; open: boolean }) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [newBranchName, setNewBranchName] = useState("");
  const [creating, setCreating] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const branches = useGitStore((s) => s.branches);
  const refreshBranches = useGitStore((s) => s.refreshBranches);
  const checkoutBranch = useGitStore((s) => s.checkoutBranch);
  const createBranch = useGitStore((s) => s.createBranch);

  useEffect(() => {
    if (!open) return;
    if (rootPath) void refreshBranches(rootPath);
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setCreating(false);
      }
    };
    const onEscape = () => {
      setOpen(false);
      setCreating(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("houxue:escape", onEscape);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("houxue:escape", onEscape);
    };
  }, [open, rootPath, refreshBranches]);

  const handleCreate = async () => {
    if (!rootPath || !newBranchName.trim()) return;
    await createBranch(rootPath, newBranchName.trim());
    setNewBranchName("");
    setCreating(false);
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative inline-flex items-center">
      {trigger({ onClick: () => setOpen((v) => !v), open })}
      {open && (
        <div
          className={`absolute z-50 w-56 bg-white border border-[#C4C4C4] shadow-md py-1 text-[12px] ${
            align === "right" ? "right-0" : "left-0"
          } ${direction === "up" ? "bottom-full mb-1" : "top-full mt-1"}`}
        >
          <div className="px-2.5 py-1 text-[11px] font-semibold text-[#595959] bg-[#F2F2F2] flex items-center justify-between border-b border-[#D1D1D1]">
            <span>Git Branches</span>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex items-center gap-0.5 text-[#2675BF] hover:bg-[#DFDFDF] px-1.5 py-0.5 rounded-[2px]"
              title="New Branch"
            >
              <Plus size={12} strokeWidth={1.8} />
              <span>New</span>
            </button>
          </div>
          {creating && (
            <div className="p-2 border-b border-[#D1D1D1] bg-[#F2F2F2] flex gap-1">
              <input
                autoFocus
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleCreate();
                  if (e.key === "Escape") setCreating(false);
                }}
                placeholder="feat/new-branch"
                className="flex-1 min-w-0 px-1.5 py-0.5 text-[12px] bg-white border border-[#C4C4C4] rounded-[2px] focus:outline-none focus:border-[#4F9EE3]"
              />
              <button
                type="button"
                onClick={() => void handleCreate()}
                className="px-2 py-0.5 idea-btn-primary text-[11px]"
              >
                Create
              </button>
            </div>
          )}
          <div className="max-h-52 overflow-y-auto py-0.5">
            {branches.length === 0 ? (
              <div className="px-3 py-2 text-[#787878] text-[11px]">No branches found</div>
            ) : (
              branches.map((b) => (
                <button
                  key={b.name}
                  type="button"
                  onClick={async () => {
                    if (rootPath && !b.current) {
                      await checkoutBranch(rootPath, b.name);
                    }
                    setOpen(false);
                  }}
                  className="group w-full px-2.5 py-1 text-left flex items-center gap-2 hover:bg-[#2675BF] hover:text-white text-[#000000]"
                >
                  <IdeaToolGitIcon size={12} className="shrink-0" />
                  <span className={`flex-1 truncate ${b.current ? "font-semibold" : ""}`}>
                    {b.name}
                  </span>
                  {b.remote && (
                    <span className="text-[10px] text-[#787878] group-hover:text-white/90 bg-[#F2F2F2] group-hover:bg-white/20 px-1 rounded-[2px]">
                      remote
                    </span>
                  )}
                  {b.current && (
                    <Check size={12} strokeWidth={2.2} className="text-[#2675BF] group-hover:text-white shrink-0" />
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
