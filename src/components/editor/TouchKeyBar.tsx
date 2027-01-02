import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Keyboard, Redo2, Undo2 } from "lucide-react";
import { useT } from "../../i18n";
import { triggerHaptic } from "../../utils/haptics";

const STORAGE_KEY = "houxue.touchKeyBar.collapsed";

export interface TouchSnippetSpec {
  label: string;
  /** Plain text to insert when not wrapping, or opening delimiter when wrapping. */
  text: string;
  /** Closing delimiter for smart-wrap around selection (e.g. "**", "`", "](url)"). */
  wrapSuffix?: string;
  /** Optional placeholder selected inside wrap when selection is empty. */
  placeholder?: string;
  /** Select the suffix interior (e.g. "url" in "[text](url)") after wrapping. */
  selectRange?: "inner" | "suffix-inner";
}

const CONTROL_KEYS: Array<{ label: string; key: string }> = [
  { label: "Tab", key: "Tab" },
  { label: "←", key: "ArrowLeft" },
  { label: "↑", key: "ArrowUp" },
  { label: "↓", key: "ArrowDown" },
  { label: "→", key: "ArrowRight" },
  { label: "Esc", key: "Escape" },
];

const SNIPPETS: TouchSnippetSpec[] = [
  { label: "#", text: "# " },
  { label: "- [ ]", text: "- [ ] " },
  { label: "**B**", text: "**", wrapSuffix: "**" },
  { label: "*I*", text: "*", wrapSuffix: "*" },
  { label: "`code`", text: "`", wrapSuffix: "`" },
  { label: "[link]", text: "[", wrapSuffix: "](url)", selectRange: "suffix-inner" },
  { label: "-", text: "- " },
  { label: ">", text: "> " },
];

function isEditableElement(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable ||
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement
  );
}

function sendControlKey(el: HTMLElement, key: string): void {
  el.focus({ preventScroll: true });
  el.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
}

function insertSnippet(el: HTMLElement, text: string): void {
  el.focus({ preventScroll: true });

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + text + el.value.slice(end);
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, next);
    const caret = start + text.length;
    try {
      el.setSelectionRange(caret, caret);
    } catch {
      // Some input types reject setSelectionRange
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }

  // CodeMirror 6 keeps a contenteditable; execCommand routes through
  // beforeinput so the editor's own transaction pipeline stays in sync.
  document.execCommand("insertText", false, text);
}

const KEY_BUTTON_CLASS =
  "houxue-touch-key m-pressable h-[34px] min-w-[36px] px-2.5 shrink-0 rounded-[8px] border border-[#C4C4C4] bg-white text-[13px] font-medium text-[#1D1D1D] active:bg-[#2675BF] active:text-white active:border-[#2675BF] flex items-center justify-center touch-manipulation";

/**
 * On-screen key strip for phones and tablets without a hardware keyboard.
 *
 * Sends real keyboard events to the focused editor instead of synthesising
 * text, so CodeMirror's own keymap (Tab indent, Escape, arrow motion) applies.
 */
