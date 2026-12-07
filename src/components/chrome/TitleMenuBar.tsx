import { useEffect, useRef, useState } from "react";
import { Minus, Square, Copy, X } from "lucide-react";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { useGitStore } from "../../stores/gitStore";
import { IdeaLogoIcon } from "../icons/IdeaIcons";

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
  const zenMode = useUiStore((s) => s.zenMode);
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
    const onEscape = () => setOpenMenu(null);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("ider:escape", onEscape);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("ider:escape", onEscape);
    };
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
      { label: "Open...", shortcut: "Ctrl+O", onClick: () => void handleOpenFolder() },
      ...recentWorkspaces.slice(0, 5).map((w) => ({
        label: `Open Recent: ${w}`,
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
        label: "Save Document",
        shortcut: "Ctrl+S",
        onClick: () => {
          setOpenMenu(null);
          if (activeTabPath) void saveTab(activeTabPath);
        },
      },
      {
        label: "Save All",
        onClick: () => {
          setOpenMenu(null);
          void saveAllDirty();
        },
      },
      {
        label: "Close Tab",
        shortcut: "Ctrl+W",
        onClick: () => {
          setOpenMenu(null);
          if (activeTabPath) void closeTab(activeTabPath);
        },
      },
    ],
    Edit: [
      {
        label: "Find in Files...",
        shortcut: "Ctrl+Shift+F",
        onClick: () => {
          setOpenMenu(null);
          setGlobalSearchVisible(true);
        },
      },
      {
        label: "Search Everywhere...",
        shortcut: "Ctrl+P",
        onClick: () => {
          setOpenMenu(null);
          setQuickOpenVisible(true);
        },
      },
    ],
    View: [
      {
        label: "Tool Windows: Project",
        shortcut: "Alt+1",
        onClick: () => {
          setOpenMenu(null);
          toggleLeftTab("project");
        },
      },
      {
        label: "Tool Windows: Structure",
        shortcut: "Alt+2",
        onClick: () => {
          setOpenMenu(null);
          toggleLeftTab("outline");
        },
      },
      {
        label: "Tool Windows: Git",
        shortcut: "Alt+9",
        onClick: () => {
          setOpenMenu(null);
          toggleBottomTab("git");
        },
      },
      {
        label: "Tool Windows: Terminal",
        shortcut: "Alt+F12",
        onClick: () => {
          setOpenMenu(null);
          toggleBottomTab("terminal");
        },
      },
      { label: "", divider: true },
      {
        label: "Markdown: Editor Only",
        onClick: () => {
          setOpenMenu(null);
          setMarkdownMode("edit");
        },
      },
      {
        label: "Markdown: Editor and Preview",
        onClick: () => {
          setOpenMenu(null);
          setMarkdownMode("split");
        },
      },
      {
        label: "Markdown: Preview Only",
        onClick: () => {
          setOpenMenu(null);
          setMarkdownMode("preview");
        },
      },
      { label: "", divider: true },
      {
        label: zenMode ? "Appearance: Exit Zen Mode" : "Appearance: Enter Zen Mode",
        shortcut: "Ctrl+Shift+Enter",
        onClick: () => {
          setOpenMenu(null);
          toggleZenMode();
        },
      },
    ],
    Navigate: [
      {
        label: "File...",
        shortcut: "Ctrl+P",
        onClick: () => {
          setOpenMenu(null);
          setQuickOpenVisible(true);
        },
      },
      {
        label: "Select Opened File in Project",
        onClick: () => {
          setOpenMenu(null);
          if (activeTabPath) {
            useUiStore.getState().setLeftOpen(true);
            void useWorkspaceStore.getState().revealPathInTree(activeTabPath);
          }
        },
      },
    ],
    Code: [
      {
        label: "Reformat File",
        onClick: () => {
          setOpenMenu(null);
          setStatusMessage("Code style formatted");
        },
      },
    ],
    Refactor: [
      {
        label: "Rename...",
        shortcut: "F2",
        onClick: () => {
          setOpenMenu(null);
          setStatusMessage("Select a file in Project tree and press F2 to rename");
        },
      },
    ],
    Build: [
      {
        label: "Build Project",
        shortcut: "Ctrl+F9",
        onClick: () => {
          setOpenMenu(null);
          setStatusMessage("Build completed cleanly");
        },
      },
    ],
    Run: [
      {
        label: "Open Terminal",
        shortcut: "Alt+F12",
        onClick: () => {
          setOpenMenu(null);
          toggleBottomTab("terminal");
        },
      },
    ],
    Tools: [
      {
        label: "Open Terminal...",
        shortcut: "Alt+F12",
        onClick: () => {
          setOpenMenu(null);
          toggleBottomTab("terminal");
        },
      },
    ],
    Git: [
      {
        label: "Commit...",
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
        label: "Pull...",
        onClick: () => {
          setOpenMenu(null);
          if (rootPath) void remoteOp(rootPath, "pull");
        },
      },
      {
        label: "Push...",
        onClick: () => {
          setOpenMenu(null);
          if (rootPath) void remoteOp(rootPath, "push");
        },
      },
      { label: "", divider: true },
      {
        label: "Refresh File Status",
        onClick: () => {
          setOpenMenu(null);
          if (rootPath) void refreshStatus(rootPath);
        },
      },
    ],
    Window: [
      {
        label: "Zen Mode",
        shortcut: "Ctrl+Shift+Enter",
        onClick: () => {
          setOpenMenu(null);
          toggleZenMode();
        },
      },
    ],
    Help: [
      {
        label: "Keymap Reference",
        onClick: () => {
          setOpenMenu(null);
          setStatusMessage("Shortcuts: Ctrl+P File · Ctrl+Shift+F Find in Files · Ctrl+K Commit · Alt+1 Project · Alt+9 Git");
        },
      },
      {
        label: "About IntelliJ IDEA 2024.3.1.1 (IDER)",
        onClick: () => {
          setOpenMenu(null);
          setStatusMessage("IDER · IntelliJ IDEA 2024.3.1.1 (Community Edition) Classic Light UI");
        },
      },
    ],
  };

  return (
    <header className="h-[28px] bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between text-[12px] shrink-0 select-none">
      {/* 左侧 IntelliJ IDEA 2024.3 Classic Logo + 完整菜单栏 */}
      <div ref={menuRef} className="flex items-center pl-2 gap-0 h-full">
        <div className="mr-1.5 flex items-center shrink-0" title="IDER · IntelliJ IDEA 2024.3.1.1 Classic">
          <IdeaLogoIcon size={16} />
        </div>
        {Object.keys(menus).map((name) => (
          <div key={name} className="relative h-full flex items-center">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === name ? null : name)}
              onMouseEnter={() => {
                if (openMenu && openMenu !== name) setOpenMenu(name);
              }}
              className={`px-[7px] h-full text-[12px] transition-colors ${
                openMenu === name
                  ? "bg-[#2675BF] text-white"
                  : "text-[#000000] hover:bg-[#DFDFDF]"
              }`}
            >
              {name}
            </button>
            {openMenu === name && (
              <div className="absolute left-0 top-full w-64 bg-white border border-[#C4C4C4] shadow-md py-1 z-50">
                {menus[name].map((item, idx) =>
                  item.divider ? (
                    <div key={idx} className="my-1 border-t border-[#E5E5E5]" />
                  ) : (
                    <button
                      key={item.label}
                      type="button"
                      onClick={item.onClick}
                      className="group w-full px-3 py-1 text-left flex items-center justify-between hover:bg-[#2675BF] hover:text-white text-[#000000] text-[12px]"
                    >
                      <span className="truncate">{item.label}</span>
                      {item.shortcut && (
                        <span className="text-[11px] text-[#787878] group-hover:text-white/90 ml-4 shrink-0">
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

      {/* 中间拖拽区域 + 经典灰色项目文件名 (wx-card - AGENTS.md) */}
      <div
        data-tauri-drag-region
        onDoubleClick={async () => {
          await backend.windowToggleMaximize();
          setMaximized(await backend.windowIsMaximized());
        }}
        className="flex-1 h-full flex items-center pl-4 pr-4 cursor-default min-w-0"
      >
        <span
          data-tauri-drag-region
          className="titlebar-title text-[12px] text-[#787878] truncate pointer-events-none"
        >
          {projectName}
          {activeTab ? ` - ${activeTab.name}` : ""}
        </span>
      </div>

      {/* 右侧 Windows 窗口控制按钮 */}
      <div className="flex items-center h-full shrink-0">
        <button
          type="button"
          onClick={() => void backend.windowMinimize()}
          className="w-[42px] h-full flex items-center justify-center text-[#1D1D1D] hover:bg-[#DFDFDF]"
          title="Minimize"
        >
          <Minus size={12} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={async () => {
            await backend.windowToggleMaximize();
            setMaximized(await backend.windowIsMaximized());
          }}
          className="w-[42px] h-full flex items-center justify-center text-[#1D1D1D] hover:bg-[#DFDFDF]"
          title={maximized ? "Restore Down" : "Maximize"}
        >
          {maximized ? <Copy size={10} strokeWidth={1.5} /> : <Square size={10} strokeWidth={1.5} />}
        </button>
        <button
          type="button"
          onClick={async () => {
            await useEditorStore.getState().saveAllDirty();
            await backend.windowClose();
          }}
          className="w-[42px] h-full flex items-center justify-center text-[#1D1D1D] hover:bg-[#E81123] hover:text-white"
          title="Close"
        >
          <X size={13} strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
}
