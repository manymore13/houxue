import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

interface MobileSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  headerRight?: ReactNode;
  initialSnap?: "half" | "full";
  children: ReactNode;
}

/**
 * Unified draggable Bottom Sheet for mobile views.
 * Supports half / full snap points, swipe-down to dismiss, backdrop tap,
 * Escape key, and accessible dialog semantics.
 */
export function MobileSheet({
  open,
  onClose,
  title,
  headerRight,
  initialSnap = "half",
  children,
}: MobileSheetProps) {
  const [snap, setSnap] = useState<"half" | "full">(initialSnap);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartY = useRef<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setSnap(initialSnap);
    setDragOffsetY(0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, initialSnap, onClose]);

  if (!open) return null;

  const handlePointerDown = (e: React.PointerEvent) => {
    // Never steal pointer capture from header buttons (Close, New Branch, Close All, etc.)
    if ((e.target as HTMLElement | null)?.closest("button, input, a")) return;
    dragStartY.current = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (dragStartY.current === null) return;
    const dy = e.clientY - dragStartY.current;
    setDragOffsetY(dy);
  };

  const handlePointerUp = () => {
    if (dragStartY.current === null) return;
    const dy = dragOffsetY;
    dragStartY.current = null;
    setDragOffsetY(0);

    if (dy > 90) {
      if (snap === "full") {
        setSnap("half");
      } else {
        onClose();
      }
    } else if (dy < -60) {
      setSnap("full");
    }
  };

  const maxHeightClass = snap === "full" ? "max-h-[92dvh] h-[92dvh]" : "max-h-[68dvh]";

  return (
    <div
      className="fixed inset-0 z-[110] flex flex-col justify-end select-none"
      role="dialog"
      aria-modal="true"
      aria-label={title || "Sheet"}
    >
      <div
        onPointerDown={onClose}
        className="m-anim-fade absolute inset-0 bg-black/40"
      />
      <div
        ref={sheetRef}
        style={{
          transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
          paddingBottom: "env(safe-area-inset-bottom)",
          backgroundColor: "var(--m-surface)",
          borderColor: "var(--m-border)",
          color: "var(--m-text)",
        }}
        className={`m-anim-sheet relative z-10 w-full ${maxHeightClass} rounded-t-[16px] border-t shadow-2xl flex flex-col overflow-hidden`}
      >
        {/* Drag handle + Header */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="pt-2 pb-2 px-4 shrink-0 touch-none cursor-grab active:cursor-grabbing"
          style={{ borderBottom: "1px solid var(--m-border)" }}
        >
          <div
            className="w-10 h-1 rounded-full mx-auto mb-2.5"
            style={{ backgroundColor: "var(--m-border)", opacity: 0.9 }}
          />
          <div className="flex items-center justify-between gap-2 min-h-[32px]">
            <h2 className="text-[16px] font-semibold truncate">{title}</h2>
            <div className="flex items-center gap-1 shrink-0">
              {headerRight}
              <button
                type="button"
                onClick={onClose}
                className="m-pressable w-[36px] h-[36px] rounded-full flex items-center justify-center"
                style={{
                  backgroundColor: "var(--m-surface-subtle)",
                  color: "var(--m-text-secondary)",
                }}
                aria-label="Close"
              >
                <X size={18} strokeWidth={2} />
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
