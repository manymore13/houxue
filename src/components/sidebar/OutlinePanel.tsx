import { Minus, Hash } from "lucide-react";
import { useT } from "../../i18n";
import { useCompactViewport, useNarrowViewport } from "../../hooks/useNarrowViewport";
import { extractMarkdownOutline, useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { IdeaToolStructureIcon } from "../icons/IdeaIcons";

export function OutlinePanel() {
  const t = useT();
  const isCompact = useCompactViewport();
  const isNarrow = useNarrowViewport();
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const requestJumpToLine = useEditorStore((s) => s.requestJumpToLine);
  const setLeftOpen = useUiStore((s) => s.setLeftOpen);

  const activeTab = tabs.find((t) => t.path === activeTabPath);
  const isMd =
    activeTab &&
    (activeTab.name.toLowerCase().endsWith(".md") ||
      activeTab.name.toLowerCase().endsWith(".markdown"));
  const headings = isMd ? extractMarkdownOutline(activeTab.content) : [];

  return (
    <div className="h-full flex flex-col bg-[#FFFFFF] select-none">
      <div className="h-[26px] px-1.5 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between gap-1 shrink-0 overflow-hidden">
        <div
          className="flex items-center gap-1 min-w-0 whitespace-nowrap text-[12px] font-medium text-[#000000]"
          title={t("outline.title")}
        >
          <IdeaToolStructureIcon size={13} className="shrink-0" />
          <span className="whitespace-nowrap truncate">{t("outline.title")}</span>
        </div>
        {!isCompact && (
          <button
            type="button"
            onClick={() => setLeftOpen(false)}
            className="w-[20px] h-[20px] shrink-0 rounded-[3px] hover:bg-[#DFDFDF] text-[#6E6E6E] flex items-center justify-center"
            title={t("outline.hideTitle")}
          >
            <Minus size={13} strokeWidth={1.6} />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto py-1 bg-[#FFFFFF]">
        {!isMd ? (
          <div className="p-3 text-[12px] text-[#787878]">
            {t("outline.emptyNonMd")}
          </div>
        ) : headings.length === 0 ? (
          <div className="p-3 text-[12px] text-[#787878]">{t("outline.emptyNoHeadings")}</div>
        ) : (
          headings.map((h, i) => (
            <button
              key={`${h.line}-${i}`}
              type="button"
              style={{ paddingLeft: `${(h.level - 1) * 12 + 10}px` }}
              onClick={() => {
                if (activeTab) {
                  requestJumpToLine(activeTab.path, h.line);
                  if (isCompact) {
                    useUiStore.getState().setMobileActivePane("editor");
                  } else if (isNarrow) {
                    setLeftOpen(false);
                  }
                }
              }}
              className={`w-full ${
                isCompact ? "min-h-[40px] text-[13.5px]" : "h-[22px] text-[12px]"
              } pr-2 text-left flex items-center gap-1.5 hover:bg-[#EDF5FC] text-[#000000]`}
              title={t("outline.headingTitle", { line: h.line, text: h.text })}
            >
              <Hash size={11} strokeWidth={1.6} className="text-[#4083C9] shrink-0" />
              <span className="truncate flex-1">{h.text}</span>
              <span className="text-[10px] text-[#787878] font-mono shrink-0">:{h.line}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
