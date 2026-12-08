import { useEffect, useRef, useState } from "react";
import { X, MoreVertical } from "lucide-react";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";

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

  const staged = useGitStore((s) => s.staged);
  const unstaged = useGitStore((s) => s.unstaged);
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
    const onEscape = () => setCtxMenu(null);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("ider:escape", onEscape);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("ider:escape", onEscape);
    };
  }, [ctxMenu]);

  const statusByRel = new Map<string, { status: "M" | "A" | "D" | "R" | "U" | "C" | ""; untracked?: boolean }>();
  for (const f of staged) statusByRel.set(f.path.replace(/\\/g, "/"), { status: f.status });
  for (const f of unstaged) statusByRel.set(f.path.replace(/\\/g, "/"), { status: f.status, untracked: f.untracked });

  return (
    <div className="h-[28px] bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between shrink-0 select-none">
      {/* 可水平滚动的经典 IntelliJ IDEA 标签栏 */}
      <div className="flex-1 flex items-center overflow-x-auto overflow-y-hidden h-full">
        {tabs.map((tab, idx) => {
          const isActive = tab.path === activeTabPath;
          const gitInfo = statusByRel.get(tab.relativePath.replace(/\\/g, "/"));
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
              className={`group relative h-full px-2.5 flex items-center gap-1.5 border-r border-[#E2E2E2] cursor-pointer shrink-0 max-w-[210px] text-[12px] ${
                isActive
                  ? "idea-editor-tab-active bg-[#FFFFFF] text-[#000000]"
                  : "bg-[#F2F2F2] text-[#1D1D1D] hover:bg-[#E5E5E5]"
              }`}
            >
              <FileTypeIcon name={tab.name} size={14} />
              <span
                className={`truncate ${gitStatusTextClass(gitInfo?.status, {
                  untracked: gitInfo?.untracked,
                })}`}
              >
                {tab.name}
              </span>
              {tab.isDirty && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[#4083C9] shrink-0"
                  title="Modified"
                />
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTab(tab.path);
                }}
                className="p-0.5 rounded-[2px] text-[#787878] hover:bg-[#D5D5D5] hover:text-[#000000] shrink-0"
                title="Close (Ctrl+W)"
              >
                <X size={11} strokeWidth={1.6} />
              </button>
              {isActive && (
                <div className="absolute left-0 right-0 bottom-0 h-[3px] bg-[#4083C9]" />
              )}
            </div>
          );
        })}
      </div>

      {/* 标签栏右侧经典更多按钮 */}
      <div className="flex items-center px-1 h-full shrink-0 text-[#6E6E6E]">
        <button
          type="button"
          onClick={(e) => {
            if (activeTabPath) {
              const rect = e.currentTarget.getBoundingClientRect();
              setCtxMenu({ x: rect.left - 140, y: rect.bottom + 2, path: activeTabPath });
            }
          }}
          className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title="More Tab Actions"
        >
          <MoreVertical size={13} strokeWidth={1.6} />
        </button>
      </div>

      {ctxMenu && (
        <div
          ref={ctxRef}
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-44 bg-white border border-[#C4C4C4] shadow-md py-1 text-[12px]"
        >
          <button
            type="button"
            onClick={() => {
              const p = ctxMenu.path;
              setCtxMenu(null);
              void closeTab(p);
            }}
            className="w-full px-3 py-1 text-left hover:bg-[#2675BF] hover:text-white"
          >
            Close Tab
          </button>
          <button
            type="button"
            onClick={() => {
              const p = ctxMenu.path;
              setCtxMenu(null);
              void closeOtherTabs(p);
            }}
            className="w-full px-3 py-1 text-left hover:bg-[#2675BF] hover:text-white"
          >
            Close Other Tabs
          </button>
          <button
            type="button"
            onClick={() => {
              const p = ctxMenu.path;
              setCtxMenu(null);
              void closeTabsToRight(p);
            }}
            className="w-full px-3 py-1 text-left hover:bg-[#2675BF] hover:text-white"
          >
            Close Tabs to the Right
          </button>
          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              void closeAllTabs();
            }}
            className="w-full px-3 py-1 text-left hover:bg-[#2675BF] hover:text-white"
          >
            Close All Tabs
          </button>
          <div className="my-1 border-t border-[#E5E5E5]" />
          <button
            type="button"
            onClick={() => {
              const p = ctxMenu.path;
              setCtxMenu(null);
              void navigator.clipboard?.writeText(p);
              setStatusMessage(`Copied path: ${p}`);
            }}
            className="w-full px-3 py-1 text-left hover:bg-[#2675BF] hover:text-white"
          >
            Copy Path/Reference
          </button>
        </div>
      )}
    </div>
  );
}
