import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronRight,
  Copy,
  Download,
  FileCode,
  FilePlus,
  FileText,
  FolderOpen,
  FolderPlus,
  History,
  Lock,
  Minus,
  Printer,
  RefreshCw,
  Save,
  Settings,
  Square,
  Tag,
  Unlock,
  Wrench,
  X,
} from "lucide-react";
import { backend } from "../../services/backend";
import { persistSessionNow } from "../../services/sessionPersistence";
import { usePlatform } from "../../hooks/usePlatform";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useUpdateStore } from "../../stores/updateStore";
import { extractBaseName, useWorkspaceStore } from "../../stores/workspaceStore";
import { exportMarkdownToHtml } from "../../utils/exportHtml";
import { requestOpenProject } from "../../utils/openProject";
import { getActiveShortcut, type KeymapActionId } from "../../utils/keymap";
import { HouxueLogoIcon } from "../icons/IdeaIcons";

interface MenuItemDef {
  id?: string;
  label: string;
  subtitle?: string;
  shortcut?: string;
  icon?: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  divider?: boolean;
  children?: MenuItemDef[];
  onClick?: () => void;
}

function MenuDropdown({
  items,
  onClose,
  widthClass = "idea-menu-dropdown",
}: {
  items: MenuItemDef[];
  onClose: () => void;
  widthClass?: string;
}) {
  const [hoveredSub, setHoveredSub] = useState<string | null>(null);
  const [clickedSub, setClickedSub] = useState<string | null>(null);
  const platform = usePlatform();
  const isTouch = platform.isMobile;

  return (
    <div
      className={`${widthClass} bg-white border border-[#C4C4C4] shadow-md py-1 text-[12px] text-[#000000]`}
    >
      {items.map((item, idx) => {
        if (item.divider) {
          return <div key={`div-${idx}`} className="my-1 border-t border-[#E5E5E5]" />;
        }

        const key = item.id ?? `${item.label}-${idx}`;
        const hasChildren = !!(item.children && item.children.length > 0);
        const isDisabled = !!item.disabled;
        const isSubOpen =
          hasChildren &&
          !isDisabled &&
          (isTouch ? clickedSub === key : hoveredSub === key);

        return (
          <div
            key={key}
            className="relative"
            onMouseEnter={() => {
              setHoveredSub(hasChildren && !isDisabled ? key : null);
            }}
          >
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => {
                if (isDisabled) return;
                if (hasChildren) {
                  // Touch devices have no hover: tap toggles the submenu.
                  if (isTouch) {
                    setClickedSub((current) => (current === key ? null : key));
                  }
                  return;
                }
                onClose();
                item.onClick?.();
              }}
              className={`group w-full px-2 py-[4px] text-left flex items-center justify-between gap-2 transition-colors ${
                isDisabled
                  ? "text-[#999999] cursor-default"
                  : isSubOpen
                    ? "bg-[#2675BF] text-white"
                    : "text-[#000000] hover:bg-[#2675BF] hover:text-white"
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span
                  className={`w-[16px] h-[16px] flex items-center justify-center shrink-0 ${
                    isDisabled
                      ? "text-[#B0B0B0]"
                      : isSubOpen
                        ? "text-white"
                        : "text-[#6E6E6E] group-hover:text-white"
                  }`}
                >
                  {item.checked ? <Check size={12} strokeWidth={2.2} /> : item.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate leading-[16px]">{item.label}</div>
                  {item.subtitle && (
                    <div
                      className={`truncate text-[10px] leading-[13px] ${
                        isSubOpen
                          ? "text-white/80"
                          : "text-[#787878] group-hover:text-white/80"
                      }`}
                    >
                      {item.subtitle}
                    </div>
                  )}
                </div>
              </div>

              {hasChildren ? (
                <ChevronRight
                  size={12}
                  strokeWidth={1.8}
                  className={`shrink-0 ${
                    isDisabled
                      ? "text-[#B0B0B0]"
                      : isSubOpen
                        ? "text-white"
                        : "text-[#6E6E6E] group-hover:text-white"
                  }`}
                />
              ) : (
                item.shortcut && (
                  <span
                    className={`text-[11px] ml-3 shrink-0 ${
                      isDisabled
                        ? "text-[#B0B0B0]"
                        : isSubOpen
                          ? "text-white/90"
                          : "text-[#787878] group-hover:text-white/90"
                    }`}
                  >
                    {item.shortcut}
                  </span>
                )
              )}
            </button>

            {isSubOpen && item.children && (
              <div className="absolute left-full top-[-4px] z-[60] pl-[1px]">
                <MenuDropdown
                  items={item.children}
                  onClose={onClose}
                  widthClass="idea-menu-submenu"
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function TitleMenuBar() {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const platform = usePlatform();
  const [maximized, setMaximized] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const projectName = useWorkspaceStore((s) => s.projectName);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const recentWorkspaces = useWorkspaceStore((s) => s.recentWorkspaces);
  const closeWorkspace = useWorkspaceStore((s) => s.closeWorkspace);
  const clearRecentWorkspaces = useWorkspaceStore((s) => s.clearRecentWorkspaces);
  const refreshExpandedDirs = useWorkspaceStore((s) => s.refreshExpandedDirs);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const activeTab = tabs.find((t) => t.path === activeTabPath);
  const saveAllDirty = useEditorStore((s) => s.saveAllDirty);
  const closeTab = useEditorStore((s) => s.closeTab);
  const reloadAllFromDisk = useEditorStore((s) => s.reloadAllFromDisk);
  const toggleReadOnly = useEditorStore((s) => s.toggleReadOnly);
  const convertLineSeparator = useEditorStore((s) => s.convertLineSeparator);
  const reformatActiveFile = useEditorStore((s) => s.reformatActiveFile);

  const toggleLeftTab = useUiStore((s) => s.toggleLeftTab);
  const toggleBottomTab = useUiStore((s) => s.toggleBottomTab);
  const zenMode = useUiStore((s) => s.zenMode);
  const toggleZenMode = useUiStore((s) => s.toggleZenMode);
  const powerSaveMode = useUiStore((s) => s.powerSaveMode);
  const togglePowerSaveMode = useUiStore((s) => s.togglePowerSaveMode);
  const uiFontSize = useUiStore((s) => s.uiFontSize);
  const adjustUiFontSize = useUiStore((s) => s.adjustUiFontSize);
  const resetUiFontSize = useUiStore((s) => s.resetUiFontSize);
  const tabSize = useUiStore((s) => s.tabSize);
  const keybindings = useUiStore((s) => s.keybindings);
  const sc = (id: KeymapActionId) => getActiveShortcut(id, keybindings) || undefined;
  const setQuickOpenVisible = useUiStore((s) => s.setQuickOpenVisible);
  const setGlobalSearchVisible = useUiStore((s) => s.setGlobalSearchVisible);
  const setSettingsModalTab = useUiStore((s) => s.setSettingsModalTab);
  const setNewEntryModalMode = useUiStore((s) => s.setNewEntryModalMode);
  const setGitCloneModalOpen = useUiStore((s) => s.setGitCloneModalOpen);
  const setNewWorkspaceModalOpen = useUiStore((s) => s.setNewWorkspaceModalOpen);
  const setWorkspacePickerOpen = useUiStore((s) => s.setWorkspacePickerOpen);
  const setLocalHistoryVisible = useUiStore((s) => s.setLocalHistoryVisible);
  const setPutLabelVisible = useUiStore((s) => s.setPutLabelVisible);
  const setInvalidateCachesVisible = useUiStore((s) => s.setInvalidateCachesVisible);
  const setAboutModalVisible = useUiStore((s) => s.setAboutModalVisible);
  const openGitAndFocusCommit = useUiStore((s) => s.openGitAndFocusCommit);
  const setMarkdownMode = useUiStore((s) => s.setMarkdownMode);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);
  const pushToast = useUiStore((s) => s.pushToast);

  const remoteOp = useGitStore((s) => s.remoteOp);
  const refreshStatus = useGitStore((s) => s.refreshStatus);
  const gitOperationState = useGitStore((s) => s.operationState);
  const gitBusyAction = useGitStore((s) => s.busyAction);

  useEffect(() => {
    const syncMaximized = () => {
      void backend.windowIsMaximized().then(setMaximized).catch(() => {});
    };
    syncMaximized();
    window.addEventListener("resize", syncMaximized);
    return () => {
      window.removeEventListener("resize", syncMaximized);
    };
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
    window.addEventListener("houxue:escape", onEscape);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("houxue:escape", onEscape);
    };
  }, [openMenu]);

  const handleOpenFolder = async () => {
    // Android's folder picker returns a content:// URI, which none of the
    // workspace fs commands can address. Point at the two entry points that do
    // produce a real path instead of opening a broken tree.
    if (platform.isMobile) {
      // The system picker hands back a content:// URI we cannot use; offer the
      // repositories already living in the managed workspace directory instead.
      setWorkspacePickerOpen(true);
      return;
    }
    const chosen = await backend.pickFolder();
    if (chosen) {
      await requestOpenProject(chosen);
    }
  };

  const handleCloseProject = async () => {
    await useEditorStore.getState().saveAllDirty();
    useEditorStore.getState().clearTabs();
    await closeWorkspace();
    setStatusMessage("Project closed");
  };

  const handleReloadAll = async () => {
    const count = await reloadAllFromDisk();
    if (rootPath) {
      await refreshExpandedDirs();
      await refreshStatus(rootPath);
    }
    setStatusMessage(`Reloaded ${count} open file(s) from disk`);
  };

  const handleExportHtml = async () => {
    if (!activeTab) return;
    try {
      const savedPath = await exportMarkdownToHtml(
        activeTab.name,
        activeTab.path,
        activeTab.content,
      );
      if (savedPath) {
        pushToast("success", `Exported HTML: ${savedPath}`);
      }
    } catch (err) {
      pushToast("error", `Export failed: ${String(err)}`);
    }
  };

  const dispatchEditorAction = (action: string) => {
    window.dispatchEvent(new CustomEvent("houxue:editor-action", { detail: { action } }));
  };

  const isTextTab = !!(activeTab && !activeTab.isBinary && !activeTab.isImage);
  const isMarkdownTab = !!(
    isTextTab &&
    activeTab &&
    (activeTab.name.toLowerCase().endsWith(".md") ||
      activeTab.name.toLowerCase().endsWith(".markdown"))
  );

  const recentProjectItems: MenuItemDef[] =
    recentWorkspaces.length > 0
      ? [
          ...recentWorkspaces.slice(0, 10).map((w) => ({
            id: `recent-${w}`,
            label: extractBaseName(w),
            subtitle: w,
            checked: !!rootPath && rootPath.toLowerCase() === w.toLowerCase(),
            onClick: async () => {
              await requestOpenProject(w);
            },
          })),
          { label: "", divider: true },
          {
            label: "Clear List",
            onClick: () => {
              clearRecentWorkspaces();
              setStatusMessage("Cleared recent projects list");
            },
          },
        ]
      : [{ label: "No Recent Projects", disabled: true }];

  const menus: Record<string, MenuItemDef[]> = {
    File: [
      {
        label: "New",
        disabled: !rootPath,
        children: [
          {
            label: "File...",
            shortcut: sc("newFile"),
            icon: <FilePlus size={13} strokeWidth={1.6} />,
            disabled: !rootPath,
            onClick: () => setNewEntryModalMode("file"),
          },
          {
            label: "Markdown File...",
            icon: <FileText size={13} strokeWidth={1.6} />,
            disabled: !rootPath,
            onClick: () => setNewEntryModalMode("markdown"),
          },
          {
            label: "Directory...",
            icon: <FolderPlus size={13} strokeWidth={1.6} />,
            disabled: !rootPath,
            onClick: () => setNewEntryModalMode("directory"),
          },
        ],
      },
      {
        label: "Open...",
        shortcut: sc("openFolder"),
        icon: <FolderOpen size={13} strokeWidth={1.6} />,
        onClick: () => void handleOpenFolder(),
      },
      {
        label: "Clone Repository...",
        icon: <Download size={13} strokeWidth={1.6} />,
        onClick: () => setGitCloneModalOpen(true),
      },
      {
        label: "New Workspace...",
        icon: <FolderPlus size={13} strokeWidth={1.6} />,
        onClick: () => setNewWorkspaceModalOpen(true),
      },
      {
        label: "Recent Projects",
        children: recentProjectItems,
      },
      {
        label: "Close Project",
        disabled: !rootPath,
        onClick: () => void handleCloseProject(),
      },
      { label: "", divider: true },
      {
        label: "Settings...",
        shortcut: sc("settings"),
        icon: <Settings size={13} strokeWidth={1.6} />,
        onClick: () => setSettingsModalTab("appearance"),
      },
      {
        label: "File Properties",
        disabled: !activeTab,
        children: [
          {
            label: "Line Separators",
            disabled: !isTextTab,
            children: [
              {
                label: "LF — Unix and macOS (\\n)",
                checked: activeTab?.eol === "LF",
                disabled: !isTextTab || activeTab?.isReadOnly,
                onClick: () => {
                  if (activeTab) void convertLineSeparator(activeTab.path, "LF");
                },
              },
              {
                label: "CRLF — Windows (\\r\\n)",
                checked: activeTab?.eol === "CRLF",
                disabled: !isTextTab || activeTab?.isReadOnly,
                onClick: () => {
                  if (activeTab) void convertLineSeparator(activeTab.path, "CRLF");
                },
              },
            ],
          },
          {
            label: "File Encoding: UTF-8",
            disabled: !isTextTab,
            onClick: () => setStatusMessage("File encoding is UTF-8"),
          },
          { label: "", divider: true },
          {
            label: activeTab?.isReadOnly ? "Make File Writable" : "Make File Read-Only",
            icon: activeTab?.isReadOnly ? (
              <Unlock size={13} strokeWidth={1.6} />
            ) : (
              <Lock size={13} strokeWidth={1.6} />
            ),
            disabled: !isTextTab,
            onClick: () => {
              if (activeTab) toggleReadOnly(activeTab.path);
            },
          },
          {
            label: "Reveal in Explorer",
            icon: <FolderOpen size={13} strokeWidth={1.6} />,
            disabled: !activeTab,
            onClick: () => {
              if (activeTab) void backend.revealInExplorer(activeTab.path);
            },
          },
        ],
      },
      { label: "", divider: true },
      {
        label: "Local History",
        disabled: !isTextTab,
        children: [
          {
            label: "Show History...",
            icon: <History size={13} strokeWidth={1.6} />,
            disabled: !isTextTab,
            onClick: () => setLocalHistoryVisible(true),
          },
          {
            label: "Put Label...",
            icon: <Tag size={13} strokeWidth={1.6} />,
            disabled: !isTextTab,
            onClick: () => setPutLabelVisible(true),
          },
        ],
      },
      { label: "", divider: true },
      {
        label: "Save All",
        shortcut: sc("saveAll"),
        icon: <Save size={13} strokeWidth={1.6} />,
        onClick: async () => {
          await saveAllDirty();
          setStatusMessage(`Saved all · ${new Date().toTimeString().slice(0, 8)}`);
        },
      },
      {
        label: "Reload All from Disk",
        shortcut: sc("reloadAll"),
        icon: <RefreshCw size={13} strokeWidth={1.6} />,
        disabled: !rootPath && tabs.length === 0,
        onClick: () => void handleReloadAll(),
      },
      {
        label: "Invalidate Caches...",
        icon: <Wrench size={13} strokeWidth={1.6} />,
        onClick: () => setInvalidateCachesVisible(true),
      },
      { label: "", divider: true },
      {
        label: "Export",
        disabled: !activeTab,
        children: [
          {
            label: "Export Markdown to HTML...",
            icon: <FileCode size={13} strokeWidth={1.6} />,
            disabled: !isMarkdownTab,
            onClick: () => void handleExportHtml(),
          },
          { label: "", divider: true },
          {
            label: "Copy Absolute Path",
            disabled: !activeTab,
            onClick: () => {
              if (activeTab) {
                void navigator.clipboard.writeText(activeTab.path);
                setStatusMessage(`Copied path: ${activeTab.path}`);
              }
            },
          },
          {
            label: "Copy Relative Path",
            disabled: !activeTab,
            onClick: () => {
              if (activeTab) {
                void navigator.clipboard.writeText(activeTab.relativePath);
                setStatusMessage(`Copied relative path: ${activeTab.relativePath}`);
              }
            },
          },
        ],
      },
      {
        label: "Print...",
        icon: <Printer size={13} strokeWidth={1.6} />,
        disabled: !activeTab,
        onClick: () => window.print(),
      },
      { label: "", divider: true },
      {
        label: "Close Active Tab",
        shortcut: sc("closeTab"),
        disabled: !activeTabPath,
        onClick: () => {
          if (activeTabPath) void closeTab(activeTabPath);
        },
      },
      {
        label: "Power Save Mode",
        checked: powerSaveMode,
        onClick: () => togglePowerSaveMode(),
      },
    ],
    Edit: [
      {
        label: "Undo",
        shortcut: "Ctrl+Z",
        disabled: !isTextTab,
        onClick: () => dispatchEditorAction("undo"),
      },
      {
        label: "Redo",
        shortcut: "Ctrl+Shift+Z",
        disabled: !isTextTab,
        onClick: () => dispatchEditorAction("redo"),
      },
      { label: "", divider: true },
      {
        label: "Select All",
        shortcut: "Ctrl+A",
        disabled: !isTextTab,
        onClick: () => dispatchEditorAction("selectAll"),
      },
      { label: "", divider: true },
      {
        label: "Find...",
        shortcut: "Ctrl+F",
        disabled: !isTextTab,
        onClick: () => dispatchEditorAction("find"),
      },
      {
        label: "Find in Files...",
        shortcut: sc("globalSearch"),
        disabled: !rootPath,
        onClick: () => setGlobalSearchVisible(true),
      },
      {
        label: "Search Everywhere...",
        shortcut: sc("quickOpen"),
        disabled: !rootPath,
        onClick: () => setQuickOpenVisible(true),
      },
    ],
    View: [
      {
        label: "Tool Windows: Project",
        shortcut: sc("toggleProject"),
        onClick: () => toggleLeftTab("project"),
      },
      {
        label: "Tool Windows: Structure",
        shortcut: sc("toggleOutline"),
        onClick: () => toggleLeftTab("outline"),
      },
      {
        label: "Tool Windows: Git",
        shortcut: sc("toggleGit"),
        onClick: () => toggleBottomTab("git"),
      },
      {
        label: "Tool Windows: Terminal",
        shortcut: sc("toggleTerminal"),
        // Mobile runs an in-process shell with no PTY: no job control, no
        // Ctrl+C. Keep the entry visible but inert instead of pretending.
        disabled: !platform.supportsTerminal,
        onClick: () => toggleBottomTab("terminal"),
      },
      { label: "", divider: true },
      {
        label: "Markdown: Editor Only",
        onClick: () => setMarkdownMode("edit"),
      },
      {
        label: "Markdown: Editor and Preview",
        onClick: () => setMarkdownMode("split"),
      },
      {
        label: "Markdown: Preview Only",
        onClick: () => setMarkdownMode("preview"),
      },
      { label: "", divider: true },
      {
        label: `Appearance: UI Font Size (${uiFontSize}px)`,
        children: [
          {
            label: "Increase UI Font Size (+1px)",
            disabled: uiFontSize >= 20,
            onClick: () => {
              adjustUiFontSize(1);
              void persistSessionNow();
            },
          },
          {
            label: "Decrease UI Font Size (-1px)",
            disabled: uiFontSize <= 10,
            onClick: () => {
              adjustUiFontSize(-1);
              void persistSessionNow();
            },
          },
          {
            label: "Reset UI Font Size (12px)",
            disabled: uiFontSize === 12,
            onClick: () => {
              resetUiFontSize();
              void persistSessionNow();
            },
          },
          { label: "", divider: true },
          {
            label: "UI Font Settings...",
            onClick: () => setSettingsModalTab("appearance"),
          },
        ],
      },
      {
        label: zenMode ? "Appearance: Exit Zen Mode" : "Appearance: Enter Zen Mode",
        shortcut: sc("toggleZenMode"),
        onClick: () => toggleZenMode(),
      },
    ],
    Navigate: [
      {
        label: "File...",
        shortcut: sc("quickOpen"),
        disabled: !rootPath,
        onClick: () => setQuickOpenVisible(true),
      },
      {
        label: "Select Opened File in Project",
        disabled: !activeTabPath || !rootPath,
        onClick: () => {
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
        disabled: !isTextTab || activeTab?.isReadOnly,
        onClick: () => void reformatActiveFile(tabSize),
      },
    ],
    Tools: [
      {
        label: "Open Terminal...",
        shortcut: "Alt+F12",
        // Mobile has no PTY; App.tsx bounces a "terminal" tab back to Git, which
        // made this entry look tappable and do nothing.
        disabled: !platform.supportsTerminal,
        onClick: () => toggleBottomTab("terminal"),
      },
    ],
    Git: [
      {
        label: "Commit...",
        shortcut: sc("commit"),
        disabled: !rootPath,
        onClick: () => openGitAndFocusCommit(),
      },
      {
        label: "Fetch",
        shortcut: sc("fetch"),
        disabled: !rootPath || Boolean(gitBusyAction),
        onClick: () => {
          if (rootPath) void remoteOp(rootPath, "fetch");
        },
      },
      {
        label: "Pull...",
        shortcut: sc("pull"),
        disabled: !rootPath || Boolean(gitBusyAction),
        onClick: () => {
          if (rootPath) void remoteOp(rootPath, "pull");
        },
      },
      {
        label: "Push...",
        shortcut: sc("push"),
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) useUiStore.getState().setGitPushModalOpen(true);
        },
      },
      { label: "", divider: true },
      {
        label: "New Branch...",
        disabled: !rootPath,
        onClick: () => {
          if (!rootPath) return;
          const cur = useGitStore.getState().branch || "HEAD";
          useUiStore.getState().setGitNewBranchTarget({ label: cur });
        },
      },
      {
        label: "Merge...",
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) useUiStore.getState().setGitMergeModalOpen(true);
        },
      },
      {
        label: "Rebase...",
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) useUiStore.getState().setGitRebaseModalOpen(true);
        },
      },
      ...(gitOperationState === "merging"
        ? [
            { label: "", divider: true },
            {
              label: "Continue Merge",
              disabled: !rootPath,
              onClick: () => {
                if (rootPath) void useGitStore.getState().mergeAction(rootPath, "continue");
              },
            },
            {
              label: "Abort Merge",
              disabled: !rootPath,
              onClick: () => {
                if (rootPath) void useGitStore.getState().mergeAction(rootPath, "abort");
              },
            },
          ]
        : gitOperationState === "rebasing"
          ? [
              { label: "", divider: true },
              {
                label: "Continue Rebase",
                disabled: !rootPath,
                onClick: () => {
                  if (rootPath) void useGitStore.getState().rebaseAction(rootPath, "continue");
                },
              },
              {
                label: "Skip Commit (Rebase)",
                disabled: !rootPath,
                onClick: () => {
                  if (rootPath) void useGitStore.getState().rebaseAction(rootPath, "skip");
                },
              },
              {
                label: "Abort Rebase",
                disabled: !rootPath,
                onClick: () => {
                  if (rootPath) void useGitStore.getState().rebaseAction(rootPath, "abort");
                },
              },
            ]
          : gitOperationState === "cherry-picking"
            ? [
                { label: "", divider: true },
                {
                  label: "Continue Cherry-Pick",
                  disabled: !rootPath,
                  onClick: () => {
                    if (rootPath) void useGitStore.getState().cherryPickAction(rootPath, "continue");
                  },
                },
                {
                  label: "Abort Cherry-Pick",
                  disabled: !rootPath,
                  onClick: () => {
                    if (rootPath) void useGitStore.getState().cherryPickAction(rootPath, "abort");
                  },
                },
              ]
            : gitOperationState === "reverting"
              ? [
                  { label: "", divider: true },
                  {
                    label: "Continue Revert",
                    disabled: !rootPath,
                    onClick: () => {
                      if (rootPath) void useGitStore.getState().revertAction(rootPath, "continue");
                    },
                  },
                  {
                    label: "Abort Revert",
                    disabled: !rootPath,
                    onClick: () => {
                      if (rootPath) void useGitStore.getState().revertAction(rootPath, "abort");
                    },
                  },
                ]
              : []),
      { label: "", divider: true },
      {
        label: "Stash / Unstash Changes...",
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) useUiStore.getState().setGitStashModalOpen(true);
        },
      },
      { label: "", divider: true },
      {
        label: "New Tag...",
        disabled: !rootPath,
        onClick: () => {
          if (!rootPath) return;
          const headCommit = useGitStore.getState().commits[0];
          useUiStore.getState().setGitNewTagTarget(
            headCommit
              ? {
                  hash: headCommit.hash,
                  shortHash: headCommit.shortHash,
                  message: headCommit.message,
                }
              : { shortHash: "HEAD" },
          );
        },
      },
      { label: "", divider: true },
      {
        label: "Refresh File Status",
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) void refreshStatus(rootPath);
        },
      },
    ],
    Window: [
      {
        label: "Zen Mode",
        shortcut: "Ctrl+Shift+Enter",
        checked: zenMode,
        onClick: () => toggleZenMode(),
      },
    ],
    Help: [
      {
        label: "Keymap Reference",
        onClick: () => setSettingsModalTab("keymap"),
      },
      {
        label: "Check for Updates...",
        icon: <RefreshCw size={12} />,
        onClick: () => void useUpdateStore.getState().checkForUpdates({ silent: false }),
      },
      { label: "", divider: true },
      {
        label: "About Houxue",
        onClick: () => setAboutModalVisible(true),
      },
    ],
  };

  return (
    <header className="houxue-titlebar houxue-no-print h-[28px] bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between text-[12px] shrink-0 select-none">
      {/* 左侧 Houxue Logo + 完整菜单栏 */}
      <div ref={menuRef} className="flex items-center pl-2 gap-0 h-full">
        <div
          className="mr-1.5 flex items-center shrink-0"
          title="Houxue"
        >
          <HouxueLogoIcon size={16} />
        </div>
        {Object.keys(menus).map((name) => (
          <div key={name} className="relative h-full flex items-center">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === name ? null : name)}
              onMouseEnter={() => {
                // Touch platforms synthesize mouseenter before click; honouring
                // it would open a menu only to have the following click close it.
                if (platform.isMobile) return;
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
              <div className="absolute left-0 top-full z-50">
                <MenuDropdown
                  items={menus[name]}
                  onClose={() => setOpenMenu(null)}
                />
              </div>
            )}
          </div>
        ))}
      </div>

      {/* 中间拖拽区域 + 经典灰色项目文件名 (wx-card - AGENTS.md) */}
      {/* 注意：data-tauri-drag-region 已在 Tauri 内置 drag.js 中自动处理单机拖拽与双击最大化，
          切勿再叠写 onDoubleClick 调用 toggleMaximize，否则双击会触发两次导致状态错乱。 */}
      <div
        data-tauri-drag-region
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

      {/* 右侧 Windows 窗口控制按钮（移动端没有系统窗口，整组隐藏） */}
      {platform.supportsWindowControls && (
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
            {maximized ? (
              <Copy size={10} strokeWidth={1.5} />
            ) : (
              <Square size={10} strokeWidth={1.5} />
            )}
          </button>
          <button
            type="button"
            onClick={async () => {
              await useEditorStore.getState().saveAllDirty();
              await persistSessionNow();
              await backend.windowClose();
            }}
            className="w-[42px] h-full flex items-center justify-center text-[#1D1D1D] hover:bg-[#E81123] hover:text-white"
            title="Close"
          >
            <X size={13} strokeWidth={1.5} />
          </button>
        </div>
      )}
    </header>
  );
}
