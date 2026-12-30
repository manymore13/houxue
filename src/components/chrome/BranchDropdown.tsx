import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { BranchInfo } from "../../types/models";
import { useT } from "../../i18n";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { IdeaSearchIcon, IdeaToolGitIcon } from "../icons/IdeaIcons";

export function BranchDropdown({
  align = "right",
  direction = "down",
  trigger,
}: {
  align?: "left" | "right";
  direction?: "up" | "down";
  trigger: (props: { onClick: () => void; open: boolean }) => React.ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expandedBranch, setExpandedBranch] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const branches = useGitStore((s) => s.branches);
  const currentBranch = useGitStore((s) => s.branch);
  const operationState = useGitStore((s) => s.operationState);
  const refreshBranches = useGitStore((s) => s.refreshBranches);
  const checkoutBranch = useGitStore((s) => s.checkoutBranch);
  const mergeBranch = useGitStore((s) => s.mergeBranch);
  const rebaseBranch = useGitStore((s) => s.rebaseBranch);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setExpandedBranch(null);
    if (rootPath) void refreshBranches(rootPath);
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setExpandedBranch(null);
      }
    };
    const onEscape = () => {
      setOpen(false);
      setExpandedBranch(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("houxue:escape", onEscape);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("houxue:escape", onEscape);
    };
  }, [open, rootPath, refreshBranches]);

  const normQuery = query.trim().toLowerCase();
  const { localBranches, remoteBranches } = useMemo(() => {
    const filtered = branches.filter(
      (b) => !normQuery || b.name.toLowerCase().includes(normQuery),
    );
    return {
      localBranches: filtered.filter((b) => !b.remote),
      remoteBranches: filtered.filter((b) => b.remote),
    };
  }, [branches, normQuery]);

  const isDetached =
    !currentBranch || currentBranch === "HEAD" || currentBranch === "(detached)";
  const opBlocked = operationState !== "none" || isDetached;
  const curLabel = currentBranch || "HEAD";

  const renderBranchItem = (b: BranchInfo) => {
    const key = `${b.remote ? "R" : "L"}:${b.name}`;
    const isExpanded = expandedBranch === key;

    return (
      <div key={key}>
        <button
          type="button"
          onClick={() => setExpandedBranch((prev) => (prev === key ? null : key))}
          className={`group w-full px-2.5 py-1 text-left flex items-center gap-1.5 ${
            isExpanded
              ? "bg-[#E3ECF7] text-[#000000]"
              : "hover:bg-[#2675BF] hover:text-white text-[#000000]"
          }`}
        >
          <IdeaToolGitIcon size={12} className="shrink-0" />
          <span className={`flex-1 truncate ${b.current ? "font-semibold" : ""}`}>
            {b.name}
          </span>
          {b.current && (
            <Check
              size={12}
              strokeWidth={2.2}
              className={`shrink-0 ${
                isExpanded
                  ? "text-[#2675BF]"
                  : "text-[#2675BF] group-hover:text-white"
              }`}
            />
          )}
          <ChevronRight
            size={12}
            className={`shrink-0 transition-transform ${
              isExpanded ? "rotate-90 text-[#2675BF]" : "text-[#6E6E6E] group-hover:text-white"
            }`}
          />
        </button>

        {isExpanded && (
          <div className="bg-[#F2F7FC] border-y border-[#CFE0F0] py-0.5 pl-5 pr-1.5 space-y-0.5 text-[11.5px]">
            {!b.current && (
              <button
                type="button"
                disabled={!rootPath || operationState !== "none"}
                onClick={() => {
                  if (rootPath) void checkoutBranch(rootPath, b.name);
                  setOpen(false);
                }}
                className="w-full px-2 py-1 text-left flex items-center gap-1.5 rounded-[2px] hover:bg-[#2675BF] hover:text-white text-[#000000] disabled:opacity-45"
              >
                <GitBranch size={12} strokeWidth={1.7} />
                <span className="truncate">{t("branch.checkout")}</span>
              </button>
            )}
            <button
              type="button"
              disabled={!rootPath}
              onClick={() => {
                useUiStore.getState().setGitNewBranchTarget({
                  startPoint: b.name,
                  label: b.name,
                });
                setOpen(false);
              }}
              className="w-full px-2 py-1 text-left flex items-center gap-1.5 rounded-[2px] hover:bg-[#2675BF] hover:text-white text-[#000000] disabled:opacity-45"
            >
              <Plus size={12} strokeWidth={1.8} />
              <span className="truncate">{t("branch.newFrom", { name: b.name })}</span>
            </button>
            {!b.current && (
              <>
                <button
                  type="button"
                  disabled={!rootPath || opBlocked}
                  onClick={() => {
                    if (rootPath) void mergeBranch(rootPath, b.name);
                    setOpen(false);
                  }}
                  className="w-full px-2 py-1 text-left flex items-center gap-1.5 rounded-[2px] hover:bg-[#2675BF] hover:text-white text-[#000000] disabled:opacity-45"
                >
                  <GitMerge size={12} strokeWidth={1.7} />
                  <span className="truncate">
                    {t("branch.mergeInto", { source: b.name, target: curLabel })}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!rootPath || opBlocked}
                  onClick={() => {
                    if (rootPath) void rebaseBranch(rootPath, b.name);
                    setOpen(false);
                  }}
                  className="w-full px-2 py-1 text-left flex items-center gap-1.5 rounded-[2px] hover:bg-[#2675BF] hover:text-white text-[#000000] disabled:opacity-45"
                >
                  <GitCommitHorizontal size={12} strokeWidth={1.7} />
                  <span className="truncate">
                    {t("branch.rebaseOnto", { target: curLabel, source: b.name })}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!rootPath || operationState !== "none"}
                  onClick={() => {
                    useUiStore.getState().setGitDeleteBranchTarget({
                      name: b.name,
                      remote: Boolean(b.remote),
                    });
                    setOpen(false);
                  }}
                  className="w-full px-2 py-1 text-left flex items-center gap-1.5 rounded-[2px] hover:bg-[#C7222D] hover:text-white text-[#C7222D] disabled:opacity-45"
                >
                  <Trash2 size={12} strokeWidth={1.7} />
                  <span className="truncate">{t("branch.delete")}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div ref={ref} className="relative inline-flex items-center">
      {trigger({ onClick: () => setOpen((v) => !v), open })}
      {open && (
        <div
          className={`absolute z-50 w-[276px] bg-white border border-[#C4C4C4] shadow-lg py-1 text-[12px] ${
            align === "right" ? "right-0" : "left-0"
          } ${direction === "up" ? "bottom-full mb-1" : "top-full mt-1"}`}
        >
          <div className="px-2.5 py-1 text-[11px] font-semibold text-[#595959] bg-[#F2F2F2] flex items-center justify-between border-b border-[#D1D1D1]">
            <span className="truncate">
              {t("branch.title")}{operationState !== "none" ? ` (${operationState})` : ""}
            </span>
            <button
              type="button"
              disabled={!rootPath}
              onClick={() => {
                useUiStore.getState().setGitNewBranchTarget({
                  label: curLabel,
                });
                setOpen(false);
              }}
              className="inline-flex items-center gap-0.5 text-[#2675BF] hover:bg-[#DFDFDF] px-1.5 py-0.5 rounded-[2px] disabled:opacity-45 shrink-0"
              title={t("branch.newBranchFromHead")}
            >
              <Plus size={12} strokeWidth={1.8} />
              <span>{t("branch.newBranch")}</span>
            </button>
          </div>

          {/* Search box */}
          <div className="px-2 py-1 border-b border-[#E5E5E5] flex items-center gap-1.5 bg-[#FAFAFA]">
            <IdeaSearchIcon size={12} className="shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("branch.searchPlaceholder")}
              className="flex-1 min-w-0 bg-transparent text-[11.5px] text-[#000000] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-[#6E6E6E] hover:text-[#000000]"
              >
                <X size={11} />
              </button>
            )}
          </div>

          <div className="max-h-72 overflow-y-auto py-0.5">
            {localBranches.length === 0 && remoteBranches.length === 0 ? (
              <div className="px-3 py-2 text-[#787878] text-[11px]">{t("branch.empty")}</div>
            ) : (
              <>
                {localBranches.length > 0 && (
                  <div>
                    <div className="px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#787878]">
                      {t("branch.local")}
                    </div>
                    {localBranches.map(renderBranchItem)}
                  </div>
                )}
                {remoteBranches.length > 0 && (
                  <div className={localBranches.length > 0 ? "mt-1 pt-1 border-t border-[#E5E5E5]" : ""}>
                    <div className="px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#787878]">
                      {t("branch.remote")}
                    </div>
                    {remoteBranches.map(renderBranchItem)}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
