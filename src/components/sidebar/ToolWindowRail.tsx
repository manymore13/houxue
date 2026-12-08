import { useUiStore } from "../../stores/uiStore";
import {
  IdeaToolProjectIcon,
  IdeaToolBookmarksIcon,
  IdeaToolStructureIcon,
} from "../icons/IdeaIcons";

export function ToolWindowRail() {
  const leftOpen = useUiStore((s) => s.leftOpen);
  const leftTab = useUiStore((s) => s.leftTab);
  const toggleLeftTab = useUiStore((s) => s.toggleLeftTab);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);

  return (
    <aside className="tool-rail-aside bg-[#F2F2F2] border-r border-[#D1D1D1] flex flex-col items-center justify-between shrink-0 select-none">
      <div className="flex flex-col items-center w-full">
        <button
          type="button"
          onClick={() => toggleLeftTab("project")}
          className={`tool-rail-tab ${leftOpen && leftTab === "project" ? "active" : ""}`}
          title="Project (Alt+1)"
        >
          <IdeaToolProjectIcon size={12} />
          <span>Project</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusMessage("Bookmarks: 0 bookmarks")}
          className="tool-rail-tab"
          title="Bookmarks (Alt+2)"
        >
          <IdeaToolBookmarksIcon size={12} />
          <span>Bookmarks</span>
        </button>
      </div>

      <div className="flex flex-col items-center w-full pb-1">
        <button
          type="button"
          onClick={() => toggleLeftTab("outline")}
          className={`tool-rail-tab ${leftOpen && leftTab === "outline" ? "active" : ""}`}
          title="Structure / Outline (Alt+7)"
        >
          <IdeaToolStructureIcon size={12} />
          <span>Structure</span>
        </button>
      </div>
    </aside>
  );
}
