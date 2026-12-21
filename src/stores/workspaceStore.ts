import { create } from "zustand";
import type { FileNode } from "../types/models";
import { backend } from "../services/backend";
import { persistSessionNow } from "../services/sessionPersistence";
import { basename, isSamePath, joinPath, normalizePath, relativeTo } from "../utils/pathUtils";
import { isIgnoredDirName } from "../utils/fileIcons";
import { affectedParentDirs, visibleDirs } from "../utils/fsSync";
import { useUiStore } from "./uiStore";

interface WorkspaceState {
  rootPath: string | null;
  projectName: string;
  recentWorkspaces: string[];
  /** True only after App startup has hydrated session.json (or restored via HMR). */
  hydrated: boolean;
  expandedDirs: Record<string, boolean>;
  dirChildren: Record<string, FileNode[]>;
  selectedPath: string | null;
  loadingDirs: Record<string, boolean>;
  treeVersion: number;

  markHydrated: () => void;
  openWorkspace: (path: string, opts?: { skipPersist?: boolean }) => Promise<void>;
  closeWorkspace: () => Promise<void>;
  setRecentWorkspaces: (list: string[]) => void;
  clearRecentWorkspaces: () => void;
  removeRecentWorkspace: (path: string) => void;
  toggleDir: (dirPath: string) => Promise<void>;
  expandDir: (dirPath: string) => Promise<void>;
  collapseAllDirs: () => void;
  expandLoadedDirs: () => Promise<void>;
  refreshDir: (dirPath: string) => Promise<void>;
  refreshDirs: (dirs: string[]) => Promise<void>;
  refreshExpandedDirs: () => Promise<void>;
  /** Minimal refresh for a batch of watcher-reported changes. */
  applyFsEvents: (paths: string[]) => Promise<void>;
  setSelectedPath: (path: string | null) => void;
  revealPathInTree: (targetPath: string) => Promise<void>;
}

