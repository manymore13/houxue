import { useT } from "../../i18n";
import { useUiStore } from "../../stores/uiStore";
import { usePlatform } from "../../hooks/usePlatform";
import {
  IdeaToolGitIcon,
  IdeaToolTerminalIcon,
} from "../icons/IdeaIcons";

export function BottomToolBar() {
  const t = useT();
  const bottomOpen = useUiStore((s) => s.bottomOpen);
  const bottomTab = useUiStore((s) => s.bottomTab);
  const toggleBottomTab = useUiStore((s) => s.toggleBottomTab);
  const { supportsTerminal } = usePlatform();

  return (
    <div className="h-[22px] bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center px-6 gap-0.5 text-[11px] shrink-0 select-none">
      <button
        type="button"
        onClick={() => toggleBottomTab("git")}
        className={`h-full px-2.5 flex items-center gap-1.5 transition-colors ${
          bottomOpen && bottomTab === "git"
            ? "bg-[#CFCFCF] text-[#000000]"
            : "text-[#1D1D1D] hover:bg-[#E2E2E2]"
        }`}
        title={t("rail.gitTitle")}
      >
        <IdeaToolGitIcon size={12} />
        <span>{t("rail.git")}</span>
      </button>

      {supportsTerminal && (
      <button
        type="button"
        onClick={() => toggleBottomTab("terminal")}
        className={`h-full px-2.5 flex items-center gap-1.5 transition-colors ${
          bottomOpen && bottomTab === "terminal"
            ? "bg-[#CFCFCF] text-[#000000]"
            : "text-[#1D1D1D] hover:bg-[#E2E2E2]"
        }`}
        title={t("rail.terminalTitle")}
      >
        <IdeaToolTerminalIcon size={12} />
        <span>{t("rail.terminal")}</span>
      </button>
      )}
    </div>
  );
}
