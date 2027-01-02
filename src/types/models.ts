export type MarkdownViewMode = "edit" | "split" | "preview";
export type LeftToolTab = "project" | "outline";
export type BottomToolTab = "git" | "terminal";
export type MobilePane = "files" | "editor" | "git" | "terminal";
export type GitSubTab = "changes" | "log";
export type LocalChangesViewMode = "flat" | "tree";
export type DiffViewMode = "unified" | "side-by-side";
export type TerminalShell = "powershell" | "cmd";
export type SettingsTab = "appearance" | "editor" | "markdown" | "git" | "keymap";
export type NewEntryMode = "file" | "markdown" | "directory";
export type ThemeId = "intellij-light" | "darcula" | "high-contrast-light";
export type LanguageId = "en" | "zh-CN";

export type GitFileStatusKind = "M" | "A" | "D" | "R" | "U" | "C" | "";

export interface FileNode {
  name: string;
  path: string;
  relativePath: string;
  isDir: boolean;
  size: number;
}

export interface FileContentPayload {
  path: string;
  content: string;
  isLarge: boolean;
  isVirtual?: boolean;
  isBinary: boolean;
  isImage: boolean;
  imageDataUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  size: number;
  eol: "LF" | "CRLF";
}

export interface LargeFileInfo {
  path: string;
  size: number;
  totalLines: number;
  indexed: boolean;
  indexedBytes: number;
  eol: "LF" | "CRLF";
}

export interface LargeFileLine {
  lineNumber: number;
  text: string;
  truncated: boolean;
}

export interface LargeFileLinesPayload {
  path: string;
  startLine: number;
  totalLines: number;
  indexed: boolean;
  size: number;
  lines: LargeFileLine[];
}

export interface LargeFileSearchMatch {
  line: number;
  column: number;
  text: string;
  matchStart: number;
  matchEnd: number;
}

export interface LargeFileSearchResult {
  matches: LargeFileSearchMatch[];
  hasMore: boolean;
  cancelled: boolean;
}

export interface TabItem {
  path: string;
  name: string;
  relativePath: string;
  content: string;
  savedContent: string;
  isDirty: boolean;
  isLarge: boolean;
  isVirtual?: boolean;
  isBinary: boolean;
  isImage: boolean;
  imageDataUrl?: string;
  size: number;
  eol: "LF" | "CRLF";
  isReadOnly?: boolean;
  cursorLine: number;
  cursorCol: number;
  lastSavedAt?: string;
}

export interface LocalHistoryEntry {
  id: string;
  timestamp: number;
  content: string;
  reason: "open" | "save" | "label" | "revert";
  label?: string;
}

export interface OutlineHeading {
  level: number;
  text: string;
  line: number;
}

export interface GitFileEntry {
  path: string;
  name: string;
  dir: string;
  status: GitFileStatusKind;
  staged: boolean;
  untracked?: boolean;
}

export type GitOperationState =
  | "none"
  | "merging"
  | "rebasing"
  | "cherry-picking"
  | "reverting";

export type GitResetMode = "soft" | "mixed" | "hard";

export interface GitStashEntry {
  index: number;
  reference: string;
  branch: string;
  message: string;
  date: string;
}

export interface GitMergeOptions {
  noFf?: boolean;
  squash?: boolean;
  noCommit?: boolean;
  ffOnly?: boolean;
}

export interface GitOpOutcome {
  status: "ok" | "conflict" | "up_to_date";
  message: string;
  conflicts: string[];
}

export interface GitStatusPayload {
  isRepo: boolean;
  branch: string;
  ahead: number;
  behind: number;
  staged: GitFileEntry[];
  unstaged: GitFileEntry[];
  operationState: GitOperationState;
  conflicts: string[];
}

export interface GitDiffPayload {
  path: string;
  status: GitFileStatusKind;
  isImage: boolean;
  isLarge: boolean;
  oldText: string;
  newText: string;
  oldImageUrl?: string;
  newImageUrl?: string;
  oldSize?: number;
  newSize?: number;
  oldDimensions?: string;
  newDimensions?: string;
}

export interface CommitEntry {
  hash: string;
  shortHash: string;
  author: string;
  email?: string;
  date: string;
  timestamp?: number;
  message: string;
  body?: string;
  refs?: string;
  parents?: string[];
}

