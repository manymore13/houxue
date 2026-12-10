import type { DirSignature } from "../types/models";
import { dirname, isSamePath, pathKey } from "./pathUtils.ts";

/** `/` and `D:\` — refreshing those is never useful and always expensive. */
function isFilesystemRoot(path: string): boolean {
  return path === "/" || /^[A-Za-z]:[\\/]?$/.test(path);
}

/**
 * Parent directories of the changed paths — the smallest subtree that can have
 * changed visually. Refreshing just these is what keeps a big tree cheap when
 * the watcher reports a single new file.
 */
export function affectedParentDirs(paths: string[]): string[] {
  const seen = new Map<string, string>();
  for (const path of paths) {
    if (!path) continue;
    const parent = dirname(path);
    if (!parent || isSamePath(parent, path) || isFilesystemRoot(parent)) continue;
    const key = pathKey(parent);
    if (!seen.has(key)) seen.set(key, parent);
  }
  return [...seen.values()];
}

export function signatureKey(signature: DirSignature): string {
  return signature.exists ? `m:${signature.modifiedMs}` : "gone";
}

/** Directories whose structural fingerprint changed since the last poll. */
export function changedSignatures(
  previous: Map<string, string>,
  next: DirSignature[],
): string[] {
  const changed: string[] = [];
  for (const signature of next) {
    if (previous.get(pathKey(signature.path)) !== signatureKey(signature)) {
      changed.push(signature.path);
    }
  }
  return changed;
}

export function seedSignatures(signatures: DirSignature[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const signature of signatures) {
    map.set(pathKey(signature.path), signatureKey(signature));
  }
  return map;
}

/**
 * The directories worth fingerprinting: the workspace root plus everything the
 * tree currently has expanded. Collapsed folders are refreshed when they open.
 */
export function watchableDirs(
  root: string | null,
  expanded: Record<string, boolean>,
): string[] {
  if (!root) return [];
  const out = new Map<string, string>();
  out.set(pathKey(root), root);
  for (const [path, open] of Object.entries(expanded)) {
    if (open) out.set(pathKey(path), path);
  }
  return [...out.values()];
}

/**
 * Keeps the directories the user can actually see, so a refresh never touches
 * folders that were never loaded.
 */
export function visibleDirs(
  candidates: string[],
  root: string | null,
  loaded: Record<string, unknown>,
): string[] {
  if (!root) return [];
  const loadedKeys = new Set(Object.keys(loaded).map((k) => pathKey(k)));
  const rootKey = pathKey(root);
  return candidates.filter((dir) => {
    const key = pathKey(dir);
    return key === rootKey || loadedKeys.has(key);
  });
}
