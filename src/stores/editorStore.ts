import { create } from "zustand";
import type { OutlineHeading, TabItem } from "../types/models";
import { backend } from "../services/backend";
import { parseYamlFrontmatter } from "../utils/frontmatter";
import { basename, isPathInside, joinPath, normalizePath, pathKey, relativeTo } from "../utils/pathUtils";
import { useLocalHistoryStore } from "./localHistoryStore";
import { useUiStore } from "./uiStore";

interface EditorState {
  tabs: TabItem[];
  activeTabPath: string | null;
  recentFiles: string[];
  lruOrder: string[]; // Most recently used paths first (max 10 hot buffers)
  jumpRequest: { path: string; line: number; token: number } | null;

  openFile: (path: string, rootPath: string | null, jumpLine?: number) => Promise<void>;
  setActiveTab: (path: string) => Promise<void>;
  closeTab: (path: string) => Promise<void>;
  closeOtherTabs: (keepPath: string) => Promise<void>;
  closeTabsToRight: (path: string) => Promise<void>;
  closeAllTabs: () => Promise<void>;
  reorderTabs: (fromIdx: number, toIdx: number) => void;
  updateContent: (path: string, newContent: string) => void;
  updateCursor: (path: string, line: number, col: number) => void;
  saveTab: (path: string) => Promise<void>;
  saveAllDirty: () => Promise<void>;
  reloadFromDiskIfClean: (changedPaths: string[]) => Promise<void>;
  reloadAllFromDisk: () => Promise<number>;
  toggleReadOnly: (path: string) => void;
  convertLineSeparator: (path: string, targetEol: "LF" | "CRLF") => Promise<void>;
  reformatActiveFile: (tabSize: number) => Promise<void>;
  revertTabContent: (path: string, content: string, label?: string) => Promise<void>;
  renameTabPath: (oldPath: string, newPath: string) => void;
  removeTabsUnderPath: (targetPath: string) => void;
  requestJumpToLine: (path: string, line: number) => void;
  clearTabs: () => void;
}

const MAX_HOT_BUFFERS = 10;

function toRel(fullPath: string, root: string | null): string {
  if (!root) return normalizePath(fullPath).replace(/\\/g, "/");
  return relativeTo(root, fullPath) ?? normalizePath(fullPath).replace(/\\/g, "/");
}

const getBaseName = basename;

