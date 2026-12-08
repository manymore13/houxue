import type { ReactNode } from "react";
import { create } from "zustand";

export interface ContextMenuItem {
  id?: string;
  label?: string;
  shortcut?: string;
  icon?: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
  divider?: boolean;
  children?: ContextMenuItem[];
  onClick?: () => void | Promise<void>;
}

interface ContextMenuState {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  openMenu: (x: number, y: number, items: ContextMenuItem[]) => void;
  closeMenu: () => void;
}

export const useContextMenuStore = create<ContextMenuState>((set) => ({
  open: false,
  x: 0,
  y: 0,
  items: [],
  openMenu: (x, y, items) => {
    const cleaned = normalizeMenuItems(items);
    if (cleaned.length === 0) {
      set({ open: false, items: [] });
      return;
    }
    set({ open: true, x, y, items: cleaned });
  },
  closeMenu: () => set({ open: false, items: [] }),
}));

/** Trim leading/trailing/consecutive dividers so dynamic menus always look tidy. */
export function normalizeMenuItems(items: ContextMenuItem[]): ContextMenuItem[] {
  const out: ContextMenuItem[] = [];
  for (const item of items) {
    if (item.divider) {
      if (out.length === 0 || out[out.length - 1].divider) continue;
      out.push(item);
    } else if (item.children) {
      const sub = normalizeMenuItems(item.children);
      out.push({ ...item, children: sub, disabled: item.disabled || sub.length === 0 });
    } else {
      out.push(item);
    }
  }
  while (out.length > 0 && out[out.length - 1].divider) {
    out.pop();
  }
  return out;
}

export function openContextMenu(x: number, y: number, items: ContextMenuItem[]): void {
  useContextMenuStore.getState().openMenu(x, y, items);
}

export function closeContextMenu(): void {
  useContextMenuStore.getState().closeMenu();
}
