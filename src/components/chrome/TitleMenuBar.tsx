import { useEffect, useRef, useState } from "react";
import { Minus, Square, Copy, X } from "lucide-react";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { useGitStore } from "../../stores/gitStore";

interface MenuItemDef {
  label: string;
  shortcut?: string;
  divider?: boolean;
  onClick?: () => void;
}

export function TitleMenuBar() {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const projectName = useWorkspaceStore((s) => s.projectName);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const recentWorkspaces = useWorkspaceStore((s) => s.recentWorkspaces);
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const activeTab = tabs.find((t) => t.path === activeTabPath);
  const saveTab = useEditorStore((s) => s.saveTab);
  const saveAllDirty = useEditorStore((s) => s.saveAllDirty);
  const closeTab = useEditorStore((s) => s.closeTab);

  const toggleLeftTab = useUiStore((s) => s.toggleLeftTab);
  const toggleBottomTab = useUiStore((s) => s.toggleBottomTab);
  const toggleZenMode = useUiStore((s) => s.toggleZenMode);
  const setQuickOpenVisible = useUiStore((s) => s.setQuickOpenVisible);
  const setGlobalSearchVisible = useUiStore((s) => s.setGlobalSearchVisible);
  const openGitAndFocusCommit = useUiStore((s) => s.openGitAndFocusCommit);
  const setMarkdownMode = useUiStore((s) => s.setMarkdownMode);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);

  const remoteOp = useGitStore((s) => s.remoteOp);
  const refreshStatus = useGitStore((s) => s.refreshStatus);

  useEffect(() => {
    void backend.windowIsMaximized().then(setMaximized).catch(() => {});
  }, []);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [openMenu]);

  const handleOpenFolder = async () => {
    setOpenMenu(null);
    const chosen = await backend.pickFolder();
    if (chosen) {
      await useEditorStore.getState().saveAllDirty();
      useEditorStore.getState().clearTabs();
      await openWorkspace(chosen);
      await useGitStore.getState().refreshStatus(chosen);
      await useGitStore.getState().loadLog(chosen, true);
    }
  };

  const menus: Record<string, MenuItemDef[]> = {
    File: [
      { label: "打开本地目录...", shortcut: "Ctrl+O", onClick: () => void handleOpenFolder() },
      ...recentWorkspaces.slice(0, 5).map((w) => ({
        label: `最近: ${w}`,
        onClick: async () => {
          setOpenMenu(null);
          await useEditorStore.getState().saveAllDirty();
          useEditorStore.getState().clearTabs();
          await openWorkspace(w);
          await useGitStore.getState().refreshStatus(w);
        },
      })),
      { label: "", divider: true },
      {
        label: "保存当前文件",
        shortcut: "Ctrl+S",
        onClick: () => {
          setOpenMenu(null);
          if (activeTabPath) void saveTab(activeTabPath);
        },
      },
      {
        label: "全部保存",
        onClick: () => {
          setOpenMenu(null);
          void saveAllDirty();
        },
      },
      {
        label: "关闭当前标签",
        shortcut: "Ctrl+W",
        onClick: () => {
          setOpenMenu(null);
          if (activeTabPath) void closeTab(activeTabPath);
        },
      },
    ],
    Edit: [
      {
        label: "快速打开文件...",
        shortcut: "Ctrl+P",
        onClick: () => {
          setOpenMenu(null);
          setQuickOpenVisible(true);
        },
      },
      {
        label: "工作区全文搜索...",
        shortcut: "Ctrl+Shift+F",
        onClick: () => {
          setOpenMenu(null);
          setGlobalSearchVisible(true);
        },
      },
    ],
    View: [
      {
        label: "Project 文件树",
        shortcut: "Alt+1",
        onClick: () => {
          setOpenMenu(null);
          toggleLeftTab("project");
        },
      },
      {
        label: "Outline 文档大纲",
        shortcut: "Alt+2",
        onClick: () => {
          setOpenMenu(null);
          toggleLeftTab("outline");
        },
      },
      {
        label: "Git 工具窗口",
        shortcut: "Alt+9",
        onClick: () => {
          setOpenMenu(null);
          toggleBottomTab("git");
        },
      },
      {
        label: "Terminal 终端",
        shortcut: "Alt+F12",
        onClick: () => {
          setOpenMenu(null);
          toggleBottomTab("terminal");
        },
      },
      { label: "", divider: true },
      {
        label: "Markdown：纯编辑",
        onClick: () => {
          setOpenMenu(null);
          setMarkdownMode("edit");
        },
      },
      {
        label: "Markdown：左右分栏",
        onClick: () => {
          setOpenMenu(null);
          setMarkdownMode("split");
        },
      },
      {
        label: "Markdown：纯预览",
        onClick: () => {
          setOpenMenu(null);
          setMarkdownMode("preview");
        },
      },
      { label: "", divider: true },
      {
        label: "沉浸写作模式 (Zen Mode)",
        shortcut: "Ctrl+Shift+Enter",
        onClick: () => {
          setOpenMenu(null);
          toggleZenMode();
        },
      },
    ],
    Navigate: [
      {
        label: "跳转到文件...",
        shortcut: "Ctrl+P",
        onClick: () => {
          setOpenMenu(null);
          setQuickOpenVisible(true);
        },
      },
      {
        label: "定位当前文件到文件树",
        onClick: () => {
          setOpenMenu(null);
          if (activeTabPath) {
            useUiStore.getState().setLeftOpen(true);
            void useWorkspaceStore.getState().revealPathInTree(activeTabPath);
          }
        },
      },
    ],
    Git: [
      {
        label: "Commit 提交...",
        shortcut: "Ctrl+K",
        onClick: () => {
          setOpenMenu(null);
          openGitAndFocusCommit();
        },
      },
      {
        label: "Fetch",
        onClick: () => {
          setOpenMenu(null);
          if (rootPath) void remoteOp(rootPath, "fetch");
        },
      },
      {
        label: "Pull",
        onClick: () => {
          setOpenMenu(null);
          if (rootPath) void remoteOp(rootPath, "pull");
        },
      },
      {
        label: "Push",
        onClick: () => {
          setOpenMenu(null);
          if (rootPath) void remoteOp(rootPath, "push");
        },
      },
      { label: "", divider: true },
      {
        label: "刷新 Git 状态",
        onClick: () => {
          setOpenMenu(null);
          if (rootPath) void refreshStatus(rootPath);
        },
      },
    ],
    Help: [
      {
        label: "快捷键速查 (Alt+1 / Ctrl+K / Ctrl+P)",
        onClick: () => {
          setOpenMenu(null);
          setStatusMessage("快捷键: Ctrl+P 跳文件 · Ctrl+Shift+F 全文搜 · Ctrl+K 提交 · Ctrl+Shift+Enter 沉浸模式");
        },
      },
      {
        label: "关于 IDER (Tauri 2 + CM6)",
        onClick: () => {
          setOpenMenu(null);
          setStatusMessage("IDER v0.1.0 · Classic UI + IntelliJ Light · 目标内存 150–250MB");
        },
      },
    ],
  };

  return (
    <header className="h-[28px] bg-chrome border-b border-subtle flex items-center justify-between text-[12px] shrink-0 select-none">
      {/* 左侧经典菜单栏 */}
      <div ref={menuRef} className="flex items-center pl-2 gap-0.5 h-full">
        <div
          className="w-4 h-4 rounded-[3px] bg-accent text-white font-bold text-[10px] flex items-center justify-center mr-1.5 shrink-0"
          title="IDER"
        >
          I
        </div>
        {Object.keys(menus).map((name) => (
          <div key={name} className="relative h-full flex items-center">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === name ? null : name)}
              onMouseEnter={() => {
                if (openMenu && openMenu !== name) setOpenMenu(name);
              }}
              className={`px-2 h-[22px] rounded-[4px] text-[12px] transition-colors ${
                openMenu === name
                  ? "bg-selected text-ink"
                  : "text-ink hover:bg-hover"
              }`}
            >
              {name}
            </button>
            {openMenu === name && (
              <div className="absolute left-0 top-full mt-0.5 w-60 bg-white border border-subtle rounded shadow-md py-1 z-50">
                {menus[name].map((item, idx) =>
                  item.divider ? (
                    <div key={idx} className="my-1 border-t border-subtle" />
                  ) : (
                    <button
                      key={item.label}
                      type="button"
                      onClick={item.onClick}
                      className="w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-hover text-ink text-[12px]"
                    >
                      <span className="truncate">{item.label}</span>
                      {item.shortcut && (
                        <span className="text-[11px] text-inkMuted ml-3 shrink-0 font-mono">
                          {item.shortcut}
                        </span>
                      )}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* 中间拖拽区域 + 灰色项目文件名 */}
      <div
        data-tauri-drag-region
        onDoubleClick={async () => {
          await backend.windowToggleMaximize();
          setMaximized(await backend.windowIsMaximized());
        }}
        className="flex-1 h-full flex items-center justify-center px-4 cursor-default"
      >
        <span
          data-tauri-drag-region
          className="titlebar-title text-[12px] text-inkMuted truncate pointer-events-none"
        >
          {projectName}
          {activeTab ? ` – ${activeTab.name}` : ""}
        </span>
      </div>

      {/* 右侧 Windows 窗口控制按钮 */}
      <div className="flex items-center h-full">
        <button
          type="button"
          onClick={() => void backend.windowMinimize()}
          className="w-10 h-full flex items-center justify-center text-inkMuted hover:bg-hover hover:text-ink"
          title="最小化"
        >
          <Minus size={13} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={async () => {
            await backend.windowToggleMaximize();
            setMaximized(await backend.windowIsMaximized());
          }}
          className="w-10 h-full flex items-center justify-center text-inkMuted hover:bg-hover hover:text-ink"
          title={maximized ? "还原" : "最大化"}
        >
          {maximized ? <Copy size={11} strokeWidth={1.5} /> : <Square size={11} strokeWidth={1.5} />}
        </button>
        <button
          type="button"
          onClick={() => void backend.windowClose()}
          className="w-10 h-full flex items-center justify-center text-inkMuted hover:bg-[#C42B1C] hover:text-white"
          title="关闭"
        >
          <X size={14} strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
}
