import { create } from "zustand";
import { translate } from "../i18n/messages";
import type {
  BottomToolTab,
  LanguageId,
  LeftToolTab,
  LocalChangesViewMode,
  MarkdownViewMode,
  MobilePane,
  NewEntryMode,
  PlatformInfo,
  ProjectOpenMode,
  SessionState,
  SettingsTab,
  ThemeId,
} from "../types/models";
import { COMPACT_VIEWPORT_MAX_WIDTH } from "../hooks/useNarrowViewport";

export interface IdeSettings {
  theme: ThemeId;
  language: LanguageId;
  uiFontFamily: string;
  uiFontSize: number;
  editorFontFamily: string;
  editorFontSize: number;
  editorLineHeight: number;
  tabSize: number;
  wordWrap: boolean;
  showLineNumbers: boolean;
  highlightActiveLine: boolean;
  autoSaveOnBlur: boolean;
  autoSaveDelayMs: number;
  defaultEol: "LF" | "CRLF";
  powerSaveMode: boolean;
  keybindings: Record<string, string>;
  autoCheckUpdates: boolean;
  updateMirrorPrefix: string;
  projectOpenMode: ProjectOpenMode;
  localChangesViewMode: LocalChangesViewMode;
}

export const DEFAULT_IDE_SETTINGS: IdeSettings = {
  theme: "intellij-light",
  language: "en",
  uiFontFamily: "System UI",
  uiFontSize: 12.0,
  editorFontFamily: "JetBrains Mono",
  editorFontSize: 13.0,
  editorLineHeight: 1.2,
  tabSize: 2,
  wordWrap: true,
  showLineNumbers: true,
  highlightActiveLine: true,
  autoSaveOnBlur: true,
  autoSaveDelayMs: 1000,
  defaultEol: "LF",
  powerSaveMode: false,
  keybindings: {},
  autoCheckUpdates: true,
  updateMirrorPrefix: "",
  projectOpenMode: "ask",
  localChangesViewMode: "flat",
};

export type ToastKind = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

export interface PendingOpenProject {
  path: string;
  title?: string;
}

export interface GitNewTagTarget {
  hash?: string;
  shortHash?: string;
  message?: string;
}

export interface GitNewBranchTarget {
  startPoint?: string;
  label?: string;
  shortHash?: string;
  message?: string;
}

export interface GitDeleteBranchTarget {
  name: string;
  remote: boolean;
}

export interface GitResetTarget {
  target: string;
  label: string;
  shortHash?: string;
  message?: string;
}

interface UiState {
  leftWidth: number;
  bottomHeight: number;
  leftOpen: boolean;
  leftTab: LeftToolTab;
  bottomOpen: boolean;
  bottomTab: BottomToolTab;
  mobileActivePane: MobilePane;
  markdownMode: MarkdownViewMode;
  htmlPreviewMode: MarkdownViewMode;
  htmlPreviewVersion: number;
  previewCentered: boolean;
  zenMode: boolean;
  zenSnapshot: { leftOpen: boolean; bottomOpen: boolean } | null;
  windowFocused: boolean;
  statusMessage: string;
  toasts: ToastItem[];
  quickOpenVisible: boolean;
  globalSearchVisible: boolean;
  settingsModalTab: SettingsTab | null;
  newEntryModalMode: NewEntryMode | null;
  localHistoryVisible: boolean;
  putLabelVisible: boolean;
  invalidateCachesVisible: boolean;
  aboutModalVisible: boolean;
  updateModalVisible: boolean;
  gitPushModalOpen: boolean;
  gitCloneModalOpen: boolean;
  newWorkspaceModalOpen: boolean;
  workspacePickerOpen: boolean;
  pendingOpenProject: PendingOpenProject | null;
  gitNewTagTarget: GitNewTagTarget | null;
  gitDeleteTagName: string | null;
  gitNewBranchTarget: GitNewBranchTarget | null;
  gitDeleteBranchTarget: GitDeleteBranchTarget | null;
  gitMergeModalOpen: boolean;
  gitRebaseModalOpen: boolean;
  gitResetTarget: GitResetTarget | null;
  gitStashModalOpen: boolean;
  commitFocusTrigger: number;

