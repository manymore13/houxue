import { basename } from "./pathUtils.ts";

export const APP_WINDOW_TITLE = "Houxue";

/**
 * Formats the OS window / browser document title for the active workspace.
 * Places the project name first so Windows taskbar thumbnails remain readable.
 */
export function formatWindowTitle(
  rootPath: string | null,
  projectName?: string | null,
): string {
  if (!rootPath || !rootPath.trim()) {
    return APP_WINDOW_TITLE;
  }

  const trimmedName = projectName?.trim();
  const resolvedName = trimmedName || basename(rootPath).trim();

  if (!resolvedName) {
    return APP_WINDOW_TITLE;
  }

  return `${resolvedName} - ${APP_WINDOW_TITLE}`;
}
