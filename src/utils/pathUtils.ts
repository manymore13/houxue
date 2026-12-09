/** Cross-platform filesystem path helpers shared by the UI layer. */

/**
 * Extracts the repository folder name from a git URL.
 *
 * Handles `https://host/org/repo.git`, `git@host:org/repo.git`,
 * `ssh://host/org/repo` and plain local paths.
 */
export function repoNameFromUrl(raw: string): string {
  const trimmed = raw.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  if (!trimmed) return "";
  const withoutGit = trimmed.replace(/\.git$/i, "");
  const last = withoutGit.split(/[/\\:]/).pop() ?? "";
  return last.trim();
}

/** Returns the parent directory of a path, or "" when there is none. */
export function parentDirectoryOf(path: string): string {
  const trimmed = path.trim().replace(/[/\\]+$/, "");
  if (!trimmed) return "";
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (idx < 0) return "";
  if (idx === 0) return "/";
  const head = trimmed.slice(0, idx);
  // Preserve Windows drive roots: "C:" -> "C:\"
  if (/^[a-zA-Z]:$/.test(head)) return `${head}\\`;
  return head;
}

/** Joins a base directory and a child name using the base's separator style. */
export function joinFsPath(base: string, name: string): string {
  if (!base) return name;
  const sep = /^[a-zA-Z]:[\\/]/.test(base) || base.includes("\\") ? "\\" : "/";
  return `${base.replace(/[/\\]+$/, "")}${sep}${name}`;
}
