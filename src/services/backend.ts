import type {
  BranchInfo,
  CommitEntry,
  CommitFileEntry,
  DirSignature,
  FileContentPayload,
  FileNode,
  FsChangedEvent,
  GitCloneProgressEvent,
  GitCredentialSummary,
  GitDiffPayload,
  GitIdentity,
  GitMergeOptions,
  GitOpOutcome,
  GitPushPreview,
  GitPushTagMode,
  GitResetMode,
  GitStashEntry,
  GitStatusPayload,
  LargeFileInfo,
  LargeFileLinesPayload,
  LargeFileSearchResult,
  PlatformInfo,
  QuickOpenSearchResult,
  SearchResponse,
  SessionState,
  TerminalShell,
  UpdateCheckResult,
  UpdateProgressEvent,
} from "../types/models";
import { tauriBackend } from "./tauriBackend";
import { mockBackend } from "./mockBackend";

export interface BackendAdapter {
  isTauri: boolean;
  getPlatformInfo: () => Promise<PlatformInfo>;
  getStartupWorkspace: () => Promise<string | null>;
  openInNewWindow: (path: string) => Promise<void>;
  pickFolder: () => Promise<string | null>;
  saveFileDialog: (defaultName: string, filterName?: string, extensions?: string[]) => Promise<string | null>;
  watchWorkspace: (root: string) => Promise<void>;
  unwatchWorkspace: () => Promise<void>;
  readDir: (path: string, root: string) => Promise<FileNode[]>;
  /** Cheap structural fingerprint per directory (mtime), used by the poll fallback. */
  dirSignatures: (paths: string[]) => Promise<DirSignature[]>;
  readFile: (path: string) => Promise<FileContentPayload>;
  writeFile: (path: string, content: string) => Promise<void>;
  savePastedImage: (docPath: string, base64Png: string) => Promise<string>;
  createEntry: (parentDir: string, name: string, isDir: boolean) => Promise<string>;
  renameEntry: (oldPath: string, newName: string) => Promise<string>;
  moveEntry: (srcPath: string, destDir: string) => Promise<string>;
  copyEntry: (srcPath: string, destDir: string) => Promise<string>;
  trashEntry: (path: string) => Promise<void>;
  pathKind: (path: string) => Promise<"file" | "dir" | "missing">;
  revealInExplorer: (path: string) => Promise<void>;
  startPreviewServer: (root: string | null, filePath: string) => Promise<string | null>;
  stopPreviewServer: () => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;
  /** Reads plain text from the OS clipboard (native on desktop). */
  readClipboardText: () => Promise<string>;
  resolveAssetUrl: (docPath: string, relSrc: string) => string;

  largeFileOpen: (path: string) => Promise<LargeFileInfo>;
  largeFileInfo: (path: string) => Promise<LargeFileInfo>;
  largeFileReadLines: (
    path: string,
    startLine: number,
    count: number,
  ) => Promise<LargeFileLinesPayload>;
  largeFileSearch: (
    path: string,
    query: string,
    caseSensitive: boolean,
    regex: boolean,
    startLine: number,
    maxMatches?: number,
  ) => Promise<LargeFileSearchResult>;
  largeFileClose: (path: string) => Promise<void>;

  listWorkspaceFiles: (root: string) => Promise<string[]>;
  refreshWorkspaceIndex: (root: string) => Promise<number>;
  searchWorkspaceFiles: (
    root: string,
    query: string,
    limit?: number,
    recentFiles?: string[],
  ) => Promise<QuickOpenSearchResult>;
  searchInFiles: (
    root: string,
    query: string,
    caseSensitive: boolean,
    regex: boolean,
    options?: {
      wholeWord?: boolean;
      fileMask?: string;
      includeLargeFiles?: boolean;
    },
  ) => Promise<SearchResponse>;

