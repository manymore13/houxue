import { useEffect } from "react";
import { backend } from "../services/backend";
import { useEditorStore } from "../stores/editorStore";
import { useGitStore } from "../stores/gitStore";
import { useUiStore } from "../stores/uiStore";
import { useWorkspaceStore } from "../stores/workspaceStore";

export function useGlobalShortcuts() {
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;

      // Escape: close all modals, menus, popups, and dialogs globally
      if (e.key === "Escape") {
        const ui = useUiStore.getState();
        if (ui.quickOpenVisible) ui.setQuickOpenVisible(false);
        if (ui.globalSearchVisible) ui.setGlobalSearchVisible(false);
        window.dispatchEvent(new CustomEvent("ider:escape"));
        return;
      }

      // Ctrl+Tab / Ctrl+Shift+Tab & Ctrl+PageDown / Ctrl+PageUp: switch tabs
      if (ctrl && !e.altKey && (e.key === "Tab" || e.key === "PageDown" || e.key === "PageUp")) {
        const { tabs, activeTabPath, setActiveTab } = useEditorStore.getState();
        if (tabs.length > 1) {
          e.preventDefault();
          const idx = tabs.findIndex((t) => t.path === activeTabPath);
          const forward = e.key === "PageDown" || (e.key === "Tab" && !e.shiftKey);
          const nextIdx =
            idx < 0
              ? 0
              : (idx + (forward ? 1 : -1) + tabs.length) % tabs.length;
          await setActiveTab(tabs[nextIdx].path);
          return;
        }
      }

      // Alt+1: Project, Alt+2: Outline, Alt+9: Git, Alt+F12: Terminal
      if (e.altKey && !ctrl && !e.shiftKey) {
        if (e.key === "1") {
          e.preventDefault();
          useUiStore.getState().toggleLeftTab("project");
          return;
        }
        if (e.key === "2") {
          e.preventDefault();
          useUiStore.getState().toggleLeftTab("outline");
          return;
        }
        if (e.key === "9") {
          e.preventDefault();
          useUiStore.getState().toggleBottomTab("git");
          return;
        }
        if (e.key === "F12") {
          e.preventDefault();
          useUiStore.getState().toggleBottomTab("terminal");
          return;
        }
      }

      // Ctrl+Shift+Enter: Zen Mode
      if (ctrl && e.shiftKey && e.key === "Enter") {
        e.preventDefault();
        useUiStore.getState().toggleZenMode();
        return;
      }

      // Ctrl+Shift+F: Global Search
      if (ctrl && e.shiftKey && (e.key === "F" || e.key === "f")) {
        e.preventDefault();
        useUiStore.getState().setGlobalSearchVisible(true);
        return;
      }

      // Ctrl+P: Quick Open
      if (ctrl && !e.shiftKey && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        useUiStore.getState().setQuickOpenVisible(true);
        return;
      }

      // Ctrl+K: Open Git & focus Commit box
      if (ctrl && !e.shiftKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        useUiStore.getState().openGitAndFocusCommit();
        return;
      }

      // Ctrl+S: Immediate Save
      if (ctrl && !e.shiftKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        const active = useEditorStore.getState().activeTabPath;
        if (active) {
          await useEditorStore.getState().saveTab(active);
          useUiStore.getState().setStatusMessage(`Saved · ${new Date().toTimeString().slice(0, 8)}`);
        }
        return;
      }

      // Ctrl+W: Close active tab
      if (ctrl && !e.shiftKey && (e.key === "w" || e.key === "W")) {
        e.preventDefault();
        const active = useEditorStore.getState().activeTabPath;
        if (active) {
          await useEditorStore.getState().closeTab(active);
        }
        return;
      }

      // Ctrl+O: Open Workspace Folder
      if (ctrl && !e.shiftKey && (e.key === "o" || e.key === "O")) {
        e.preventDefault();
        const chosen = await backend.pickFolder();
        if (chosen) {
          await useEditorStore.getState().saveAllDirty();
          useEditorStore.getState().clearTabs();
          await useWorkspaceStore.getState().openWorkspace(chosen);
          await useGitStore.getState().refreshStatus(chosen);
          await useGitStore.getState().loadLog(chosen, true);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