  // Runtime platform capabilities (detected once on startup, never persisted)
  platformInfo: PlatformInfo | null;
  setPlatformInfo: (info: PlatformInfo | null) => void;

  // IDE Settings
  theme: ThemeId;
  language: LanguageId;
  uiFontFamily: string;
  uiFontSize: number;
  editorFontFamily: string;
  editorFontSize: number;
  editorLineHeight: number;
  tabSize: number;
  wordWrap: boolean;
  showLineNumbers: boolean;
  highlightActiveLine: boolean;
  autoSaveOnBlur: boolean;
  autoSaveDelayMs: number;
  defaultEol: "LF" | "CRLF";
  powerSaveMode: boolean;
  keybindings: Record<string, string>;
  autoCheckUpdates: boolean;
  updateMirrorPrefix: string;
  projectOpenMode: ProjectOpenMode;
  localChangesViewMode: LocalChangesViewMode;
  skippedUpdateVersion: string | null;

  setLeftWidth: (w: number) => void;
  setBottomHeight: (h: number) => void;
  /** Re-applies the viewport bounds after the window was resized. */
  clampLayoutToViewport: () => void;
  toggleLeftTab: (tab: LeftToolTab) => void;
  setLeftOpen: (open: boolean) => void;
  toggleBottomTab: (tab: BottomToolTab) => void;
  setBottomOpen: (open: boolean) => void;
  setMobileActivePane: (pane: MobilePane) => void;
  openGitAndFocusCommit: () => void;
  setMarkdownMode: (mode: MarkdownViewMode) => void;
  setHtmlPreviewMode: (mode: MarkdownViewMode) => void;
  bumpHtmlPreviewVersion: () => void;
  togglePreviewCentered: () => void;
  toggleZenMode: () => void;
  setWindowFocused: (focused: boolean) => void;
  setStatusMessage: (msg: string) => void;
  pushToast: (kind: ToastKind, message: string) => void;
  dismissToast: (id: number) => void;
  clearToasts: () => void;
  setQuickOpenVisible: (v: boolean) => void;
  setGlobalSearchVisible: (v: boolean) => void;
  setSettingsModalTab: (tab: SettingsTab | null) => void;
  setNewEntryModalMode: (mode: NewEntryMode | null) => void;
  setLocalHistoryVisible: (v: boolean) => void;
  setPutLabelVisible: (v: boolean) => void;
  setInvalidateCachesVisible: (v: boolean) => void;
  setAboutModalVisible: (v: boolean) => void;
  setUpdateModalVisible: (v: boolean) => void;
  setSkippedUpdateVersion: (v: string | null) => void;
  setGitPushModalOpen: (v: boolean) => void;
  setGitCloneModalOpen: (v: boolean) => void;
  setNewWorkspaceModalOpen: (v: boolean) => void;
  setWorkspacePickerOpen: (v: boolean) => void;
  setPendingOpenProject: (target: PendingOpenProject | null) => void;
  setGitNewTagTarget: (target: GitNewTagTarget | null) => void;
  setGitDeleteTagName: (name: string | null) => void;
  setGitNewBranchTarget: (target: GitNewBranchTarget | null) => void;
  setGitDeleteBranchTarget: (target: GitDeleteBranchTarget | null) => void;
  setGitMergeModalOpen: (v: boolean) => void;
  setGitRebaseModalOpen: (v: boolean) => void;
  setGitResetTarget: (target: GitResetTarget | null) => void;
  setGitStashModalOpen: (v: boolean) => void;
  closeAllModals: () => void;
  updateSettings: (patch: Partial<IdeSettings>) => void;
  adjustUiFontSize: (delta: number) => void;
  resetUiFontSize: () => void;
  resetSettings: () => void;
  togglePowerSaveMode: () => void;
  applyLayoutFromSession: (patch: Partial<SessionState>) => void;
}

export const DEFAULT_LEFT_WIDTH = 240;
export const DEFAULT_BOTTOM_HEIGHT = 300;