function nowTimeStr(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

export function extractMarkdownOutline(content: string): OutlineHeading[] {
  const headings: OutlineHeading[] = [];
  const fm = parseYamlFrontmatter(content);
  const startIdx = fm ? fm.endLine : 0;
  const lines = content.split(/\r?\n/);
  let inFence = false;
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (m) {
      headings.push({
        level: m[1].length,
        text: m[2].trim(),
        line: i + 1,
      });
    }
  }
  return headings;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  tabs: [],
  activeTabPath: null,
  recentFiles: [],
  lruOrder: [],
  jumpRequest: null,

  openFile: async (path, rootPath, jumpLine) => {
    const normPath = normalizePath(path);
    const normKey = pathKey(normPath);
    const existing = get().tabs.find((t) => pathKey(t.path) === normKey);
    const prevActive = get().activeTabPath;
    if (prevActive && pathKey(prevActive) !== normKey) {
      await get().saveTab(prevActive);
    }

    if (existing) {
      // If buffer was evicted by LRU, reload from disk (skip virtual streaming tabs)
      if (
        !existing.isVirtual &&
        !existing.isBinary &&
        !existing.isImage &&
        existing.content === "" &&
        existing.size > 0
      ) {
        try {
          const payload = await backend.readFile(existing.path);
          set((s) => ({
            tabs: s.tabs.map((t) =>
              t.path === existing.path
                ? { ...t, content: payload.content, savedContent: payload.content, eol: payload.eol }
                : t,
            ),
          }));
        } catch (err) {
          useUiStore.getState().pushToast("error", `Failed to read ${existing.name}: ${String(err)}`);
          return;
        }
      }
      const nextLru = [existing.path, ...get().lruOrder.filter((p) => p !== existing.path)];
      const nextRecent = [
        existing.relativePath,
        ...get().recentFiles.filter((r) => r !== existing.relativePath),
      ].slice(0, 20);
      set({
        activeTabPath: existing.path,
        lruOrder: nextLru,
        recentFiles: nextRecent,
        ...(jumpLine
          ? { jumpRequest: { path: existing.path, line: jumpLine, token: Date.now() } }
          : {}),
      });
      return;
    }

    let payload;
    try {
      payload = await backend.readFile(normPath);
    } catch (err) {
      useUiStore
        .getState()
        .pushToast("error", `Failed to open ${getBaseName(normPath)}: ${String(err)}`);
      return;
    }
    const rel = toRel(normPath, rootPath);
    const tab: TabItem = {
      path: payload.path,
      name: getBaseName(payload.path),
      relativePath: rel,
      content: payload.content,
      savedContent: payload.content,
      isDirty: false,
      isLarge: payload.isLarge,
      isVirtual: !!payload.isVirtual,
      isBinary: payload.isBinary,
      isImage: payload.isImage,
      imageDataUrl: payload.imageDataUrl,
      size: payload.size,
      eol: payload.eol,
      isReadOnly: !!payload.isVirtual,
      cursorLine: jumpLine ?? 1,
      cursorCol: 1,
    };

    // Never store >2MB or virtual files in in-memory Local History snapshots
    if (!tab.isBinary && !tab.isImage && !tab.isLarge && !tab.isVirtual) {
      useLocalHistoryStore.getState().recordSnapshot(tab.path, tab.content, "open");
    }

    const nextLru = [tab.path, ...get().lruOrder.filter((p) => p !== tab.path)];
    const hotSet = new Set(nextLru.slice(0, MAX_HOT_BUFFERS));

    set((s) => ({
      tabs: [
        ...s.tabs.map((t) =>
          !hotSet.has(t.path) && !t.isDirty ? { ...t, content: "", savedContent: "" } : t,
        ),
        tab,
      ],
      activeTabPath: tab.path,
      lruOrder: nextLru,
      recentFiles: [rel, ...s.recentFiles.filter((r) => r !== rel)].slice(0, 20),
      ...(jumpLine ? { jumpRequest: { path: tab.path, line: jumpLine, token: Date.now() } } : {}),
    }));
  },

  setActiveTab: async (path) => {
    const prev = get().activeTabPath;
    if (prev && prev !== path) {
      await get().saveTab(prev);
    }
    const target = get().tabs.find((t) => t.path === path);
    if (!target) return;
    if (
      !target.isVirtual &&
      !target.isBinary &&
      !target.isImage &&
      target.content === "" &&
      target.size > 0
    ) {
      try {
        const payload = await backend.readFile(target.path);
        set((s) => ({
          tabs: s.tabs.map((t) =>
            t.path === target.path
              ? { ...t, content: payload.content, savedContent: payload.content, eol: payload.eol }
              : t,
          ),
        }));
      } catch (err) {
        useUiStore.getState().pushToast("error", `Failed to reload ${target.name}: ${String(err)}`);
      }
    }
    const nextLru = [path, ...get().lruOrder.filter((p) => p !== path)];
    set({ activeTabPath: path, lruOrder: nextLru });
  },

  closeTab: async (path) => {
    await get().saveTab(path);
    const { tabs, activeTabPath } = get();
    const idx = tabs.findIndex((t) => t.path === path);
    if (idx < 0) return;
    if (tabs[idx].isVirtual) {
      void backend.largeFileClose(path);
    }
    const nextTabs = tabs.filter((t) => t.path !== path);
    let nextActive = activeTabPath;
    if (activeTabPath === path) {
      nextActive = nextTabs[Math.min(idx, nextTabs.length - 1)]?.path ?? null;
    }
    set({
      tabs: nextTabs,
      activeTabPath: nextActive,
      lruOrder: get().lruOrder.filter((p) => p !== path),
    });
  },

  closeOtherTabs: async (keepPath) => {
    await get().saveAllDirty();
    const all = get().tabs;
    const keep = all.find((t) => t.path === keepPath);
    if (!keep) return;
    for (const t of all) {
      if (t.path !== keepPath && t.isVirtual) {
        void backend.largeFileClose(t.path);
      }
    }
    set({ tabs: [keep], activeTabPath: keep.path, lruOrder: [keep.path] });
  },

  closeTabsToRight: async (path) => {
    await get().saveAllDirty();
    const { tabs, activeTabPath } = get();
    const idx = tabs.findIndex((t) => t.path === path);
    if (idx < 0) return;
    for (let i = idx + 1; i < tabs.length; i++) {
      if (tabs[i].isVirtual) void backend.largeFileClose(tabs[i].path);
    }
    const nextTabs = tabs.slice(0, idx + 1);
    const activeStill = nextTabs.some((t) => t.path === activeTabPath);
    set({
      tabs: nextTabs,
      activeTabPath: activeStill ? activeTabPath : path,
    });
  },

  closeAllTabs: async () => {
    await get().saveAllDirty();
    for (const t of get().tabs) {
      if (t.isVirtual) void backend.largeFileClose(t.path);
    }
    set({ tabs: [], activeTabPath: null, lruOrder: [] });
  },

  reorderTabs: (fromIdx, toIdx) => {
    const tabs = [...get().tabs];
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= tabs.length || toIdx >= tabs.length) return;
    const [moved] = tabs.splice(fromIdx, 1);
    tabs.splice(toIdx, 0, moved);
    set({ tabs });
  },

  updateContent: (path, newContent) => {
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.path === path
          ? { ...t, content: newContent, isDirty: newContent !== t.savedContent }
          : t,
      ),
    }));
  },

  updateCursor: (path, line, col) => {
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.path === path ? { ...t, cursorLine: line, cursorCol: col } : t,
      ),
    }));
  },

  saveTab: async (path) => {
    const tab = get().tabs.find((t) => t.path === path);
    if (!tab || !tab.isDirty || tab.isBinary || tab.isImage || tab.isVirtual || tab.isReadOnly) return;
    try {
      await backend.writeFile(tab.path, tab.content);
      const savedAt = nowTimeStr();
      if (!tab.isLarge) {
        useLocalHistoryStore.getState().recordSnapshot(tab.path, tab.content, "save");
      }
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.path === path
            ? {
                ...t,
                savedContent: tab.content,
                isDirty: false,
                size: tab.content.length,
                lastSavedAt: savedAt,
              }
            : t,
        ),
      }));
      const ui = useUiStore.getState();
      ui.setStatusMessage(`Autosaved · ${savedAt}`);
      if (!ui.powerSaveMode) {
        ui.bumpHtmlPreviewVersion();
      }
    } catch (err) {
      useUiStore.getState().pushToast("error", `Save failed (${tab.name}): ${String(err)}`);
    }
  },

  saveAllDirty: async () => {
    const dirtyTabs = get().tabs.filter((t) => t.isDirty);
    for (const t of dirtyTabs) {
      await get().saveTab(t.path);
    }
  },

  reloadFromDiskIfClean: async (changedPaths) => {
    const lowerSet = new Set(changedPaths.map((p) => pathKey(p)));
    const tabs = get().tabs;
    for (const t of tabs) {
      if (lowerSet.has(pathKey(t.path)) && !t.isDirty && !t.isVirtual) {
        try {
          const payload = await backend.readFile(t.path);
          set((s) => ({
            tabs: s.tabs.map((item) =>
              item.path === t.path
                ? {
                    ...item,
                    content: payload.content,
                    savedContent: payload.content,
                    imageDataUrl: payload.imageDataUrl,
                    size: payload.size,
                    eol: payload.eol,
                    isLarge: payload.isLarge,
                  }
                : item,
            ),
          }));
        } catch {
          // file may have been deleted
        }
      }
    }
  },

  reloadAllFromDisk: async () => {
    const tabs = get().tabs;
    let reloaded = 0;
    for (const t of tabs) {
      try {
        const payload = await backend.readFile(t.path);
        set((s) => ({
          tabs: s.tabs.map((item) =>
            item.path === t.path
              ? {
                  ...item,
                  content: payload.content,
                  savedContent: payload.content,
                  isDirty: false,
                  imageDataUrl: payload.imageDataUrl,
                  size: payload.size,
                  eol: payload.eol,
                  isLarge: payload.isLarge,
                }
              : item,
          ),
        }));
        reloaded++;
      } catch {
        // file may have been removed on disk
      }
    }
    return reloaded;
  },

  toggleReadOnly: (path) => {
    const tab = get().tabs.find((t) => t.path === path);
    if (!tab || tab.isBinary || tab.isImage || tab.isVirtual) return;
    const nextRo = !tab.isReadOnly;
    set((s) => ({
      tabs: s.tabs.map((t) => (t.path === path ? { ...t, isReadOnly: nextRo } : t)),
    }));
    useUiStore
      .getState()
      .setStatusMessage(
        nextRo ? `${tab.name} is now Read-Only` : `${tab.name} is now Writable`,
      );
  },

  convertLineSeparator: async (path, targetEol) => {
    const tab = get().tabs.find((t) => t.path === path);
    if (!tab || tab.isBinary || tab.isImage) return;
    if (tab.isReadOnly) {
      useUiStore.getState().pushToast("warning", `${tab.name} is Read-Only`);
      return;
    }
    const normalized = tab.content.replace(/\r\n/g, "\n");
    const converted = targetEol === "CRLF" ? normalized.replace(/\n/g, "\r\n") : normalized;
    const changed = converted !== tab.content || tab.eol !== targetEol;
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.path === path
          ? {
              ...t,
              content: converted,
              eol: targetEol,
              isDirty: converted !== t.savedContent || t.isDirty,
            }
          : t,
      ),
    }));
    if (changed) {
      await get().saveTab(path);
      useUiStore
        .getState()
        .setStatusMessage(`Line separator changed to ${targetEol} · ${tab.name}`);
    }
  },

  reformatActiveFile: async (tabSize) => {
    const active = get().activeTabPath;
    if (!active) return;
    const tab = get().tabs.find((t) => t.path === active);
    if (!tab || tab.isBinary || tab.isImage || tab.isLarge) return;
    if (tab.isReadOnly) {
      useUiStore.getState().pushToast("warning", `${tab.name} is Read-Only`);
      return;
    }

    const eolChar = tab.eol === "CRLF" ? "\r\n" : "\n";
    let formatted = tab.content;
    const lower = tab.name.toLowerCase();

    if (lower.endsWith(".json")) {
      try {
        const parsed = JSON.parse(tab.content);
        formatted = JSON.stringify(parsed, null, tabSize) + eolChar;
        if (eolChar === "\r\n") {
          formatted = formatted.replace(/\r?\n/g, "\r\n");
        }
      } catch (err) {
        useUiStore
          .getState()
          .pushToast("error", `Invalid JSON — cannot reformat: ${String(err)}`);
        return;
      }
    } else {
      // Trim trailing whitespace on lines, collapse 3+ consecutive blank lines to 2, ensure single trailing newline
      const lines = tab.content.replace(/\r\n/g, "\n").split("\n");
      const trimmed = lines.map((line) => line.replace(/[ \t]+$/g, ""));
      const collapsed: string[] = [];
      let emptyRun = 0;
      for (const line of trimmed) {
        if (line === "") {
          emptyRun++;
          if (emptyRun <= 2) collapsed.push(line);
        } else {
          emptyRun = 0;
          collapsed.push(line);
        }
      }
      while (collapsed.length > 0 && collapsed[collapsed.length - 1] === "") {
        collapsed.pop();
      }
      formatted = collapsed.join(eolChar) + (collapsed.length > 0 ? eolChar : "");
    }

    if (formatted === tab.content) {
      useUiStore.getState().setStatusMessage(`No formatting changes needed · ${tab.name}`);
      return;
    }

    get().updateContent(tab.path, formatted);
    await get().saveTab(tab.path);
    useUiStore.getState().setStatusMessage(`Reformatted ${tab.name}`);
  },

  revertTabContent: async (path, content, label) => {
    const tab = get().tabs.find((t) => t.path === path);
    if (!tab) return;
    if (tab.isReadOnly) {
      useUiStore.getState().pushToast("warning", `${tab.name} is Read-Only`);
      return;
    }
    get().updateContent(path, content);
    await get().saveTab(path);
    useLocalHistoryStore
      .getState()
      .recordSnapshot(path, content, "revert", label ? `Reverted to: ${label}` : "Reverted");
    useUiStore.getState().pushToast("success", `Reverted ${tab.name} from Local History`);
  },

  renameTabPath: (oldPath, newPath) => {
    const normOld = pathKey(oldPath);
    const normNew = normalizePath(newPath);
    const remapPath = (p: string): string | null => {
      if (pathKey(p) === normOld) return normNew;
      if (isPathInside(oldPath, p)) {
        const rel = relativeTo(oldPath, p);
        if (rel) return normalizePath(joinPath(normNew, rel));
      }
      return null;
    };
    set((s) => ({
      tabs: s.tabs.map((t) => {
        const mapped = remapPath(t.path);
        return mapped ? { ...t, path: mapped, name: getBaseName(mapped) } : t;
      }),
      activeTabPath: s.activeTabPath ? (remapPath(s.activeTabPath) ?? s.activeTabPath) : null,
      lruOrder: s.lruOrder.map((p) => remapPath(p) ?? p),
      recentFiles: s.recentFiles.map((p) => remapPath(p) ?? p),
    }));
  },

  removeTabsUnderPath: (targetPath) => {
    const normTarget = pathKey(targetPath).replace(/[/\\]+$/, "");
    set((s) => {
      const next = s.tabs.filter((t) => {
        const key = pathKey(t.path);
        return key !== normTarget && !key.startsWith(normTarget + "/") && !key.startsWith(normTarget + "\\");
      });
      const activeAlive = next.some((t) => t.path === s.activeTabPath);
      return {
        tabs: next,
        activeTabPath: activeAlive ? s.activeTabPath : (next[0]?.path ?? null),
      };
    });
  },

  requestJumpToLine: (path, line) => {
    set({ jumpRequest: { path, line, token: Date.now() } });
  },

  clearTabs: () => {
    for (const t of get().tabs) {
      if (t.isVirtual) void backend.largeFileClose(t.path);
    }
    set({ tabs: [], activeTabPath: null, lruOrder: [] });
  },
}));

type EditorHmrSnapshot = Pick<
  EditorState,
  "tabs" | "activeTabPath" | "recentFiles" | "lruOrder"
>;

const EDITOR_HMR_KEY = "__HOUXUE_EDITOR_HMR__";

if (import.meta.hot) {
  const g = globalThis as Record<string, unknown>;
  const prev = (import.meta.hot.data?.editorSnapshot ??
    g[EDITOR_HMR_KEY]) as EditorHmrSnapshot | undefined;
  if (prev) {
    useEditorStore.setState(prev);
  }
  import.meta.hot.dispose((data) => {
    const s = useEditorStore.getState();
    const snap: EditorHmrSnapshot = {
      tabs: s.tabs,
      activeTabPath: s.activeTabPath,
      recentFiles: s.recentFiles,
      lruOrder: s.lruOrder,
    };
    data.editorSnapshot = snap;
    g[EDITOR_HMR_KEY] = snap;
  });
}
