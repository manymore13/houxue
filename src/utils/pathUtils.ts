/**
 * Cross-platform path helpers.
 *
 * Everything that manipulates a filesystem path in the UI goes through this
 * module — never through `${root}\${name}` string concatenation. The app runs
 * against two flavours at once:
 *
 *   Windows desktop → `C:\dev\IDER\src\main.ts`, UNC `\\server\share`
 *   Android / POSIX → `/data/user/0/com.houxue.app/workspaces/notes/a.md`
 *
 * A path keeps the flavour it arrived with. Helpers detect that flavour from
 * the path itself (drive letter / UNC prefix vs. leading `/`), so no platform
 * global or async platform probe is needed, and a POSIX path can never be
 * mangled into `\data\user\0\...` by a Windows-only assumption.
 */

/** Extracts the repository folder name from a git URL. */
export function repoNameFromUrl(raw: string): string {
  const trimmed = raw.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  if (!trimmed) return "";
  const withoutGit = trimmed.replace(/\.git$/i, "");
  const last = withoutGit.split(/[/\\:]/).pop() ?? "";
  return last.trim();
}

/** True when the path is a Windows drive path or a UNC share. */
export function isWindowsPath(path: string): boolean {
  if (/^[a-zA-Z]:/.test(path)) return true;
  if (path.startsWith("\\\\") || path.startsWith("//")) return true;
  if (path.startsWith("/")) return false;
  return path.includes("\\");
}

/** Separator used by the path's own flavour. */
export function separatorOf(path: string): "/" | "\\" {
  return isWindowsPath(path) ? "\\" : "/";
}

export function isAbsolutePath(path: string): boolean {
  if (!path) return false;
  if (isWindowsPath(path)) {
    return /^[a-zA-Z]:/.test(path) || path.startsWith("\\\\") || path.startsWith("//");
  }
  return path.startsWith("/");
}

function collapseSegments(segments: string[], absolute: boolean): string[] {
  const out: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (out.length > 0 && out[out.length - 1] !== "..") out.pop();
      else if (!absolute) out.push("..");
      continue;
    }
    out.push(segment);
  }
  return out;
}

/**
 * Canonical form of a path: native separators, no `.`/`..`, no duplicated or
 * trailing separators (except a root such as `/`, `C:\` or `\\server\share`).
 */
export function normalizePath(path: string): string {
  if (!path) return path;

  if (!isWindowsPath(path)) {
    const posix = path.replace(/\\/g, "/");
    const absolute = posix.startsWith("/");
    const body = collapseSegments(posix.split("/"), absolute).join("/");
    if (absolute) return `/${body}`;
    return body || ".";
  }

  let rest = path.replace(/\//g, "\\");
  let root = "";

  if (rest.startsWith("\\\\")) {
    const parts = rest.replace(/^\\+/, "").split("\\");
    const server = parts.shift() ?? "";
    const share = parts.shift() ?? "";
    root = `\\\\${server}${share ? `\\${share}` : ""}`;
    rest = parts.join("\\");
  } else {
    const drive = /^([a-zA-Z]:)\\?/.exec(rest);
    if (drive) {
      root = `${drive[1]}\\`;
      rest = rest.slice(drive[0].length);
    }
  }

  const absolute = Boolean(root) || rest.startsWith("\\");
  const body = collapseSegments(rest.split("\\"), absolute).join("\\");
  if (root) {
    if (!body) return root;
    return root.endsWith("\\") ? `${root}${body}` : `${root}\\${body}`;
  }
  return body || (absolute ? "\\" : ".");
}

/** Joins path segments, normalising the result to the base's flavour. */
export function joinPath(base: string, ...parts: string[]): string {
  let accumulated = base ?? "";
  for (const part of parts) {
    if (!part) continue;
    if (isAbsolutePath(part)) {
      accumulated = part;
      continue;
    }
    if (!accumulated) {
      accumulated = part;
      continue;
    }
    const sep = separatorOf(accumulated);
    accumulated = `${accumulated.replace(/[/\\]+$/, "")}${sep}${part}`;
  }
  return normalizePath(accumulated);
}

/** Parent directory; the root is its own parent. */
export function dirname(path: string): string {
  if (!path) return "";
  const normalized = normalizePath(path);
  const sep = separatorOf(normalized);
  const trimmed = normalized.replace(/[/\\]+$/, "");
  if (!trimmed) return normalized || sep;

  if (/^[a-zA-Z]:$/.test(trimmed)) return `${trimmed}${sep}`;
  if (trimmed.startsWith("\\\\")) {
    const parts = trimmed.replace(/^\\+/, "").split("\\");
    if (parts.length <= 2) return `\\\\${parts.join("\\")}`;
  }

  const index = trimmed.lastIndexOf(sep);
  if (index < 0) return ".";
  if (index === 0) return sep;
  const head = trimmed.slice(0, index);
  if (/^[a-zA-Z]:$/.test(head)) return `${head}${sep}`;
  return head;
}

/** Final segment of a path. */
export function basename(path: string): string {
  if (!path) return "";
  const normalized = normalizePath(path).replace(/[/\\]+$/, "");
  if (!normalized) return "";
  const sep = separatorOf(normalized);
  const index = normalized.lastIndexOf(sep);
  return index < 0 ? normalized : normalized.slice(index + 1);
}

/** True when both paths point at the same entry (case-insensitive on Windows). */
export function isSamePath(a: string, b: string): boolean {
  if (!a || !b) return false;
  const left = normalizePath(a);
  const right = normalizePath(b);
  return isWindowsPath(left) ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/**
 * True when `child` sits strictly below `parent`. Segment-aware, so
 * `/data/app` does not "contain" `/data/application`.
 */
export function isPathInside(parent: string, child: string): boolean {
  if (!parent || !child) return false;
  const root = normalizePath(parent);
  const target = normalizePath(child);
  const win = isWindowsPath(root);
  const sep = win ? "\\" : "/";
  const a = win ? root.toLowerCase() : root;
  const b = win ? target.toLowerCase() : target;
  const prefix = a.endsWith(sep) ? a : `${a}${sep}`;
  return b.startsWith(prefix);
}

/**
 * Path of `target` relative to `root`, always with forward slashes (the form
 * git and the search APIs speak), or null when target is outside the root.
 */
export function relativeTo(root: string, target: string): string | null {
  const rootNormalized = normalizePath(root);
  const rootTrimmed = rootNormalized.replace(/[/\\]+$/, "") || rootNormalized;
  const targetNormalized = normalizePath(target);
  if (isSamePath(rootTrimmed, targetNormalized)) return "";
  if (!isPathInside(rootTrimmed, targetNormalized)) return null;
  const rootEndsWithSeparator = /[/\\]$/.test(rootTrimmed);
  const offset = rootTrimmed.length + (rootEndsWithSeparator ? 0 : 1);
  return targetNormalized.slice(offset).replace(/\\/g, "/");
}

/** Stable map key for paths; only Windows folds case. */
export function pathKey(path: string): string {
  const normalized = normalizePath(path);
  return isWindowsPath(normalized) ? normalized.toLowerCase() : normalized;
}
