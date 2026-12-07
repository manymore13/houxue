import { create } from "zustand";
import type {
  BranchInfo,
  CommitEntry,
  CommitFileEntry,
  DiffViewMode,
  GitDiffPayload,
  GitFileEntry,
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
  subTab: GitSubTab;
  diffMode: DiffViewMode;
  selectedChange: GitFileEntry | null;
  selectedDiff: GitDiffPayload | null;
  diffLoading: boolean;

  commits: CommitEntry[];
  logHasMore: boolean;
  logFilter: string;
  selectedCommit: CommitEntry | null;
  commitFiles: CommitFileEntry[];
  selectedCommitFile: CommitFileEntry | null;

  busyAction: string | null;

  setSubTab: (tab: GitSubTab) => void;
  setDiffMode: (mode: DiffViewMode) => void;
  setLogFilter: (filter: string) => void;

  refreshStatus: (root: string | null) => Promise<void>;
  refreshBranches: (root: string | null) => Promise<void>;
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
  initRepo: (root: string) => Promise<void>;

  getPathStatus: (relPath: string) => GitFileEntry | undefined;
}

const LOG_PAGE_SIZE = 50;

export const useGitStore = create<GitState>((set, get) => ({
  isRepo: true,
  branch: "main",
  ahead: 0,
  behind: 0,
  staged: [],
  unstaged: [],
  branches: [],
  subTab: "changes",
  diffMode: "unified",
  selectedChange: null,
  selectedDiff: null,
  diffLoading: false,

  commits: [],
  logHasMore: true,
  logFilter: "",
  selectedCommit: null,
  commitFiles: [],
  selectedCommitFile: null,
  busyAction: null,

  setSubTab: (tab) => set({ subTab: tab }),
  setDiffMode: (mode) => set({ diffMode: mode }),
  setLogFilter: (filter) => set({ logFilter: filter }),

  refreshStatus: async (root) => {
    if (!root) return;
    try {
      const status = await backend.gitStatus(root);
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
      set({ isRepo: false, staged: [], unstaged: [] });
    }
  },

  refreshBranches: async (root) => {
    if (!root) return;
    try {
      const branches = await backend.gitBranches(root);
      set({ branches });
    } catch {
      set({ branches: [] });
    }
  },

  selectChangeFile: async (root, entry, silent = false) => {
    set(silent ? { selectedChange: entry } : { selectedChange: entry, diffLoading: true });
    try {
      const diff = await backend.gitDiffContent(root, entry.path, entry.staged);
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
    } catch {
      set({ selectedDiff: null, diffLoading: false });
    }
  },

  stageFiles: async (root, paths) => {
    if (paths.length === 0) return;
    await backend.gitStage(root, paths);
    await get().refreshStatus(root);
  },

  unstageFiles: async (root, paths) => {
    if (paths.length === 0) return;
    await backend.gitUnstage(root, paths);
    await get().refreshStatus(root);
  },

  rollbackFiles: async (root, tracked, untracked) => {
    await backend.gitRollback(root, tracked, untracked);
    await get().refreshStatus(root);
    useUiStore.getState().setStatusMessage("已还原所选变更");
  },

  commit: async (root, message, amend, pushAfter = false) => {
    const trimmed = message.trim();
    if (!trimmed) {
      useUiStore.getState().setStatusMessage("请输入 Commit 提交说明");
      return false;
    }
    set({ busyAction: "正在提交..." });
    try {
      const hash = await backend.gitCommit(root, trimmed, amend);
      await get().refreshStatus(root);
      await get().loadLog(root, true);
      if (pushAfter) {
        set({ busyAction: "正在推送..." });
        await backend.gitRemoteOp(root, "push");
        await get().refreshStatus(root);
        useUiStore.getState().setStatusMessage(`✓ 已提交并推送 · ${hash.slice(0, 7)}`);
      } else {
        useUiStore.getState().setStatusMessage(`✓ 已提交 · ${hash.slice(0, 7)}`);
      }
      set({ busyAction: null });
      return true;
    } catch (err) {
      set({ busyAction: null });
      useUiStore.getState().setStatusMessage(`Git 提交失败: ${String(err)}`);
      return false;
    }
  },

  loadLog: async (root, reset = false) => {
    const skip = reset ? 0 : get().commits.length;
    const filter = get().logFilter.trim() || undefined;
    try {
      const list = await backend.gitLog(root, skip, LOG_PAGE_SIZE, filter);
      const commits = reset ? list : [...get().commits, ...list];
      set({
        commits,
        logHasMore: list.length === LOG_PAGE_SIZE,
      });
      if (reset && list.length > 0 && get().subTab === "log") {
        await get().selectCommit(root, list[0]);
      }
    } catch {
      set({ commits: [], logHasMore: false });
    }
  },

  selectCommit: async (root, commit) => {
    set({ selectedCommit: commit, commitFiles: [], selectedCommitFile: null });
    try {
      const files = await backend.gitCommitFiles(root, commit.hash);
      const first = files[0] ?? null;
      set({ commitFiles: files, selectedCommitFile: first });
      if (first) {
        await get().selectCommitFile(root, first);
      } else {
        set({ selectedDiff: null });
      }
    } catch {
      set({ commitFiles: [], selectedDiff: null });
    }
  },

  selectCommitFile: async (root, file) => {
    const commit = get().selectedCommit;
    if (!commit) return;
    set({ selectedCommitFile: file, diffLoading: true });
    try {
      const diff = await backend.gitDiffContent(root, file.path, false, commit.hash);
      set({ selectedDiff: diff, diffLoading: false });
    } catch {
      set({ selectedDiff: null, diffLoading: false });
    }
  },

  checkoutBranch: async (root, branch) => {
    set({ busyAction: `正在切换到 ${branch}...` });
    try {
      await backend.gitCheckout(root, branch);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      await get().loadLog(root, true);
      useUiStore.getState().setStatusMessage(`已切换分支至 ${branch}`);
    } catch (err) {
      useUiStore.getState().setStatusMessage(`切换分支失败: ${String(err)}`);
    } finally {
      set({ busyAction: null });
    }
  },

  createBranch: async (root, name) => {
    if (!name.trim()) return;
    set({ busyAction: `正在创建分支 ${name}...` });
    try {
      await backend.gitCreateBranch(root, name.trim());
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      useUiStore.getState().setStatusMessage(`已创建并切换至 ${name.trim()}`);
    } catch (err) {
      useUiStore.getState().setStatusMessage(`新建分支失败: ${String(err)}`);
    } finally {
      set({ busyAction: null });
    }
  },

  remoteOp: async (root, op) => {
    const label = op === "fetch" ? "Fetch" : op === "pull" ? "Pull" : "Push";
    set({ busyAction: `正在执行 Git ${label}...` });
    try {
      await backend.gitRemoteOp(root, op);
      await get().refreshStatus(root);
      await get().loadLog(root, true);
      useUiStore.getState().setStatusMessage(`✓ Git ${label} 完成`);
    } catch (err) {
      useUiStore.getState().setStatusMessage(`Git ${label} 失败: ${String(err)}`);
    } finally {
      set({ busyAction: null });
    }
  },

  initRepo: async (root) => {
    await backend.gitInit(root);
    await get().refreshStatus(root);
    await get().refreshBranches(root);
    useUiStore.getState().setStatusMessage("✓ 已初始化 Git 仓库");
  },

  getPathStatus: (relPath) => {
    const norm = relPath.replace(/\\/g, "/");
    return (
      get().unstaged.find((f) => f.path.replace(/\\/g, "/") === norm) ??
      get().staged.find((f) => f.path.replace(/\\/g, "/") === norm)
    );
  },
}));
