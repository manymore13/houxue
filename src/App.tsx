import { useEffect, useRef, useState } from "react";
import { useT } from "./i18n";
import { backend } from "./services/backend";
import {
  isSessionHydrated,
  markSessionHydrated,
  persistSessionNow,
} from "./services/sessionPersistence";
import { useEditorStore } from "./stores/editorStore";
import { useGitStore } from "./stores/gitStore";
import {
  DEFAULT_BOTTOM_HEIGHT,
  DEFAULT_LEFT_WIDTH,
  useUiStore,
} from "./stores/uiStore";
import { useUpdateStore } from "./stores/updateStore";
import { useWorkspaceStore } from "./stores/workspaceStore";
import { useGlobalShortcuts } from "./hooks/useGlobalShortcuts";
import { useFsSync } from "./hooks/useFsSync";
import { useLongPressMenu } from "./hooks/useLongPressMenu";
import { useMobileLayout, useNarrowViewport, useViewportTier } from "./hooks/useNarrowViewport";
import { useKeyboardInset } from "./hooks/useKeyboardInset";
import { applyUiFontToDocument } from "./utils/uiFont";
import { isSamePath } from "./utils/pathUtils";
import { formatWindowTitle } from "./utils/windowTitle";

import { TitleMenuBar } from "./components/chrome/TitleMenuBar";
import { WebDemoBanner } from "./components/chrome/WebDemoBanner";
import { BreadcrumbToolbar } from "./components/chrome/BreadcrumbToolbar";
import { BottomToolBar } from "./components/chrome/BottomToolBar";
import { StatusBar } from "./components/chrome/StatusBar";
import { MobileShell } from "./components/mobile/MobileShell";
import { ToolWindowRail } from "./components/sidebar/ToolWindowRail";
import { ProjectTree } from "./components/sidebar/ProjectTree";
import { OutlinePanel } from "./components/sidebar/OutlinePanel";
import { EditorWorkspace } from "./components/editor/EditorWorkspace";
import { GitPanel } from "./components/git/GitPanel";
import { TerminalPanel } from "./components/terminal/TerminalPanel";
import { QuickOpenModal } from "./components/modals/QuickOpenModal";
import { GlobalSearchModal } from "./components/modals/GlobalSearchModal";
import { SettingsModal } from "./components/modals/SettingsModal";
import { NewEntryModal } from "./components/modals/NewEntryModal";
import { LocalHistoryModal } from "./components/modals/LocalHistoryModal";
import { InvalidateCachesModal } from "./components/modals/InvalidateCachesModal";
import { AboutModal } from "./components/modals/AboutModal";
import { UpdateModal } from "./components/modals/UpdateModal";
import { GitNewTagModal } from "./components/modals/GitNewTagModal";
import { GitDeleteTagModal } from "./components/modals/GitDeleteTagModal";
import { GitNewBranchModal } from "./components/modals/GitNewBranchModal";
import { GitDeleteBranchModal } from "./components/modals/GitDeleteBranchModal";
import { GitMergeModal } from "./components/modals/GitMergeModal";
import { GitRebaseModal } from "./components/modals/GitRebaseModal";
import { GitResetModal } from "./components/modals/GitResetModal";
import { GitStashModal } from "./components/modals/GitStashModal";
import { GitPushModal } from "./components/modals/GitPushModal";
import { GitCloneModal } from "./components/modals/GitCloneModal";
import { NewWorkspaceModal } from "./components/modals/NewWorkspaceModal";
import { OpenProjectModal } from "./components/modals/OpenProjectModal";
import { WorkspacePickerModal } from "./components/modals/WorkspacePickerModal";
import { ToastContainer } from "./components/chrome/ToastContainer";
import { ContextMenuHost } from "./components/common/ContextMenu";

