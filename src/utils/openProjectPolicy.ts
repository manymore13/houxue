import type { ProjectOpenMode } from "../types/models";
import { isSamePath, normalizePath } from "./pathUtils.ts";

export type ProjectOpenDecision = "noop" | "this-window" | "new-window" | "ask";

export interface ProjectOpenContext {
  currentRootPath: string | null;
  targetPath: string;
  mode: ProjectOpenMode;
  isMobile: boolean;
}

/**
 * Pure decision function for opening a workspace folder.
 *
 * - If the target folder is already open in the current window -> "noop".
 * - If no workspace is open yet, or on mobile (single-window) -> "this-window".
 * - Otherwise honor the user's saved `ProjectOpenMode` ("ask" | "this-window" | "new-window").
 */
export function resolveProjectOpenDecision(ctx: ProjectOpenContext): ProjectOpenDecision {
  const cleanTarget = normalizePath(ctx.targetPath);
  if (!cleanTarget) return "noop";

  if (ctx.currentRootPath && isSamePath(ctx.currentRootPath, cleanTarget)) {
    return "noop";
  }

  if (!ctx.currentRootPath || ctx.isMobile) {
    return "this-window";
  }

  if (ctx.mode === "this-window") return "this-window";
  if (ctx.mode === "new-window") return "new-window";
  return "ask";
}
