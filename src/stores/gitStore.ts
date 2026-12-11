import { create } from "zustand";
import type {
  BranchInfo,
  CommitEntry,
  CommitFileEntry,
  DiffViewMode,
  GitDiffPayload,
  GitFileEntry,
  GitPushTagMode,
  GitSubTab,
} from "../types/models";
import { backend } from "../services/backend";
import { useUiStore } from "./uiStore";

interface GitState {
  isRepo: boolean;
  branch: string;
  ahead: number;
  behind: number;
  staged: GitFileEntry[];
  unstaged: GitFileEntry[];
  branches: BranchInfo[];
  tags: string[];
  subTab: GitSubTab;
  diffMode: DiffViewMode;
  selectedChange: GitFileEntry | null;
  selectedDiff: GitDiffPayload | null;
  diffLoading: boolean;

  commits: CommitEntry[];
  logHasMore: boolean;
  logFilter: string;
  logBranch: string | null;
  selectedCommit: CommitEntry | null;
  commitFiles: CommitFileEntry[];
  commitBranches: string[];
  selectedCommitFile: CommitFileEntry | null;

  busyAction: string | null;

  setSubTab: (tab: GitSubTab) => void;
  setDiffMode: (mode: DiffViewMode) => void;
  setLogFilter: (filter: string) => void;
  setLogBranch: (root: string | null, branch: string | null) => Promise<void>;
  syncWorkspace: (root: string | null) => Promise<void>;

  refreshStatus: (root: string | null) => Promise<void>;
  refreshBranches: (root: string | null) => Promise<void>;
  refreshTags: (root: string | null) => Promise<void>;
  selectChangeFile: (root: string, entry: GitFileEntry, silent?: boolean) => Promise<void>;
  stageFiles: (root: string, paths: string[]) => Promise<void>;
  unstageFiles: (root: string, paths: string[]) => Promise<void>;
  rollbackFiles: (root: string, tracked: string[], untracked: string[]) => Promise<void>;
  commit: (root: string, message: string, amend: boolean, pushAfter?: boolean) => Promise<boolean>;
  loadLog: (root: string, reset?: boolean) => Promise<void>;
  selectCommit: (root: string, commit: CommitEntry) => Promise<void>;
  selectCommitFile: (root: string, file: CommitFileEntry) => Promise<void>;
  checkoutBranch: (root: string, branch: string) => Promise<void>;
  createBranch: (root: string, name: string) => Promise<void>;
  remoteOp: (root: string, op: "fetch" | "pull" | "push") => Promise<void>;
  createTag: (
    root: string,
    name: string,
    target?: string,
    message?: string,
    force?: boolean,
  ) => Promise<boolean>;
  deleteTag: (root: string, name: string, deleteRemote?: boolean) => Promise<boolean>;
  pushTag: (root: string, name: string) => Promise<boolean>;
  pushWithOptions: (root: string, pushTags: GitPushTagMode, force: boolean) => Promise<boolean>;
  initRepo: (root: string) => Promise<void>;

  getPathStatus: (relPath: string) => GitFileEntry | undefined;
}

const LOG_PAGE_SIZE = 50;
let workspaceSyncSeq = 0;

