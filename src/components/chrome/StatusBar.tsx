import { GitBranch, Maximize2 } from "lucide-react";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { BranchDropdown } from "./BranchDropdown";

export function StatusBar() {
  const statusMessage = useUiStore((s) => s.statusMessage);
  const zenMode = useUiStore((s) => s.zenMode);
  const toggleZenMode = useUiStore((s) => s.toggleZenMode);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const activeTab = tabs.find((t) => t.path === activeTabPath);

  const isRepo = useGitStore((s) => s.isRepo);
  const branch = useGitStore((s) => s.branch);
  const busyAction = useGitStore((s) => s.busyAction);

  return (
    <footer className="h-[22px] bg-chrome border-t border-subtle flex items-center justify-between px-3 text-[11px] text-inkMuted shrink-0 select-none">
      <div className="flex items-center gap-2 min-w-0 truncate">
        <span className="truncate">{busyAction || statusMessage}</span>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {activeTab && !activeTab.isBinary && !activeTab.isImage && (
          <>
            <span className="font-mono">
              {activeTab.cursorLine}:{activeTab.cursorCol}
            </span>
            <span>{activeTab.eol}</span>
            <span>UTF-8</span>
            <span>2 spaces</span>
          </>
        )}

        {zenMode && (
          <button
            type="button"
            onClick={toggleZenMode}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] bg-selected text-ink hover:opacity-90"
            title="退出沉浸写作模式 (Ctrl+Shift+Enter)"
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
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] hover:bg-hover text-ink"
                title="当前 Git 分支（点击切换）"
              >
                <GitBranch size={11} strokeWidth={1.6} className="text-inkMuted" />
                <span>{branch}</span>
              </button>
            )}
          />
        )}
      </div>
    </footer>
  );
}
