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

/**
 * True when the viewport is in the phone / portrait compact tier (< 600px).
 */
export function useCompactViewport(): boolean {
  return useNarrowViewport(COMPACT_VIEWPORT_MAX_WIDTH);
}

/**
 * True when the primary input device is coarse (touchscreen on phone/tablet),
 * regardless of whether the app runs inside Tauri Mobile or a mobile browser.
 */
export function useTouchInput(): boolean {
  const [coarse, setCoarse] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setCoarse(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return coarse;
}

export type MobileLayoutMode = "none" | "portrait" | "landscape";

/**
 * Classifies whether the current viewport should use the dedicated MobileShell.
 *
 * Uses `Math.min(width, height) < 600` (or coarse touch input with height < 500)
 * so phone landscape (e.g. 844x390) stays in mobile landscape mode instead of
 * falling into the squeezed tablet/desktop IDEA layout.
 */
export function classifyMobileLayout(
  width: number,
  height: number,
  isCoarse: boolean,
): MobileLayoutMode {
  const shortEdge = Math.min(width, height);
  const isPhone = shortEdge < COMPACT_VIEWPORT_MAX_WIDTH || (isCoarse && height < 500);
  if (!isPhone) return "none";
  return width > height && width >= COMPACT_VIEWPORT_MAX_WIDTH ? "landscape" : "portrait";
}

export function useMobileLayout(): MobileLayoutMode {
  const isCoarse = useTouchInput();
  const [mode, setMode] = useState<MobileLayoutMode>(() =>
    typeof window === "undefined"
      ? "none"
      : classifyMobileLayout(window.innerWidth, window.innerHeight, isCoarse),
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const update = () => {
      setMode(classifyMobileLayout(window.innerWidth, window.innerHeight, isCoarse));
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, [isCoarse]);

  return mode;
}