export function extractBaseName(p: string): string {
  return basename(p);
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  rootPath: null,
  projectName: "Houxue",
  recentWorkspaces: [],
  hydrated: false,
  expandedDirs: {},
  dirChildren: {},
  selectedPath: null,
  loadingDirs: {},
  treeVersion: 0,

  markHydrated: () => set({ hydrated: true }),

  openWorkspace: async (path, opts) => {
    const cleanRoot = normalizePath(path);
    const name = extractBaseName(cleanRoot);
    const prevRecent = get().recentWorkspaces.filter((r) => !isSamePath(r, cleanRoot));
    const recentWorkspaces = [cleanRoot, ...prevRecent].slice(0, 10);

    set({
      rootPath: cleanRoot,
      projectName: name || "Workspace",
      recentWorkspaces,
      expandedDirs: { [cleanRoot]: true },
      dirChildren: {},
      selectedPath: cleanRoot,
    });

    try {
      await backend.stopPreviewServer();
    } catch {
      // ignore
    }

    try {
      await backend.watchWorkspace(cleanRoot);
      const children = await backend.readDir(cleanRoot, cleanRoot);
      set((s) => ({
        dirChildren: { ...s.dirChildren, [cleanRoot]: children },
        treeVersion: s.treeVersion + 1,
      }));
      if (!opts?.skipPersist) {
        void persistSessionNow();
      }
      // Warm up Rust workspace file index in background for instant Ctrl+P
      void backend.refreshWorkspaceIndex(cleanRoot).catch(() => {});
    } catch (err) {
      useUiStore.getState().pushToast("error", `Failed to open folder: ${String(err)}`);
    }
  },

  closeWorkspace: async () => {
    try {
      await backend.unwatchWorkspace();
    } catch {
      // ignore
    }
    try {
      await backend.stopPreviewServer();
    } catch {
      // ignore
    }
    set((s) => ({
      rootPath: null,
      projectName: "Houxue",
      expandedDirs: {},
      dirChildren: {},
      selectedPath: null,
      loadingDirs: {},
      treeVersion: s.treeVersion + 1,
    }));
  },

  setRecentWorkspaces: (list) => set({ recentWorkspaces: list }),

  clearRecentWorkspaces: () => {
    set({ recentWorkspaces: [] });
    void persistSessionNow();
  },

  removeRecentWorkspace: (path) => {
    set((s) => ({
      recentWorkspaces: s.recentWorkspaces.filter(
        (r) => !isSamePath(r, path),
      ),
    }));
    void persistSessionNow();
  },

  toggleDir: async (dirPath) => {
    const { expandedDirs, rootPath } = get();
    if (!rootPath) return;
    const isExpanded = !!expandedDirs[dirPath];
    if (isExpanded) {
      set({ expandedDirs: { ...expandedDirs, [dirPath]: false } });
      return;
    }
    set({ expandedDirs: { ...expandedDirs, [dirPath]: true } });
    // Always revalidate on expand: the folder may have changed while collapsed
    // (an IDE behaves the same way — the cached listing is only a fallback).
    set((s) => ({ loadingDirs: { ...s.loadingDirs, [dirPath]: true } }));
    try {
      const children = await backend.readDir(dirPath, rootPath);
      set((s) => ({
        dirChildren: { ...s.dirChildren, [dirPath]: children },
        loadingDirs: { ...s.loadingDirs, [dirPath]: false },
      }));
    } catch (err) {
      set((s) => ({ loadingDirs: { ...s.loadingDirs, [dirPath]: false } }));
      useUiStore
        .getState()
        .pushToast("warning", `Failed to read folder ${extractBaseName(dirPath)}: ${String(err)}`);
    }
  },

  expandDir: async (dirPath) => {
    const { rootPath } = get();
    if (!rootPath) return;
    set((s) => ({ expandedDirs: { ...s.expandedDirs, [dirPath]: true } }));
    try {
      const children = await backend.readDir(dirPath, rootPath);
      set((s) => ({ dirChildren: { ...s.dirChildren, [dirPath]: children } }));
    } catch (err) {
      useUiStore
        .getState()
        .pushToast("warning", `Failed to expand folder ${extractBaseName(dirPath)}: ${String(err)}`);
    }
  },

  collapseAllDirs: () => {
    const { rootPath } = get();
    set({ expandedDirs: rootPath ? { [rootPath]: true } : {} });
  },

  expandLoadedDirs: async () => {
    const { rootPath, dirChildren, expandedDirs } = get();
    if (!rootPath) return;
    const nextExpanded = { ...expandedDirs, [rootPath]: true };
    const topNodes = dirChildren[rootPath] ?? [];
    for (const n of topNodes) {
      if (n.isDir && !isIgnoredDirName(n.name)) {
        nextExpanded[n.path] = true;
        if (!dirChildren[n.path]) {
          const sub = await backend.readDir(n.path, rootPath);
          set((s) => ({ dirChildren: { ...s.dirChildren, [n.path]: sub } }));
        }
      }
    }
    set({ expandedDirs: nextExpanded });
  },

  refreshDir: async (dirPath) => {
    const { rootPath } = get();
    if (!rootPath) return;
    try {
      const children = await backend.readDir(dirPath, rootPath);
      set((s) => ({
        dirChildren: { ...s.dirChildren, [dirPath]: children },
        treeVersion: s.treeVersion + 1,
      }));
    } catch {
      // ignore missing dir after delete
    }
  },

  refreshExpandedDirs: async () => {
    const { rootPath, expandedDirs } = get();
    if (!rootPath) return;
    const expandedList = Object.entries(expandedDirs)
      .filter(([, open]) => open)
      .map(([p]) => p);
    if (!expandedList.includes(rootPath)) expandedList.unshift(rootPath);

    const nextMap: Record<string, FileNode[]> = {};
    await Promise.all(
      expandedList.map(async (dir) => {
        try {
          nextMap[dir] = await backend.readDir(dir, rootPath);
        } catch {
          // Directory might have been deleted
        }
      }),
    );
    set((s) => ({
      dirChildren: { ...s.dirChildren, ...nextMap },
      treeVersion: s.treeVersion + 1,
    }));
  },

  refreshDirs: async (dirs) => {
    const { rootPath, dirChildren } = get();
    if (!rootPath) return;
    const targets = visibleDirs(dirs, rootPath, dirChildren);
    if (targets.length === 0) return;

    const nextMap: Record<string, FileNode[]> = {};
    const vanished: string[] = [];
    await Promise.all(
      targets.map(async (dir) => {
        try {
          nextMap[dir] = await backend.readDir(dir, rootPath);
        } catch {
          // Deleted (or temporarily unreadable): drop its stale listing so the
          // tree stops offering children of a folder that no longer exists.
          if (!isSamePath(dir, rootPath)) vanished.push(dir);
        }
      }),
    );

    set((s) => {
      const nextChildren: Record<string, FileNode[]> = { ...s.dirChildren, ...nextMap };
      let nextExpanded = s.expandedDirs;
      if (vanished.length > 0) {
        for (const dir of vanished) {
          delete nextChildren[dir];
        }
        nextExpanded = { ...s.expandedDirs };
        for (const dir of vanished) {
          delete nextExpanded[dir];
        }
      }
      return {
        dirChildren: nextChildren,
        expandedDirs: nextExpanded,
        treeVersion: s.treeVersion + 1,
      };
    });
  },

  applyFsEvents: async (paths) => {
    const { rootPath, refreshDirs } = get();
    if (!rootPath) return;
    const parents = affectedParentDirs(paths);
    // No reported paths (or paths directly under the root) ⇒ refresh the root.
    await refreshDirs(parents.length > 0 ? parents : [rootPath]);
  },

  setSelectedPath: (path) => set({ selectedPath: path }),

  revealPathInTree: async (targetPath) => {
    const { rootPath, expandDir } = get();
    if (!rootPath) return;
    const rel = relativeTo(rootPath, targetPath);
    if (rel === null) return;
    const parts = rel.split("/").filter(Boolean);
    let curr = normalizePath(rootPath);
    await expandDir(curr);
    for (let i = 0; i < parts.length - 1; i++) {
      curr = joinPath(curr, parts[i]);
      await expandDir(curr);
    }
    set({ selectedPath: normalizePath(targetPath) });
  },
}));

type WorkspaceHmrSnapshot = Pick<
  WorkspaceState,
  | "rootPath"
  | "projectName"
  | "recentWorkspaces"
  | "hydrated"
  | "expandedDirs"
  | "dirChildren"
  | "selectedPath"
>;

const WORKSPACE_HMR_KEY = "__HOUXUE_WORKSPACE_HMR__";

if (import.meta.hot) {
  const g = globalThis as Record<string, unknown>;
  const prev = (import.meta.hot.data?.workspaceSnapshot ??
    g[WORKSPACE_HMR_KEY]) as WorkspaceHmrSnapshot | undefined;
  if (prev) {
    useWorkspaceStore.setState(prev);
  }
  import.meta.hot.dispose((data) => {
    const s = useWorkspaceStore.getState();
    const snap: WorkspaceHmrSnapshot = {
      rootPath: s.rootPath,
      projectName: s.projectName,
      recentWorkspaces: s.recentWorkspaces,
      hydrated: s.hydrated,
      expandedDirs: s.expandedDirs,
      dirChildren: s.dirChildren,
      selectedPath: s.selectedPath,
    };
    data.workspaceSnapshot = snap;
    g[WORKSPACE_HMR_KEY] = snap;
  });
}
