import { FolderTree, ListTree } from "lucide-react";
import { useUiStore } from "../../stores/uiStore";

export function ToolWindowRail() {
  const leftOpen = useUiStore((s) => s.leftOpen);
  const leftTab = useUiStore((s) => s.leftTab);
  const toggleLeftTab = useUiStore((s) => s.toggleLeftTab);

  return (
    <aside className="w-[22px] bg-chrome border-r border-subtle flex flex-col items-center pt-1 gap-1 shrink-0 select-none">
      <button
        type="button"
        onClick={() => toggleLeftTab("project")}
        className={`tool-rail-tab ${leftOpen && leftTab === "project" ? "active" : ""}`}
        title="Project 文件树 (Alt+1)"
      >
        <FolderTree size={12} strokeWidth={1.5} />
        <span>Project</span>
      </button>

      <button
        type="button"
        onClick={() => toggleLeftTab("outline")}
        className={`tool-rail-tab ${leftOpen && leftTab === "outline" ? "active" : ""}`}
        title="Outline 文档大纲 (Alt+2)"
      >
        <ListTree size={12} strokeWidth={1.5} />
        <span>Outline</span>
      </button>
    </aside>
  );
}
