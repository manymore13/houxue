import { create } from "zustand";
import { getPlatformCapabilities } from "../hooks/usePlatform";
import { backend } from "../services/backend";
import { persistSessionNow } from "../services/sessionPersistence";
import type { UpdateCheckResult, UpdateProgressEvent } from "../types/models";
import { useEditorStore } from "./editorStore";
import { useUiStore } from "./uiStore";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "up-to-date"
  | "downloading"
  | "installing"
  | "error";

/**
 * How this build can apply an update.
 *
 * `native`  — the Tauri updater has a signing key and can install in place.
 * `manual`  — no signing key (developer / fork builds) or no native updater at
 *             all (Android): the version check still works, but the user gets
 *             the GitHub Releases page instead of an in-place install.
 */
export type UpdateInstallMode = "native" | "manual";

interface UpdateState {
  status: UpdateStatus;
  updateInfo: UpdateCheckResult | null;
  progress: UpdateProgressEvent | null;
  error: string | null;
  lastCheckedAt: number | null;
  installMode: UpdateInstallMode;

  checkForUpdates: (options?: { silent?: boolean }) => Promise<void>;
  installUpdate: () => Promise<void>;
  skipCurrentUpdate: () => Promise<void>;
  openReleasePage: () => Promise<void>;
}

const DEFAULT_RELEASES_URL = "https://github.com/manymore13/houxue/releases/latest";
const GITHUB_LATEST_RELEASE_API =
  "https://api.github.com/repos/manymore13/houxue/releases/latest";

/** Mirrors `ERR_UPDATER_NOT_CONFIGURED` in `src-tauri/src/updater.rs`. */
const ERR_UPDATER_NOT_CONFIGURED = "UPDATER_NOT_CONFIGURED";

function isUpdaterNotConfigured(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return message.includes(ERR_UPDATER_NOT_CONFIGURED);
}

function appVersion(): string {
  return typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.0.0";
}

function parseSemverParts(raw: string): { nums: [number, number, number]; pre: string } {
  const clean = raw.trim().replace(/^v/i, "");
  const [core, pre = ""] = clean.split("-", 2);
  const segs = core.split(".").map((n) => Number.parseInt(n, 10) || 0);
  return {
    nums: [segs[0] ?? 0, segs[1] ?? 0, segs[2] ?? 0],
    pre,
  };
}

function compareSemver(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa.nums[i] !== pb.nums[i]) {
      return pa.nums[i] > pb.nums[i] ? 1 : -1;
    }
  }
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre);
}

