import { create } from "zustand";
import type { BottomToolTab, LeftToolTab, MarkdownViewMode } from "../types/models";

interface UiState {
  leftWidth: number;
  bottomHeight: number;
  leftOpen: boolean;
  leftTab: LeftToolTab;
  bottomOpen: boolean;
  bottomTab: BottomToolTab;
  markdownMode: MarkdownViewMode;
  previewCentered: boolean;
  zenMode: boolean;
  zenSnapshot: { leftOpen: boolean; bottomOpen: boolean } | null;
  windowFocused: boolean;
  statusMessage: string;
  quickOpenVisible: boolean;
  globalSearchVisible: boolean;
  commitFocusTrigger: number;

  setLeftWidth: (w: number) => void;
  setBottomHeight: (h: number) => void;
  toggleLeftTab: (tab: LeftToolTab) => void;
  setLeftOpen: (open: boolean) => void;
  toggleBottomTab: (tab: BottomToolTab) => void;
  setBottomOpen: (open: boolean) => void;
  openGitAndFocusCommit: () => void;
  setMarkdownMode: (mode: MarkdownViewMode) => void;
  togglePreviewCentered: () => void;
  toggleZenMode: () => void;
  setWindowFocused: (focused: boolean) => void;
  setStatusMessage: (msg: string) => void;
  setQuickOpenVisible: (v: boolean) => void;
  setGlobalSearchVisible: (v: boolean) => void;
  applyLayoutFromSession: (patch: {
    leftWidth?: number;
    bottomHeight?: number;
    leftOpen?: boolean;
    leftTab?: LeftToolTab;
    bottomOpen?: boolean;
    bottomTab?: BottomToolTab;
    markdownMode?: MarkdownViewMode;
    previewCentered?: boolean;
  }) => void;
}

export const DEFAULT_LEFT_WIDTH = 240;
export const DEFAULT_BOTTOM_HEIGHT = 260;

export const useUiStore = create<UiState>((set, get) => ({
  leftWidth: DEFAULT_LEFT_WIDTH,
  bottomHeight: DEFAULT_BOTTOM_HEIGHT,
  leftOpen: true,
  leftTab: "project",
  bottomOpen: true,
  bottomTab: "git",
  markdownMode: "split",
  previewCentered: true,
  zenMode: false,
  zenSnapshot: null,
  windowFocused: true,
  statusMessage: "就绪",
  quickOpenVisible: false,
  globalSearchVisible: false,
  commitFocusTrigger: 0,

  setLeftWidth: (w) => set({ leftWidth: Math.min(480, Math.max(160, w)) }),
  setBottomHeight: (h) => set({ bottomHeight: Math.min(540, Math.max(140, h)) }),

  toggleLeftTab: (tab) => {
    const { leftOpen, leftTab, zenMode } = get();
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

  openGitAndFocusCommit: () =>
    set((s) => ({
      zenMode: false,
      zenSnapshot: null,
      bottomOpen: true,
      bottomTab: "git",
      commitFocusTrigger: s.commitFocusTrigger + 1,
    })),

  setMarkdownMode: (mode) => set({ markdownMode: mode }),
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
  setQuickOpenVisible: (v) => set({ quickOpenVisible: v }),
  setGlobalSearchVisible: (v) => set({ globalSearchVisible: v }),

  applyLayoutFromSession: (patch) =>
    set((s) => ({
      leftWidth: patch.leftWidth ?? s.leftWidth,
      bottomHeight: patch.bottomHeight ?? s.bottomHeight,
      leftOpen: patch.leftOpen ?? s.leftOpen,
      leftTab: patch.leftTab ?? s.leftTab,
      bottomOpen: patch.bottomOpen ?? s.bottomOpen,
      bottomTab: patch.bottomTab ?? s.bottomTab,
      markdownMode: patch.markdownMode ?? s.markdownMode,
      previewCentered: patch.previewCentered ?? s.previewCentered,
    })),
}));
