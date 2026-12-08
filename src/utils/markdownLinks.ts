import { backend } from "../services/backend";
import { useEditorStore } from "../stores/editorStore";
import { useUiStore } from "../stores/uiStore";

export type ResolvedMarkdownLink =
  | { kind: "external"; url: string; display: string }
  | { kind: "anchor"; anchor: string; display: string }
  | { kind: "local"; filePath: string; anchor?: string; display: string }
  | { kind: "unsupported"; raw: string };

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Strip inline Markdown formatting and HTML tags from raw heading text
 * so source-level slugify matches rendered preview heading text.
 */
function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(\*\*|__|\*|_|\~\~)/g, "")
    .trim();
}

/**
 * GitHub-style heading slug generator (supports Chinese/Unicode, spaces -> hyphens).
 */
export function slugifyHeading(text: string): string {
  const cleaned = stripInlineMarkdown(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, "")
    .trim()
    .replace(/\s+/g, "-");
  return cleaned || "section";
}

export function createHeadingSlugger(): (text: string) => string {
  const counts = new Map<string, number>();
  return (text: string) => {
    const base = slugifyHeading(text);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen}`;
  };
}

/**
 * Find the 1-based line number of a Markdown heading matching the given anchor slug.
 */
export function findHeadingLineByAnchor(markdownContent: string, rawAnchor: string): number | null {
  const decoded = safeDecode(rawAnchor).replace(/^#/, "").trim();
  if (!decoded) return null;
  const targetLower = decoded.toLowerCase();
  const targetSlug = slugifyHeading(decoded);

  const slugger = createHeadingSlugger();
  const lines = markdownContent.split(/\r?\n/);
  let inFence = false;
  let fenceChar = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
      } else if (ch === fenceChar) {
        inFence = false;
        fenceChar = "";
      }
      continue;
    }
    if (inFence) continue;

    const headingMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (!headingMatch) continue;

    const headingText = headingMatch[2].trim();
    const slug = slugger(headingText);
    if (
      slug === targetLower ||
      slug === targetSlug ||
      stripInlineMarkdown(headingText).toLowerCase() === targetLower
    ) {
      return i + 1;
    }
  }

  return null;
}

function isWindowsStylePath(p: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith("\\\\") || p.includes("\\");
}

function normalizeResolvedPath(baseDir: string, relPath: string): string {
  const useBackslash = isWindowsStylePath(baseDir) || isWindowsStylePath(relPath);
  const sep = useBackslash ? "\\" : "/";

  const cleanRel = relPath.replace(/[\\/]+/g, sep);

  // Absolute Windows drive path or UNC path
  if (/^[a-zA-Z]:\\/.test(cleanRel) || cleanRel.startsWith("\\\\")) {
    return cleanRel;
  }

  // Absolute POSIX path
  if (!useBackslash && cleanRel.startsWith("/")) {
    return cleanRel;
  }

  const normBase = baseDir.replace(/[\\/]+/g, sep).replace(/[\\/]+$/, "");
  const isPosixAbs = !useBackslash && normBase.startsWith("/");
  const parts = normBase.split(sep).filter((seg, idx) => seg.length > 0 || (idx === 0 && !useBackslash));

  for (const seg of cleanRel.split(sep)) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      // Keep drive root (e.g. "C:") or POSIX root ("")
      if (parts.length > 1) parts.pop();
    } else {
      parts.push(seg);
    }
  }

  if (isPosixAbs) {
    return "/" + parts.filter(Boolean).join("/");
  }
  return parts.join(sep);
}

function parentDirOf(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf("\\"), filePath.lastIndexOf("/"));
  return idx >= 0 ? filePath.slice(0, idx) : filePath;
}

function parseFileUri(uri: string): string {
  // file:///C:/Users/foo/bar.md -> C:\Users\foo\bar.md
  // file:///home/user/bar.md -> /home/user/bar.md
  let rest = uri.replace(/^file:\/\//i, "");
  rest = safeDecode(rest);
  if (/^\/[a-zA-Z]:\//.test(rest)) {
    return rest.slice(1).replace(/\//g, "\\");
  }
  return rest;
}

export function classifyMarkdownHref(
  rawHref: string,
  docPath: string,
  rootPath: string | null,
): ResolvedMarkdownLink {
  const trimmed = rawHref.trim();
  if (!trimmed) return { kind: "unsupported", raw: rawHref };

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("data:")
  ) {
    return { kind: "unsupported", raw: trimmed };
  }

  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("mailto:")
  ) {
    return { kind: "external", url: trimmed, display: trimmed };
  }

  if (trimmed.startsWith("#")) {
    const anchor = safeDecode(trimmed.slice(1)).trim();
    return { kind: "anchor", anchor, display: trimmed };
  }

  // Separate optional #anchor and ?query
  const hashIdx = trimmed.indexOf("#");
  const pathAndQuery = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  const anchor = hashIdx >= 0 ? safeDecode(trimmed.slice(hashIdx + 1)).trim() : undefined;

  const queryIdx = pathAndQuery.indexOf("?");
  const rawPath = queryIdx >= 0 ? pathAndQuery.slice(0, queryIdx) : pathAndQuery;

  // Reject other unknown URI schemes (e.g., tel:, vscode:, ftp:)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawPath) && !/^file:/i.test(rawPath) && !/^[a-zA-Z]:[\\/]/.test(rawPath)) {
    return { kind: "unsupported", raw: trimmed };
  }

  let resolvedPath: string;
  if (/^file:/i.test(rawPath)) {
    resolvedPath = parseFileUri(rawPath);
  } else {
    const decodedPath = safeDecode(rawPath);
    if (/^[a-zA-Z]:[\\/]/.test(decodedPath) || decodedPath.startsWith("\\\\")) {
      resolvedPath = decodedPath.replace(/\//g, "\\");
    } else if (decodedPath.startsWith("/") && rootPath) {
      resolvedPath = normalizeResolvedPath(rootPath, decodedPath.replace(/^\/+/, ""));
    } else {
      resolvedPath = normalizeResolvedPath(parentDirOf(docPath), decodedPath);
    }
  }

  return {
    kind: "local",
    filePath: resolvedPath,
    anchor: anchor || undefined,
    display: anchor ? `${resolvedPath}#${anchor}` : resolvedPath,
  };
}

