import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useT } from "../../i18n";
import { usePlatform } from "../../hooks/usePlatform";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import {
  createInitialMobileNavState,
  getNavStackDepth,
  mobileNavReducer,
  resolveMobileBack,
} from "../../utils/mobileNav";
import { triggerHaptic } from "../../utils/haptics";
import type { MobilePane } from "../../types/models";
import { MobileEditorView } from "./MobileEditorView";
import { MobileFilesView } from "./MobileFilesView";
import { MobileGitView } from "./MobileGitView";
import {
  MobileBranchSheet,
  MobileNewNoteSheet,
  MobileOutlineSheet,
  MobileTabsSheet,
  MobileWorkspaceSheet,
} from "./MobileSheets";
import { MobileTabBar } from "./MobileTabBar";
import { MobileTerminalView } from "./MobileTerminalView";

interface MobileShellProps {
  orientation: "portrait" | "landscape";
  keyboardInset: number;
}

function hasAnyGlobalModalOpen(): boolean {
  const s = useUiStore.getState();
  return Boolean(
    s.quickOpenVisible ||
      s.globalSearchVisible ||
      s.settingsModalTab !== null ||
      s.newEntryModalMode !== null ||
      s.localHistoryVisible ||
      s.putLabelVisible ||
      s.invalidateCachesVisible ||
      s.aboutModalVisible ||
      s.updateModalVisible ||
      s.gitPushModalOpen ||
      s.gitCloneModalOpen ||
      s.newWorkspaceModalOpen ||
      s.workspacePickerOpen ||
      s.pendingOpenProject !== null ||
      s.gitNewTagTarget !== null ||
      s.gitDeleteTagName !== null ||
      s.gitNewBranchTarget !== null ||
      s.gitDeleteBranchTarget !== null ||
      s.gitMergeModalOpen ||
      s.gitRebaseModalOpen ||
      s.gitResetTarget !== null ||
      s.gitStashModalOpen,
  );
}