export function TouchKeyBar({
  onInsertText,
  onInsertSnippet,
  onControlKey,
  onUndo,
  onRedo,
}: {
  onInsertText?: (text: string) => void;
  onInsertSnippet?: (spec: TouchSnippetSpec) => void;
  onControlKey?: (key: string) => void;
  onUndo?: () => void;
  onRedo?: () => void;
}) {
  const t = useT();
  const lastEditableRef = useRef<HTMLElement | null>(null);

  // Tapping a <button> moves focus onto it, which used to leave
  // document.activeElement pointing at the button — the key press was then
  // dropped by the isEditableElement guard. Remember the editor instead.
  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      if (isEditableElement(event.target as Element)) {
        lastEditableRef.current = event.target as HTMLElement;
      }
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);

  const keyTarget = (): HTMLElement | null => {
    const active = document.activeElement;
    if (isEditableElement(active)) return active;
    const remembered = lastEditableRef.current;
    if (remembered && document.contains(remembered)) return remembered;
    return null;
  };

  // Keep the editor focused (and the soft keyboard open) while tapping keys.
  const holdFocus = (event: React.PointerEvent | React.MouseEvent) => {
    event.preventDefault();
  };

  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const toggle = () => {
    setCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage failures (private mode)
      }
      return next;
    });
  };

  if (collapsed) {
    return (
      <div className="houxue-touch-keybar houxue-no-print h-[30px] shrink-0 border-t border-[#D1D1D1] bg-[#F2F2F2] flex items-center justify-end px-2">
        <button
          type="button"
          onClick={toggle}
          className="h-[26px] px-2 flex items-center gap-1 rounded-[3px] text-[12px] text-[#595959] active:bg-[#E2E2E2]"
          title="Show on-screen keys"
        >
          <Keyboard size={13} strokeWidth={1.7} />
          <span>{t("mobile.keys.show")}</span>
          <ChevronUp size={13} strokeWidth={1.7} />
        </button>
      </div>
    );
  }

  return (
    <div className="houxue-touch-keybar houxue-no-print shrink-0 border-t border-[#D1D1D1] bg-[#F2F2F2] px-2 py-1.5 flex items-center gap-1.5 overflow-x-auto select-none">
      {onUndo && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic("light");
            onUndo();
          }}
          onPointerDown={holdFocus}
          onMouseDown={holdFocus}
          className={KEY_BUTTON_CLASS}
          title="Undo"
          aria-label="Undo"
        >
          <Undo2 size={15} strokeWidth={1.8} />
        </button>
      )}
      {onRedo && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic("light");
            onRedo();
          }}
          onPointerDown={holdFocus}
          onMouseDown={holdFocus}
          className={KEY_BUTTON_CLASS}
          title="Redo"
          aria-label="Redo"
        >
          <Redo2 size={15} strokeWidth={1.8} />
        </button>
      )}
      {(onUndo || onRedo) && (
        <div className="w-[1px] h-5 bg-[#D1D1D1] mx-0.5 shrink-0" />
      )}
      {SNIPPETS.map((item) => (
        <button
          key={item.label}
          type="button"
          onClick={() => {
            const el = keyTarget();
            if (!el) return;
            triggerHaptic("light");
            if (onInsertSnippet && el.isContentEditable) {
              onInsertSnippet(item);
              return;
            }
            if (onInsertText && el.isContentEditable) {
              onInsertText(item.text + (item.wrapSuffix ?? ""));
              return;
            }
            insertSnippet(el, item.text + (item.wrapSuffix ?? ""));
          }}
          onPointerDown={holdFocus}
          onMouseDown={holdFocus}
          className={`${KEY_BUTTON_CLASS} font-mono text-[12.5px]`}
          title={`Insert ${item.text}${item.wrapSuffix ?? ""}`}
        >
          {item.label}
        </button>
      ))}

      <div className="w-[1px] h-5 bg-[#D1D1D1] mx-0.5 shrink-0" />

      {CONTROL_KEYS.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => {
            const el = keyTarget();
            if (!el) return;
            triggerHaptic("light");
            // Synthetic KeyboardEvents are not honoured by every WebView input
            // path, so control keys go straight to CodeMirror's commands.
            if (onControlKey && el.isContentEditable) {
              onControlKey(item.key);
              return;
            }
            sendControlKey(el, item.key);
          }}
          onPointerDown={holdFocus}
          onMouseDown={holdFocus}
          className={KEY_BUTTON_CLASS}
          title={item.key}
        >
          {item.label}
        </button>
      ))}

      <button
        type="button"
        onClick={toggle}
        className="h-[28px] min-w-[28px] ml-auto px-1.5 shrink-0 rounded-[3px] border border-[#C4C4C4] bg-white text-[#595959] flex items-center justify-center"
        title="Hide on-screen keys"
      >
        <ChevronDown size={12} strokeWidth={1.7} />
      </button>
    </div>
  );
}