  gitInit: (root: string) => Promise<void>;
  gitStatus: (root: string) => Promise<GitStatusPayload>;
  gitDiffContent: (
    root: string,
    relPath: string,
    staged: boolean,
    commitHash?: string,
  ) => Promise<GitDiffPayload>;
  gitStage: (root: string, paths: string[]) => Promise<void>;
  gitUnstage: (root: string, paths: string[]) => Promise<void>;
  gitRollback: (root: string, paths: string[], untrackedPaths: string[]) => Promise<void>;
  gitCommit: (root: string, message: string, amend: boolean) => Promise<string>;
  gitLastCommitMessage: (root: string) => Promise<string>;
  gitLog: (
    root: string,
    skip: number,
    limit: number,
    filter?: string,
    branch?: string,
  ) => Promise<CommitEntry[]>;
  gitCommitFiles: (root: string, hash: string) => Promise<CommitFileEntry[]>;
  gitCommitBranches: (root: string, hash: string) => Promise<string[]>;
  gitBranches: (root: string) => Promise<BranchInfo[]>;
  gitTags: (root: string) => Promise<string[]>;
  gitCheckout: (root: string, branch: string) => Promise<void>;
  gitCreateBranch: (
    root: string,
    name: string,
    startPoint?: string,
    checkout?: boolean,
  ) => Promise<void>;
  gitDeleteBranch: (
    root: string,
    name: string,
    remote?: boolean,
    force?: boolean,
    deleteRemote?: boolean,
  ) => Promise<void>;
  gitMerge: (
    root: string,
    source: string,
    options?: GitMergeOptions,
  ) => Promise<GitOpOutcome>;
  gitMergeAction: (root: string, action: "continue" | "abort") => Promise<GitOpOutcome>;
  gitRebase: (root: string, onto: string, autostash?: boolean) => Promise<GitOpOutcome>;
  gitRebaseAction: (
    root: string,
    action: "continue" | "abort" | "skip",
  ) => Promise<GitOpOutcome>;
  gitResolveConflict: (
    root: string,
    path: string,
    strategy: "ours" | "theirs",
  ) => Promise<void>;
  gitReset: (root: string, target: string, mode: GitResetMode) => Promise<void>;
  gitCherryPick: (root: string, hash: string) => Promise<GitOpOutcome>;
  gitCherryPickAction: (root: string, action: "continue" | "abort") => Promise<GitOpOutcome>;
  gitRevert: (root: string, hash: string) => Promise<GitOpOutcome>;
  gitRevertAction: (root: string, action: "continue" | "abort") => Promise<GitOpOutcome>;
  gitStashList: (root: string) => Promise<GitStashEntry[]>;
  gitStashPush: (
    root: string,
    message?: string,
    includeUntracked?: boolean,
  ) => Promise<string>;
  gitStashApply: (root: string, index: number, pop: boolean) => Promise<GitOpOutcome>;
  gitStashDrop: (root: string, index: number) => Promise<void>;
  gitRemoteOp: (root: string, op: "fetch" | "pull" | "push") => Promise<string>;
  gitCreateTag: (
    root: string,
    name: string,
    target?: string,
    message?: string,
    force?: boolean,
  ) => Promise<void>;
  gitDeleteTag: (
    root: string,
    name: string,
    deleteRemote?: boolean,
    remote?: string,
  ) => Promise<void>;
  gitPushTag: (root: string, name: string, remote?: string) => Promise<string>;
  gitPushPreview: (root: string) => Promise<GitPushPreview>;
  gitRemoteTags: (root: string, remote?: string) => Promise<string[]>;
  gitPush: (root: string, pushTags: GitPushTagMode, force: boolean) => Promise<string>;
  gitClone: (url: string, targetDir: string, branch?: string) => Promise<string>;
  gitCloneWithProgress: (
    url: string,
    targetDir: string,
    jobId: string,
    branch?: string,
  ) => Promise<string>;
  gitCancelClone: (jobId: string) => Promise<boolean>;
  onGitCloneProgress: (cb: (event: GitCloneProgressEvent) => void) => Promise<() => void>;

  listGitCredentials: () => Promise<GitCredentialSummary[]>;
  saveGitCredential: (host: string, username: string, token: string) => Promise<GitCredentialSummary>;
  deleteGitCredential: (host: string) => Promise<void>;
  getGitIdentity: () => Promise<GitIdentity | null>;
  saveGitIdentity: (name: string, email: string) => Promise<GitIdentity>;

  ptySpawn: (shell: TerminalShell, cwd: string, cols: number, rows: number) => Promise<string>;
  ptyWrite: (ptyId: string, data: string) => Promise<void>;
  ptyResize: (ptyId: string, cols: number, rows: number) => Promise<void>;
  ptyKill: (ptyId: string) => Promise<void>;
  onPtyOutput: (ptyId: string, cb: (data: string) => void) => Promise<() => void>;
  onPtyExit: (ptyId: string, cb: (code: number) => void) => Promise<() => void>;

  onFsChanged: (cb: (event: FsChangedEvent) => void) => Promise<() => void>;
  onGitDirty: (cb: () => void) => Promise<() => void>;

  loadSession: () => Promise<SessionState | null>;
  saveSession: (state: SessionState) => Promise<void>;

  updaterCheck: (mirrorPrefix?: string) => Promise<UpdateCheckResult>;
  updaterInstall: () => Promise<void>;
  onUpdaterProgress: (cb: (event: UpdateProgressEvent) => void) => Promise<() => void>;
  onUpdaterFinished: (cb: () => void) => Promise<() => void>;

  windowMinimize: () => Promise<void>;
  windowToggleMaximize: () => Promise<void>;
  windowClose: () => Promise<void>;
  windowIsMaximized: () => Promise<boolean>;
  windowSetTitle: (title: string) => Promise<void>;
}

export const isTauriEnv =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const backend: BackendAdapter = isTauriEnv ? tauriBackend : mockBackend;
