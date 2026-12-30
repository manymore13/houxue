import { useMemo, useState } from "react";
import {
  Copy,
  FolderOpen,
  FolderTree,
  Lock,
  MoreVertical,
  Unlock,
  X,
} from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { openContextMenu } from "../../stores/contextMenuStore";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon, gitStatusTextClass } from "../../utils/fileIcons";

export function TabBar() {
  const t = useT();
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);
  const closeTab = useEditorStore((s) => s.closeTab);
  const closeOtherTabs = useEditorStore((s) => s.closeOtherTabs);
  const closeTabsToRight = useEditorStore((s) => s.closeTabsToRight);
  const closeAllTabs = useEditorStore((s) => s.closeAllTabs);
  const reorderTabs = useEditorStore((s) => s.reorderTabs);
  const toggleReadOnly = useEditorStore((s) => s.toggleReadOnly);

  const staged = useGitStore((s) => s.staged);
  const unstaged = useGitStore((s) => s.unstaged);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);

  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const showTabMenu = (x: number, y: number, tabPath: string) => {
    const idx = tabs.findIndex((t) => t.path === tabPath);
    const targetTab = idx >= 0 ? tabs[idx] : undefined;
    if (!targetTab) return;

    openContextMenu(x, y, [
      {
        label: t("tab.close"),
        shortcut: "Ctrl+W",
        icon: <X size={13} strokeWidth={1.6} />,
        onClick: () => void closeTab(tabPath),
      },
      {
        label: t("tab.closeOthers"),
        disabled: tabs.length <= 1,
        onClick: () => void closeOtherTabs(tabPath),
      },
      {
        label: t("tab.closeRight"),
        disabled: idx >= tabs.length - 1,
        onClick: () => void closeTabsToRight(tabPath),
      },
      {
        label: t("tab.closeAll"),
        onClick: () => void closeAllTabs(),
      },
      { divider: true },
      {
        label: t("tree.ctx.copyPathRef"),
        icon: <Copy size={13} strokeWidth={1.6} />,
        children: [
          {
            label: t("tree.ctx.absolutePath"),
            onClick: () => {
              void navigator.clipboard?.writeText(targetTab.path);
              setStatusMessage(t("status.copiedPath", { path: targetTab.path }));
            },
          },
          {
            label: t("tree.ctx.relativePath"),
            onClick: () => {
              void navigator.clipboard?.writeText(targetTab.relativePath);
              setStatusMessage(t("status.copiedRelativePath", { path: targetTab.relativePath }));
            },
          },
          {
            label: t("tree.ctx.fileName"),
            onClick: () => {
              void navigator.clipboard?.writeText(targetTab.name);
              setStatusMessage(t("tree.status.copiedName", { name: targetTab.name }));
            },
          },
        ],
      },
      {
        label: t("tab.selectInProject"),
        icon: <FolderTree size={13} strokeWidth={1.6} />,
        onClick: () => {
          useUiStore.getState().setLeftOpen(true);
          void useWorkspaceStore.getState().revealPathInTree(targetTab.path);
        },
      },
      {
        label: t("tree.ctx.openInExplorer"),
        icon: <FolderOpen size={13} strokeWidth={1.6} />,
        onClick: () => void backend.revealInExplorer(targetTab.path),
      },
      { divider: true },
      {
        label: targetTab.isReadOnly ? t("menu.file.makeWritable") : t("menu.file.makeReadOnly"),
        icon: targetTab.isReadOnly ? (
          <Unlock size={13} strokeWidth={1.6} />
        ) : (
          <Lock size={13} strokeWidth={1.6} />
        ),
        disabled: targetTab.isBinary || targetTab.isImage,
        onClick: () => toggleReadOnly(targetTab.path),
      },
    ]);
  };

  const statusByRel = useMemo(() => {
    const map = new Map<string, { status: "M" | "A" | "D" | "R" | "U" | "C" | ""; untracked?: boolean }>();
    for (const f of staged) map.set(f.path.replace(/\\/g, "/"), { status: f.status });
    for (const f of unstaged) map.set(f.path.replace(/\\/g, "/"), { status: f.status, untracked: f.untracked });
    return map;
  }, [staged, unstaged]);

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
              data-longpress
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
                e.stopPropagation();
                showTabMenu(e.clientX, e.clientY, tab.path);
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
                  title={t("tab.modified")}
                />
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTab(tab.path);
                }}
                className="p-0.5 rounded-[2px] text-[#787878] hover:bg-[#D5D5D5] hover:text-[#000000] shrink-0"
                title={t("tab.closeShort")}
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
              showTabMenu(rect.right - 196, rect.bottom + 2, activeTabPath);
            }
          }}
          className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] flex items-center justify-center"
          title={t("tab.moreActions")}
        >
          <MoreVertical size={13} strokeWidth={1.6} />
        </button>
      </div>
    </div>
  );
}
