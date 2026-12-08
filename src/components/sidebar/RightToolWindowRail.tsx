import { Bell } from "lucide-react";
import { useUiStore } from "../../stores/uiStore";
import { IdeaToolStructureIcon } from "../icons/IdeaIcons";

export function RightToolWindowRail() {
  const leftOpen = useUiStore((s) => s.leftOpen);
  const leftTab = useUiStore((s) => s.leftTab);
  const toggleLeftTab = useUiStore((s) => s.toggleLeftTab);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);

  return (
    <aside className="tool-rail-aside bg-[#F2F2F2] border-l border-[#D1D1D1] flex flex-col items-center justify-between shrink-0 select-none">
      <div className="flex flex-col items-center w-full">
        <button
          type="button"
          onClick={() => toggleLeftTab("outline")}
          className={`tool-rail-tab-right ${leftOpen && leftTab === "outline" ? "active" : ""}`}
          title="Outline"
        >
          <IdeaToolStructureIcon size={12} />
          <span>Outline</span>
        </button>
      </div>

      <div className="flex flex-col items-center w-full pb-1">
        <button
          type="button"
          onClick={() => setStatusMessage("Notifications: No new notifications")}
          className="tool-rail-tab-right"
          title="Notifications"
        >
          <Bell size={11} strokeWidth={1.6} className="text-[#6E6E6E]" />
          <span>Notifications</span>
        </button>
      </div>
    </aside>
  );
}
