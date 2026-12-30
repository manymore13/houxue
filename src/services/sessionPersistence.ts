import { backend } from "./backend";
import { useEditorStore } from "../stores/editorStore";
import { useUiStore } from "../stores/uiStore";
import { useWorkspaceStore } from "../stores/workspaceStore";
import type { SessionState } from "../types/models";

export function buildSessionSnapshot(): SessionState {
  const ws = useWorkspaceStore.getState();
  const ed = useEditorStore.getState();
  const ui = useUiStore.getState();
  return {
    lastWorkspace: ws.rootPath,
    recentWorkspaces: ws.recentWorkspaces,
    openTabs: ed.tabs.map((t) => t.path),
    activeTabPath: ed.activeTabPath,
    leftWidth: ui.leftWidth,
    bottomHeight: ui.bottomHeight,
    leftOpen: ui.leftOpen,
    leftTab: ui.leftTab,
    bottomOpen: ui.bottomOpen,
    bottomTab: ui.bottomTab,
    markdownMode: ui.markdownMode,
    htmlPreviewMode: ui.htmlPreviewMode,
    previewCentered: ui.previewCentered,
    theme: ui.theme,
    language: ui.language,
    uiFontFamily: ui.uiFontFamily,
    uiFontSize: ui.uiFontSize,
    editorFontFamily: ui.editorFontFamily,
    editorFontSize: ui.editorFontSize,
    editorLineHeight: ui.editorLineHeight,
    tabSize: ui.tabSize,
    wordWrap: ui.wordWrap,
    showLineNumbers: ui.showLineNumbers,
    highlightActiveLine: ui.highlightActiveLine,
    autoSaveOnBlur: ui.autoSaveOnBlur,
    autoSaveDelayMs: ui.autoSaveDelayMs,
    defaultEol: ui.defaultEol,
    powerSaveMode: ui.powerSaveMode,
    keybindings: ui.keybindings,
    autoCheckUpdates: ui.autoCheckUpdates,
    updateMirrorPrefix: ui.updateMirrorPrefix,
    projectOpenMode: ui.projectOpenMode,
    localChangesViewMode: ui.localChangesViewMode,
    skippedUpdateVersion: ui.skippedUpdateVersion,
  };
}

const SESSION_HYDRATED_HMR_KEY = "__HOUXUE_SESSION_HYDRATED_HMR__";

let sessionHydrated = Boolean(
  import.meta.hot?.data?.sessionHydrated ??
    (import.meta.hot
      ? (globalThis as Record<string, unknown>)[SESSION_HYDRATED_HMR_KEY]
      : false),
);

export function markSessionHydrated(): void {
  sessionHydrated = true;
}

export function isSessionHydrated(): boolean {
  return sessionHydrated && useWorkspaceStore.getState().hydrated;
}

if (import.meta.hot) {
  import.meta.hot.dispose((data) => {
    data.sessionHydrated = sessionHydrated;
    (globalThis as Record<string, unknown>)[SESSION_HYDRATED_HMR_KEY] = sessionHydrated;
  });
}

export async function persistSessionNow(opts?: { force?: boolean }): Promise<void> {
  if (!isSessionHydrated() && !opts?.force) return;
  await backend.saveSession(buildSessionSnapshot());
}
