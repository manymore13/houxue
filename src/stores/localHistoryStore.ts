import { create } from "zustand";
import type { LocalHistoryEntry } from "../types/models";
import { pathKey } from "../utils/pathUtils";

const MAX_ENTRIES_PER_FILE = 50;

function normalizeKey(path: string): string {
  return pathKey(path);
}

interface LocalHistoryState {
  historyByPath: Record<string, LocalHistoryEntry[]>;

  recordSnapshot: (
    path: string,
    content: string,
    reason: LocalHistoryEntry["reason"],
    label?: string,
  ) => void;
  putLabel: (path: string, content: string, label: string) => void;
  getHistory: (path: string) => LocalHistoryEntry[];
  clearHistory: (path?: string) => void;
}

let seq = 1;

export const useLocalHistoryStore = create<LocalHistoryState>((set, get) => ({
  historyByPath: {},

  recordSnapshot: (path, content, reason, label) => {
    const key = normalizeKey(path);
    const existing = get().historyByPath[key] ?? [];
    const latest = existing[0];
    // Avoid duplicate consecutive snapshots unless a label is explicitly attached
    if (latest && latest.content === content && !label) {
      return;
    }
    const entry: LocalHistoryEntry = {
      id: `lh-${Date.now()}-${seq++}`,
      timestamp: Date.now(),
      content,
      reason,
      label,
    };
    const next = [entry, ...existing].slice(0, MAX_ENTRIES_PER_FILE);
    set((s) => ({
      historyByPath: {
        ...s.historyByPath,
        [key]: next,
      },
    }));
  },

  putLabel: (path, content, label) => {
    const cleanLabel = label.trim();
    if (!cleanLabel) return;
    get().recordSnapshot(path, content, "label", cleanLabel);
  },

  getHistory: (path) => {
    return get().historyByPath[normalizeKey(path)] ?? [];
  },

  clearHistory: (path) => {
    if (!path) {
      set({ historyByPath: {} });
      return;
    }
    const key = normalizeKey(path);
    set((s) => {
      const copy = { ...s.historyByPath };
      delete copy[key];
      return { historyByPath: copy };
    });
  },
}));
