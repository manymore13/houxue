import { useEffect } from "react";
import { backend } from "../services/backend";
import { useEditorStore } from "../stores/editorStore";
import { useGitStore } from "../stores/gitStore";
import { useUiStore } from "../stores/uiStore";
import { useWorkspaceStore } from "../stores/workspaceStore";
import { changedSignatures, seedSignatures, watchableDirs } from "../utils/fsSync";

/**
 * Keeps the Project tree in sync with the real filesystem.
 *
 * Three layers, in the order an IDE relies on them:
 *  1. watcher events → refresh only the affected parent folders (cheap);
 *  2. watcher failure / window focus → full rescan, because events may have
 *     been dropped while the OS watcher was deaf or the window was in the
 *     background (a watcher *failure* also re-arms the backend watcher, since a
 *     deaf handle never reports again);
 *  3. low-frequency timestamp poll → catches missed events without re-reading
 *     every folder (a directory's mtime moves when entries are added/removed).
 */
const POLL_INTERVAL_MS = 6000;

export function useFsSync() {
  useEffect(() => {
    let unlistenFs: (() => void) | undefined;
    let unlistenGit: (() => void) | undefined;
    let indexRefreshTimer: number | null = null;
    let gitDirtyTimer: number | null = null;
    let rescanTimer: number | null = null;
    let pollTimer: number | null = null;
    let pollInFlight = false;
    let lastSignatures: Map<string, string> | null = null;

    const scheduleIndexRefresh = () => {
      const root = useWorkspaceStore.getState().rootPath;
      if (!root) return;
      if (indexRefreshTimer) window.clearTimeout(indexRefreshTimer);
      indexRefreshTimer = window.setTimeout(() => {
        void backend.refreshWorkspaceIndex(root).catch(() => {});
      }, 1200);
    };

    const reloadOpenTabs = () => {
      const paths = useEditorStore.getState().tabs.map((tab) => tab.path);
      if (paths.length > 0) {
        void useEditorStore.getState().reloadFromDiskIfClean(paths);
      }
    };

    const refreshGitWorkspace = () => {
      const root = useWorkspaceStore.getState().rootPath;
      if (!root) return;
      const git = useGitStore.getState();
      void git.refreshStatus(root);
      void git.refreshBranches(root);
      void git.refreshTags(root);
      if (git.isRepo && (git.subTab === "log" || git.commits.length > 0)) {
        void git.loadLog(root, true, { preserveSelection: true });
      }
    };

    const rescan = () => {
      void useWorkspaceStore.getState().refreshExpandedDirs();
      reloadOpenTabs();
      refreshGitWorkspace();
      useUiStore.getState().bumpHtmlPreviewVersion();
      scheduleIndexRefresh();
      lastSignatures = null;
    };

    void backend
      .onFsChanged((ev) => {
        if (useUiStore.getState().powerSaveMode) return;
        if (ev.rescan) {
          // The watcher itself failed (usually a Windows buffer overflow). The
          // OS handle may be permanently deaf, so debounce re-arming + rescan
          // so bulk checkouts don't trigger repeated back-to-back rebuilds.
          if (rescanTimer) window.clearTimeout(rescanTimer);
          rescanTimer = window.setTimeout(() => {
            rescanTimer = null;
            const root = useWorkspaceStore.getState().rootPath;
            if (root) {
              void backend.watchWorkspace(root).catch(() => {});
            }
            rescan();
          }, 350);
          return;
        }
        // Minimal refresh: only the folders that can have changed visually.
        void useWorkspaceStore.getState().applyFsEvents(ev.paths);
        void useEditorStore.getState().reloadFromDiskIfClean(ev.paths);
        useUiStore.getState().bumpHtmlPreviewVersion();
        scheduleIndexRefresh();
      })
      .then((fn) => {
        unlistenFs = fn;
      });

    void backend
      .onGitDirty(() => {
        if (useUiStore.getState().powerSaveMode) return;
        if (gitDirtyTimer) window.clearTimeout(gitDirtyTimer);
        gitDirtyTimer = window.setTimeout(() => {
          gitDirtyTimer = null;
          if (useUiStore.getState().powerSaveMode) return;
          if (useGitStore.getState().busyAction) return;
          refreshGitWorkspace();
        }, 250);
      })
      .then((fn) => {
        unlistenGit = fn;
      });

    const poll = async () => {
      if (pollInFlight) return;
      if (useUiStore.getState().powerSaveMode) return;
      if (document.visibilityState !== "visible") return;
      const { rootPath, expandedDirs } = useWorkspaceStore.getState();
      if (!rootPath) return;

      const dirs = watchableDirs(rootPath, expandedDirs);
      if (dirs.length === 0) return;

      pollInFlight = true;
      try {
        const signatures = await backend.dirSignatures(dirs);
        if (!lastSignatures) {
          // First pass only seeds the baseline — no spurious refresh on startup.
          lastSignatures = seedSignatures(signatures);
          return;
        }
        const changed = changedSignatures(lastSignatures, signatures);
        lastSignatures = seedSignatures(signatures);
        if (changed.length > 0) {
          await useWorkspaceStore.getState().refreshDirs(changed);
        }
      } catch {
        // Transient failures are fine: the next tick retries.
      } finally {
        pollInFlight = false;
      }
    };

    pollTimer = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
    void poll();

    // Switching back to the app is the cheapest moment to revalidate: whatever
    // the watcher missed while we were in the background gets picked up here.
    const onFocus = () => {
      if (useUiStore.getState().powerSaveMode) return;
      rescan();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") onFocus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      if (indexRefreshTimer) window.clearTimeout(indexRefreshTimer);
      if (gitDirtyTimer) window.clearTimeout(gitDirtyTimer);
      if (rescanTimer) window.clearTimeout(rescanTimer);
      if (pollTimer) window.clearInterval(pollTimer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      unlistenFs?.();
      unlistenGit?.();
    };
  }, []);
}
