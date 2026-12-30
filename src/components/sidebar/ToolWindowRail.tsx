import { useT } from "../../i18n";
import { useUiStore } from "../../stores/uiStore";
import {
  IdeaToolProjectIcon,
  IdeaToolStructureIcon,
} from "../icons/IdeaIcons";

export function ToolWindowRail() {
  const t = useT();
  const leftOpen = useUiStore((s) => s.leftOpen);
  const leftTab = useUiStore((s) => s.leftTab);
  const toggleLeftTab = useUiStore((s) => s.toggleLeftTab);

  return (
    <aside className="tool-rail-aside bg-[#F2F2F2] border-r border-[#D1D1D1] flex flex-col items-center justify-between shrink-0 select-none">
      <div className="flex flex-col items-center w-full">
        <button
          type="button"
          onClick={() => toggleLeftTab("project")}
          className={`tool-rail-tab ${leftOpen && leftTab === "project" ? "active" : ""}`}
          title={t("rail.projectTitle")}
        >
          <IdeaToolProjectIcon size={12} />
          <span>{t("rail.project")}</span>
        </button>
      </div>

      <div className="flex flex-col items-center w-full pb-1">
        <button
          type="button"
          onClick={() => toggleLeftTab("outline")}
          className={`tool-rail-tab ${leftOpen && leftTab === "outline" ? "active" : ""}`}
          title={t("rail.structureTitle")}
        >
          <IdeaToolStructureIcon size={12} />
          <span>{t("rail.structure")}</span>
        </button>
      </div>
    </aside>
  );
}
