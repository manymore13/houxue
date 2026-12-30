import { useEffect, useRef, useState } from "react";
import { GitBranch, X } from "lucide-react";
import { useT, type MessageKey } from "../../i18n";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

function validateBranchName(raw: string): MessageKey | null {
  const name = raw.trim();
  if (!name) return "modal.gitNewBranch.emptyErr";
  if (
    name.startsWith("-") ||
    name.startsWith("/") ||
    name.endsWith("/") ||
    name.endsWith(".") ||
    name === "@"
  ) {
    return "modal.gitNewBranch.invalidFormatErr";
  }
  if (
    /[\s~^:?*[\]\\]/.test(name) ||
    name.includes("..") ||
    name.includes("//") ||
    name.includes("@{") ||
    name.endsWith(".lock")
  ) {
    return "modal.gitNewBranch.invalidCharsErr";
  }
  return null;
}

export function GitNewBranchModal() {
  const t = useT();
  const target = useUiStore((s) => s.gitNewBranchTarget);
  const setTarget = useUiStore((s) => s.setGitNewBranchTarget);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const branches = useGitStore((s) => s.branches);
  const currentBranch = useGitStore((s) => s.branch);
  const createBranch = useGitStore((s) => s.createBranch);

  const [name, setName] = useState("");
  const [checkout, setCheckout] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (target) {
      setName("");
      setCheckout(true);
      setError(null);
      setBusy(false);
      window.setTimeout(() => nameInputRef.current?.focus(), 20);
    }
  }, [target]);

  if (!target || !rootPath) return null;

  const trimmedName = name.trim();
  const alreadyExists =
    trimmedName.length > 0 && branches.some((b) => !b.remote && b.name === trimmedName);

  const baseDisplay =
    target.label || target.shortHash || target.startPoint || currentBranch || "HEAD";

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const validationErr = validateBranchName(name);
    if (validationErr) {
      setError(t(validationErr));
      return;
    }
    if (alreadyExists) {
      setError(t("modal.gitNewBranch.exists", { name: trimmedName }));
      return;
    }

    setBusy(true);
    setError(null);
    const ok = await createBranch(rootPath, trimmedName, target.startPoint, checkout);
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
        onSubmit={(e) => void handleSubmit(e)}
        className="w-[440px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]"
      >
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold">
            <GitBranch size={14} className="text-[#2675BF]" strokeWidth={1.8} />
            <span>{t("modal.gitNewBranch.title")}</span>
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

        <div className="p-3.5 bg-white space-y-3">
          {/* Base / Start Point */}
          <div className="flex items-center gap-2 text-[11.5px]">
            <span className="w-[82px] shrink-0 text-[#595959]">{t("modal.gitNewBranch.startPoint")}</span>
            <div className="flex-1 min-w-0 flex items-center gap-1.5 px-2 py-1 bg-[#F7F7F7] border border-[#E0E0E0] rounded-[2px]">
              <span className="font-mono text-[#0032A0] shrink-0">{baseDisplay}</span>
              {target.message && (
                <span className="truncate text-[#333333]" title={target.message}>
                  {target.message}
                </span>
              )}
            </div>
          </div>

          {/* Branch Name */}
          <div className="flex items-center gap-2">
            <label htmlFor="git-new-branch-name" className="w-[82px] shrink-0 text-[#000000]">
              {t("modal.gitNewBranch.branchName")}
            </label>
            <input
              id="git-new-branch-name"
              ref={nameInputRef}
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. feat/new-feature"
              className="flex-1 min-w-0 h-[24px] px-2 bg-white border border-[#C4C4C4] rounded-[2px] font-mono text-[12px] text-[#000000] focus:outline-none focus:border-[#4F9EE3]"
            />
          </div>

          {/* Checkout checkbox */}
          <div className="flex items-center gap-2 pl-[90px]">
            <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#000000] cursor-pointer">
              <input
                type="checkbox"
                checked={checkout}
                onChange={(e) => setCheckout(e.target.checked)}
                className="accent-[#3672B8]"
              />
              <span>{t("modal.gitNewBranch.checkout")}</span>
            </label>
          </div>

          {alreadyExists && !error && (
            <div className="pl-[90px] text-[11px] text-[#C7222D]">
              {t("modal.gitNewBranch.exists", { name: trimmedName })}
            </div>
          )}

          {error && <div className="pl-[90px] text-[11px] text-[#C7222D]">{error}</div>}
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
            disabled={busy || !trimmedName || alreadyExists}
            className="px-3 py-1 idea-btn-primary disabled:opacity-50"
          >
            {busy ? t("modal.gitNewBranch.creating") : t("modal.gitNewBranch.create")}
          </button>
        </div>
      </form>
    </div>
  );
}
