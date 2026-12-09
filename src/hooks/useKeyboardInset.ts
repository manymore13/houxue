import { useEffect, useState } from "react";

/**
 * Height in CSS pixels currently covered by the on-screen keyboard.
 *
 * Android WebViews configured with `adjustResize` shrink `window.innerHeight`
 * instead of reporting a visual viewport offset; in that mode this returns 0
 * and the layout is already correct, so both behaviours stay consistent.
 */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const update = () => {
      const covered = window.innerHeight - vv.height - vv.offsetTop;
      // Ignore sub-pixel and URL-bar level noise.
      setInset(covered > 24 ? Math.round(covered) : 0);
    };

    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);

  return inset;
}
