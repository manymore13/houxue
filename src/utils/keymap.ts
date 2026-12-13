export type KeymapActionId =
  | "newFile"
  | "openFolder"
  | "saveAll"
  | "reloadAll"
  | "settings"
  | "closeTab"
  | "quickOpen"
  | "globalSearch"
  | "commit"
  | "fetch"
  | "pull"
  | "push"
  | "toggleProject"
  | "toggleOutline"
  | "toggleGit"
  | "toggleTerminal"
  | "toggleZenMode";

export interface KeymapActionDef {
  id: KeymapActionId;
  category: string;
  label: string;
  defaultShortcut: string;
}

export const KEYMAP_ACTIONS: KeymapActionDef[] = [
  { id: "newFile", category: "File", label: "New File...", defaultShortcut: "Ctrl+Alt+N" },
  { id: "openFolder", category: "File", label: "Open Folder...", defaultShortcut: "Ctrl+O" },
  { id: "saveAll", category: "File", label: "Save All", defaultShortcut: "Ctrl+S" },
  { id: "reloadAll", category: "File", label: "Reload All from Disk", defaultShortcut: "Ctrl+Alt+Y" },
  { id: "settings", category: "File", label: "Settings...", defaultShortcut: "Ctrl+Alt+S" },
  { id: "closeTab", category: "File", label: "Close Active Tab", defaultShortcut: "Ctrl+W" },
  { id: "quickOpen", category: "Navigate", label: "Search Everywhere / Quick Open", defaultShortcut: "Ctrl+P" },
  { id: "globalSearch", category: "Navigate", label: "Find in Files...", defaultShortcut: "Ctrl+Shift+F" },
  { id: "commit", category: "Git", label: "Commit Changes", defaultShortcut: "Ctrl+K" },
  { id: "fetch", category: "Git", label: "Fetch", defaultShortcut: "" },
  { id: "pull", category: "Git", label: "Update Project / Pull", defaultShortcut: "Ctrl+T" },
  { id: "push", category: "Git", label: "Push Commits...", defaultShortcut: "Ctrl+Shift+K" },
  { id: "toggleProject", category: "Tool Windows", label: "Project Tool Window", defaultShortcut: "Alt+1" },
  { id: "toggleOutline", category: "Tool Windows", label: "Structure / Outline", defaultShortcut: "Alt+2" },
  { id: "toggleGit", category: "Tool Windows", label: "Git Tool Window", defaultShortcut: "Alt+9" },
  { id: "toggleTerminal", category: "Tool Windows", label: "Terminal", defaultShortcut: "Alt+F12" },
  { id: "toggleZenMode", category: "View", label: "Toggle Zen Mode", defaultShortcut: "Ctrl+Shift+Enter" },
];

export const DEFAULT_KEYMAP_BY_ID: Record<KeymapActionId, string> = Object.fromEntries(
  KEYMAP_ACTIONS.map((a) => [a.id, a.defaultShortcut]),
) as Record<KeymapActionId, string>;

export function getActiveShortcut(
  id: KeymapActionId,
  overrides: Record<string, string>,
): string {
  const custom = overrides[id];
  return custom !== undefined ? custom : DEFAULT_KEYMAP_BY_ID[id];
}

function normalizeKeyToken(key: string): string | null {
  if (key === "Control" || key === "Shift" || key === "Alt" || key === "Meta") {
    return null;
  }
  if (key === " ") return "Space";
  if (key === "Escape") return "Esc";
  if (key === "ArrowUp") return "Up";
  if (key === "ArrowDown") return "Down";
  if (key === "ArrowLeft") return "Left";
  if (key === "ArrowRight") return "Right";
  if (key.length === 1) return key.toUpperCase();
  return key;
}

export function formatKeyEvent(e: KeyboardEvent): string | null {
  const key = normalizeKeyToken(e.key);
  if (!key) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  // Require at least one modifier unless it's a function key (F1-F12)
  const isFunctionKey = /^F([1-9]|1[0-2])$/i.test(key);
  if (parts.length === 0 && !isFunctionKey) return null;
  parts.push(key);
  return parts.join("+");
}

export function normalizeShortcutString(shortcut: string): string {
  return shortcut
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const lower = p.toLowerCase();
      if (lower === "ctrl" || lower === "cmd" || lower === "meta") return "Ctrl";
      if (lower === "alt" || lower === "option") return "Alt";
      if (lower === "shift") return "Shift";
      if (p.length === 1) return p.toUpperCase();
      return p;
    })
    .join("+");
}

export function matchesShortcut(e: KeyboardEvent, shortcut: string): boolean {
  if (!shortcut) return false;
  const pressed = formatKeyEvent(e);
  if (!pressed) return false;
  return pressed.toLowerCase() === normalizeShortcutString(shortcut).toLowerCase();
}
