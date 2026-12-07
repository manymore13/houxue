import { create } from "zustand";
import type { BottomToolTab, LeftToolTab, MarkdownViewMode } from "../types/models";

export type ToastKind = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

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
  toasts: ToastItem[];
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
  pushToast: (kind: ToastKind, message: string) => void;
  dismissToast: (id: number) => void;
  clearToasts: () => void;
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

let nextToastId = 1;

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
  statusMessage: "Ready",
  toasts: [],
  quickOpenVisible: false,
  globalSearchVisible: false,
  commitFocusTrigger: 0,

  setLeftWidth: (w) => {
    const maxW = Math.min(480, Math.max(240, Math.floor(window.innerWidth * 0.45)));
    set({ leftWidth: Math.min(maxW, Math.max(160, Math.round(w))) });
  },
  setBottomHeight: (h) => {
    const maxH = Math.min(540, Math.max(220, Math.floor(window.innerHeight * 0.6)));
    set({ bottomHeight: Math.min(maxH, Math.max(140, Math.round(h))) });
  },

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