export const useGitStore = create<GitState>((set, get) => ({
  isRepo: true,
  branch: "main",
  ahead: 0,
  behind: 0,
  staged: [],
  unstaged: [],
  branches: [],
  tags: [],
  subTab: "changes",
  diffMode: "unified",
  selectedChange: null,
  selectedDiff: null,
  diffLoading: false,

  commits: [],
  logHasMore: true,
  logFilter: "",
  logBranch: null,
  selectedCommit: null,
  commitFiles: [],
  commitBranches: [],
  selectedCommitFile: null,
  busyAction: null,

  setSubTab: (tab) => set({ subTab: tab }),
  setDiffMode: (mode) => set({ diffMode: mode }),
  setLogFilter: (filter) => set({ logFilter: filter }),
  setLogBranch: async (root, branch) => {
    set({ logBranch: branch });
    if (root) {
      await get().loadLog(root, true);
    }
  },

  syncWorkspace: async (root) => {
    const seq = ++workspaceSyncSeq;
    set({
      isRepo: Boolean(root),
      branch: "",
      ahead: 0,
      behind: 0,
      staged: [],
      unstaged: [],
      branches: [],
      tags: [],
      selectedChange: null,
      selectedDiff: null,
      diffLoading: false,
      commits: [],
      logHasMore: true,
      logFilter: "",
      logBranch: null,
      selectedCommit: null,
      commitFiles: [],
      commitBranches: [],
      selectedCommitFile: null,
      busyAction: null,
    });
    if (!root) return;

    await Promise.all([
      get().refreshStatus(root),
      get().refreshBranches(root),
      get().refreshTags(root),
    ]);
    if (seq !== workspaceSyncSeq) return;
    await get().loadLog(root, true);
  },

  refreshStatus: async (root) => {
    if (!root) return;
    const seq = workspaceSyncSeq;
    try {
      const status = await backend.gitStatus(root);
      if (seq !== workspaceSyncSeq) return;
      const prevSelected = get().selectedChange;
      const all = [...status.staged, ...status.unstaged];
      const stillExists = prevSelected
        ? all.find((f) => f.path === prevSelected.path && f.staged === prevSelected.staged) ??
          all.find((f) => f.path === prevSelected.path)
        : null;
      const nextSelected = stillExists ?? status.unstaged[0] ?? status.staged[0] ?? null;

      set({
        isRepo: status.isRepo,
        branch: status.branch,
        ahead: status.ahead,
        behind: status.behind,
        staged: status.staged,
        unstaged: status.unstaged,
        selectedChange: nextSelected,
      });

      const sameFile = Boolean(
        prevSelected &&
          nextSelected &&
          prevSelected.path === nextSelected.path &&
          prevSelected.staged === nextSelected.staged,
      );

      if (status.isRepo && nextSelected && get().subTab === "changes") {
        await get().selectChangeFile(root, nextSelected, sameFile);
      } else if (!nextSelected && get().subTab === "changes") {
        set({ selectedDiff: null });
      }
    } catch {
      if (seq !== workspaceSyncSeq) return;
      set({ isRepo: false, branch: "", ahead: 0, behind: 0, staged: [], unstaged: [], selectedChange: null, selectedDiff: null });
    }
  },

  refreshBranches: async (root) => {
    if (!root) return;
    const seq = workspaceSyncSeq;
    try {
      const branches = await backend.gitBranches(root);
      if (seq !== workspaceSyncSeq) return;
      set({ branches });
    } catch {
      if (seq !== workspaceSyncSeq) return;
      set({ branches: [] });
    }
  },

  refreshTags: async (root) => {
    if (!root) return;
    const seq = workspaceSyncSeq;
    try {
      const tags = await backend.gitTags(root);
      if (seq !== workspaceSyncSeq) return;
      set({ tags });
    } catch {
      if (seq !== workspaceSyncSeq) return;
      set({ tags: [] });
    }
  },

  selectChangeFile: async (root, entry, silent = false) => {
    const seq = workspaceSyncSeq;
    set(silent ? { selectedChange: entry } : { selectedChange: entry, diffLoading: true });
    try {
      const diff = await backend.gitDiffContent(root, entry.path, entry.staged);
      if (seq !== workspaceSyncSeq) return;
      const prev = get().selectedDiff;
      const unchanged =
        prev !== null &&
        prev.path === diff.path &&
        prev.status === diff.status &&
        prev.isImage === diff.isImage &&
        prev.isLarge === diff.isLarge &&
        prev.oldText === diff.oldText &&
        prev.newText === diff.newText &&
        prev.oldImageUrl === diff.oldImageUrl &&
        prev.newImageUrl === diff.newImageUrl;
      if (unchanged) {
        if (get().diffLoading) set({ diffLoading: false });
        return;
      }
      set({ selectedDiff: diff, diffLoading: false });
    } catch (err) {
      if (seq !== workspaceSyncSeq) return;
      set({ selectedDiff: null, diffLoading: false });
      useUiStore.getState().pushToast("warning", `Failed to load diff (${entry.name}): ${String(err)}`);
    }
  },

  stageFiles: async (root, paths) => {
    if (paths.length === 0) return;
    try {
      await backend.gitStage(root, paths);
      await get().refreshStatus(root);
    } catch (err) {
      useUiStore.getState().pushToast("error", `Git Stage failed: ${String(err)}`);
    }
  },

  unstageFiles: async (root, paths) => {
    if (paths.length === 0) return;
    try {
      await backend.gitUnstage(root, paths);
      await get().refreshStatus(root);
    } catch (err) {
      useUiStore.getState().pushToast("error", `Git Unstage failed: ${String(err)}`);
    }
  },

  rollbackFiles: async (root, tracked, untracked) => {
    try {
      await backend.gitRollback(root, tracked, untracked);
      await get().refreshStatus(root);
      useUiStore.getState().pushToast("success", "Rolled back selected changes");
    } catch (err) {
      useUiStore.getState().pushToast("error", `Git Rollback failed: ${String(err)}`);
    }
  },

  commit: async (root, message, amend, pushAfter = false) => {
    const trimmed = message.trim();
    if (!trimmed) {
      useUiStore.getState().setStatusMessage("Enter a commit message");
      return false;
    }
    set({ busyAction: "Committing..." });
    try {
      const hash = await backend.gitCommit(root, trimmed, amend);
      await get().refreshStatus(root);
      await get().loadLog(root, true);
      set({ busyAction: null });
      useUiStore.getState().setStatusMessage(`Committed · ${hash.slice(0, 7)}`);
      if (pushAfter) {
        useUiStore.getState().setGitPushModalOpen(true);
      }
      return true;
    } catch (err) {
      set({ busyAction: null });
      useUiStore.getState().pushToast("error", `Git Commit failed: ${String(err)}`);
      return false;
    }
  },

  loadLog: async (root, reset = false) => {
    const seq = workspaceSyncSeq;
    const skip = reset ? 0 : get().commits.length;
    const filter = get().logFilter.trim() || undefined;
    const branch = get().logBranch?.trim() || undefined;
    try {
      const list = await backend.gitLog(root, skip, LOG_PAGE_SIZE, filter, branch);
      if (seq !== workspaceSyncSeq) return;
      const commits = reset ? list : [...get().commits, ...list];
      set({
        commits,
        logHasMore: list.length === LOG_PAGE_SIZE,
      });
      if (reset && list.length > 0 && get().subTab === "log") {
        await get().selectCommit(root, list[0]);
      } else if (reset && list.length === 0) {
        set({ selectedCommit: null, commitFiles: [], commitBranches: [], selectedCommitFile: null, selectedDiff: null });
      }
    } catch (err) {
      if (seq !== workspaceSyncSeq) return;
      set({ commits: [], logHasMore: false });
      // A non-repository (or a repository without commits) is not an error; the
      // backend already reports those as an empty list. Anything that reaches
      // here while the workspace *is* a repository must not look like "no
      // commits".
      if (get().isRepo) {
        useUiStore
          .getState()
          .pushToast("warning", `Failed to load Git log: ${String(err)}`);
      }
    }
  },

  selectCommit: async (root, commit) => {
    const seq = workspaceSyncSeq;
    set({ selectedCommit: commit, commitFiles: [], commitBranches: [], selectedCommitFile: null });
    try {
      const [files, commitBranches] = await Promise.all([
        backend.gitCommitFiles(root, commit.hash),
        backend.gitCommitBranches(root, commit.hash).catch(() => [] as string[]),
      ]);
      if (seq !== workspaceSyncSeq) return;
      const first = files[0] ?? null;
      set({ commitFiles: files, commitBranches, selectedCommitFile: first });
      if (first) {
        await get().selectCommitFile(root, first);
      } else {
        set({ selectedDiff: null });
      }
    } catch {
      if (seq !== workspaceSyncSeq) return;
      set({ commitFiles: [], commitBranches: [], selectedDiff: null });
    }
  },

  selectCommitFile: async (root, file) => {
    const seq = workspaceSyncSeq;
    const commit = get().selectedCommit;
    if (!commit) return;
    set({ selectedCommitFile: file, diffLoading: true });
    try {
      const diff = await backend.gitDiffContent(root, file.path, false, commit.hash);
      if (seq !== workspaceSyncSeq) return;
      set({ selectedDiff: diff, diffLoading: false });
    } catch {
      if (seq !== workspaceSyncSeq) return;
      set({ selectedDiff: null, diffLoading: false });
    }
  },

  checkoutBranch: async (root, branch) => {
    set({ busyAction: `Switching to ${branch}...` });
    try {
      await backend.gitCheckout(root, branch);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      await get().loadLog(root, true);
      useUiStore.getState().setStatusMessage(`Checked out branch ${branch}`);
    } catch (err) {
      useUiStore.getState().pushToast("error", `Checkout failed: ${String(err)}`);
    } finally {
      set({ busyAction: null });
    }
  },

  createBranch: async (root, name) => {
    if (!name.trim()) return;
    set({ busyAction: `Creating branch ${name}...` });
    try {
      await backend.gitCreateBranch(root, name.trim());
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      useUiStore.getState().pushToast("success", `Created and switched to ${name.trim()}`);
    } catch (err) {
      useUiStore.getState().pushToast("error", `Create branch failed: ${String(err)}`);
    } finally {
      set({ busyAction: null });
    }
  },

  remoteOp: async (root, op) => {
    const label = op === "fetch" ? "Fetch" : op === "pull" ? "Pull" : "Push";
    set({ busyAction: `Running Git ${label}...` });
    try {
      await backend.gitRemoteOp(root, op);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      await get().refreshTags(root);
      await get().loadLog(root, true);
      useUiStore.getState().pushToast("success", `Git ${label} completed`);
    } catch (err) {
      useUiStore.getState().pushToast("error", `Git ${label} failed: ${String(err)}`);
    } finally {
      set({ busyAction: null });
    }
  },

  createTag: async (root, name, target, message, force = false) => {
    const clean = name.trim();
    if (!clean) return false;
    set({ busyAction: `Creating tag ${clean}...` });
    try {
      await backend.gitCreateTag(root, clean, target, message, force);
      await get().refreshTags(root);
      await get().loadLog(root, true);
      useUiStore.getState().pushToast("success", `Created tag '${clean}'`);
      return true;
    } catch (err) {
      useUiStore.getState().pushToast("error", `Create tag failed: ${String(err)}`);
      return false;
    } finally {
      set({ busyAction: null });
    }
  },

  deleteTag: async (root, name, deleteRemote = false) => {
    const clean = name.trim();
    if (!clean) return false;
    set({ busyAction: `Deleting tag ${clean}...` });
    try {
      await backend.gitDeleteTag(root, clean, deleteRemote);
      if (get().logBranch === clean) {
        set({ logBranch: null });
      }
      await get().refreshTags(root);
      await get().loadLog(root, true);
      useUiStore
        .getState()
        .pushToast(
          "success",
          deleteRemote ? `Deleted tag '${clean}' (local & remote)` : `Deleted local tag '${clean}'`,
        );
      return true;
    } catch (err) {
      useUiStore.getState().pushToast("error", `Delete tag failed: ${String(err)}`);
      return false;
    } finally {
      set({ busyAction: null });
    }
  },

  pushTag: async (root, name) => {
    const clean = name.trim();
    if (!clean) return false;
    set({ busyAction: `Pushing tag ${clean}...` });
    try {
      await backend.gitPushTag(root, clean);
      useUiStore.getState().pushToast("success", `Pushed tag '${clean}'`);
      return true;
    } catch (err) {
      useUiStore.getState().pushToast("error", `Push tag failed: ${String(err)}`);
      return false;
    } finally {
      set({ busyAction: null });
    }
  },

  pushWithOptions: async (root, pushTags, force) => {
    const label = force ? "Force Push" : "Push";
    set({ busyAction: `Running Git ${label}...` });
    try {
      await backend.gitPush(root, pushTags, force);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      await get().refreshTags(root);
      await get().loadLog(root, true);
      const tagSuffix =
        pushTags === "all"
          ? " (with all tags)"
          : pushTags === "current"
            ? " (with current branch tags)"
            : "";
      useUiStore.getState().pushToast("success", `Git ${label}${tagSuffix} completed`);
      return true;
    } catch (err) {
      useUiStore.getState().pushToast("error", `Git ${label} failed: ${String(err)}`);
      return false;
    } finally {
      set({ busyAction: null });
    }
  },

  initRepo: async (root) => {
    try {
      await backend.gitInit(root);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      useUiStore.getState().pushToast("success", "Initialized Git repository");
    } catch (err) {
      useUiStore.getState().pushToast("error", `Failed to initialize Git repository: ${String(err)}`);
    }
  },

  getPathStatus: (relPath) => {
    const norm = relPath.replace(/\\/g, "/");
    return (
      get().unstaged.find((f) => f.path.replace(/\\/g, "/") === norm) ??
      get().staged.find((f) => f.path.replace(/\\/g, "/") === norm)
    );
  },
}));
