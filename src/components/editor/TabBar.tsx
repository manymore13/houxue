import { useEffect, useRef, useState } from "react";
import {
  X,
  Columns2,
  FileCode,
  Eye,
  AlignCenter,
  Maximize2,
} from "lucide-react";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { FileTypeIcon } from "../../utils/fileIcons";

interface TabCtxMenu {
  x: number;
  y: number;
  path: string;
}

export function TabBar() {
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);
  const closeTab = useEditorStore((s) => s.closeTab);
  const closeOtherTabs = useEditorStore((s) => s.closeOtherTabs);
  const closeTabsToRight = useEditorStore((s) => s.closeTabsToRight);
  const closeAllTabs = useEditorStore((s) => s.closeAllTabs);
  const reorderTabs = useEditorStore((s) => s.reorderTabs);

  const markdownMode = useUiStore((s) => s.markdownMode);
  const setMarkdownMode = useUiStore((s) => s.setMarkdownMode);
  const previewCentered = useUiStore((s) => s.previewCentered);
  const togglePreviewCentered = useUiStore((s) => s.togglePreviewCentered);
  const zenMode = useUiStore((s) => s.zenMode);
  const toggleZenMode = useUiStore((s) => s.toggleZenMode);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);

  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [ctxMenu, setCtxMenu] = useState<TabCtxMenu | null>(null);
  const ctxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const onDown = (e: MouseEvent) => {
      if (ctxRef.current && !ctxRef.current.contains(e.target as Node)) {
        setCtxMenu(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [ctxMenu]);

  const activeTab = tabs.find((t) => t.path === activeTabPath);
  const isMarkdown =
    activeTab &&
    !activeTab.isLarge &&
    !activeTab.isBinary &&
    (activeTab.name.toLowerCase().endsWith(".md") ||
      activeTab.name.toLowerCase().endsWith(".markdown"));

  return (
    <div className="h-[28px] bg-chrome border-b border-subtle flex items-center justify-between shrink-0 select-none">
      {/* 可水平滚动的标签栏 */}
      <div className="flex-1 flex items-center overflow-x-auto overflow-y-hidden h-full">
        {tabs.map((tab, idx) => {
          const isActive = tab.path === activeTabPath;
          return (
            <div
              key={tab.path}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIdx !== null && dragIdx !== idx) {
                  reorderTabs(dragIdx, idx);
                }
                setDragIdx(null);
              }}
              onClick={() => void setActiveTab(tab.path)}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  void closeTab(tab.path);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setCtxMenu({ x: e.clientX, y: e.clientY, path: tab.path });
              }}
              title={tab.path}
              className={`group relative h-full px-2.5 flex items-center gap-1.5 border-r border-subtle cursor-pointer shrink-0 max-w-[200px] text-[12px] ${
                isActive
                  ? "bg-editor text-ink font-medium"
                  : "bg-chrome text-inkMuted hover:bg-hover hover:text-ink"
              }`}
            >
              <FileTypeIcon name={tab.name} size={13} />
              <span className="truncate">{tab.name}</span>
              {tab.isDirty && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                  title="待自动保存"
                />
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTab(tab.path);
                }}
                className="p-0.5 rounded-[3px] text-inkMuted hover:bg-[#DFE3EB] hover:text-ink opacity-70 group-hover:opacity-100 shrink-0"
                title="关闭 (Ctrl+W)"
              >
                <X size={11} strokeWidth={1.6} />
              </button>
              {isActive && (
                <div className="absolute left-0 right-0 bottom-0 h-[2px] bg-accent" />
              )}
            </div>
          );
        })}
      </div>

      {/* Markdown 右上角三态切换 + 居中/Zen */}
      {isMarkdown && (
        <div className="flex items-center gap-0.5 px-2 h-full border-l border-subtle bg-chrome shrink-0">
          {markdownMode !== "edit" && (
            <button
              type="button"
              onClick={togglePreviewCentered}
              className={`p-1 rounded-[4px] hover:bg-hover ${
                previewCentered ? "text-accent" : "text-inkMuted hover:text-ink"
              }`}
              title={previewCentered ? "当前: 居中阅读 (780px)，点击切换铺满" : "当前: 铺满宽度，点击切换居中"}
            >
              <AlignCenter size={13} strokeWidth={1.5} />
            </button>
          )}

          <button
            type="button"
            onClick={toggleZenMode}
            className={`p-1 rounded-[4px] hover:bg-hover mr-1 ${
              zenMode ? "bg-selected text-accent" : "text-inkMuted hover:text-ink"
            }`}
            title="沉浸写作模式 (Ctrl+Shift+Enter)"
          >
            <Maximize2 size={12} strokeWidth={1.5} />
          </button>

          <div className="flex items-center bg-[#ECEEF2] p-0.5 rounded-[4px] gap-0.5">
            <button
              type="button"
              onClick={() => setMarkdownMode("edit")}
              className={`p-1 rounded-[3px] transition-colors ${
                markdownMode === "edit"
                  ? "bg-white text-ink shadow-sm"
                  : "text-inkMuted hover:text-ink"
              }`}
              title="纯编辑"
            >
              <FileCode size={12} strokeWidth={1.6} />
            </button>
            <button
              type="button"
              onClick={() => setMarkdownMode("split")}
              className={`p-1 rounded-[3px] transition-colors ${
                markdownMode === "split"
                  ? "bg-white text-ink shadow-sm"
                  : "text-inkMuted hover:text-ink"
              }`}
              title="左右分栏预览"
            >
              <Columns2 size={12} strokeWidth={1.6} />
            </button>
            <button
              type="button"
              onClick={() => setMarkdownMode("preview")}
              className={`p-1 rounded-[3px] transition-colors ${
                markdownMode === "preview"
                  ? "bg-white text-ink shadow-sm"
                  : "text-inkMuted hover:text-ink"
              }`}
              title="纯预览"
            >
              <Eye size={12} strokeWidth={1.6} />
            </button>
          </div>
        </div>
      )}

      {ctxMenu && (
        <div
          ref={ctxRef}
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-44 bg-white border border-subtle rounded shadow-md py-1 text-[12px]"
        >
          <button
            type="button"
            onClick={() => {
              const p = ctxMenu.path;
              setCtxMenu(null);
              void closeTab(p);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-hover"
          >
            关闭当前标签
          </button>
          <button
            type="button"
            onClick={() => {
              const p = ctxMenu.path;
              setCtxMenu(null);
              void closeOtherTabs(p);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-hover"
          >
            关闭其他标签
          </button>
          <button
            type="button"
            onClick={() => {
              const p = ctxMenu.path;
              setCtxMenu(null);
              void closeTabsToRight(p);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-hover"
          >
            关闭右侧标签
          </button>
          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              void closeAllTabs();
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-hover"
          >
            关闭全部标签
          </button>
          <div className="my-1 border-t border-subtle" />
          <button
            type="button"
            onClick={() => {
              const p = ctxMenu.path;
              setCtxMenu(null);
              void navigator.clipboard?.writeText(p);
              setStatusMessage(`已复制路径: ${p}`);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-hover"
          >
            复制文件路径
          </button>
        </div>
      )}
    </div>
  );
}