function applyMirrorUrl(rawUrl: string, mirrorPrefix?: string): string {
  const prefix = mirrorPrefix?.trim().replace(/\/+$/, "");
  if (!prefix || !/^https?:\/\//i.test(prefix)) return rawUrl;
  if (rawUrl.startsWith(`${prefix}/`)) return rawUrl;
  return `${prefix}/${rawUrl}`;
}

async function checkGitHubReleaseFallback(
  currentVersion: string,
  mirrorPrefix?: string,
  isMobile = false,
): Promise<UpdateCheckResult> {
  const res = await fetch(GITHUB_LATEST_RELEASE_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (res.status === 404) {
    return {
      available: false,
      currentVersion,
      version: null,
      date: null,
      body: null,
      releaseUrl: DEFAULT_RELEASES_URL,
    };
  }
  if (!res.ok) {
    throw new Error(`Failed to check GitHub Releases (HTTP ${res.status})`);
  }
  const data = (await res.json()) as {
    tag_name?: string;
    published_at?: string;
    body?: string;
    html_url?: string;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
  };

  const tagVersion = (data.tag_name ?? "").replace(/^v/i, "").trim();
  const isNewer = tagVersion !== "" && compareSemver(tagVersion, currentVersion) > 0;
  let releaseUrl = data.html_url || DEFAULT_RELEASES_URL;
  if (isMobile) {
    const apkAsset = data.assets?.find(
      (a) => typeof a.name === "string" && /android.*arm64.*\.apk$/i.test(a.name),
    );
    const fallbackApk = data.assets?.find(
      (a) => typeof a.name === "string" && /\.apk$/i.test(a.name),
    );
    const downloadUrl = apkAsset?.browser_download_url ?? fallbackApk?.browser_download_url;
    if (downloadUrl) {
      releaseUrl = applyMirrorUrl(downloadUrl, mirrorPrefix);
    }
  }

  return {
    available: isNewer,
    currentVersion,
    version: isNewer ? tagVersion : null,
    date: data.published_at ?? null,
    body: data.body ?? null,
    releaseUrl,
  };
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: "idle",
  updateInfo: null,
  progress: null,
  error: null,
  lastCheckedAt: null,
  installMode: "native",

  checkForUpdates: async (options) => {
    const silent = options?.silent ?? false;
    const currentStatus = get().status;
    if (
      currentStatus === "checking" ||
      currentStatus === "downloading" ||
      currentStatus === "installing"
    ) {
      if (!silent) {
        useUiStore.getState().setUpdateModalVisible(true);
      }
      return;
    }

    const ui = useUiStore.getState();
    set({ status: "checking", error: null, progress: null });
    if (!silent) {
      ui.setStatusMessage("Checking for updates...");
    }

    try {
      let caps = getPlatformCapabilities();
      if (!caps.detected && backend.isTauri) {
        try {
          const probed = await backend.getPlatformInfo();
          useUiStore.getState().setPlatformInfo(probed);
          caps = getPlatformCapabilities();
        } catch {
          // keep fallback
        }
      }

      // Browser preview has no native updater; Android ships without one. On
      // desktop the updater exists but is only usable once a signing key is
      // configured — an unconfigured build must still report "update
      // available" instead of failing the whole check.
      const canUseNative = !backend.isTauri || caps.supportsNativeUpdater;
      const mirror = ui.updateMirrorPrefix || undefined;
      let usedFallback = !canUseNative;
      let result: UpdateCheckResult;
      if (!canUseNative) {
        result = await checkGitHubReleaseFallback(appVersion(), mirror, caps.isMobile);
      } else {
        try {
          result = await backend.updaterCheck(mirror);
        } catch (err) {
          if (!backend.isTauri || !isUpdaterNotConfigured(err)) throw err;
          usedFallback = true;
          result = await checkGitHubReleaseFallback(appVersion(), mirror, caps.isMobile);
        }
      }
      set({ installMode: usedFallback ? "manual" : "native" });
      const now = Date.now();

      if (result.available && result.version) {
        set({
          status: "available",
          updateInfo: result,
          lastCheckedAt: now,
          error: null,
        });

        const isSkipped = ui.skippedUpdateVersion === result.version;
        if (silent) {
          if (!isSkipped) {
            ui.setStatusMessage(`Update available: v${result.version}`);
            ui.pushToast(
              "info",
              `Houxue v${result.version} is available. Click "Update v${result.version}" in the status bar to review.`,
            );
          }
        } else {
          ui.setStatusMessage(`Update available: v${result.version}`);
          ui.setUpdateModalVisible(true);
        }
      } else {
        set({
          status: "up-to-date",
          updateInfo: result,
          lastCheckedAt: now,
          error: null,
        });

        if (!silent) {
          ui.setStatusMessage(`Houxue v${result.currentVersion} is up to date`);
          if (!ui.updateModalVisible) {
            ui.pushToast("success", `You are already using the latest version (v${result.currentVersion}).`);
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({
        status: "error",
        error: msg,
        lastCheckedAt: Date.now(),
      });

      if (!silent) {
        ui.setStatusMessage("Update check failed");
        ui.setUpdateModalVisible(true);
      }
    }
  },

  installUpdate: async () => {
    const { status, installMode } = get();
    if (status === "downloading" || status === "installing") return;

    const ui = useUiStore.getState();

    // No signing key: there is nothing to verify, so don't pretend to install.
    // Send the user to the release page the check already resolved.
    if (installMode === "manual") {
      await get().openReleasePage();
      set({ status: "idle" });
      ui.setStatusMessage("Opening the GitHub release page for manual install");
      return;
    }

    set({
      status: "downloading",
      progress: { downloaded: 0, total: null, percent: 0 },
      error: null,
    });
    ui.setStatusMessage("Saving files and downloading update...");

    let unlistenProgress: (() => void) | undefined;
    let unlistenFinished: (() => void) | undefined;

    try {
      // Save all dirty editor tabs & persist session before installer exits/restarts the app
      await useEditorStore.getState().saveAllDirty();
      await persistSessionNow();

      unlistenProgress = await backend.onUpdaterProgress((ev) => {
        set({ progress: ev, status: "downloading" });
      });
      unlistenFinished = await backend.onUpdaterFinished(() => {
        set({ status: "installing" });
        useUiStore.getState().setStatusMessage("Installing update and restarting...");
      });

      await backend.updaterInstall();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ status: "error", error: msg });
      ui.setStatusMessage("Update installation failed");
      ui.pushToast("error", `Update failed: ${msg}`);
    } finally {
      unlistenProgress?.();
      unlistenFinished?.();
    }
  },

  skipCurrentUpdate: async () => {
    const version = get().updateInfo?.version ?? null;
    if (!version) return;
    const ui = useUiStore.getState();
    ui.setSkippedUpdateVersion(version);
    ui.setUpdateModalVisible(false);
    ui.setStatusMessage(`Skipped update v${version}`);
    await persistSessionNow();
  },

  openReleasePage: async () => {
    const url = get().updateInfo?.releaseUrl || DEFAULT_RELEASES_URL;
    await backend.openExternalUrl(url);
  },
}));
