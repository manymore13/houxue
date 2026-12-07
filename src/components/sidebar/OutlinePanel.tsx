import { Minus, Hash } from "lucide-react";
import { extractMarkdownOutline, useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";

export function OutlinePanel() {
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
    <div className="h-full flex flex-col bg-chrome select-none">
      <div className="h-[26px] px-2 border-b border-subtle flex items-center justify-between shrink-0">
        <span className="text-[12px] font-semibold text-ink">Outline</span>
        <button
          type="button"
          onClick={() => setLeftOpen(false)}
          className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
          title="隐藏面板 (Alt+2)"
        >
          <Minus size={12} strokeWidth={1.5} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {!isMd ? (
          <div className="p-3 text-[12px] text-inkMuted">
            打开 Markdown 文件后自动解析标题大纲
          </div>
        ) : headings.length === 0 ? (
          <div className="p-3 text-[12px] text-inkMuted">当前文档暂无标题</div>
        ) : (
          headings.map((h, i) => (
            <button
              key={`${h.line}-${i}`}
              type="button"
              style={{ paddingLeft: `${(h.level - 1) * 12 + 10}px` }}
              onClick={() => {
                if (activeTab) requestJumpToLine(activeTab.path, h.line);
              }}
              className="w-full h-[22px] pr-2 text-left flex items-center gap-1.5 hover:bg-hover text-[12px] text-ink"
              title={`第 ${h.line} 行: ${h.text}`}
            >
              <Hash size={11} strokeWidth={1.5} className="text-inkMuted shrink-0" />
              <span className="truncate flex-1">{h.text}</span>
              <span className="text-[10px] text-inkMuted font-mono shrink-0">L{h.line}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
