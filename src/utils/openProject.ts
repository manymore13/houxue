import { backend } from "../services/backend";
import { persistSessionNow } from "../services/sessionPersistence";
import { useEditorStore } from "../stores/editorStore";
import { useUiStore } from "../stores/uiStore";
import { extractBaseName, useWorkspaceStore } from "../stores/workspaceStore";
import { isSamePath, normalizePath } from "./pathUtils";
import { resolveProjectOpenDecision } from "./openProjectPolicy";

export async function openProjectInThisWindow(path: string): Promise<void> {
  const cleanTarget = normalizePath(path);
  await useEditorStore.getState().saveAllDirty();
  useEditorStore.getState().clearTabs();
  await useWorkspaceStore.getState().openWorkspace(cleanTarget);
}

export async function openProjectInNewWindow(path: string): Promise<void> {
  const cleanTarget = normalizePath(path);
  const ws = useWorkspaceStore.getState();
  const prevRecent = ws.recentWorkspaces.filter((r) => !isSamePath(r, cleanTarget));
  ws.setRecentWorkspaces([cleanTarget, ...prevRecent].slice(0, 10));
  void persistSessionNow();

  try {
    await backend.openInNewWindow(cleanTarget);
    useUiStore
      .getState()
      .setStatusMessage(`Opened ${extractBaseName(cleanTarget)} in a new window`);
  } catch (err) {
    useUiStore
      .getState()
      .pushToast("error", `Failed to open in new window: ${String(err)}`);
  }
}

/**
 * Unified entry point for opening a project folder.
 *
 * When another project is already open on desktop and the user's preference is
 * `"ask"`, opens the IntelliJ-style "This Window / New Window" modal instead of
 * silently replacing the current workspace.
 */
export async function requestOpenProject(
  path: string,
  opts?: { title?: string },
): Promise<void> {
  const cleanTarget = normalizePath(path);
  if (!cleanTarget) return;

  const ui = useUiStore.getState();
  const currentRootPath = useWorkspaceStore.getState().rootPath;
  const isMobile = ui.platformInfo !== null && ui.platformInfo.kind !== "desktop";

  const decision = resolveProjectOpenDecision({
    currentRootPath,
    targetPath: cleanTarget,
    mode: ui.projectOpenMode,
    isMobile,
  });

  if (decision === "noop") {
    ui.setStatusMessage(`Project '${extractBaseName(cleanTarget)}' is already open`);
    return;
  }

  if (decision === "this-window") {
    await openProjectInThisWindow(cleanTarget);
    return;
  }

  if (decision === "new-window") {
    await openProjectInNewWindow(cleanTarget);
    return;
  }

  ui.setPendingOpenProject({
    path: cleanTarget,
    title: opts?.title ?? "Open Project",
  });
}