/**
 * Viewport bounds for the resizable panes.
 *
 * The sidebar may take at most 45% of the width (capped at 480px) and the
 * bottom tool window at most 60% of the height, which is what keeps the editor
 * usable after a session restores a layout that was saved on a much larger
 * window.
 */
export function clampLeftWidth(width: number): number {
  if (typeof window === "undefined") return width;
  const maxW = Math.min(480, Math.max(240, Math.floor(window.innerWidth * 0.45)));
  return Math.min(maxW, Math.max(180, Math.round(width)));
}

export function clampBottomHeight(height: number): number {
  if (typeof window === "undefined") return height;
  const maxH = Math.max(240, Math.floor(window.innerHeight * 0.6));
  return Math.min(maxH, Math.max(140, Math.round(height)));
}

let nextToastId = 1;

export const useUiStore = create<UiState>((set, get) => ({
  leftWidth: DEFAULT_LEFT_WIDTH,
  bottomHeight: DEFAULT_BOTTOM_HEIGHT,
  leftOpen: true,
  leftTab: "project",
  bottomOpen: true,
  bottomTab: "git",
  mobileActivePane: "editor",
  markdownMode: "preview",
  htmlPreviewMode: "preview",
  htmlPreviewVersion: 0,
  previewCentered: false,
  zenMode: false,
  zenSnapshot: null,
  windowFocused: true,
  statusMessage: "Ready",
  toasts: [],
  quickOpenVisible: false,
  globalSearchVisible: false,
  settingsModalTab: null,
  newEntryModalMode: null,
  localHistoryVisible: false,
  putLabelVisible: false,
  invalidateCachesVisible: false,
  aboutModalVisible: false,
  updateModalVisible: false,
  gitPushModalOpen: false,
  gitCloneModalOpen: false,
  newWorkspaceModalOpen: false,
  workspacePickerOpen: false,
  pendingOpenProject: null,
  gitNewTagTarget: null,
  gitDeleteTagName: null,
  gitNewBranchTarget: null,
  gitDeleteBranchTarget: null,
  gitMergeModalOpen: false,
  gitRebaseModalOpen: false,
  gitResetTarget: null,
  gitStashModalOpen: false,
  commitFocusTrigger: 0,
  skippedUpdateVersion: null,
  platformInfo: null,
  ...DEFAULT_IDE_SETTINGS,

  setLeftWidth: (w) => {
    set({ leftWidth: clampLeftWidth(w) });
  },
  setBottomHeight: (h) => {
    set({ bottomHeight: clampBottomHeight(h) });
  },
  clampLayoutToViewport: () =>
    set((s) => ({
      leftWidth: clampLeftWidth(s.leftWidth),
      bottomHeight: clampBottomHeight(s.bottomHeight),
    })),

  toggleLeftTab: (tab) => {
    const { leftOpen, leftTab, zenMode } = get();
    const isCompact =
      typeof window !== "undefined" && window.innerWidth < COMPACT_VIEWPORT_MAX_WIDTH;
    if (isCompact) {
      set({
        zenMode: false,
        zenSnapshot: null,
        leftTab: tab,
        mobileActivePane: "files",
      });
      return;
    }
    if (zenMode) {
      set({ zenMode: false, zenSnapshot: null, leftOpen: true, leftTab: tab });
      return;
    }
    if (leftOpen && leftTab === tab) {
      set({ leftOpen: false });
    } else {
      set({ leftOpen: true, leftTab: tab });
    }
  },

  setLeftOpen: (open) => set({ leftOpen: open }),

  toggleBottomTab: (tab) => {
    const { bottomOpen, bottomTab, zenMode } = get();
    const isCompact =
      typeof window !== "undefined" && window.innerWidth < COMPACT_VIEWPORT_MAX_WIDTH;
    if (isCompact) {
      set({
        zenMode: false,
        zenSnapshot: null,
        bottomTab: tab,
        mobileActivePane: tab === "terminal" ? "terminal" : "git",
      });
      return;
    }
    if (zenMode) {
      set({ zenMode: false, zenSnapshot: null, bottomOpen: true, bottomTab: tab });
      return;
    }
    if (bottomOpen && bottomTab === tab) {
      set({ bottomOpen: false });
    } else {
      set({ bottomOpen: true, bottomTab: tab });
    }
  },

  setBottomOpen: (open) => set({ bottomOpen: open }),

  setMobileActivePane: (pane) =>
    set((s) => ({
      mobileActivePane: pane,
      ...(pane === "git" ? { bottomTab: "git" as const } : {}),
      ...(pane === "terminal" ? { bottomTab: "terminal" as const } : {}),
      ...(s.zenMode ? { zenMode: false, zenSnapshot: null } : {}),
    })),

  openGitAndFocusCommit: () =>
    set((s) => ({
      zenMode: false,
      zenSnapshot: null,
      bottomOpen: true,
      bottomTab: "git",
      mobileActivePane: "git",
      commitFocusTrigger: s.commitFocusTrigger + 1,
    })),

  setMarkdownMode: (mode) => set({ markdownMode: mode }),
  setHtmlPreviewMode: (mode) => set({ htmlPreviewMode: mode }),
  bumpHtmlPreviewVersion: () =>
    set((s) => ({ htmlPreviewVersion: s.htmlPreviewVersion + 1 })),
  togglePreviewCentered: () => set((s) => ({ previewCentered: !s.previewCentered })),

  toggleZenMode: () => {
    const { zenMode, leftOpen, bottomOpen, zenSnapshot } = get();
    if (!zenMode) {
      set({
        zenMode: true,
        zenSnapshot: { leftOpen, bottomOpen },
        leftOpen: false,
        bottomOpen: false,
      });
    } else {
      set({
        zenMode: false,
        leftOpen: zenSnapshot?.leftOpen ?? true,
        bottomOpen: zenSnapshot?.bottomOpen ?? true,
        zenSnapshot: null,
      });
    }
  },

  setWindowFocused: (focused) => set({ windowFocused: focused }),
  setStatusMessage: (msg) => set({ statusMessage: msg }),
  pushToast: (kind, message) => {
    const id = nextToastId++;
    set((s) => ({
      statusMessage: message,
      toasts: [...s.toasts.slice(-3), { id, kind, message }],
    }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4500);
  },
  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clearToasts: () => set({ toasts: [] }),
  setQuickOpenVisible: (v) => set({ quickOpenVisible: v }),
  setGlobalSearchVisible: (v) => set({ globalSearchVisible: v }),
  setSettingsModalTab: (tab) => set({ settingsModalTab: tab }),
  setNewEntryModalMode: (mode) => set({ newEntryModalMode: mode }),
  setLocalHistoryVisible: (v) => set({ localHistoryVisible: v }),
  setPutLabelVisible: (v) => set({ putLabelVisible: v }),
  setInvalidateCachesVisible: (v) => set({ invalidateCachesVisible: v }),
  setAboutModalVisible: (v) => set({ aboutModalVisible: v }),
  setUpdateModalVisible: (v) => set({ updateModalVisible: v }),
  setSkippedUpdateVersion: (v) => set({ skippedUpdateVersion: v }),
  setGitPushModalOpen: (v) => set({ gitPushModalOpen: v }),
  setGitCloneModalOpen: (v) => set({ gitCloneModalOpen: v }),
  setNewWorkspaceModalOpen: (v) => set({ newWorkspaceModalOpen: v }),
  setWorkspacePickerOpen: (v) => set({ workspacePickerOpen: v }),
  setGitNewTagTarget: (target) => set({ gitNewTagTarget: target }),
  setPendingOpenProject: (target) => set({ pendingOpenProject: target }),
  setGitDeleteTagName: (name) => set({ gitDeleteTagName: name }),
  setGitNewBranchTarget: (target) => set({ gitNewBranchTarget: target }),
  setGitDeleteBranchTarget: (target) => set({ gitDeleteBranchTarget: target }),
  setGitMergeModalOpen: (v) => set({ gitMergeModalOpen: v }),
  setGitRebaseModalOpen: (v) => set({ gitRebaseModalOpen: v }),
  setGitResetTarget: (target) => set({ gitResetTarget: target }),
  setGitStashModalOpen: (v) => set({ gitStashModalOpen: v }),
  setPlatformInfo: (info) => set({ platformInfo: info }),
  closeAllModals: () =>
    set({
      quickOpenVisible: false,
      globalSearchVisible: false,
      settingsModalTab: null,
      newEntryModalMode: null,
      localHistoryVisible: false,
      putLabelVisible: false,
      invalidateCachesVisible: false,
      aboutModalVisible: false,
      updateModalVisible: false,
      gitPushModalOpen: false,
      gitCloneModalOpen: false,
      newWorkspaceModalOpen: false,
      workspacePickerOpen: false,
      pendingOpenProject: null,
      gitNewTagTarget: null,
      gitDeleteTagName: null,
      gitNewBranchTarget: null,
      gitDeleteBranchTarget: null,
      gitMergeModalOpen: false,
      gitRebaseModalOpen: false,
      gitResetTarget: null,
      gitStashModalOpen: false,
    }),

  updateSettings: (patch) =>
    set((s) => ({
      theme: patch.theme ?? s.theme,
      language:
        patch.language === "en" || patch.language === "zh-CN"
          ? patch.language
          : s.language,
      uiFontFamily:
        patch.uiFontFamily !== undefined && patch.uiFontFamily.trim()
          ? patch.uiFontFamily.trim()
          : s.uiFontFamily,
      uiFontSize:
        patch.uiFontSize !== undefined && !Number.isNaN(patch.uiFontSize)
          ? Math.min(20, Math.max(10, Math.round(patch.uiFontSize * 2) / 2))
          : s.uiFontSize,
      editorFontFamily:
        patch.editorFontFamily !== undefined && patch.editorFontFamily.trim()
          ? patch.editorFontFamily.trim()
          : s.editorFontFamily,
      editorFontSize:
        patch.editorFontSize !== undefined && !Number.isNaN(patch.editorFontSize)
          ? Math.min(28, Math.max(9, Math.round(patch.editorFontSize * 10) / 10))
          : s.editorFontSize,
      editorLineHeight:
        patch.editorLineHeight !== undefined && !Number.isNaN(patch.editorLineHeight)
          ? Math.min(2.6, Math.max(1.0, Math.round(patch.editorLineHeight * 10) / 10))
          : s.editorLineHeight,
      tabSize:
        patch.tabSize !== undefined
          ? patch.tabSize === 4
            ? 4
            : 2
          : s.tabSize,
      wordWrap: patch.wordWrap ?? s.wordWrap,
      showLineNumbers: patch.showLineNumbers ?? s.showLineNumbers,
      highlightActiveLine: patch.highlightActiveLine ?? s.highlightActiveLine,
      autoSaveOnBlur: patch.autoSaveOnBlur ?? s.autoSaveOnBlur,
      autoSaveDelayMs:
        patch.autoSaveDelayMs !== undefined
          ? Math.min(10000, Math.max(300, Math.round(patch.autoSaveDelayMs)))
          : s.autoSaveDelayMs,
      defaultEol: patch.defaultEol ?? s.defaultEol,
      powerSaveMode: patch.powerSaveMode ?? s.powerSaveMode,
      keybindings: patch.keybindings !== undefined ? { ...patch.keybindings } : s.keybindings,
      autoCheckUpdates: patch.autoCheckUpdates ?? s.autoCheckUpdates,
      updateMirrorPrefix:
        patch.updateMirrorPrefix !== undefined
          ? patch.updateMirrorPrefix.trim()
          : s.updateMirrorPrefix,
      projectOpenMode:
        patch.projectOpenMode === "ask" ||
        patch.projectOpenMode === "this-window" ||
        patch.projectOpenMode === "new-window"
          ? patch.projectOpenMode
          : s.projectOpenMode,
      localChangesViewMode:
        patch.localChangesViewMode === "flat" || patch.localChangesViewMode === "tree"
          ? patch.localChangesViewMode
          : s.localChangesViewMode,
    })),

  adjustUiFontSize: (delta) =>
    set((s) => {
      const next = Math.min(20, Math.max(10, Math.round((s.uiFontSize + delta) * 2) / 2));
      return {
        uiFontSize: next,
        statusMessage: translate(s.language, "status.uiFontSize", {
          size: next,
          percent: Math.round((next / 12) * 100),
        }),
      };
    }),

  resetUiFontSize: () =>
    set((s) => ({
      uiFontSize: DEFAULT_IDE_SETTINGS.uiFontSize,
      statusMessage: translate(s.language, "status.uiFontSizeReset", {
        size: DEFAULT_IDE_SETTINGS.uiFontSize,
      }),
    })),

  resetSettings: () => set({ ...DEFAULT_IDE_SETTINGS, keybindings: {} }),

  togglePowerSaveMode: () => {
    const next = !get().powerSaveMode;
    const lang = get().language;
    set({
      powerSaveMode: next,
      statusMessage: translate(
        lang,
        next ? "status.powerSaveOn" : "status.powerSaveOff",
      ),
    });
  },

  applyLayoutFromSession: (patch) =>
    set((s) => ({
      leftWidth: patch.leftWidth !== undefined ? clampLeftWidth(patch.leftWidth) : s.leftWidth,
      bottomHeight:
        patch.bottomHeight !== undefined ? clampBottomHeight(patch.bottomHeight) : s.bottomHeight,
      leftOpen: patch.leftOpen ?? s.leftOpen,
      leftTab: patch.leftTab ?? s.leftTab,
      bottomOpen: patch.bottomOpen ?? s.bottomOpen,
      bottomTab: patch.bottomTab ?? s.bottomTab,
      previewCentered: patch.previewCentered ?? s.previewCentered,
      theme: patch.theme ?? s.theme,
      language:
        patch.language === "en" || patch.language === "zh-CN"
          ? patch.language
          : s.language,
      uiFontFamily: patch.uiFontFamily ?? s.uiFontFamily,
      uiFontSize:
        patch.uiFontSize !== undefined && !Number.isNaN(patch.uiFontSize)
          ? Math.min(20, Math.max(10, Math.round(patch.uiFontSize * 2) / 2))
          : s.uiFontSize,
      editorFontFamily: patch.editorFontFamily ?? s.editorFontFamily,
      editorFontSize: patch.editorFontSize ?? s.editorFontSize,
      editorLineHeight: patch.editorLineHeight ?? s.editorLineHeight,
      tabSize: patch.tabSize ?? s.tabSize,
      wordWrap: patch.wordWrap ?? s.wordWrap,
      showLineNumbers: patch.showLineNumbers ?? s.showLineNumbers,
      highlightActiveLine: patch.highlightActiveLine ?? s.highlightActiveLine,
      autoSaveOnBlur: patch.autoSaveOnBlur ?? s.autoSaveOnBlur,
      autoSaveDelayMs: patch.autoSaveDelayMs ?? s.autoSaveDelayMs,
      defaultEol: patch.defaultEol ?? s.defaultEol,
      powerSaveMode: patch.powerSaveMode ?? s.powerSaveMode,
      keybindings: patch.keybindings ?? s.keybindings,
      autoCheckUpdates: patch.autoCheckUpdates ?? s.autoCheckUpdates,
      updateMirrorPrefix: patch.updateMirrorPrefix ?? s.updateMirrorPrefix,
      projectOpenMode:
        patch.projectOpenMode === "ask" ||
        patch.projectOpenMode === "this-window" ||
        patch.projectOpenMode === "new-window"
          ? patch.projectOpenMode
          : s.projectOpenMode,
      localChangesViewMode:
        patch.localChangesViewMode === "flat" || patch.localChangesViewMode === "tree"
          ? patch.localChangesViewMode
          : s.localChangesViewMode,
      skippedUpdateVersion:
        patch.skippedUpdateVersion !== undefined
          ? patch.skippedUpdateVersion
          : s.skippedUpdateVersion,
    })),
}));
