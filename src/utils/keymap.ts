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
  categoryKey: string;
  label: string;
  labelKey: string;
  defaultShortcut: string;
}

export const KEYMAP_ACTIONS: KeymapActionDef[] = [
  { id: "newFile", category: "File", categoryKey: "keymap.cat.file", label: "New File...", labelKey: "keymap.action.newFile", defaultShortcut: "Ctrl+Alt+N" },
  { id: "openFolder", category: "File", categoryKey: "keymap.cat.file", label: "Open Folder...", labelKey: "keymap.action.openFolder", defaultShortcut: "Ctrl+O" },
  { id: "saveAll", category: "File", categoryKey: "keymap.cat.file", label: "Save All", labelKey: "keymap.action.saveAll", defaultShortcut: "Ctrl+S" },
  { id: "reloadAll", category: "File", categoryKey: "keymap.cat.file", label: "Reload All from Disk", labelKey: "keymap.action.reloadAll", defaultShortcut: "Ctrl+Alt+Y" },
  { id: "settings", category: "File", categoryKey: "keymap.cat.file", label: "Settings...", labelKey: "keymap.action.settings", defaultShortcut: "Ctrl+Alt+S" },
  { id: "closeTab", category: "File", categoryKey: "keymap.cat.file", label: "Close Active Tab", labelKey: "keymap.action.closeTab", defaultShortcut: "Ctrl+W" },
  { id: "quickOpen", category: "Navigate", categoryKey: "keymap.cat.navigate", label: "Search Everywhere / Quick Open", labelKey: "keymap.action.quickOpen", defaultShortcut: "Ctrl+P" },
  { id: "globalSearch", category: "Navigate", categoryKey: "keymap.cat.navigate", label: "Find in Files...", labelKey: "keymap.action.globalSearch", defaultShortcut: "Ctrl+Shift+F" },
  { id: "commit", category: "Git", categoryKey: "keymap.cat.git", label: "Commit Changes", labelKey: "keymap.action.commit", defaultShortcut: "Ctrl+K" },
  { id: "fetch", category: "Git", categoryKey: "keymap.cat.git", label: "Fetch", labelKey: "keymap.action.fetch", defaultShortcut: "" },
  { id: "pull", category: "Git", categoryKey: "keymap.cat.git", label: "Update Project / Pull", labelKey: "keymap.action.pull", defaultShortcut: "Ctrl+T" },
  { id: "push", category: "Git", categoryKey: "keymap.cat.git", label: "Push Commits...", labelKey: "keymap.action.push", defaultShortcut: "Ctrl+Shift+K" },
  { id: "toggleProject", category: "Tool Windows", categoryKey: "keymap.cat.toolWindows", label: "Project Tool Window", labelKey: "keymap.action.toggleProject", defaultShortcut: "Alt+1" },
  { id: "toggleOutline", category: "Tool Windows", categoryKey: "keymap.cat.toolWindows", label: "Structure / Outline", labelKey: "keymap.action.toggleOutline", defaultShortcut: "Alt+2" },
  { id: "toggleGit", category: "Tool Windows", categoryKey: "keymap.cat.toolWindows", label: "Git Tool Window", labelKey: "keymap.action.toggleGit", defaultShortcut: "Alt+9" },
  { id: "toggleTerminal", category: "Tool Windows", categoryKey: "keymap.cat.toolWindows", label: "Terminal", labelKey: "keymap.action.toggleTerminal", defaultShortcut: "Alt+F12" },
  { id: "toggleZenMode", category: "View", categoryKey: "keymap.cat.view", label: "Toggle Zen Mode", labelKey: "keymap.action.toggleZenMode", defaultShortcut: "Ctrl+Shift+Enter" },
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
