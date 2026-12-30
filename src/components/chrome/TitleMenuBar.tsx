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
import { LANGUAGE_OPTIONS, translate, useLanguage, useT, type MessageKey } from "../../i18n";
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
  const t = useT();
  const language = useLanguage();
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
    setStatusMessage(t("status.projectClosed"));
  };

  const handleReloadAll = async () => {
    const count = await reloadAllFromDisk();
    if (rootPath) {
      await refreshExpandedDirs();
      await refreshStatus(rootPath);
    }
    setStatusMessage(t("status.reloadedFiles", { count }));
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
        pushToast("success", t("status.exportedHtml", { path: savedPath }));
      }
    } catch (err) {
      pushToast("error", t("status.exportFailed", { error: String(err) }));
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
            label: t("menu.file.clearList"),
            onClick: () => {
              clearRecentWorkspaces();
              setStatusMessage(t("status.recentCleared"));
            },
          },
        ]
      : [{ label: t("menu.file.noRecentProjects"), disabled: true }];

  const menuDefs: Array<{ id: string; labelKey: MessageKey; items: MenuItemDef[] }> = [
    {
      id: "file",
      labelKey: "menu.file",
      items: [
      {
        label: t("menu.file.new"),
        disabled: !rootPath,
        children: [
          {
            label: t("menu.file.newFile"),
            shortcut: sc("newFile"),
            icon: <FilePlus size={13} strokeWidth={1.6} />,
            disabled: !rootPath,
            onClick: () => setNewEntryModalMode("file"),
          },
          {
            label: t("menu.file.newMarkdown"),
            icon: <FileText size={13} strokeWidth={1.6} />,
            disabled: !rootPath,
            onClick: () => setNewEntryModalMode("markdown"),
          },
          {
            label: t("menu.file.newDirectory"),
            icon: <FolderPlus size={13} strokeWidth={1.6} />,
            disabled: !rootPath,
            onClick: () => setNewEntryModalMode("directory"),
          },
        ],
      },
      {
        label: t("menu.file.open"),
        shortcut: sc("openFolder"),
        icon: <FolderOpen size={13} strokeWidth={1.6} />,
        onClick: () => void handleOpenFolder(),
      },
      {
        label: t("menu.file.cloneRepo"),
        icon: <Download size={13} strokeWidth={1.6} />,
        onClick: () => setGitCloneModalOpen(true),
      },
      {
        label: t("menu.file.newWorkspace"),
        icon: <FolderPlus size={13} strokeWidth={1.6} />,
        onClick: () => setNewWorkspaceModalOpen(true),
      },
      {
        label: t("menu.file.recentProjects"),
        children: recentProjectItems,
      },
      {
        label: t("menu.file.closeProject"),
        disabled: !rootPath,
        onClick: () => void handleCloseProject(),
      },
      { label: "", divider: true },
      {
        label: t("menu.file.settings"),
        shortcut: sc("settings"),
        icon: <Settings size={13} strokeWidth={1.6} />,
        onClick: () => setSettingsModalTab("appearance"),
      },
      {
        label: t("menu.file.fileProperties"),
        disabled: !activeTab,
        children: [
          {
            label: t("menu.file.lineSeparators"),
            disabled: !isTextTab,
            children: [
              {
                label: t("menu.file.eolLf"),
                checked: activeTab?.eol === "LF",
                disabled: !isTextTab || activeTab?.isReadOnly,
                onClick: () => {
                  if (activeTab) void convertLineSeparator(activeTab.path, "LF");
                },
              },
              {
                label: t("menu.file.eolCrlf"),
                checked: activeTab?.eol === "CRLF",
                disabled: !isTextTab || activeTab?.isReadOnly,
                onClick: () => {
                  if (activeTab) void convertLineSeparator(activeTab.path, "CRLF");
                },
              },
            ],
          },
          {
            label: t("menu.file.encodingUtf8"),
            disabled: !isTextTab,
            onClick: () => setStatusMessage(t("status.encodingUtf8")),
          },
          { label: "", divider: true },
          {
            label: activeTab?.isReadOnly ? t("menu.file.makeWritable") : t("menu.file.makeReadOnly"),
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
            label: t("menu.file.revealInExplorer"),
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
        label: t("menu.file.localHistory"),
        disabled: !isTextTab,
        children: [
          {
            label: t("menu.file.showHistory"),
            icon: <History size={13} strokeWidth={1.6} />,
            disabled: !isTextTab,
            onClick: () => setLocalHistoryVisible(true),
          },
          {
            label: t("menu.file.putLabel"),
            icon: <Tag size={13} strokeWidth={1.6} />,
            disabled: !isTextTab,
            onClick: () => setPutLabelVisible(true),
          },
        ],
      },
      { label: "", divider: true },
      {
        label: t("menu.file.saveAll"),
        shortcut: sc("saveAll"),
        icon: <Save size={13} strokeWidth={1.6} />,
        onClick: async () => {
          await saveAllDirty();
          setStatusMessage(
            t("status.savedAll", { time: new Date().toTimeString().slice(0, 8) }),
          );
        },
      },
      {
        label: t("menu.file.reloadAll"),
        shortcut: sc("reloadAll"),
        icon: <RefreshCw size={13} strokeWidth={1.6} />,
        disabled: !rootPath && tabs.length === 0,
        onClick: () => void handleReloadAll(),
      },
      {
        label: t("menu.file.invalidateCaches"),
        icon: <Wrench size={13} strokeWidth={1.6} />,
        onClick: () => setInvalidateCachesVisible(true),
      },
      { label: "", divider: true },
      {
        label: t("menu.file.export"),
        disabled: !activeTab,
        children: [
          {
            label: t("menu.file.exportHtml"),
            icon: <FileCode size={13} strokeWidth={1.6} />,
            disabled: !isMarkdownTab,
            onClick: () => void handleExportHtml(),
          },
          { label: "", divider: true },
          {
            label: t("menu.file.copyAbsolutePath"),
            disabled: !activeTab,
            onClick: () => {
              if (activeTab) {
                void navigator.clipboard.writeText(activeTab.path);
                setStatusMessage(t("status.copiedPath", { path: activeTab.path }));
              }
            },
          },
          {
            label: t("menu.file.copyRelativePath"),
            disabled: !activeTab,
            onClick: () => {
              if (activeTab) {
                void navigator.clipboard.writeText(activeTab.relativePath);
                setStatusMessage(
                  t("status.copiedRelativePath", { path: activeTab.relativePath }),
                );
              }
            },
          },
        ],
      },
      {
        label: t("menu.file.print"),
        icon: <Printer size={13} strokeWidth={1.6} />,
        disabled: !activeTab,
        onClick: () => window.print(),
      },
      { label: "", divider: true },
      {
        label: t("menu.file.closeActiveTab"),
        shortcut: sc("closeTab"),
        disabled: !activeTabPath,
        onClick: () => {
          if (activeTabPath) void closeTab(activeTabPath);
        },
      },
      {
        label: t("menu.file.powerSaveMode"),
        checked: powerSaveMode,
        onClick: () => togglePowerSaveMode(),
      },
      ],
    },
    {
      id: "edit",
      labelKey: "menu.edit",
      items: [
      {
        label: t("menu.edit.undo"),
        shortcut: "Ctrl+Z",
        disabled: !isTextTab,
        onClick: () => dispatchEditorAction("undo"),
      },
      {
        label: t("menu.edit.redo"),
        shortcut: "Ctrl+Shift+Z",
        disabled: !isTextTab,
        onClick: () => dispatchEditorAction("redo"),
      },
      { label: "", divider: true },
      {
        label: t("menu.edit.selectAll"),
        shortcut: "Ctrl+A",
        disabled: !isTextTab,
        onClick: () => dispatchEditorAction("selectAll"),
      },
      { label: "", divider: true },
      {
        label: t("menu.edit.find"),
        shortcut: "Ctrl+F",
        disabled: !isTextTab,
        onClick: () => dispatchEditorAction("find"),
      },
      {
        label: t("menu.edit.findInFiles"),
        shortcut: sc("globalSearch"),
        disabled: !rootPath,
        onClick: () => setGlobalSearchVisible(true),
      },
      {
        label: t("menu.edit.searchEverywhere"),
        shortcut: sc("quickOpen"),
        disabled: !rootPath,
        onClick: () => setQuickOpenVisible(true),
      },
      ],
    },
    {
      id: "view",
      labelKey: "menu.view",
      items: [
      {
        label: t("menu.view.toolProject"),
        shortcut: sc("toggleProject"),
        onClick: () => toggleLeftTab("project"),
      },
      {
        label: t("menu.view.toolStructure"),
        shortcut: sc("toggleOutline"),
        onClick: () => toggleLeftTab("outline"),
      },
      {
        label: t("menu.view.toolGit"),
        shortcut: sc("toggleGit"),
        onClick: () => toggleBottomTab("git"),
      },
      {
        label: t("menu.view.toolTerminal"),
        shortcut: sc("toggleTerminal"),
        disabled: !platform.supportsTerminal,
        onClick: () => toggleBottomTab("terminal"),
      },
      { label: "", divider: true },
      {
        label: t("menu.view.mdEdit"),
        onClick: () => setMarkdownMode("edit"),
      },
      {
        label: t("menu.view.mdSplit"),
        onClick: () => setMarkdownMode("split"),
      },
      {
        label: t("menu.view.mdPreview"),
        onClick: () => setMarkdownMode("preview"),
      },
      { label: "", divider: true },
      {
        label: t("menu.view.language"),
        children: LANGUAGE_OPTIONS.map((opt) => ({
          id: `lang-${opt.id}`,
          label: opt.nativeLabel,
          checked: language === opt.id,
          onClick: () => {
            useUiStore.getState().updateSettings({ language: opt.id });
            void persistSessionNow();
            setStatusMessage(
              translate(opt.id, "status.languageChanged", { lang: opt.nativeLabel }),
            );
          },
        })),
      },
      {
        label: t("menu.view.uiFontSize", { size: uiFontSize }),
        children: [
          {
            label: t("menu.view.increaseUiFont"),
            disabled: uiFontSize >= 20,
            onClick: () => {
              adjustUiFontSize(1);
              void persistSessionNow();
            },
          },
          {
            label: t("menu.view.decreaseUiFont"),
            disabled: uiFontSize <= 10,
            onClick: () => {
              adjustUiFontSize(-1);
              void persistSessionNow();
            },
          },
          {
            label: t("menu.view.resetUiFont"),
            disabled: uiFontSize === 12,
            onClick: () => {
              resetUiFontSize();
              void persistSessionNow();
            },
          },
          { label: "", divider: true },
          {
            label: t("menu.view.uiFontSettings"),
            onClick: () => setSettingsModalTab("appearance"),
          },
        ],
      },
      {
        label: zenMode ? t("menu.view.exitZen") : t("menu.view.enterZen"),
        shortcut: sc("toggleZenMode"),
        onClick: () => toggleZenMode(),
      },
      ],
    },
    {
      id: "navigate",
      labelKey: "menu.navigate",
      items: [
      {
        label: t("menu.navigate.file"),
        shortcut: sc("quickOpen"),
        disabled: !rootPath,
        onClick: () => setQuickOpenVisible(true),
      },
      {
        label: t("menu.navigate.selectOpened"),
        disabled: !activeTabPath || !rootPath,
        onClick: () => {
          if (activeTabPath) {
            useUiStore.getState().setLeftOpen(true);
            void useWorkspaceStore.getState().revealPathInTree(activeTabPath);
          }
        },
      },
      ],
    },
    {
      id: "code",
      labelKey: "menu.code",
      items: [
      {
        label: t("menu.code.reformatFile"),
        disabled: !isTextTab || activeTab?.isReadOnly,
        onClick: () => void reformatActiveFile(tabSize),
      },
      ],
    },
    {
      id: "tools",
      labelKey: "menu.tools",
      items: [
      {
        label: t("menu.tools.openTerminal"),
        shortcut: "Alt+F12",
        disabled: !platform.supportsTerminal,
        onClick: () => toggleBottomTab("terminal"),
      },
      ],
    },
    {
      id: "git",
      labelKey: "menu.git",
      items: [
      {
        label: t("menu.git.commit"),
        shortcut: sc("commit"),
        disabled: !rootPath,
        onClick: () => openGitAndFocusCommit(),
      },
      {
        label: t("menu.git.fetch"),
        shortcut: sc("fetch"),
        disabled: !rootPath || Boolean(gitBusyAction),
        onClick: () => {
          if (rootPath) void remoteOp(rootPath, "fetch");
        },
      },
      {
        label: t("menu.git.pull"),
        shortcut: sc("pull"),
        disabled: !rootPath || Boolean(gitBusyAction),
        onClick: () => {
          if (rootPath) void remoteOp(rootPath, "pull");
        },
      },
      {
        label: t("menu.git.push"),
        shortcut: sc("push"),
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) useUiStore.getState().setGitPushModalOpen(true);
        },
      },
      { label: "", divider: true },
      {
        label: t("menu.git.newBranch"),
        disabled: !rootPath,
        onClick: () => {
          if (!rootPath) return;
          const cur = useGitStore.getState().branch || "HEAD";
          useUiStore.getState().setGitNewBranchTarget({ label: cur });
        },
      },
      {
        label: t("menu.git.merge"),
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) useUiStore.getState().setGitMergeModalOpen(true);
        },
      },
      {
        label: t("menu.git.rebase"),
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) useUiStore.getState().setGitRebaseModalOpen(true);
        },
      },
      ...(gitOperationState === "merging"
        ? [
            { label: "", divider: true },
            {
              label: t("menu.git.continueMerge"),
              disabled: !rootPath,
              onClick: () => {
                if (rootPath) void useGitStore.getState().mergeAction(rootPath, "continue");
              },
            },
            {
              label: t("menu.git.abortMerge"),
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
                label: t("menu.git.continueRebase"),
                disabled: !rootPath,
                onClick: () => {
                  if (rootPath) void useGitStore.getState().rebaseAction(rootPath, "continue");
                },
              },
              {
                label: t("menu.git.skipRebase"),
                disabled: !rootPath,
                onClick: () => {
                  if (rootPath) void useGitStore.getState().rebaseAction(rootPath, "skip");
                },
              },
              {
                label: t("menu.git.abortRebase"),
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
                  label: t("menu.git.continueCherryPick"),
                  disabled: !rootPath,
                  onClick: () => {
                    if (rootPath) void useGitStore.getState().cherryPickAction(rootPath, "continue");
                  },
                },
                {
                  label: t("menu.git.abortCherryPick"),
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
                    label: t("menu.git.continueRevert"),
                    disabled: !rootPath,
                    onClick: () => {
                      if (rootPath) void useGitStore.getState().revertAction(rootPath, "continue");
                    },
                  },
                  {
                    label: t("menu.git.abortRevert"),
                    disabled: !rootPath,
                    onClick: () => {
                      if (rootPath) void useGitStore.getState().revertAction(rootPath, "abort");
                    },
                  },
                ]
              : []),
      { label: "", divider: true },
      {
        label: t("menu.git.stash"),
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) useUiStore.getState().setGitStashModalOpen(true);
        },
      },
      { label: "", divider: true },
      {
        label: t("menu.git.newTag"),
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
        label: t("menu.git.refreshStatus"),
        disabled: !rootPath,
        onClick: () => {
          if (rootPath) void refreshStatus(rootPath);
        },
      },
      ],
    },
    {
      id: "window",
      labelKey: "menu.window",
      items: [
      {
        label: t("menu.window.zenMode"),
        shortcut: "Ctrl+Shift+Enter",
        checked: zenMode,
        onClick: () => toggleZenMode(),
      },
      ],
    },
    {
      id: "help",
      labelKey: "menu.help",
      items: [
      {
        label: t("menu.help.keymapRef"),
        onClick: () => setSettingsModalTab("keymap"),
      },
      {
        label: t("menu.help.checkUpdates"),
        icon: <RefreshCw size={12} />,
        onClick: () => void useUpdateStore.getState().checkForUpdates({ silent: false }),
      },
      { label: "", divider: true },
      {
        label: t("menu.help.about"),
        onClick: () => setAboutModalVisible(true),
      },
      ],
    },
  ];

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
        {menuDefs.map((menu) => (
          <div key={menu.id} className="relative h-full flex items-center">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === menu.id ? null : menu.id)}
              onMouseEnter={() => {
                // Touch platforms synthesize mouseenter before click; honouring
                // it would open a menu only to have the following click close it.
                if (platform.isMobile) return;
                if (openMenu && openMenu !== menu.id) setOpenMenu(menu.id);
              }}
              className={`px-[7px] h-full text-[12px] whitespace-nowrap transition-colors ${
                openMenu === menu.id
                  ? "bg-[#2675BF] text-white"
                  : "text-[#000000] hover:bg-[#DFDFDF]"
              }`}
            >
              {t(menu.labelKey)}
            </button>
            {openMenu === menu.id && (
              <div className="absolute left-0 top-full z-50">
                <MenuDropdown
                  items={menu.items}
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
            title={t("window.minimize")}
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
            title={maximized ? t("window.restore") : t("window.maximize")}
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
            title={t("window.close")}
          >
            <X size={13} strokeWidth={1.5} />
          </button>
        </div>
      )}
    </header>
  );
}
