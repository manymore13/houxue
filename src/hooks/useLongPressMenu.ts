import { useEffect } from "react";
import { usePlatform } from "./usePlatform";
import { useTouchInput } from "./useNarrowViewport";

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 12;

/**
 * Turns a long press on any `[data-longpress]` element into a synthetic
 * `contextmenu` event.
 *
 * Existing right-click menus therefore work on touch devices without each call
 * site re-implementing press timing. The follow-up `click` is swallowed so a
 * long press never opens the underlying file/tab.
 */
export function useLongPressMenu(): void {
  const { isMobile } = usePlatform();
  const isTouchInput = useTouchInput();
  const enabled = isMobile || isTouchInput;

  useEffect(() => {
    if (!enabled) return;

    let timer: number | null = null;
    let startX = 0;
    let startY = 0;
    let element: Element | null = null;
    let menuFired = false;

    const clearTimer = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      element = null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      const target = (e.target as Element | null)?.closest("[data-longpress]");
      if (!target) return;
      clearTimer();
      element = target;
      startX = e.clientX;
      startY = e.clientY;
      menuFired = false;
      timer = window.setTimeout(() => {
        timer = null;
        menuFired = true;
        element?.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: startX,
            clientY: startY,
          }),
        );
      }, LONG_PRESS_MS);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (timer === null) return;
      if (
        Math.abs(e.clientX - startX) > MOVE_TOLERANCE_PX ||
        Math.abs(e.clientY - startY) > MOVE_TOLERANCE_PX
      ) {
        clearTimer();
      }
    };

    const onPointerEnd = () => {
      if (timer !== null) clearTimer();
      // If the press produced no click (finger lifted outside the element),
      // release the swallow flag shortly after so the next tap is not eaten.
      if (menuFired) {
        window.setTimeout(() => {
          menuFired = false;
        }, 400);
      }
    };

    const onClickCapture = (e: MouseEvent) => {
      if (!menuFired) return;
      menuFired = false;
      e.preventDefault();
      e.stopPropagation();
    };

    const onContextMenuCapture = (e: Event) => {
      // Once we own the gesture, suppress the WebView's native long-press menu.
      if (menuFired) e.preventDefault();
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointermove", onPointerMove, true);
    document.addEventListener("pointerup", onPointerEnd, true);
    document.addEventListener("pointercancel", onPointerEnd, true);
    document.addEventListener("click", onClickCapture, true);
    document.addEventListener("contextmenu", onContextMenuCapture, true);

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerup", onPointerEnd, true);
      document.removeEventListener("pointercancel", onPointerEnd, true);
      document.removeEventListener("click", onClickCapture, true);
      document.removeEventListener("contextmenu", onContextMenuCapture, true);
    };
  }, [enabled]);
}
