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
    skippedUpdateVersion: ui.skippedUpdateVersion,
  };
}

let sessionHydrated = Boolean(import.meta.hot?.data?.sessionHydrated);

export function markSessionHydrated(): void {
  sessionHydrated = true;
}

export function isSessionHydrated(): boolean {
  return sessionHydrated;
}

if (import.meta.hot) {
  import.meta.hot.dispose((data) => {
    data.sessionHydrated = sessionHydrated;
  });
}

export async function persistSessionNow(opts?: { force?: boolean }): Promise<void> {
  if (!sessionHydrated && !opts?.force) return;
  await backend.saveSession(buildSessionSnapshot());
}
