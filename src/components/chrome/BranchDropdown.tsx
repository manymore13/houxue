import { useEffect, useRef, useState } from "react";
import { GitBranch, Check, Plus } from "lucide-react";
import { useGitStore } from "../../stores/gitStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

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
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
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
          className={`absolute z-50 w-56 bg-white border border-subtle rounded shadow-md py-1 text-[12px] ${
            align === "right" ? "right-0" : "left-0"
          } ${direction === "up" ? "bottom-full mb-1" : "top-full mt-1"}`}
        >
          <div className="px-2.5 py-1 text-[11px] font-semibold text-inkMuted flex items-center justify-between border-b border-subtle">
            <span>Git Branches</span>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex items-center gap-1 text-accent hover:bg-hover px-1.5 py-0.5 rounded"
              title="New Branch"
            >
              <Plus size={12} strokeWidth={1.7} />
              <span>新建</span>
            </button>
          </div>
          {creating && (
            <div className="p-2 border-b border-subtle bg-chrome flex gap-1">
              <input
                autoFocus
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleCreate();
                  if (e.key === "Escape") setCreating(false);
                }}
                placeholder="feat/new-branch"
                className="flex-1 min-w-0 px-1.5 py-0.5 text-[12px] bg-white border border-strong rounded focus:outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => void handleCreate()}
                className="px-2 py-0.5 bg-accent text-white rounded text-[11px] hover:opacity-90"
              >
                创建
              </button>
            </div>
          )}
          <div className="max-h-52 overflow-y-auto py-0.5">
            {branches.length === 0 ? (
              <div className="px-3 py-2 text-inkMuted text-[11px]">暂无可用分支</div>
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
                  className="w-full px-2.5 py-1 text-left flex items-center gap-2 hover:bg-hover text-ink"
                >
                  <GitBranch size={12} strokeWidth={1.5} className="text-inkMuted shrink-0" />
                  <span className={`flex-1 truncate ${b.current ? "font-semibold" : ""}`}>
                    {b.name}
                  </span>
                  {b.remote && (
                    <span className="text-[10px] text-inkMuted bg-chrome px-1 rounded">remote</span>
                  )}
                  {b.current && <Check size={12} strokeWidth={2} className="text-accent shrink-0" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
