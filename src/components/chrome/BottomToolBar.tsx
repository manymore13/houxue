import { GitBranch, Terminal } from "lucide-react";
import { useUiStore } from "../../stores/uiStore";

export function BottomToolBar() {
  const bottomOpen = useUiStore((s) => s.bottomOpen);
  const bottomTab = useUiStore((s) => s.bottomTab);
  const toggleBottomTab = useUiStore((s) => s.toggleBottomTab);

  return (
    <div className="h-[22px] bg-chrome border-t border-subtle flex items-center px-6 gap-1 text-[11px] shrink-0 select-none">
      <button
        type="button"
        onClick={() => toggleBottomTab("git")}
        className={`h-[18px] px-2 rounded-[3px] flex items-center gap-1.5 transition-colors ${
          bottomOpen && bottomTab === "git"
            ? "bg-[#E2E6EE] text-ink font-semibold"
            : "text-inkMuted hover:bg-hover hover:text-ink"
        }`}
        title="Git 工具窗口 (Alt+9)"
      >
        <GitBranch size={11} strokeWidth={1.6} />
        <span>Git</span>
      </button>

      <button
        type="button"
        onClick={() => toggleBottomTab("terminal")}
        className={`h-[18px] px-2 rounded-[3px] flex items-center gap-1.5 transition-colors ${
          bottomOpen && bottomTab === "terminal"
            ? "bg-[#E2E6EE] text-ink font-semibold"
            : "text-inkMuted hover:bg-hover hover:text-ink"
        }`}
        title="Terminal 终端 (Alt+F12)"
      >
        <Terminal size={11} strokeWidth={1.6} />
        <span>Terminal</span>
      </button>
    </div>
  );
}
