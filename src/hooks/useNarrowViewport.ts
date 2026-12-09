import { useEffect, useState } from "react";

/** Below this width the desktop three-column grid stops being usable. */
export const NARROW_VIEWPORT_MAX_WIDTH = 900;

/**
 * True when the viewport is too narrow for the full IDEA Classic layout.
 *
 * Backed by `matchMedia` rather than resize listeners so the update fires only
 * when the threshold is actually crossed.
 */
export function useNarrowViewport(maxWidth: number = NARROW_VIEWPORT_MAX_WIDTH): boolean {
  const [narrow, setNarrow] = useState(
    () => typeof window !== "undefined" && window.innerWidth < maxWidth,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const query = window.matchMedia(`(max-width: ${maxWidth - 1}px)`);
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [maxWidth]);

  return narrow;
}
