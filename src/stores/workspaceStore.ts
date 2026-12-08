import { create } from "zustand";
import type { FileNode } from "../types/models";
import { backend } from "../services/backend";
import { persistSessionNow } from "../services/sessionPersistence";
import { useUiStore } from "./uiStore";

interface WorkspaceState {
  rootPath: string | null;
  projectName: string;
  recentWorkspaces: string[];
  expandedDirs: Record<string, boolean>;
  dirChildren: Record<string, FileNode[]>;
  selectedPath: string | null;
  loadingDirs: Record<string, boolean>;
  treeVersion: number;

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
  refreshExpandedDirs: () => Promise<void>;
  setSelectedPath: (path: string | null) => void;
  revealPathInTree: (targetPath: string) => Promise<void>;
}

export function extractBaseName(p: string): string {
  const clean = p.replace(/[\\/]+$/, "");
  const idx = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  rootPath: null,
  projectName: "Houxue",
  recentWorkspaces: [],
  expandedDirs: {},
  dirChildren: {},
  selectedPath: null,
  loadingDirs: {},
  treeVersion: 0,

  openWorkspace: async (path, opts) => {
    const cleanRoot = path.replace(/[\\/]+$/, "");
    const name = extractBaseName(cleanRoot);
    const prevRecent = get().recentWorkspaces.filter(
      (r) => r.toLowerCase() !== cleanRoot.toLowerCase(),
    );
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
        (r) => r.toLowerCase() !== path.toLowerCase(),
      ),
    }));
    void persistSessionNow();
  },

  toggleDir: async (dirPath) => {
    const { expandedDirs, dirChildren, rootPath } = get();
    if (!rootPath) return;
    const isExpanded = !!expandedDirs[dirPath];
    if (isExpanded) {
      set({ expandedDirs: { ...expandedDirs, [dirPath]: false } });
      return;
    }
    set({ expandedDirs: { ...expandedDirs, [dirPath]: true } });
    if (!dirChildren[dirPath]) {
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
    }
  },

  expandDir: async (dirPath) => {
    const { dirChildren, rootPath } = get();
    if (!rootPath) return;
    set((s) => ({ expandedDirs: { ...s.expandedDirs, [dirPath]: true } }));
    if (!dirChildren[dirPath]) {
      try {
        const children = await backend.readDir(dirPath, rootPath);
        set((s) => ({
          dirChildren: { ...s.dirChildren, [dirPath]: children },
        }));
      } catch (err) {
        useUiStore
          .getState()
          .pushToast("warning", `Failed to expand folder ${extractBaseName(dirPath)}: ${String(err)}`);
      }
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
      if (n.isDir) {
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

  setSelectedPath: (path) => set({ selectedPath: path }),

  revealPathInTree: async (targetPath) => {
    const { rootPath, expandDir } = get();
    if (!rootPath) return;
    const normRoot = rootPath.replace(/\//g, "\\");
    const normTarget = targetPath.replace(/\//g, "\\");
    if (!normTarget.toLowerCase().startsWith(normRoot.toLowerCase())) return;
    const rel = normTarget.slice(normRoot.length).replace(/^[\\]+/, "");
    const parts = rel.split("\\");
    let curr = normRoot;
    await expandDir(curr);
    for (let i = 0; i < parts.length - 1; i++) {
      curr = `${curr}\\${parts[i]}`;
      await expandDir(curr);
    }
    set({ selectedPath: normTarget });
  },
}));

if (import.meta.hot) {
  const prev = import.meta.hot.data?.workspaceSnapshot as
    | Pick<
        WorkspaceState,
        "rootPath" | "projectName" | "recentWorkspaces" | "expandedDirs" | "dirChildren" | "selectedPath"
      >
    | undefined;
  if (prev) {
    useWorkspaceStore.setState(prev);
  }
  import.meta.hot.dispose((data) => {
    const s = useWorkspaceStore.getState();
    data.workspaceSnapshot = {
      rootPath: s.rootPath,
      projectName: s.projectName,
      recentWorkspaces: s.recentWorkspaces,
      expandedDirs: s.expandedDirs,
      dirChildren: s.dirChildren,
      selectedPath: s.selectedPath,
    };
  });
}