export default function App() {
  const t = useT();
  useGlobalShortcuts();
  useLongPressMenu();

  const leftWidth = useUiStore((s) => s.leftWidth);
  const bottomHeight = useUiStore((s) => s.bottomHeight);
  const leftOpen = useUiStore((s) => s.leftOpen);
  const leftTab = useUiStore((s) => s.leftTab);
  const bottomOpen = useUiStore((s) => s.bottomOpen);
  const bottomTab = useUiStore((s) => s.bottomTab);
  const toggleBottomTab = useUiStore((s) => s.toggleBottomTab);
  const zenMode = useUiStore((s) => s.zenMode);
  const markdownMode = useUiStore((s) => s.markdownMode);
  const htmlPreviewMode = useUiStore((s) => s.htmlPreviewMode);
  const previewCentered = useUiStore((s) => s.previewCentered);
  const theme = useUiStore((s) => s.theme);
  const language = useUiStore((s) => s.language);
  const uiFontFamily = useUiStore((s) => s.uiFontFamily);
  const uiFontSize = useUiStore((s) => s.uiFontSize);
  const editorFontFamily = useUiStore((s) => s.editorFontFamily);
  const editorFontSize = useUiStore((s) => s.editorFontSize);
  const editorLineHeight = useUiStore((s) => s.editorLineHeight);
  const tabSize = useUiStore((s) => s.tabSize);
  const wordWrap = useUiStore((s) => s.wordWrap);
  const showLineNumbers = useUiStore((s) => s.showLineNumbers);
  const highlightActiveLine = useUiStore((s) => s.highlightActiveLine);
  const autoSaveOnBlur = useUiStore((s) => s.autoSaveOnBlur);
  const autoSaveDelayMs = useUiStore((s) => s.autoSaveDelayMs);
  const defaultEol = useUiStore((s) => s.defaultEol);
  const powerSaveMode = useUiStore((s) => s.powerSaveMode);
  const keybindings = useUiStore((s) => s.keybindings);
  const autoCheckUpdates = useUiStore((s) => s.autoCheckUpdates);
  const updateMirrorPrefix = useUiStore((s) => s.updateMirrorPrefix);
  const projectOpenMode = useUiStore((s) => s.projectOpenMode);
  const localChangesViewMode = useUiStore((s) => s.localChangesViewMode);
  const skippedUpdateVersion = useUiStore((s) => s.skippedUpdateVersion);
  const platformInfo = useUiStore((s) => s.platformInfo);
  const setLeftWidth = useUiStore((s) => s.setLeftWidth);
  const setBottomHeight = useUiStore((s) => s.setBottomHeight);
  const setLeftOpen = useUiStore((s) => s.setLeftOpen);
  const setWindowFocused = useUiStore((s) => s.setWindowFocused);

  const viewportTier = useViewportTier();
  const mobileLayout = useMobileLayout();
  const isMobileShell = mobileLayout !== "none";
  const isNarrow = useNarrowViewport();
  const keyboardInset = useKeyboardInset();

  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const projectName = useWorkspaceStore((s) => s.projectName);
  const recentWorkspaces = useWorkspaceStore((s) => s.recentWorkspaces);
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);

  const [draggingLeft, setDraggingLeft] = useState(false);
  const [draggingBottom, setDraggingBottom] = useState(false);
  const [terminalActivated, setTerminalActivated] = useState(false);
  const sessionReadyRef = useRef(false);

  // Collapse the sidebar the first time the viewport becomes narrow so the
  // editor keeps usable width; the drawer reopens from the tool window rail.
  const wasNarrowRef = useRef(isNarrow);
  useEffect(() => {
    if (isNarrow && !wasNarrowRef.current) {
      useUiStore.getState().setLeftOpen(false);
    }
    wasNarrowRef.current = isNarrow;
  }, [isNarrow]);

  // A layout restored from a larger window (or a window that just shrank) must
  // not let the side/bottom panes swallow the editor.
  useEffect(() => {
    const { clampLayoutToViewport } = useUiStore.getState();
    clampLayoutToViewport();
    const onResize = () => clampLayoutToViewport();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Apply active IDE theme to root element
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Apply active UI language to root element
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // Apply IDE UI font family and size to root CSS variables
  useEffect(() => {
    applyUiFontToDocument(uiFontFamily, uiFontSize);
  }, [uiFontFamily, uiFontSize]);

  // Probe platform capabilities once at startup. Deliberately fire-and-forget:
  // a failed probe must never block session restore.
  useEffect(() => {
    let cancelled = false;
    void backend
      .getPlatformInfo()
      .then((info) => {
        if (!cancelled) useUiStore.getState().setPlatformInfo(info);
      })
      .catch(() => {
        // Keep the desktop-shaped fallback; the UI stays fully usable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Expose the detected platform, viewport tier & mobile layout to CSS
  useEffect(() => {
    document.documentElement.dataset.viewportTier = viewportTier;
  }, [viewportTier]);

  useEffect(() => {
    document.documentElement.dataset.mobileLayout = mobileLayout;
  }, [mobileLayout]);

  useEffect(() => {
    if (!platformInfo) return;
    const root = document.documentElement;
    root.dataset.platform = platformInfo.kind;
    root.classList.toggle("platform-mobile", platformInfo.kind !== "desktop");
  }, [platformInfo]);

  // Reset hidden terminal sessions when switching projects so `pwd` always matches the active root.
  useEffect(() => {
    const { bottomOpen: isOpen, bottomTab: activeBottom } = useUiStore.getState();
    if (!(isOpen && activeBottom === "terminal")) {
      setTerminalActivated(false);
    }
  }, [rootPath]);

  // Lazy-activate Terminal only when the platform supports one (desktop PTY or
  // mobile built-in Workspace Shell).
  useEffect(() => {
    if (!platformInfo || isMobileShell) return;
    const canHostTerminal = platformInfo.supportsTerminal ?? true;
    if (bottomTab === "terminal" && !canHostTerminal) {
      toggleBottomTab("git");
      return;
    }
    if (bottomOpen && bottomTab === "terminal" && canHostTerminal) {
      setTerminalActivated(true);
    }
  }, [bottomOpen, bottomTab, isMobileShell, platformInfo, rootPath, toggleBottomTab]);

  // Window focus/blur awareness, auto-save on blur & unsaved-changes guard on exit
  useEffect(() => {
    const onFocus = () => {
      document.body.classList.remove("window-blurred");
      setWindowFocused(true);
    };
    const onBlur = () => {
      document.body.classList.add("window-blurred");
      setWindowFocused(false);
      const ui = useUiStore.getState();
      if (ui.autoSaveOnBlur && !ui.powerSaveMode) {
        void useEditorStore.getState().saveAllDirty();
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const hasDirty = useEditorStore.getState().tabs.some((t) => t.isDirty);
      if (hasDirty) {
        void useEditorStore.getState().saveAllDirty();
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [setWindowFocused]);

  // Load saved session on startup
  useEffect(() => {
    let mounted = true;
    let updateCheckTimer: number | null = null;
    const init = async () => {
      let loadSucceeded = false;
      try {
        const [session, startupWorkspace] = await Promise.all([
          backend.loadSession(),
          backend.getStartupWorkspace().catch(() => null),
        ]);
        if (!mounted) return;
        loadSucceeded = true;
        if (session) {
          useUiStore.getState().applyLayoutFromSession(session);
          useWorkspaceStore.getState().setRecentWorkspaces(session.recentWorkspaces ?? []);
        }

        const initialWorkspace = startupWorkspace || session?.lastWorkspace || null;
        if (initialWorkspace) {
          await useWorkspaceStore
            .getState()
            .openWorkspace(initialWorkspace, { skipPersist: true });
          if (!mounted) return;

          const shouldRestoreTabs =
            !startupWorkspace ||
            Boolean(session?.lastWorkspace && isSamePath(startupWorkspace, session.lastWorkspace));

          if (shouldRestoreTabs && session) {
            for (const p of session.openTabs ?? []) {
              if (!mounted) return;
              try {
                await useEditorStore.getState().openFile(p, initialWorkspace);
              } catch {
                // Skip missing file from previous session
              }
            }
            if (!mounted) return;
            if (session.activeTabPath) {
              await useEditorStore.getState().setActiveTab(session.activeTabPath);
            }
          }
        }
      } catch {
        // Do not mark hydrated on IPC/IO read failure, avoiding overwriting existing session.json with empty defaults
      } finally {
        if (mounted && loadSucceeded) {
          useWorkspaceStore.getState().markHydrated();
          sessionReadyRef.current = true;
          markSessionHydrated();
          const ui = useUiStore.getState();
          if (ui.autoCheckUpdates && !ui.powerSaveMode) {
            updateCheckTimer = window.setTimeout(() => {
              const latestUi = useUiStore.getState();
              if (latestUi.autoCheckUpdates && !latestUi.powerSaveMode) {
                void useUpdateStore.getState().checkForUpdates({ silent: true });
              }
            }, 4000);
          }
        }
      }
    };
    void init();
    return () => {
      mounted = false;
      if (updateCheckTimer !== null) {
        window.clearTimeout(updateCheckTimer);
      }
    };
  }, []);

  // Always reset & reload Git state whenever workspace rootPath changes
  useEffect(() => {
    void useGitStore.getState().syncWorkspace(rootPath);
  }, [rootPath]);

  // Keep OS window title & browser document title synced with active project
  useEffect(() => {
    const title = formatWindowTitle(rootPath, projectName);
    void backend.windowSetTitle(title).catch(() => {});
  }, [rootPath, projectName]);

  // Debounced session persistence
  useEffect(() => {
    if (!sessionReadyRef.current || !isSessionHydrated()) return;
    const timer = window.setTimeout(() => {
      void persistSessionNow();
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    rootPath,
    recentWorkspaces,
    tabs,
    activeTabPath,
    leftWidth,
    bottomHeight,
    leftOpen,
    leftTab,
    bottomOpen,
    bottomTab,
    markdownMode,
    htmlPreviewMode,
    previewCentered,
    theme,
    language,
    uiFontFamily,
    uiFontSize,
    editorFontFamily,
    editorFontSize,
    editorLineHeight,
    tabSize,
    wordWrap,
    showLineNumbers,
    highlightActiveLine,
    autoSaveOnBlur,
    autoSaveDelayMs,
    defaultEol,
    powerSaveMode,
    keybindings,
    autoCheckUpdates,
    updateMirrorPrefix,
    projectOpenMode,
    localChangesViewMode,
    skippedUpdateVersion,
  ]);

  // Subscribe to Rust filesystem watcher & git dirty events
  useFsSync();

  const startLeftDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    setDraggingLeft(true);
    document.body.classList.add("houxue-resizing-col");
    const startX = e.clientX;
    const startW = leftWidth;
    const onMove = (ev: PointerEvent) => {
      setLeftWidth(startW + (ev.clientX - startX));
    };
    const onUp = () => {
      setDraggingLeft(false);
      document.body.classList.remove("houxue-resizing-col");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", onUp);
  };

  const startBottomDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    setDraggingBottom(true);
    document.body.classList.add("houxue-resizing-row");
    const startY = e.clientY;
    const startH = bottomHeight;
    const onMove = (ev: PointerEvent) => {
      setBottomHeight(startH - (ev.clientY - startY));
    };
    const onUp = () => {
      setDraggingBottom(false);
      document.body.classList.remove("houxue-resizing-row");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", onUp);
  };

  return (
    <div
      className="houxue-app-shell h-[100dvh] w-screen flex flex-col bg-chrome text-ink overflow-hidden border border-subtle"
      style={
        keyboardInset > 0
          ? {
              paddingBottom: `calc(${keyboardInset}px + env(safe-area-inset-bottom))`,
            }
          : undefined
      }
    >
      {/* Web Demo 沙盒提示条（仅 VITE_WEB_DEMO=true 构建时渲染） */}
      {import.meta.env.VITE_WEB_DEMO === "true" && <WebDemoBanner />}

      {isMobileShell ? (
        <MobileShell orientation={mobileLayout} keyboardInset={keyboardInset} />
      ) : (
        <>
          {/* 区域 1：自定义标题栏 + 经典菜单栏 (28px) */}
          <TitleMenuBar />

          {/* 区域 2：面包屑 + Git 微胶囊工具栏 (28px)，Zen 模式隐藏 */}
          {!zenMode && (
            <div className="houxue-no-print">
              <BreadcrumbToolbar />
            </div>
          )}

          {/* 中间核心工作区 */}
          <div className="flex-1 min-h-0 flex overflow-hidden relative">
            {/* 区域 3：22px 竖排 Tool Window 条 */}
            {!zenMode && (
              <div className="houxue-no-print flex">
                <ToolWindowRail />
              </div>
            )}

            {/* 区域 4：左侧可折叠侧边栏（窄视口下降级为覆盖式抽屉） */}
            {!zenMode && leftOpen && (
              <>
                {isNarrow && (
                  <div
                    onPointerDown={() => setLeftOpen(false)}
                    className="houxue-no-print absolute inset-0 z-30 bg-black/20"
                  />
                )}
                <aside
                  style={{
                    width: `${isNarrow ? Math.min(leftWidth, 320) : leftWidth}px`,
                  }}
                  className={`houxue-no-print h-full shrink-0 overflow-hidden ${
                    isNarrow
                      ? "absolute inset-y-0 left-0 z-40 bg-[#F2F2F2] shadow-lg"
                      : ""
                  }`}
                >
                  {leftTab === "project" ? <ProjectTree /> : <OutlinePanel />}
                </aside>
                {!isNarrow && (
                  <div
                    onPointerDown={startLeftDrag}
                    onDoubleClick={() => setLeftWidth(DEFAULT_LEFT_WIDTH)}
                    title={t("app.resizeSidebar")}
                    className={`houxue-no-print houxue-splitter-v ${draggingLeft ? "dragging" : ""}`}
                  />
                )}
              </>
            )}

            {/* 右侧主体：编辑器 + 底部可折叠面板 */}
            <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
              <EditorWorkspace />

              {!zenMode && bottomOpen && (
                <>
                  <div
                    onPointerDown={startBottomDrag}
                    onDoubleClick={() => setBottomHeight(DEFAULT_BOTTOM_HEIGHT)}
                    title={t("app.resizePanel")}
                    className={`houxue-no-print houxue-splitter-h ${draggingBottom ? "dragging" : ""}`}
                  />
                  <section
                    style={{ height: `${bottomHeight}px` }}
                    className="houxue-no-print w-full shrink-0 overflow-hidden border-t border-[#D1D1D1]"
                  >
                    <div className={bottomTab === "git" ? "h-full" : "hidden"}>
                      <GitPanel />
                    </div>
                    {terminalActivated && (
                      <div className={bottomTab === "terminal" ? "h-full" : "hidden"}>
                        <TerminalPanel key={rootPath ?? ""} />
                      </div>
                    )}
                  </section>
                </>
              )}
            </main>
          </div>

          {/* 区域 7a：底部工具窗口切换条 (22px) */}
          {!zenMode && (
            <div className="houxue-no-print">
              <BottomToolBar />
            </div>
          )}

          {/* 区域 7b：底部状态栏 (22px) */}
          <StatusBar />
        </>
      )}

      {/* 快捷弹窗与轻量提示 */}
      <QuickOpenModal />
      <GlobalSearchModal />
      <SettingsModal />
      <NewEntryModal />
      <LocalHistoryModal />
      <InvalidateCachesModal />
      <AboutModal />
      <UpdateModal />
      <GitNewTagModal />
      <GitDeleteTagModal />
      <GitNewBranchModal />
      <GitDeleteBranchModal />
      <GitMergeModal />
      <GitRebaseModal />
      <GitResetModal />
      <GitStashModal />
      <GitPushModal />
      <GitCloneModal />
      <NewWorkspaceModal />
      <OpenProjectModal />
      <WorkspacePickerModal />
      <ToastContainer />
      <ContextMenuHost />
    </div>
  );
}
