import { useMemo } from "react";
import type { PlatformInfo } from "../types/models";
import { useUiStore } from "../stores/uiStore";

/**
 * Conservative desktop-shaped fallback used before the first platform probe
 * resolves. Keeping it desktop-shaped avoids a layout flip on Windows, where
 * the probe resolves within a few milliseconds anyway.
 */
export const DESKTOP_PLATFORM_FALLBACK: PlatformInfo = {
  os: "windows",
  kind: "desktop",
  supportsLocalPty: true,
  supportsTerminal: true,
  supportsNativeUpdater: true,
  supportsSystemTrash: true,
  supportsWindowControls: true,
  managedWorkspacesDir: null,
};

export interface PlatformCapabilities {
  info: PlatformInfo;
  /** False until the backend probe has resolved. */
  detected: boolean;
  isDesktop: boolean;
  /** Android / iOS / HarmonyOS — anything that is not the Windows desktop build. */
  isMobile: boolean;
  supportsWindowControls: boolean;
  supportsNativeUpdater: boolean;
  supportsSystemTrash: boolean;
  supportsLocalPty: boolean;
  supportsTerminal: boolean;
  managedWorkspacesDir: string | null;
}

export function resolvePlatformCapabilities(
  info: PlatformInfo | null,
): PlatformCapabilities {
  const resolved = info ?? DESKTOP_PLATFORM_FALLBACK;
  const isDesktop = resolved.kind === "desktop";
  return {
    info: resolved,
    detected: info !== null,
    isDesktop,
    isMobile: !isDesktop,
    supportsWindowControls: resolved.supportsWindowControls,
    supportsNativeUpdater: resolved.supportsNativeUpdater,
    supportsSystemTrash: resolved.supportsSystemTrash,
    supportsLocalPty: resolved.supportsLocalPty,
    supportsTerminal: resolved.supportsTerminal ?? true,
    managedWorkspacesDir: resolved.managedWorkspacesDir,
  };
}

/**
 * Reads platform capabilities from the UI store.
 *
 * Subscribes to a single atomic value (`platformInfo`) and memoises the derived
 * object, so the result can be used in effect dependency arrays without
 * triggering the Zustand v5 "new object literal selector" render loop.
 */
export function usePlatform(): PlatformCapabilities {
  const info = useUiStore((s) => s.platformInfo);
  return useMemo(() => resolvePlatformCapabilities(info), [info]);
}

/** Imperative accessor for event handlers and non-React modules. */
export function getPlatformCapabilities(): PlatformCapabilities {
  return resolvePlatformCapabilities(useUiStore.getState().platformInfo);
}
