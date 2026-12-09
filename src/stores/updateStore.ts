import { create } from "zustand";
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

interface UpdateState {
  status: UpdateStatus;
  updateInfo: UpdateCheckResult | null;
  progress: UpdateProgressEvent | null;
  error: string | null;
  lastCheckedAt: number | null;

  checkForUpdates: (options?: { silent?: boolean }) => Promise<void>;
  installUpdate: () => Promise<void>;
  skipCurrentUpdate: () => Promise<void>;
  openReleasePage: () => Promise<void>;
}

const DEFAULT_RELEASES_URL = "https://github.com/manymore13/houxue/releases/latest";

export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: "idle",
  updateInfo: null,
  progress: null,
  error: null,
  lastCheckedAt: null,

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
      const result = await backend.updaterCheck(ui.updateMirrorPrefix || undefined);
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
    const { status } = get();
    if (status === "downloading" || status === "installing") return;

    const ui = useUiStore.getState();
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
