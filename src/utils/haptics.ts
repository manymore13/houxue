/**
 * Lightweight haptic feedback helper for mobile touch interactions.
 * Falls back silently on desktop / unsupported browsers.
 */
export function triggerHaptic(style: "light" | "medium" | "success" = "light"): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  try {
    if (style === "success") {
      navigator.vibrate([10, 30, 12]);
    } else if (style === "medium") {
      navigator.vibrate(15);
    } else {
      navigator.vibrate(8);
    }
  } catch {
    // Ignore permission / sandbox restrictions
  }
}
