import {
  IdeaFolderIcon,
  IdeaMarkdownIcon,
  IdeaJsonIcon,
  IdeaJsIcon,
  IdeaTsIcon,
  IdeaImageIcon,
  IdeaHtmlIcon,
  IdeaCssIcon,
  IdeaPythonIcon,
  IdeaConfigIcon,
  IdeaShellIcon,
  IdeaGitFileIcon,
  IdeaTextFileIcon,
} from "../components/icons/IdeaIcons";
import type { GitFileStatusKind } from "../types/models";

const IGNORED_DIRS = new Set([
  "node_modules",
  "dist",
  "target",
  ".wrangler",
  ".git",
  ".idea",
  ".vscode",
  "__pycache__",
  "build",
  "out",
]);

export function isIgnoredDirName(name: string): boolean {
  return IGNORED_DIRS.has(name.toLowerCase());
}

export function FileTypeIcon({
  name,
  isDir,
  isOpen,
  size = 15,
}: {
  name: string;
  isDir?: boolean;
  isOpen?: boolean;
  size?: number;
}) {
  if (isDir) {
    return (
      <IdeaFolderIcon
        size={size}
        open={isOpen}
        excluded={isIgnoredDirName(name)}
        className="shrink-0"
      />
    );
  }

  const lower = name.toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
    return <IdeaMarkdownIcon size={size} className="shrink-0" />;
  }
  if (lower.endsWith(".json") || lower.endsWith(".jsonc")) {
    return <IdeaJsonIcon size={size} className="shrink-0" />;
  }
  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".mts")) {
    return <IdeaTsIcon size={size} className="shrink-0" />;
  }
  if (lower.endsWith(".js") || lower.endsWith(".jsx") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return <IdeaJsIcon size={size} className="shrink-0" />;
  }
  if (/\.(png|jpg|jpeg|webp|gif|svg|bmp|ico)$/i.test(lower)) {
    return <IdeaImageIcon size={size} className="shrink-0" />;
  }
  if (lower.endsWith(".html") || lower.endsWith(".htm") || lower.endsWith(".xml")) {
    return <IdeaHtmlIcon size={size} className="shrink-0" />;
  }
  if (lower.endsWith(".css") || lower.endsWith(".scss") || lower.endsWith(".less")) {
    return <IdeaCssIcon size={size} className="shrink-0" />;
  }
  if (lower.endsWith(".py")) {
    return <IdeaPythonIcon size={size} className="shrink-0" />;
  }
  if (/\.(sh|ps1|bat|cmd)$/i.test(lower)) {
    return <IdeaShellIcon size={size} className="shrink-0" />;
  }
  if (lower === ".gitignore" || lower === ".gitattributes" || lower === ".gitmodules") {
    return <IdeaGitFileIcon size={size} className="shrink-0" />;
  }
  if (/\.(yaml|yml|toml|ini|conf|env|lock)$/i.test(lower)) {
    return <IdeaConfigIcon size={size} className="shrink-0" />;
  }
  return <IdeaTextFileIcon size={size} className="shrink-0" />;
}

/**
 * IntelliJ IDEA 2024.3.1.1 Classic Light Git file status colors:
 * - M / R (Modified / Renamed): #0032A0 (Classic Blue)
 * - A (Added / Staged new): #0A7700 (Classic Green)
 * - U (Unversioned / Untracked): #8B3C2B (Classic Terracotta Rust-Brown)
 * - D (Deleted): #616161 (Gray strikethrough)
 * - C (Conflict): #D51010 (Red)
 */
export function gitStatusTextClass(
  status?: GitFileStatusKind,
  opts?: { untracked?: boolean; isIgnored?: boolean },
): string {
  if (opts?.isIgnored) {
    return "text-[var(--git-ignored)]";
  }
  if (opts?.untracked || status === "U") {
    return "text-[var(--git-unversioned)]";
  }
  switch (status) {
    case "M":
    case "R":
      return "text-[var(--git-modified)]";
    case "A":
      return "text-[var(--git-added)]";
    case "D":
      return "text-[var(--git-deleted)] line-through";
    case "C":
      return "text-[var(--git-conflict)]";
    default:
      return "text-[var(--text-primary)]";
  }
}