export function MobileShell({ orientation, keyboardInset }: MobileShellProps) {
  const t = useT();
  const { supportsTerminal } = usePlatform();
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const storeActivePane = useUiStore((s) => s.mobileActivePane);
  const setStoreActivePane = useUiStore((s) => s.setMobileActivePane);
  const zenMode = useUiStore((s) => s.zenMode);

  const [nav, dispatch] = useReducer(
    mobileNavReducer,
    storeActivePane,
    createInitialMobileNavState,
  );
  const [terminalActivated, setTerminalActivated] = useState(false);

  const navRef = useRef(nav);
  navRef.current = nav;
  const lastBackAtRef = useRef<number>(0);
  const edgeSwipeStartRef = useRef<{ x: number; y: number } | null>(null);

  // Keep reducer activePane synced with store (for external callers like openGitAndFocusCommit)
  useEffect(() => {
    if (storeActivePane !== navRef.current.activePane) {
      dispatch({ type: "setPane", pane: storeActivePane });
    }
  }, [storeActivePane]);

  // Reset per-workspace stacks when switching projects
  useEffect(() => {
    dispatch({ type: "resetWorkspace" });
  }, [rootPath]);

  // Lazy-mount Terminal only when user actually visits Terminal tab
  useEffect(() => {
    if (nav.activePane === "terminal" && supportsTerminal) {
      setTerminalActivated(true);
    } else if (nav.activePane === "terminal" && !supportsTerminal) {
      setStoreActivePane("git");
    }
  }, [nav.activePane, supportsTerminal, setStoreActivePane]);

  const selectPane = useCallback(
    (pane: MobilePane) => {
      dispatch({ type: "setPane", pane });
      setStoreActivePane(pane);
    },
    [setStoreActivePane],
  );

  // Unified back handler (Android back button / popstate / left-edge swipe right)
  const handleBack = useCallback((): boolean => {
    const res = resolveMobileBack(navRef.current, hasAnyGlobalModalOpen());
    if (res.kind === "close-sheet") {
      dispatch({ type: "closeSheet", id: res.sheetId });
      return true;
    }
    if (res.kind === "close-modal") {
      useUiStore.getState().closeAllModals();
      return true;
    }
    if (res.kind === "pop-files") {
      dispatch({ type: "popDir" });
      triggerHaptic("light");
      return true;
    }
    if (res.kind === "pop-git") {
      dispatch({ type: "popGit" });
      triggerHaptic("light");
      return true;
    }
    if (res.kind === "switch-to-editor") {
      selectPane("editor");
      triggerHaptic("light");
      return true;
    }

    // At root: double-back guard
    const now = Date.now();
    if (now - lastBackAtRef.current > 2000) {
      lastBackAtRef.current = now;
      useUiStore.getState().pushToast("info", t("mobile.backExitHint"));
      return true;
    }
    return false;
  }, [selectPane, t]);

  // Keep a browser history guard state whenever mobile nav depth > 0 so Android back pops cleanly
  const depth = getNavStackDepth(nav);
  const pushedGuardRef = useRef(false);

  useEffect(() => {
    if (depth > 0 && !pushedGuardRef.current) {
      try {
        window.history.pushState({ houxueMobileNav: true }, "");
        pushedGuardRef.current = true;
      } catch {
        // ignore history API errors in restricted environments
      }
    }
  }, [depth]);

  useEffect(() => {
    const onPopState = () => {
      pushedGuardRef.current = false;
      const handled = handleBack();
      if (handled && getNavStackDepth(navRef.current) > 0) {
        try {
          window.history.pushState({ houxueMobileNav: true }, "");
          pushedGuardRef.current = true;
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [handleBack]);

  const isSheetOpen = (id: string) => nav.sheetStack.includes(id);
  const openSheet = (id: string) => dispatch({ type: "openSheet", id });
  const closeSheet = (id: string) => dispatch({ type: "closeSheet", id });

  const showNav = !zenMode && keyboardInset === 0;
  const isLandscape = orientation === "landscape";

  return (
    <div
      className={`m-shell flex-1 min-h-0 flex ${
        isLandscape ? "flex-row" : "flex-col"
      } overflow-hidden relative`}
      onTouchStart={(e) => {
        const touch = e.touches[0];
        // Track left-edge swipe right gesture (starts within 24px of left screen edge)
        if (touch.clientX <= 24) {
          edgeSwipeStartRef.current = { x: touch.clientX, y: touch.clientY };
        } else {
          edgeSwipeStartRef.current = null;
        }
      }}
      onTouchEnd={(e) => {
        if (!edgeSwipeStartRef.current) return;
        const touch = e.changedTouches[0];
        const dx = touch.clientX - edgeSwipeStartRef.current.x;
        const dy = Math.abs(touch.clientY - edgeSwipeStartRef.current.y);
        edgeSwipeStartRef.current = null;
        if (dx > 65 && dy < 45) {
          handleBack();
        }
      }}
    >
      {/* Landscape: left vertical navigation rail */}
      {isLandscape && showNav && (
        <MobileTabBar
          activePane={nav.activePane}
          onSelectPane={selectPane}
          orientation="landscape"
        />
      )}

      {/* Main Content Area (keep panes mounted with CSS hidden to preserve scroll & CodeMirror state) */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden relative">
        <div
          className={
            nav.activePane === "files"
              ? "flex-1 min-h-0 flex flex-col overflow-hidden"
              : "hidden"
          }
        >
          <MobileFilesView
            filesStack={nav.filesStack}
            onPushDir={(dirPath) => dispatch({ type: "pushDir", dirPath })}
            onSetFilesStack={(stack) => dispatch({ type: "setFilesStack", stack })}
            onOpenEditor={() => selectPane("editor")}
            onOpenWorkspaceSheet={() => openSheet("workspace")}
            onOpenNewNoteSheet={() => openSheet("newNote")}
            orientation={orientation}
          />
        </div>

        <main
          className={
            nav.activePane === "editor"
              ? "flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
              : "hidden"
          }
        >
          <MobileEditorView
            keyboardInset={keyboardInset}
            orientation={orientation}
            onGoFiles={() => selectPane("files")}
            onOpenTabsSheet={() => openSheet("tabs")}
            onOpenOutlineSheet={() => openSheet("outline")}
            onOpenNewNoteSheet={() => openSheet("newNote")}
          />
        </main>

        <section
          className={
            nav.activePane === "git"
              ? "houxue-no-print flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
              : "hidden"
          }
        >
          <MobileGitView
            gitStack={nav.gitStack}
            onPushGit={(route) => dispatch({ type: "pushGit", route })}
            onPopGit={() => dispatch({ type: "popGit" })}
            onOpenBranchSheet={() => openSheet("branch")}
            onOpenEditor={() => selectPane("editor")}
            orientation={orientation}
          />
        </section>

        <section
          className={
            nav.activePane === "terminal"
              ? "houxue-no-print flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
              : "hidden"
          }
        >
          <MobileTerminalView rootPath={rootPath} activated={terminalActivated} />
        </section>
      </div>

      {/* Portrait: bottom navigation bar */}
      {!isLandscape && showNav && (
        <MobileTabBar
          activePane={nav.activePane}
          onSelectPane={selectPane}
          orientation="portrait"
        />
      )}

      {/* Shared Mobile Bottom Sheets */}
      <MobileTabsSheet open={isSheetOpen("tabs")} onClose={() => closeSheet("tabs")} />
      <MobileOutlineSheet open={isSheetOpen("outline")} onClose={() => closeSheet("outline")} />
      <MobileBranchSheet open={isSheetOpen("branch")} onClose={() => closeSheet("branch")} />
      <MobileWorkspaceSheet
        open={isSheetOpen("workspace")}
        onClose={() => closeSheet("workspace")}
      />
      <MobileNewNoteSheet
        open={isSheetOpen("newNote")}
        targetDir={
          (nav.filesStack.length > 0 ? nav.filesStack[nav.filesStack.length - 1] : rootPath) ?? ""
        }
        onClose={() => closeSheet("newNote")}
        onCreatedFile={() => selectPane("editor")}
      />
    </div>
  );
}