export interface CommitFileEntry {
  path: string;
  name: string;
  dir: string;
  status: GitFileStatusKind;
}

export interface BranchInfo {
  name: string;
  current: boolean;
  remote: boolean;
  ahead?: number;
  behind?: number;
}

export type GitPushTagMode = "none" | "all" | "current";

export interface GitPushPreview {
  branch: string;
  remote: string;
  remoteBranch: string;
  hasUpstream: boolean;
  hasRemote: boolean;
  commits: CommitEntry[];
  allTags: string[];
  currentBranchTags: string[];
}

export interface SearchMatchLine {
  line: number;
  column: number;
  text: string;
  matchStart: number;
  matchEnd: number;
}

export interface SearchMatchFile {
  path: string;
  relativePath: string;
  matches: SearchMatchLine[];
}

export interface SearchResponse {
  files: SearchMatchFile[];
  totalMatches: number;
  truncated: boolean;
  skippedLargeFiles: number;
  cancelled: boolean;
  elapsedMs: number;
}

export interface QuickOpenItem {
  relativePath: string;
  score: number;
  matchIndices: number[];
}

export interface QuickOpenSearchResult {
  items: QuickOpenItem[];
  totalIndexed: number;
  truncated: boolean;
  jumpLine?: number | null;
}

export type ProjectOpenMode = "ask" | "this-window" | "new-window";

export interface SessionState {
  lastWorkspace: string | null;
  recentWorkspaces: string[];
  openTabs: string[];
  activeTabPath: string | null;
  leftWidth: number;
  bottomHeight: number;
  leftOpen: boolean;
  leftTab: LeftToolTab;
  bottomOpen: boolean;
  bottomTab: BottomToolTab;
  markdownMode: MarkdownViewMode;
  htmlPreviewMode?: MarkdownViewMode;
  previewCentered: boolean;
  theme?: ThemeId;
  language?: LanguageId;
  uiFontFamily?: string;
  uiFontSize?: number;
  editorFontFamily?: string;
  editorFontSize?: number;
  editorLineHeight?: number;
  tabSize?: number;
  wordWrap?: boolean;
  showLineNumbers?: boolean;
  highlightActiveLine?: boolean;
  autoSaveOnBlur?: boolean;
  autoSaveDelayMs?: number;
  defaultEol?: "LF" | "CRLF";
  powerSaveMode?: boolean;
  keybindings?: Record<string, string>;
  autoCheckUpdates?: boolean;
  updateMirrorPrefix?: string;
  skippedUpdateVersion?: string | null;
  projectOpenMode?: ProjectOpenMode;
  localChangesViewMode?: LocalChangesViewMode;
}

export interface UpdateCheckResult {
  available: boolean;
  currentVersion: string;
  version: string | null;
  date: string | null;
  body: string | null;
  releaseUrl: string;
}

export interface UpdateProgressEvent {
  downloaded: number;
  total: number | null;
  percent: number | null;
}

export type GitClonePhase =
  | "connecting"
  | "counting"
  | "compressing"
  | "receiving"
  | "resolving"
  | "checking-out"
  | "done";

export interface GitCloneProgressEvent {
  jobId: string;
  phase: GitClonePhase;
  percent: number | null;
  current: number | null;
  total: number | null;
  receivedBytes: number | null;
  message: string;
}

export interface FsChangedEvent {
  paths: string[];
  /** The watcher itself failed (e.g. OS buffer overflow) — rebuild the view. */
  rescan?: boolean;
}

/** Structural fingerprint of a directory; see `dir_signatures` in Rust. */
export interface DirSignature {
  path: string;
  modifiedMs: number;
  exists: boolean;
}

export type PlatformKind = "desktop" | "android" | "ios" | "harmonyos";

export interface PlatformInfo {
  os: string;
  kind: PlatformKind;
  supportsLocalPty: boolean;
  /** True on desktop (OS PTY) and mobile (built-in Workspace Shell). */
  supportsTerminal?: boolean;
  supportsNativeUpdater: boolean;
  supportsSystemTrash: boolean;
  supportsWindowControls: boolean;
  managedWorkspacesDir: string | null;
}

export interface GitCredentialSummary {
  host: string;
  username: string;
  tokenPreview: string;
  updatedAt: number;
}

export interface GitIdentity {
  name: string;
  email: string;
}
