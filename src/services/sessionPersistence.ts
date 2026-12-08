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
  };
}

export async function persistSessionNow(): Promise<void> {
  await backend.saveSession(buildSessionSnapshot());
}
