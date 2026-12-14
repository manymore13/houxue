import { useEffect, useState } from "react";

/**
 * Three-tier responsive breakpoints aligned with Material/tablet & foldable
 * window size classes:
 * - `compact`  (< 600px)  : future phone & folded cover-screen layout
 * - `medium`   (600-899px): portrait tablet / split-screen / unfolded small
 * - `expanded` (>= 900px) : landscape tablet & desktop full IDEA layout
 */
export const COMPACT_VIEWPORT_MAX_WIDTH = 600;
export const NARROW_VIEWPORT_MAX_WIDTH = 900;

export type ViewportTier = "compact" | "medium" | "expanded";

export function classifyViewportWidth(width: number): ViewportTier {
  if (width < COMPACT_VIEWPORT_MAX_WIDTH) return "compact";
  if (width < NARROW_VIEWPORT_MAX_WIDTH) return "medium";
  return "expanded";
}

export function useViewportTier(): ViewportTier {
  const [tier, setTier] = useState<ViewportTier>(() =>
    typeof window === "undefined" ? "expanded" : classifyViewportWidth(window.innerWidth),
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const compactQuery = window.matchMedia(`(max-width: ${COMPACT_VIEWPORT_MAX_WIDTH - 1}px)`);
    const mediumQuery = window.matchMedia(`(max-width: ${NARROW_VIEWPORT_MAX_WIDTH - 1}px)`);
    const update = () => {
      if (compactQuery.matches) {
        setTier("compact");
      } else if (mediumQuery.matches) {
        setTier("medium");
      } else {
        setTier("expanded");
      }
    };
    update();
    compactQuery.addEventListener("change", update);
    mediumQuery.addEventListener("change", update);
    return () => {
      compactQuery.removeEventListener("change", update);
      mediumQuery.removeEventListener("change", update);
    };
  }, []);

  return tier;
}

/**
 * True when the viewport is too narrow for the full IDEA Classic layout
 * (`compact` or `medium` tier).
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