export interface OpenMarkdownLinkOptions {
  docPath: string;
  rootPath: string | null;
  onSameDocAnchor?: (anchor: string) => boolean;
}

export async function openMarkdownLink(
  rawHref: string,
  options: OpenMarkdownLinkOptions,
): Promise<void> {
  const { docPath, rootPath, onSameDocAnchor } = options;
  const resolved = classifyMarkdownHref(rawHref, docPath, rootPath);
  const ui = useUiStore.getState();

  if (resolved.kind === "unsupported") {
    ui.pushToast("info", `Unsupported link: ${resolved.raw}`);
    return;
  }

  if (resolved.kind === "external") {
    try {
      await backend.openExternalUrl(resolved.url);
      ui.setStatusMessage(`Opened external link: ${resolved.url}`);
    } catch (err) {
      ui.pushToast("error", `Failed to open link: ${String(err)}`);
    }
    return;
  }

  if (resolved.kind === "anchor") {
    if (onSameDocAnchor && onSameDocAnchor(resolved.anchor)) {
      return;
    }
    const tab = useEditorStore.getState().tabs.find((t) => t.path === docPath);
    if (tab && !tab.isBinary && !tab.isVirtual) {
      const line = findHeadingLineByAnchor(tab.content, resolved.anchor);
      if (line !== null) {
        useEditorStore.getState().requestJumpToLine(tab.path, line);
        return;
      }
    }
    ui.pushToast("info", `Heading not found: #${resolved.anchor}`);
    return;
  }

  // Local file or directory
  const kind = await backend.pathKind(resolved.filePath);
  if (kind === "dir") {
    try {
      await backend.revealInExplorer(resolved.filePath);
      ui.setStatusMessage(`Opened folder in Explorer: ${resolved.filePath}`);
    } catch (err) {
      ui.pushToast("error", `Failed to open folder: ${String(err)}`);
    }
    return;
  }

  if (kind === "missing") {
    ui.pushToast("error", `File not found: ${resolved.filePath}`);
    return;
  }

  const editor = useEditorStore.getState();
  await editor.openFile(resolved.filePath, rootPath);

  if (resolved.anchor) {
    const normTarget = resolved.filePath.replace(/\//g, "\\").toLowerCase();
    const openedTab = useEditorStore
      .getState()
      .tabs.find((t) => t.path.replace(/\//g, "\\").toLowerCase() === normTarget);
    if (openedTab && !openedTab.isBinary && !openedTab.isVirtual) {
      const line = findHeadingLineByAnchor(openedTab.content, resolved.anchor);
      if (line !== null) {
        useEditorStore.getState().requestJumpToLine(openedTab.path, line);
      }
    }
  }
}

/**
 * Extract a link href at the given character offset within a single Markdown source line.
 * Supports: [text](url "title"), [text](<url>), <https://...>, <a href="...">, bare https://...
 */
export function extractMarkdownLinkAtPosition(lineText: string, colOffset: number): string | null {
  const patterns: Array<{ regex: RegExp; extract: (m: RegExpExecArray) => string }> = [
    // Markdown inline link / image: [label](target "optional title") or [label](<target>)
    {
      regex: /!?\[[^\]]*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+["'][^"']*["'])?\s*\)/g,
      extract: (m) => (m[1] || m[2] || "").trim(),
    },
    // HTML anchor tag: <a ... href="...">
    {
      regex: /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>/gi,
      extract: (m) => (m[1] || m[2] || m[3] || "").trim(),
    },
    // Angle-bracket autolink: <https://...> or <mailto:...>
    {
      regex: /<((?:https?:\/\/|mailto:)[^>\s]+)>/gi,
      extract: (m) => m[1].trim(),
    },
    // Bare URL: https://... or http://...
    {
      regex: /\bhttps?:\/\/[^\s<>()[\]"']+/gi,
      extract: (m) => m[0].replace(/[.,;:!?]+$/, ""),
    },
  ];

  for (const { regex, extract } of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(lineText)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (colOffset >= start && colOffset <= end) {
        const href = extract(match);
        if (href) return href;
      }
    }
  }

  return null;
}
