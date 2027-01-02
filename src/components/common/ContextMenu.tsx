import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, ChevronRight, Clipboard, Copy, Scissors, TextSelect, X } from "lucide-react";
import { backend } from "../../services/backend";
import { translate } from "../../i18n/messages";
import { useMobileLayout, useTouchInput } from "../../hooks/useNarrowViewport";
import { useUiStore } from "../../stores/uiStore";
import {
  closeContextMenu,
  openContextMenu,
  useContextMenuStore,
  type ContextMenuItem,
} from "../../stores/contextMenuStore";

const MENU_MARGIN = 6;

function isTextInputElement(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    const nonTextTypes = new Set([
      "checkbox",
      "radio",
      "button",
      "submit",
      "reset",
      "file",
      "range",
      "color",
      "hidden",
      "image",
    ]);
    return !nonTextTypes.has((el.type || "text").toLowerCase());
  }
  return false;
}

/** Mutates controlled or uncontrolled React <input>/<textarea> value and dispatches `input`. */
function replaceInputSelection(el: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  el.focus();
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const nextVal = el.value.slice(0, start) + text + el.value.slice(end);
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) {
    setter.call(el, nextVal);
  } else {
    el.value = nextVal;
  }
  const caret = start + text.length;
  try {
    el.setSelectionRange(caret, caret);
  } catch {
    // Some input types (e.g. number) do not support setSelectionRange
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Reads the clipboard, preferring the native Rust command.
 * `navigator.clipboard.readText()` is rejected by WebView2 without a permission
 * prompt it never shows, which silently broke the Paste menu item.
 */
async function readClipboardText(): Promise<string> {
  try {
    const nativeText = await backend.readClipboardText();
    if (nativeText.length > 0) return nativeText;
  } catch {
    // fall through to the webview clipboard (works in browsers / other platforms)
  }
  const text = await navigator.clipboard?.readText();
  if (typeof text !== "string") throw new Error("无法访问系统剪贴板");
  return text;
}

/** Android webviews refuse clipboard reads to JS; the OS paste gesture works. */
function isAndroidWebView(): boolean {
  return /Android/i.test(navigator.userAgent);
}

/** Mobile touch WebViews provide their own native Cut/Copy/Paste selection bar. */
function isMobileTouchWebView(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function isEditableTarget(el: EventTarget | null): boolean {
  if (isTextInputElement(el)) return true;
  if (el instanceof HTMLElement) {
    return el.isContentEditable || Boolean(el.closest("[contenteditable='true']"));
  }
  return false;
}

function pasteFailureMessage(reason: string): string {
  return isAndroidWebView()
    ? `粘贴失败：${reason}。请长按输入框，用系统弹出的“粘贴”完成。`
    : `粘贴失败：${reason}（也可以直接按 Ctrl+V）`;
}

async function writeClipboardText(text: string): Promise<void> {
  if (!navigator.clipboard) throw new Error("无法访问系统剪贴板");
  await navigator.clipboard.writeText(text);
}

function buildInputContextMenu(el: HTMLInputElement | HTMLTextAreaElement): ContextMenuItem[] {
  const lang = useUiStore.getState().language;
  const start = el.selectionStart ?? 0;
  const end = el.selectionEnd ?? 0;
  const hasSelection = end > start;
  const selectedText = hasSelection ? el.value.slice(start, end) : "";
  const isReadOnly = el.readOnly || el.disabled;

  return [
    {
      label: translate(lang, "mobile.ctx.cut"),
      shortcut: "Ctrl+X",
      icon: <Scissors size={13} strokeWidth={1.6} />,
      disabled: isReadOnly || !hasSelection,
      onClick: async () => {
        try {
          await writeClipboardText(selectedText);
          replaceInputSelection(el, "");
        } catch (err) {
          useUiStore.getState().pushToast("error", `剪切失败：${String(err)}`);
        }
      },
    },
    {
      label: translate(lang, "mobile.ctx.copy"),
      shortcut: "Ctrl+C",
      icon: <Copy size={13} strokeWidth={1.6} />,
      disabled: !hasSelection,
      onClick: async () => {
        try {
          await writeClipboardText(selectedText);
        } catch (err) {
          useUiStore.getState().pushToast("error", `复制失败：${String(err)}`);
        }
      },
    },
    {
      label: translate(lang, "mobile.ctx.paste"),
      shortcut: "Ctrl+V",
      icon: <Clipboard size={13} strokeWidth={1.6} />,
      disabled: isReadOnly,
      onClick: async () => {
        try {
          const text = await readClipboardText();
          replaceInputSelection(el, text);
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          useUiStore.getState().pushToast("error", pasteFailureMessage(reason));
        }
      },
    },
    { divider: true },
    {
      label: translate(lang, "mobile.ctx.selectAll"),
      shortcut: "Ctrl+A",
      icon: <TextSelect size={13} strokeWidth={1.6} />,
      disabled: el.value.length === 0,
      onClick: () => {
        el.focus();
        el.select();
      },
    },
  ];
}

function MenuPanel({
  items,
  x,
  y,
  isSubmenu = false,
  parentRect,
  onClose,
}: {
  items: ContextMenuItem[];
  x: number;
  y: number;
  isSubmenu?: boolean;
  parentRect?: DOMRect | null;
  onClose: () => void;
}) {
  const isTouchInput = useTouchInput();
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const [openSubIdx, setOpenSubIdx] = useState<number | null>(null);
  const [subAnchorRect, setSubAnchorRect] = useState<DOMRect | null>(null);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = x;
    let top = y;

    if (isSubmenu && parentRect) {
      left = parentRect.right - 1;
      if (left + rect.width > vw - MENU_MARGIN) {
        left = Math.max(MENU_MARGIN, parentRect.left - rect.width + 1);
      }
      top = parentRect.top - 4;
      if (top + rect.height > vh - MENU_MARGIN) {
        top = Math.max(MENU_MARGIN, vh - rect.height - MENU_MARGIN);
      }
    } else {
      if (left + rect.width > vw - MENU_MARGIN) {
        left = Math.max(MENU_MARGIN, left - rect.width);
      }
      if (top + rect.height > vh - MENU_MARGIN) {
        top = Math.max(MENU_MARGIN, top - rect.height);
      }
      if (left < MENU_MARGIN) left = MENU_MARGIN;
      if (top < MENU_MARGIN) top = MENU_MARGIN;
    }

    setPos({ left, top });
  }, [x, y, items, isSubmenu, parentRect]);

  useEffect(() => {
    if (isSubmenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        const dir = e.key === "ArrowDown" ? 1 : -1;
        setActiveIdx((prev) => {
          const total = items.length;
          if (total === 0) return -1;
          let idx = prev;
          for (let step = 0; step < total; step++) {
            idx = (idx + dir + total) % total;
            const candidate = items[idx];
            if (candidate && !candidate.divider && !candidate.disabled) {
              return idx;
            }
          }
          return prev;
        });
        return;
      }
      if (e.key === "Enter" && activeIdx >= 0) {
        const item = items[activeIdx];
        if (item && !item.divider && !item.disabled && !item.children?.length) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
          void item.onClick?.();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isSubmenu, items, activeIdx, onClose]);

  return (
    <div
      ref={panelRef}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="idea-context-menu idea-menu-surface fixed z-[120] min-w-[196px] max-w-[300px] bg-white border border-[#C4C4C4] shadow-lg py-1 text-[12px] text-[#000000] select-none"
    >
      {items.map((item, idx) => {
        if (item.divider) {
          return <div key={`div-${idx}`} className="idea-context-divider my-1 border-t border-[#E5E5E5]" />;
        }

        const hasChildren = !!(item.children && item.children.length > 0);
        const isDisabled = !!item.disabled;
        const isHighlighted = !isDisabled && (activeIdx === idx || openSubIdx === idx);

        return (
          <div
            key={item.id ?? `${item.label ?? "item"}-${idx}`}
            className="relative"
            onMouseEnter={(e) => {
              setActiveIdx(isDisabled ? -1 : idx);
              if (hasChildren && !isDisabled) {
                setOpenSubIdx(idx);
                setSubAnchorRect(e.currentTarget.getBoundingClientRect());
              } else {
                setOpenSubIdx(null);
              }
            }}
          >
            <button
              type="button"
              disabled={isDisabled}
              onClick={(e) => {
                if (isDisabled) return;
                if (hasChildren) {
                  if (isTouchInput) {
                    setOpenSubIdx((cur) => (cur === idx ? null : idx));
                    setSubAnchorRect(e.currentTarget.getBoundingClientRect());
                  }
                  return;
                }
                onClose();
                void item.onClick?.();
              }}
              className={`idea-context-item group w-full px-2.5 py-[4px] text-left flex items-center justify-between gap-3 transition-colors ${
                isDisabled
                  ? "idea-context-item-disabled text-[#999999] cursor-default"
                  : isHighlighted
                    ? "idea-context-item-active bg-[#2675BF] text-white"
                    : item.danger
                      ? "idea-context-item-danger text-[#D51010] hover:bg-[#2675BF] hover:text-white"
                      : "text-[#000000] hover:bg-[#2675BF] hover:text-white"
              }`}
            >
              <span className="flex items-center gap-2 min-w-0 flex-1">
                <span
                  className={`w-[15px] h-[15px] flex items-center justify-center shrink-0 ${
                    isDisabled
                      ? "text-[#B0B0B0]"
                      : isHighlighted
                        ? "text-white"
                        : item.danger
                          ? "text-[#D51010] group-hover:text-white"
                          : "text-[#6E6E6E] group-hover:text-white"
                  }`}
                >
                  {item.checked ? <Check size={12} strokeWidth={2.2} /> : item.icon}
                </span>
                <span className="truncate leading-[16px]">{item.label}</span>
              </span>

              {hasChildren ? (
                <ChevronRight
                  size={12}
                  strokeWidth={1.8}
                  className={`shrink-0 ${
                    isDisabled
                      ? "text-[#B0B0B0]"
                      : isHighlighted
                        ? "text-white"
                        : "text-[#6E6E6E] group-hover:text-white"
                  }`}
                />
              ) : (
                item.shortcut && (
                  <span
                    className={`text-[11px] font-mono shrink-0 ${
                      isDisabled
                        ? "text-[#B0B0B0]"
                        : isHighlighted
                          ? "text-white/90"
                          : "text-[#787878] group-hover:text-white/90"
                    }`}
                  >
                    {item.shortcut}
                  </span>
                )
              )}
            </button>

            {openSubIdx === idx && hasChildren && item.children && (
              <MenuPanel
                items={item.children}
                x={0}
                y={0}
                isSubmenu
                parentRect={subAnchorRect}
                onClose={onClose}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function MobileActionSheet({
  items,
  onClose,
}: {
  items: ContextMenuItem[];
  onClose: () => void;
}) {
  const [stack, setStack] = useState<Array<{ title: string; items: ContextMenuItem[] }>>([]);
  const current = stack.length > 0 ? stack[stack.length - 1] : null;
  const activeItems = current ? current.items : items;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (stack.length > 0) {
          setStack((s) => s.slice(0, -1));
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [stack.length, onClose]);

  return (
    <div
      className="idea-context-menu fixed inset-0 z-[120] flex flex-col justify-end select-none"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        onPointerDown={onClose}
        className="absolute inset-0 bg-black/35"
      />
      <div
        role="menu"
        className="idea-context-sheet relative z-10 w-full max-h-[75dvh] rounded-t-[12px] bg-[#F2F2F2] border-t border-[#C4C4C4] shadow-2xl flex flex-col overflow-hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {/* Drag pill + header */}
        <div className="pt-2 pb-1.5 px-3 border-b border-[#D1D1D1] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            {current ? (
              <button
                type="button"
                onClick={() => setStack((s) => s.slice(0, -1))}
                className="min-w-[36px] h-[34px] px-2 -ml-1 rounded-[4px] flex items-center gap-1 text-[13px] font-medium text-[#2675BF] active:bg-[#DFDFDF]"
              >
                <ArrowLeft size={16} />
                <span className="truncate">{current.title}</span>
              </button>
            ) : (
              <div className="w-9 h-1 rounded-full bg-[#C4C4C4] mx-auto" />
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-[34px] h-[34px] rounded-[4px] flex items-center justify-center text-[#595959] active:bg-[#DFDFDF] shrink-0"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Touch-sized action list */}
        <div className="flex-1 overflow-y-auto bg-white py-1">
          {activeItems.map((item, idx) => {
            if (item.divider) {
              return (
                <div
                  key={`sheet-div-${idx}`}
                  className="idea-context-divider my-1 border-t border-[#E5E5E5]"
                />
              );
            }
            const hasChildren = !!(item.children && item.children.length > 0);
            const isDisabled = !!item.disabled;

            return (
              <button
                key={item.id ?? `${item.label ?? "item"}-${idx}`}
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  if (isDisabled) return;
                  if (hasChildren && item.children) {
                    setStack((s) => [...s, { title: item.label ?? "", items: item.children! }]);
                    return;
                  }
                  onClose();
                  void item.onClick?.();
                }}
                className={`idea-context-item w-full min-h-[44px] px-4 py-2 text-left flex items-center justify-between gap-3 text-[14px] transition-colors ${
                  isDisabled
                    ? "idea-context-item-disabled text-[#999999] cursor-default"
                    : item.danger
                      ? "idea-context-item-danger text-[#D51010] active:bg-[#FFF5F5]"
                      : "text-[#000000] active:bg-[#EDF5FC]"
                }`}
              >
                <span className="flex items-center gap-3 min-w-0 flex-1">
                  <span
                    className={`w-[18px] h-[18px] flex items-center justify-center shrink-0 ${
                      isDisabled
                        ? "text-[#B0B0B0]"
                        : item.danger
                          ? "text-[#D51010]"
                          : "text-[#595959]"
                    }`}
                  >
                    {item.checked ? <Check size={15} strokeWidth={2.2} /> : item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {hasChildren && (
                  <ChevronRight size={16} strokeWidth={1.8} className="text-[#787878] shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Global right-click interceptor + unified portal renderer for all context menus.
 * Suppresses native WebView2 browser context menus everywhere in the app and
 * automatically provides Cut/Copy/Paste/Select All for <input>/<textarea> and
 * Copy for non-empty text selections in read-only surfaces.
 */
export function ContextMenuHost() {
  const mobileLayout = useMobileLayout();
  const isCompact = mobileLayout !== "none";
  const open = useContextMenuStore((s) => s.open);
  const x = useContextMenuStore((s) => s.x);
  const y = useContextMenuStore((s) => s.y);
  const items = useContextMenuStore((s) => s.items);

  // Global fallback contextmenu handler (bubble phase: runs after component-specific handlers)
  useEffect(() => {
    const onGlobalContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;

      const target = e.target;
      const selection = window.getSelection()?.toString() ?? "";

      // On Android/iOS (and mobile layout), never hijack native Cut/Copy/Paste
      // popups on inputs, textareas, contenteditable editors, or text selections:
      // Android WebView rejects JS navigator.clipboard.readText(), so the OS
      // floating paste toolbar is the only reliable paste path.
      if (isMobileTouchWebView() || isCompact) {
        if (isEditableTarget(target) || selection.length > 0) {
          closeContextMenu();
          return;
        }
      }

      e.preventDefault();

      if (isTextInputElement(target)) {
        openContextMenu(e.clientX, e.clientY, buildInputContextMenu(target));
        return;
      }

      if (selection.length > 0) {
        openContextMenu(e.clientX, e.clientY, [
          {
            label: "Copy",
            shortcut: "Ctrl+C",
            icon: <Copy size={13} strokeWidth={1.6} />,
            onClick: async () => {
              try {
                await writeClipboardText(selection);
              } catch (err) {
                useUiStore.getState().pushToast("error", `复制失败：${String(err)}`);
              }
            },
          },
        ]);
        return;
      }

      closeContextMenu();
    };

    window.addEventListener("contextmenu", onGlobalContextMenu);
    return () => window.removeEventListener("contextmenu", onGlobalContextMenu);
  }, [isCompact]);

  // Ctrl+V fallback: if the native paste produced no change (WebView2 ignores the
  // keybinding in some focuses), insert the clipboard text ourselves.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key.toLowerCase() !== "v") return;
      const target = e.target;
      if (!isTextInputElement(target)) return;
      if (target.readOnly || target.disabled) return;

      const before = target.value;
      window.setTimeout(() => {
        if (target.value !== before) return; // native paste already handled it
        void readClipboardText()
          .then((text) => {
            if (text.length === 0 || target.value !== before) return;
            replaceInputSelection(target, text);
          })
          .catch(() => {
            // Nothing to paste or clipboard locked; stay silent to avoid noise
            // on every Ctrl+V the platform already handled.
          });
      }, 0);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Dismiss open context menu on outside click, blur, resize, or escape
  useEffect(() => {
    if (!open) return;

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".idea-context-menu")) return;
      closeContextMenu();
    };
    const onDismiss = () => closeContextMenu();
    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".idea-context-menu")) return;
      closeContextMenu();
    };

    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("blur", onDismiss);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("houxue:escape", onDismiss);
    window.addEventListener("wheel", onWheel, true);
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("blur", onDismiss);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("houxue:escape", onDismiss);
      window.removeEventListener("wheel", onWheel, true);
    };
  }, [open]);

  if (!open || items.length === 0) return null;

  return createPortal(
    isCompact ? (
      <MobileActionSheet items={items} onClose={closeContextMenu} />
    ) : (
      <MenuPanel items={items} x={x} y={y} onClose={closeContextMenu} />
    ),
    document.body,
  );
}
