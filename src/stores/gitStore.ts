import { create } from "zustand";
import type {
  BranchInfo,
  CommitEntry,
  CommitFileEntry,
  DiffViewMode,
  GitDiffPayload,
  GitFileEntry,
  GitMergeOptions,
  GitOpOutcome,
  GitOperationState,
  GitPushTagMode,
  GitResetMode,
  GitStashEntry,
  GitSubTab,
} from "../types/models";
import { backend } from "../services/backend";
import { useEditorStore } from "./editorStore";
import { useUiStore } from "./uiStore";
import { useWorkspaceStore } from "./workspaceStore";

interface GitState {
  isRepo: boolean;
  branch: string;
  ahead: number;
  behind: number;
  staged: GitFileEntry[];
  unstaged: GitFileEntry[];
  operationState: GitOperationState;
  conflicts: string[];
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
  commitDiff: GitDiffPayload | null;
  commitDiffLoading: boolean;

  stashes: GitStashEntry[];
  stashesLoading: boolean;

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
  loadLog: (root: string, reset?: boolean, opts?: { preserveSelection?: boolean }) => Promise<void>;
  selectCommit: (root: string, commit: CommitEntry) => Promise<void>;
  selectCommitFile: (root: string, file: CommitFileEntry) => Promise<void>;
  checkoutBranch: (root: string, branch: string) => Promise<void>;
  createBranch: (
    root: string,
    name: string,
    startPoint?: string,
    checkout?: boolean,
  ) => Promise<boolean>;
  deleteBranch: (
    root: string,
    name: string,
    remote?: boolean,
    force?: boolean,
    deleteRemote?: boolean,
  ) => Promise<boolean>;
  mergeBranch: (
    root: string,
    source: string,
    options?: GitMergeOptions,
  ) => Promise<"ok" | "conflict" | "error">;
  mergeAction: (root: string, action: "continue" | "abort") => Promise<"ok" | "conflict" | "error">;
  rebaseBranch: (
    root: string,
    onto: string,
    autostash?: boolean,
  ) => Promise<"ok" | "conflict" | "error">;
  rebaseAction: (
    root: string,
    action: "continue" | "abort" | "skip",
  ) => Promise<"ok" | "conflict" | "error">;
  resolveConflict: (
    root: string,
    path: string,
    strategy: "ours" | "theirs",
  ) => Promise<boolean>;
  resetBranch: (root: string, target: string, mode: GitResetMode) => Promise<boolean>;
  cherryPickCommit: (root: string, hash: string) => Promise<"ok" | "conflict" | "error">;
  cherryPickAction: (root: string, action: "continue" | "abort") => Promise<"ok" | "conflict" | "error">;
  revertCommit: (root: string, hash: string) => Promise<"ok" | "conflict" | "error">;
  revertAction: (root: string, action: "continue" | "abort") => Promise<"ok" | "conflict" | "error">;
  refreshStashes: (root: string | null) => Promise<void>;
  stashPush: (root: string, message?: string, includeUntracked?: boolean) => Promise<boolean>;
  stashApply: (root: string, index: number, pop: boolean) => Promise<"ok" | "conflict" | "error">;
  stashDrop: (root: string, index: number) => Promise<boolean>;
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
let logLoadSeq = 0;
let commitSelectSeq = 0;
let statusRequestSeq = 0;
let statusInFlight: { root: string; seq: number; promise: Promise<void> } | null = null;
let statusPending: { root: string; promise: Promise<void>; resolve: () => void } | null = null;

export const useGitStore = create<GitState>((set, get) => ({
  isRepo: true,
  branch: "main",
  ahead: 0,
  behind: 0,
  staged: [],
  unstaged: [],
  operationState: "none",
  conflicts: [],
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
  commitDiff: null,
  commitDiffLoading: false,
  stashes: [],
  stashesLoading: false,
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
    statusRequestSeq++;
    statusInFlight = null;
    if (statusPending) {
      const stale = statusPending;
      statusPending = null;
      stale.resolve();
    }
    set({
      isRepo: Boolean(root),
      branch: "",
      ahead: 0,
      behind: 0,
      staged: [],
      unstaged: [],
      operationState: "none",
      conflicts: [],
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
      commitDiff: null,
      commitDiffLoading: false,
      stashes: [],
      stashesLoading: false,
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

  refreshStatus: (root) => {
    if (!root) return Promise.resolve();

    // Coalesce concurrent refreshes for the same root so callers awaiting
    // refreshStatus() (e.g. stageFiles/unstageFiles/rollbackFiles) actually
    // wait until the trailing post-mutation refresh settles.
    if (statusInFlight && statusInFlight.root === root) {
      if (!statusPending || statusPending.root !== root) {
        let resolvePending!: () => void;
        const promise = new Promise<void>((resolve) => {
          resolvePending = resolve;
        });
        statusPending = { root, promise, resolve: resolvePending };
      }
      return statusPending.promise;
    }

    const runRefresh = (targetRoot: string, onDone?: () => void): Promise<void> => {
      const wsSeq = workspaceSyncSeq;
      const myStatusSeq = ++statusRequestSeq;

      const task = (async () => {
        try {
          const status = await backend.gitStatus(targetRoot);
          if (wsSeq !== workspaceSyncSeq) return;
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
            operationState: status.operationState ?? "none",
            conflicts: status.conflicts ?? [],
            selectedChange: nextSelected,
          });

          const sameFile = Boolean(
            prevSelected &&
              nextSelected &&
              prevSelected.path === nextSelected.path &&
              prevSelected.staged === nextSelected.staged,
          );

          if (status.isRepo && nextSelected && get().subTab === "changes") {
            await get().selectChangeFile(targetRoot, nextSelected, sameFile);
          } else if (!nextSelected && get().subTab === "changes") {
            set({ selectedDiff: null });
          }
        } catch {
          if (wsSeq !== workspaceSyncSeq) return;
          set({
            isRepo: false,
            branch: "",
            ahead: 0,
            behind: 0,
            staged: [],
            unstaged: [],
            operationState: "none",
            conflicts: [],
            selectedChange: null,
            selectedDiff: null,
          });
        }
      })();

      // Assign statusInFlight synchronously before any await so callers entering
      // during a chained refresh coalesce onto the new run.
      statusInFlight = { root: targetRoot, seq: myStatusSeq, promise: task };

      return task.finally(() => {
        if (statusInFlight?.seq === myStatusSeq) {
          statusInFlight = null;
        }
        if (statusPending && statusPending.root === targetRoot && wsSeq === workspaceSyncSeq) {
          const next = statusPending;
          statusPending = null;
          // Start chained refresh synchronously (sets statusInFlight before await)
          void runRefresh(targetRoot, () => {
            next.resolve();
            onDone?.();
          });
          return;
        }
        onDone?.();
      });
    };

    return runRefresh(root);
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

  loadLog: async (root, reset = false, opts) => {
    const seq = workspaceSyncSeq;
    const myLogSeq = ++logLoadSeq;
    const prevCommits = get().commits;
    const prevSelected = get().selectedCommit;
    const skip = reset ? 0 : prevCommits.length;
    const filter = get().logFilter.trim() || undefined;
    const branch = get().logBranch?.trim() || undefined;
    try {
      const list = await backend.gitLog(root, skip, LOG_PAGE_SIZE, filter, branch);
      if (seq !== workspaceSyncSeq || myLogSeq !== logLoadSeq) return;

      const preserveSelection = Boolean(reset && opts?.preserveSelection);
      if (preserveSelection) {
        const topSlice =
          prevCommits.length >= list.length ? prevCommits.slice(0, list.length) : prevCommits;
        const topUnchanged =
          topSlice.length === list.length &&
          list.every(
            (c, i) =>
              c.hash === topSlice[i].hash &&
              (c.refs ?? "") === (topSlice[i].refs ?? "") &&
              c.message === topSlice[i].message,
          );
        if (topUnchanged && (prevCommits.length === list.length || list.length === LOG_PAGE_SIZE)) {
          return;
        }
      }

      const commits = reset ? list : [...prevCommits, ...list];
      set({
        commits,
        logHasMore: list.length === LOG_PAGE_SIZE,
      });

      if (reset && list.length === 0) {
        set({
          selectedCommit: null,
          commitFiles: [],
          commitBranches: [],
          selectedCommitFile: null,
          commitDiff: null,
          commitDiffLoading: false,
        });
        return;
      }

      if (reset && list.length > 0 && get().subTab === "log") {
        if (preserveSelection && prevSelected) {
          const wasOnTop = prevSelected.hash === prevCommits[0]?.hash;
          if (!wasOnTop) {
            const matched = list.find((c) => c.hash === prevSelected.hash);
            if (matched) {
              set({ selectedCommit: matched });
              const commitBranches = await backend
                .gitCommitBranches(root, matched.hash)
                .catch(() => get().commitBranches);
              if (
                seq === workspaceSyncSeq &&
                myLogSeq === logLoadSeq &&
                get().selectedCommit?.hash === matched.hash
              ) {
                set({ commitBranches });
              }
              return;
            }
          } else if (prevSelected.hash === list[0].hash) {
            set({ selectedCommit: list[0] });
            const commitBranches = await backend
              .gitCommitBranches(root, list[0].hash)
              .catch(() => get().commitBranches);
            if (
              seq === workspaceSyncSeq &&
              myLogSeq === logLoadSeq &&
              get().selectedCommit?.hash === list[0].hash
            ) {
              set({ commitBranches });
            }
            return;
          }
        }
        await get().selectCommit(root, list[0]);
      }
    } catch (err) {
      if (seq !== workspaceSyncSeq || myLogSeq !== logLoadSeq) return;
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
    const mySelSeq = ++commitSelectSeq;
    set({
      selectedCommit: commit,
      commitFiles: [],
      commitBranches: [],
      selectedCommitFile: null,
      commitDiff: null,
      commitDiffLoading: false,
    });
    try {
      const [files, commitBranches] = await Promise.all([
        backend.gitCommitFiles(root, commit.hash),
        backend.gitCommitBranches(root, commit.hash).catch(() => [] as string[]),
      ]);
      if (seq !== workspaceSyncSeq || mySelSeq !== commitSelectSeq) return;
      const first = files[0] ?? null;
      set({ commitFiles: files, commitBranches, selectedCommitFile: first });
    } catch {
      if (seq !== workspaceSyncSeq || mySelSeq !== commitSelectSeq) return;
      set({
        commitFiles: [],
        commitBranches: [],
        commitDiff: null,
        commitDiffLoading: false,
      });
    }
  },

  selectCommitFile: async (root, file) => {
    const seq = workspaceSyncSeq;
    const commit = get().selectedCommit;
    if (!commit) return;
    const mySelSeq = commitSelectSeq;
    set({ selectedCommitFile: file, commitDiffLoading: true });
    try {
      const diff = await backend.gitDiffContent(root, file.path, false, commit.hash);
      if (
        seq !== workspaceSyncSeq ||
        mySelSeq !== commitSelectSeq ||
        get().selectedCommit?.hash !== commit.hash ||
        get().selectedCommitFile?.path !== file.path
      ) {
        return;
      }
      set({ commitDiff: diff, commitDiffLoading: false });
    } catch {
      if (
        seq !== workspaceSyncSeq ||
        mySelSeq !== commitSelectSeq ||
        get().selectedCommit?.hash !== commit.hash ||
        get().selectedCommitFile?.path !== file.path
      ) {
        return;
      }
      set({ commitDiff: null, commitDiffLoading: false });
    }
  },

  checkoutBranch: async (root, branch) => {
    if (get().busyAction) return;
    set({ busyAction: `Switching to ${branch}...` });
    try {
      await backend.gitCheckout(root, branch);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      await get().refreshTags(root);
      await get().loadLog(root, true);
      void useEditorStore.getState().reloadAllFromDisk();
      useUiStore.getState().setStatusMessage(`Checked out branch ${branch}`);
    } catch (err) {
      useUiStore.getState().pushToast("error", `Checkout failed: ${String(err)}`);
    } finally {
      set({ busyAction: null });
    }
  },

  createBranch: async (root, name, startPoint, checkout = true) => {
    const clean = name.trim();
    if (!clean) return false;
    set({ busyAction: `Creating branch ${clean}...` });
    try {
      await backend.gitCreateBranch(root, clean, startPoint, checkout);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      await get().loadLog(root, true);
      if (checkout) {
        void useEditorStore.getState().reloadAllFromDisk();
      }
      const fromLabel = startPoint ? ` from ${startPoint}` : "";
      useUiStore
        .getState()
        .pushToast(
          "success",
          checkout
            ? `Created and switched to '${clean}'${fromLabel}`
            : `Created branch '${clean}'${fromLabel}`,
        );
      return true;
    } catch (err) {
      useUiStore.getState().pushToast("error", `Create branch failed: ${String(err)}`);
      return false;
    } finally {
      set({ busyAction: null });
    }
  },

  deleteBranch: async (root, name, remote = false, force = false, deleteRemote = false) => {
    const clean = name.trim();
    if (!clean) return false;
    set({ busyAction: `Deleting branch ${clean}...` });
    try {
      await backend.gitDeleteBranch(root, clean, remote, force, deleteRemote);
      if (get().logBranch === clean) {
        set({ logBranch: null });
      }
      await Promise.all([get().refreshStatus(root), get().refreshBranches(root)]);
      await get().loadLog(root, true);
      const label = remote
        ? `Deleted remote branch '${clean}'`
        : deleteRemote
          ? `Deleted branch '${clean}' (local & remote)`
          : `Deleted local branch '${clean}'`;
      useUiStore.getState().pushToast("success", label);
      return true;
    } catch (err) {
      useUiStore.getState().pushToast("error", `Delete branch failed: ${String(err)}`);
      return false;
    } finally {
      set({ busyAction: null });
    }
  },

  mergeBranch: async (root, source, options) => {
    const cleanSource = source.trim();
    if (!cleanSource) return "error";
    const cur = get().branch || "HEAD";
    set({ busyAction: `Merging ${cleanSource} into ${cur}...` });
    try {
      const outcome = await backend.gitMerge(root, cleanSource, options);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      await get().loadLog(root, true);
      void useEditorStore.getState().reloadAllFromDisk();

      if (outcome.status === "conflict") {
        set({ subTab: "changes" });
        useUiStore.getState().setBottomOpen(true);
        useUiStore
          .getState()
          .pushToast(
            "warning",
            `Merge conflict (${outcome.conflicts.length} file${outcome.conflicts.length === 1 ? "" : "s"}). Resolve conflicts in Local Changes and click Continue.`,
          );
        return "conflict";
      }

      if (outcome.status === "up_to_date") {
        useUiStore.getState().pushToast("info", `Already up to date with '${cleanSource}'`);
      } else {
        useUiStore
          .getState()
          .pushToast("success", `Merged '${cleanSource}' into '${cur}'`);
      }
      return "ok";
    } catch (err) {
      useUiStore.getState().pushToast("error", `Merge failed: ${String(err)}`);
      return "error";
    } finally {
      set({ busyAction: null });
    }
  },

  mergeAction: async (root, action) => {
    const label = action === "abort" ? "Aborting merge..." : "Continuing merge...";
    set({ busyAction: label });
    try {
      const outcome = await backend.gitMergeAction(root, action);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      await get().loadLog(root, true);
      void useEditorStore.getState().reloadAllFromDisk();

      if (outcome.status === "conflict") {
        useUiStore
          .getState()
          .pushToast(
            "warning",
            `Unresolved conflicts remain (${outcome.conflicts.length}). Resolve all conflicts before continuing.`,
          );
        return "conflict";
      }
      useUiStore
        .getState()
        .pushToast("success", action === "abort" ? "Merge aborted" : "Merge completed");
      return "ok";
    } catch (err) {
      useUiStore.getState().pushToast("error", `Merge ${action} failed: ${String(err)}`);
      return "error";
    } finally {
      set({ busyAction: null });
    }
  },

  rebaseBranch: async (root, onto, autostash = false) => {
    const cleanOnto = onto.trim();
    if (!cleanOnto) return "error";
    const cur = get().branch || "HEAD";
    set({ busyAction: `Rebasing ${cur} onto ${cleanOnto}...` });
    try {
      const outcome = await backend.gitRebase(root, cleanOnto, autostash);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      await get().loadLog(root, true);
      void useEditorStore.getState().reloadAllFromDisk();

      if (outcome.status === "conflict") {
        set({ subTab: "changes" });
        useUiStore.getState().setBottomOpen(true);
        useUiStore
          .getState()
          .pushToast(
            "warning",
            `Rebase stopped on conflict (${outcome.conflicts.length} file${outcome.conflicts.length === 1 ? "" : "s"}). Resolve conflicts and click Continue.`,
          );
        return "conflict";
      }

      if (outcome.status === "up_to_date") {
        useUiStore.getState().pushToast("info", `Current branch '${cur}' is up to date with '${cleanOnto}'`);
      } else {
        useUiStore
          .getState()
          .pushToast("success", `Rebased '${cur}' onto '${cleanOnto}'`);
      }
      return "ok";
    } catch (err) {
      useUiStore.getState().pushToast("error", `Rebase failed: ${String(err)}`);
      return "error";
    } finally {
      set({ busyAction: null });
    }
  },

  rebaseAction: async (root, action) => {
    const label =
      action === "abort"
        ? "Aborting rebase..."
        : action === "skip"
          ? "Skipping commit..."
          : "Continuing rebase...";
    set({ busyAction: label });
    try {
      const outcome = await backend.gitRebaseAction(root, action);
      await get().refreshStatus(root);
      await get().refreshBranches(root);
      await get().loadLog(root, true);
      void useEditorStore.getState().reloadAllFromDisk();

      if (outcome.status === "conflict") {
        useUiStore
          .getState()
          .pushToast(
            "warning",
            `Rebase paused on next conflict (${outcome.conflicts.length} file${outcome.conflicts.length === 1 ? "" : "s"}).`,
          );
        return "conflict";
      }

      const doneMsg =
        action === "abort"
          ? "Rebase aborted"
          : action === "skip"
            ? "Skipped commit; rebase completed"
            : "Rebase completed";
      useUiStore.getState().pushToast("success", doneMsg);
      return "ok";
    } catch (err) {
      useUiStore.getState().pushToast("error", `Rebase ${action} failed: ${String(err)}`);
      return "error";
    } finally {
      set({ busyAction: null });
    }
  },

  resetBranch: async (root, target, mode) => {
    const clean = target.trim();
    if (!clean) return false;
    set({ busyAction: `Resetting branch (${mode})...` });
    try {
      await backend.gitReset(root, clean, mode);
      await Promise.all([
        get().refreshStatus(root),
        get().refreshBranches(root),
        get().refreshTags(root),
      ]);
      await get().loadLog(root, true);
      void useEditorStore.getState().reloadAllFromDisk();
      void useWorkspaceStore.getState().refreshExpandedDirs();
      useUiStore
        .getState()
        .pushToast("success", `Reset branch to '${clean}' (${mode})`);
      return true;
    } catch (err) {
      useUiStore.getState().pushToast("error", `Reset failed: ${String(err)}`);
      return false;
    } finally {
      set({ busyAction: null });
    }
  },

  cherryPickCommit: async (root, hash) => {
    const clean = hash.trim();
    if (!clean) return "error";
    set({ busyAction: `Cherry-picking ${clean.slice(0, 7)}...` });
    try {
      const outcome = await backend.gitCherryPick(root, clean);
      await Promise.all([
        get().refreshStatus(root),
        get().refreshBranches(root),
      ]);
      await get().loadLog(root, true);
      void useEditorStore.getState().reloadAllFromDisk();
      void useWorkspaceStore.getState().refreshExpandedDirs();
      if (outcome.status === "conflict") {
        set({ subTab: "changes" });
        useUiStore.getState().setBottomOpen(true);
        useUiStore
          .getState()
          .pushToast(
            "warning",
            `Cherry-Pick conflict (${outcome.conflicts.length} file${outcome.conflicts.length === 1 ? "" : "s"}). Resolve conflicts in Local Changes and click Continue.`,
          );
        return "conflict";
      }
      useUiStore
        .getState()
        .pushToast("success", `Cherry-picked commit ${clean.slice(0, 8)}`);
      return "ok";
    } catch (err) {
      useUiStore.getState().pushToast("error", `Cherry-Pick failed: ${String(err)}`);
      return "error";
    } finally {
      set({ busyAction: null });
    }
  },

  cherryPickAction: async (root, action) => {
    set({
      busyAction: action === "abort" ? "Aborting cherry-pick..." : "Continuing cherry-pick...",
    });
    try {
      const outcome: GitOpOutcome = await backend.gitCherryPickAction(root, action);
      await Promise.all([
        get().refreshStatus(root),
        get().refreshBranches(root),
      ]);
      await get().loadLog(root, true);
      void useEditorStore.getState().reloadAllFromDisk();
      void useWorkspaceStore.getState().refreshExpandedDirs();
      if (outcome.status === "conflict") {
        useUiStore
          .getState()
          .pushToast(
            "warning",
            `Unresolved conflicts remain (${outcome.conflicts.length}). Resolve all conflicts before continuing.`,
          );
        return "conflict";
      }
      useUiStore
        .getState()
        .pushToast("success", action === "abort" ? "Cherry-Pick aborted" : "Cherry-Pick completed");
      return "ok";
    } catch (err) {
      useUiStore.getState().pushToast("error", `Cherry-Pick ${action} failed: ${String(err)}`);
      return "error";
    } finally {
      set({ busyAction: null });
    }
  },

  revertCommit: async (root, hash) => {
    const clean = hash.trim();
    if (!clean) return "error";
    set({ busyAction: `Reverting ${clean.slice(0, 7)}...` });
    try {
      const outcome = await backend.gitRevert(root, clean);
      await Promise.all([
        get().refreshStatus(root),
        get().refreshBranches(root),
      ]);
      await get().loadLog(root, true);
      void useEditorStore.getState().reloadAllFromDisk();
      void useWorkspaceStore.getState().refreshExpandedDirs();
      if (outcome.status === "conflict") {
        set({ subTab: "changes" });
        useUiStore.getState().setBottomOpen(true);
        useUiStore
          .getState()
          .pushToast(
            "warning",
            `Revert conflict (${outcome.conflicts.length} file${outcome.conflicts.length === 1 ? "" : "s"}). Resolve conflicts in Local Changes and click Continue.`,
          );
        return "conflict";
      }
      useUiStore
        .getState()
        .pushToast("success", `Reverted commit ${clean.slice(0, 8)}`);
      return "ok";
    } catch (err) {
      useUiStore.getState().pushToast("error", `Revert failed: ${String(err)}`);
      return "error";
    } finally {
      set({ busyAction: null });
    }
  },

  revertAction: async (root, action) => {
    set({
      busyAction: action === "abort" ? "Aborting revert..." : "Continuing revert...",
    });
    try {
      const outcome: GitOpOutcome = await backend.gitRevertAction(root, action);
      await Promise.all([
        get().refreshStatus(root),
        get().refreshBranches(root),
      ]);
      await get().loadLog(root, true);
      void useEditorStore.getState().reloadAllFromDisk();
      void useWorkspaceStore.getState().refreshExpandedDirs();
      if (outcome.status === "conflict") {
        useUiStore
          .getState()
          .pushToast(
            "warning",
            `Unresolved conflicts remain (${outcome.conflicts.length}). Resolve all conflicts before continuing.`,
          );
        return "conflict";
      }
      useUiStore
        .getState()
        .pushToast("success", action === "abort" ? "Revert aborted" : "Revert completed");
      return "ok";
    } catch (err) {
      useUiStore.getState().pushToast("error", `Revert ${action} failed: ${String(err)}`);
      return "error";
    } finally {
      set({ busyAction: null });
    }
  },

  refreshStashes: async (root) => {
    if (!root) {
      set({ stashes: [], stashesLoading: false });
      return;
    }
    const seq = workspaceSyncSeq;
    set({ stashesLoading: true });
    try {
      const list = await backend.gitStashList(root);
      if (seq !== workspaceSyncSeq) return;
      set({ stashes: list, stashesLoading: false });
    } catch {
      if (seq !== workspaceSyncSeq) return;
      set({ stashes: [], stashesLoading: false });
    }
  },

  stashPush: async (root, message, includeUntracked = true) => {
    set({ busyAction: "Stashing changes..." });
    try {
      await backend.gitStashPush(root, message, includeUntracked);
      await Promise.all([
        get().refreshStatus(root),
        get().refreshStashes(root),
      ]);
      void useEditorStore.getState().reloadAllFromDisk();
      void useWorkspaceStore.getState().refreshExpandedDirs();
      useUiStore.getState().pushToast("success", "Saved changes to Stash");
      return true;
    } catch (err) {
      useUiStore.getState().pushToast("error", `Stash failed: ${String(err)}`);
      return false;
    } finally {
      set({ busyAction: null });
    }
  },

  stashApply: async (root, index, pop) => {
    set({ busyAction: pop ? "Popping stash..." : "Applying stash..." });
    try {
      const outcome = await backend.gitStashApply(root, index, pop);
      await Promise.all([
        get().refreshStatus(root),
        get().refreshStashes(root),
      ]);
      void useEditorStore.getState().reloadAllFromDisk();
      void useWorkspaceStore.getState().refreshExpandedDirs();
      if (outcome.status === "conflict") {
        set({ subTab: "changes" });
        useUiStore.getState().setBottomOpen(true);
        useUiStore
          .getState()
          .pushToast(
            "warning",
            `Stash ${pop ? "pop" : "apply"} produced conflicts (${outcome.conflicts.length}). Resolve conflicts in Local Changes.`,
          );
        return "conflict";
      }
      useUiStore
        .getState()
        .pushToast(
          "success",
          `${pop ? "Popped" : "Applied"} stash@{${index}}`,
        );
      return "ok";
    } catch (err) {
      useUiStore
        .getState()
        .pushToast("error", `Stash ${pop ? "pop" : "apply"} failed: ${String(err)}`);
      return "error";
    } finally {
      set({ busyAction: null });
    }
  },

  stashDrop: async (root, index) => {
    set({ busyAction: "Dropping stash..." });
    try {
      await backend.gitStashDrop(root, index);
      await get().refreshStashes(root);
      useUiStore.getState().pushToast("success", `Dropped stash@{${index}}`);
      return true;
    } catch (err) {
      useUiStore.getState().pushToast("error", `Drop stash failed: ${String(err)}`);
      return false;
    } finally {
      set({ busyAction: null });
    }
  },

  resolveConflict: async (root, path, strategy) => {
    set({ busyAction: `Resolving ${path} (${strategy})...` });
    try {
      await backend.gitResolveConflict(root, path, strategy);
      await get().refreshStatus(root);
      void useEditorStore.getState().reloadAllFromDisk();
      useUiStore
        .getState()
        .pushToast(
          "success",
          `Resolved '${path}' using ${strategy === "ours" ? "Ours" : "Theirs"}`,
        );
      return true;
    } catch (err) {
      useUiStore.getState().pushToast("error", `Resolve conflict failed: ${String(err)}`);
      return false;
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
