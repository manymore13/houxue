import { useEffect } from "react";
import { backend } from "../services/backend";
import { useEditorStore } from "../stores/editorStore";
import { useGitStore } from "../stores/gitStore";
import { useUiStore } from "../stores/uiStore";
import { useWorkspaceStore } from "../stores/workspaceStore";
import { requestOpenProject } from "../utils/openProject";
import { getActiveShortcut, matchesShortcut, type KeymapActionId } from "../utils/keymap";

export function useGlobalShortcuts() {
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;

      // Escape: close all modals, menus, popups, and dialogs globally
      if (e.key === "Escape") {
        useUiStore.getState().closeAllModals();
        window.dispatchEvent(new CustomEvent("houxue:escape"));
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

      const overrides = useUiStore.getState().keybindings;
      const hit = (id: KeymapActionId) =>
        matchesShortcut(e, getActiveShortcut(id, overrides));

      if (hit("settings")) {
        e.preventDefault();
        useUiStore.getState().setSettingsModalTab("appearance");
        return;
      }

      if (hit("reloadAll")) {
        e.preventDefault();
        const count = await useEditorStore.getState().reloadAllFromDisk();
        const root = useWorkspaceStore.getState().rootPath;
        if (root) {
          await useWorkspaceStore.getState().refreshExpandedDirs();
          await useGitStore.getState().refreshStatus(root);
        }
        useUiStore.getState().setStatusMessage(`Reloaded ${count} open file(s) from disk`);
        return;
      }

      if (hit("newFile")) {
        if (useWorkspaceStore.getState().rootPath) {
          e.preventDefault();
          useUiStore.getState().setNewEntryModalMode("file");
          return;
        }
      }

      if (hit("toggleProject")) {
        e.preventDefault();
        useUiStore.getState().toggleLeftTab("project");
        return;
      }

      if (hit("toggleOutline")) {
        e.preventDefault();
        useUiStore.getState().toggleLeftTab("outline");
        return;
      }

      if (hit("toggleGit")) {
        e.preventDefault();
        useUiStore.getState().toggleBottomTab("git");
        return;
      }

      if (hit("toggleTerminal")) {
        e.preventDefault();
        useUiStore.getState().toggleBottomTab("terminal");
        return;
      }

      if (hit("toggleZenMode")) {
        e.preventDefault();
        useUiStore.getState().toggleZenMode();
        return;
      }

      if (hit("globalSearch")) {
        e.preventDefault();
        useUiStore.getState().setGlobalSearchVisible(true);
        return;
      }

      if (hit("quickOpen")) {
        e.preventDefault();
        useUiStore.getState().setQuickOpenVisible(true);
        return;
      }

      if (hit("commit")) {
        e.preventDefault();
        useUiStore.getState().openGitAndFocusCommit();
        return;
      }

      if (hit("fetch")) {
        const root = useWorkspaceStore.getState().rootPath;
        const { isRepo, busyAction, remoteOp } = useGitStore.getState();
        if (root && isRepo && !busyAction) {
          e.preventDefault();
          void remoteOp(root, "fetch");
          return;
        }
      }

      if (hit("pull")) {
        const root = useWorkspaceStore.getState().rootPath;
        const { isRepo, busyAction, remoteOp } = useGitStore.getState();
        if (root && isRepo && !busyAction) {
          e.preventDefault();
          void remoteOp(root, "pull");
          return;
        }
      }

      if (hit("push")) {
        if (useWorkspaceStore.getState().rootPath && useGitStore.getState().isRepo) {
          e.preventDefault();
          useUiStore.getState().setGitPushModalOpen(true);
          return;
        }
      }

      if (hit("saveAll")) {
        e.preventDefault();
        await useEditorStore.getState().saveAllDirty();
        useUiStore.getState().setStatusMessage(`Saved all · ${new Date().toTimeString().slice(0, 8)}`);
        return;
      }

      if (hit("closeTab")) {
        e.preventDefault();
        const active = useEditorStore.getState().activeTabPath;
        if (active) {
          await useEditorStore.getState().closeTab(active);
        }
        return;
      }

      if (hit("openFolder")) {
        e.preventDefault();
        const chosen = await backend.pickFolder();
        if (chosen) {
          await requestOpenProject(chosen);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
