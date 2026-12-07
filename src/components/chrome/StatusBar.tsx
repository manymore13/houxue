import { Lock, Maximize2 } from "lucide-react";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { BranchDropdown } from "./BranchDropdown";
import { IdeaToolGitIcon } from "../icons/IdeaIcons";

export function StatusBar() {
  const statusMessage = useUiStore((s) => s.statusMessage);
  const zenMode = useUiStore((s) => s.zenMode);
  const toggleZenMode = useUiStore((s) => s.toggleZenMode);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const activeTab = tabs.find((t) => t.path === activeTabPath);

  const isRepo = useGitStore((s) => s.isRepo);
  const branch = useGitStore((s) => s.branch);
  const ahead = useGitStore((s) => s.ahead);
  const behind = useGitStore((s) => s.behind);
  const busyAction = useGitStore((s) => s.busyAction);

  return (
    <footer className="h-[22px] bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-between px-3 text-[11px] text-[#595959] shrink-0 select-none">
      <div className="flex items-center gap-2 min-w-0 truncate">
        <span className="truncate text-[#1D1D1D]">{busyAction || statusMessage}</span>
      </div>

      <div className="flex items-center gap-3.5 shrink-0 text-[#1D1D1D]">
        {activeTab && !activeTab.isBinary && !activeTab.isImage && (
          <>
            <span className="hover:bg-[#DFDFDF] px-1 rounded-[2px] cursor-default">
              {activeTab.cursorLine}:{activeTab.cursorCol}
            </span>
            <span className="hover:bg-[#DFDFDF] px-1 rounded-[2px] cursor-default">
              {activeTab.eol}
            </span>
            <span className="hover:bg-[#DFDFDF] px-1 rounded-[2px] cursor-default">
              UTF-8
            </span>
            <span className="hover:bg-[#DFDFDF] px-1 rounded-[2px] cursor-default">
              2 spaces
            </span>
          </>
        )}

        {zenMode && (
          <button
            type="button"
            onClick={toggleZenMode}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[#2675BF] text-white hover:opacity-90"
            title="Exit Zen Mode (Ctrl+Shift+Enter)"
          >
            <Maximize2 size={10} strokeWidth={1.6} />
            <span>Zen</span>
          </button>
        )}

        {isRepo && (
          <BranchDropdown
            align="right"
            direction="up"
            trigger={({ onClick }) => (
              <button
                type="button"
                onClick={onClick}
                className="inline-flex items-center gap-1 px-1.5 h-[18px] rounded-[2px] hover:bg-[#DFDFDF] text-[#000000]"
                title="Git Branches"
              >
                <IdeaToolGitIcon size={12} />
                <span>{branch}</span>
                {(ahead > 0 || behind > 0) && (
                  <span className="text-[10px] text-[#0032A0] font-mono">
                    {ahead > 0 ? `↑${ahead}` : ""}
                    {behind > 0 ? `↓${behind}` : ""}
                  </span>
                )}
              </button>
            )}
          />
        )}

        <span className="text-[#6E6E6E] flex items-center" title="Read/Write">
          <Lock size={11} strokeWidth={1.6} />
        </span>
      </div>
    </footer>
  );
}
