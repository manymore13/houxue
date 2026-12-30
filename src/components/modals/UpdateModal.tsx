import { useMemo } from "react";
import MarkdownIt from "markdown-it";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { usePlatform } from "../../hooks/usePlatform";
import { useUiStore } from "../../stores/uiStore";
import { useUpdateStore } from "../../stores/updateStore";
import { HouxueLogoIcon } from "../icons/IdeaIcons";

const notesMd = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
});

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function UpdateModal() {
  const t = useT();
  const visible = useUiStore((s) => s.updateModalVisible);
  const setVisible = useUiStore((s) => s.setUpdateModalVisible);

  const status = useUpdateStore((s) => s.status);
  const updateInfo = useUpdateStore((s) => s.updateInfo);
  const progress = useUpdateStore((s) => s.progress);
  const error = useUpdateStore((s) => s.error);
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);
  const installUpdate = useUpdateStore((s) => s.installUpdate);
  const skipCurrentUpdate = useUpdateStore((s) => s.skipCurrentUpdate);
  const openReleasePage = useUpdateStore((s) => s.openReleasePage);
  const installMode = useUpdateStore((s) => s.installMode);
  const { supportsNativeUpdater, isMobile } = usePlatform();

  // A desktop build without a configured signing key reports updates through
  // the GitHub API and can only send the user to the release page.
  const canAutoInstall = supportsNativeUpdater && installMode === "native";

  const notesHtml = useMemo(() => {
    const body = updateInfo?.body?.trim();
    if (!body) return "";
    return notesMd.render(body);
  }, [updateInfo?.body]);

  if (!visible) return null;

  const isBusy = status === "downloading" || status === "installing";
  const currentVersion = updateInfo?.currentVersion || __APP_VERSION__;
  const targetVersion = updateInfo?.version;
  const pubDate = formatDate(updateInfo?.date);
  const percent = progress?.percent ?? null;

  const handleNotesClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const anchor = (e.target as HTMLElement).closest("a");
    if (!anchor) return;
    const href = anchor.getAttribute("href");
    if (!href) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(href)) {
      void backend.openExternalUrl(href);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) setVisible(false);
      }}
      className="fixed inset-0 z-50 bg-black/25 flex items-center justify-center p-4 select-none"
    >
      <div className="w-[520px] max-w-[94vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000] flex flex-col max-h-[82vh]">
        {/* Header */}
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between shrink-0">
          <span className="font-semibold">{t("modal.update.title")}</span>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setVisible(false)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959] disabled:opacity-40"
            title={isBusy ? t("modal.update.inProgress") : t("common.close")}
          >
            <X size={13} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 bg-white space-y-3 overflow-y-auto min-h-0 flex-1">
          <div className="flex items-start gap-3.5">
            <div className="shrink-0 mt-0.5">
              <HouxueLogoIcon size={40} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              {status === "checking" && (
                <>
                  <div className="text-[14px] font-semibold flex items-center gap-2">
                    <Loader2 size={15} className="animate-spin text-[#2675BF]" />
                    <span>{t("modal.update.checking")}</span>
                  </div>
                  <div className="text-[11px] text-[#595959]">
                    {t("modal.update.currentVersion", { version: currentVersion })}
                  </div>
                </>
              )}

              {status === "up-to-date" && (
                <>
                  <div className="text-[14px] font-semibold flex items-center gap-1.5 text-[#1F7A38]">
                    <CheckCircle2 size={16} />
                    <span>{t("modal.update.upToDate")}</span>
                  </div>
                  <div className="text-[11px] text-[#595959]">
                    {t("modal.update.upToDateDesc", { version: currentVersion })}
                  </div>
                </>
              )}

              {(status === "available" || status === "downloading" || status === "installing") && (
                <>
                  <div className="text-[14px] font-semibold">
                    {t("modal.update.available")}
                  </div>
                  <div className="text-[12px] text-[#333333] flex flex-wrap items-center gap-2">
                    <span className="font-mono px-1.5 py-0.5 bg-[#F2F2F2] border border-[#D1D1D1] rounded-[2px] text-[11px]">
                      v{currentVersion}
                    </span>
                    <span className="text-[#787878]">→</span>
                    <span className="font-mono px-1.5 py-0.5 bg-[#E8F2FC] border border-[#2675BF]/40 text-[#1E63A6] font-semibold rounded-[2px] text-[11px]">
                      v{targetVersion}
                    </span>
                    {pubDate && <span className="text-[11px] text-[#787878]">· {pubDate}</span>}
                  </div>
                </>
              )}

              {status === "error" && (
                <>
                  <div className="text-[14px] font-semibold flex items-center gap-1.5 text-[#C93B3B]">
                    <AlertCircle size={16} />
                    <span>{t("modal.update.failed")}</span>
                  </div>
                  <div className="text-[11px] text-[#595959]">
                    {t("modal.update.currentVersion", { version: currentVersion })}
                  </div>
                </>
              )}

              {status === "idle" && (
                <>
                  <div className="text-[14px] font-semibold">{t("modal.update.idle")}</div>
                  <div className="text-[11px] text-[#595959]">
                    {t("modal.update.currentVersion", { version: currentVersion })}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Error banner */}
          {error && (
            <div className="p-2.5 bg-[#FEF2F2] border border-[#FCA5A5] rounded-[2px] text-[11px] text-[#991B1B] break-words select-text">
              {error}
            </div>
          )}

          {/* Release Notes */}
          {notesHtml && (status === "available" || status === "downloading" || status === "installing" || status === "error") && (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-[#595959]">{t("modal.update.releaseNotes")}</div>
              <div
                onClick={handleNotesClick}
                className="max-h-[210px] overflow-y-auto p-3 bg-[#FAFAFA] border border-[#DCDCDC] rounded-[2px] text-[12px] leading-[1.55] select-text space-y-1.5 [&_h1]:text-[13px] [&_h1]:font-semibold [&_h2]:text-[12px] [&_h2]:font-semibold [&_h3]:text-[12px] [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_code]:font-mono [&_code]:text-[11px] [&_code]:bg-[#EFEFEF] [&_code]:px-1 [&_code]:rounded-[2px] [&_a]:text-[#2675BF] [&_a]:underline"
                dangerouslySetInnerHTML={{ __html: notesHtml }}
              />
            </div>
          )}

          {/* Download / Install progress */}
          {(status === "downloading" || status === "installing") && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px] text-[#333333]">
                <span>
                  {status === "installing"
                    ? t("modal.update.installing")
                    : t("modal.update.downloading")}
                </span>
                <span className="font-mono text-[#595959]">
                  {progress
                    ? progress.total
                      ? `${formatBytes(progress.downloaded)} / ${formatBytes(progress.total)} (${Math.round(percent ?? 0)}%)`
                      : formatBytes(progress.downloaded)
                    : ""}
                </span>
              </div>
              <div className="h-[6px] w-full bg-[#E5E5E5] rounded-[2px] overflow-hidden">
                <div
                  className="h-full bg-[#2675BF] transition-all duration-150"
                  style={{
                    width:
                      status === "installing"
                        ? "100%"
                        : percent !== null
                          ? `${Math.max(4, Math.min(100, percent))}%`
                          : "35%",
                  }}
                />
              </div>
              <div className="text-[11px] text-[#787878]">
                {t("modal.update.autoSaveHint")}
              </div>
            </div>
          )}

          {/* Portable / manual download hint */}
          <div className="pt-1 text-[11px] text-[#6E6E6E] flex items-center justify-between gap-2 border-t border-[#EEEEEE]">
            <span>
              {canAutoInstall
                ? t("modal.update.manualHint")
                : isMobile
                  ? t("modal.update.mobileHint")
                  : t("modal.update.noInPlace")}
            </span>
            <button
              type="button"
              onClick={() => void openReleasePage()}
              className="inline-flex items-center gap-1 text-[#2675BF] hover:underline shrink-0"
            >
              <span>{t("modal.update.openReleases")}</span>
              <ExternalLink size={11} />
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="h-[40px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-between gap-2 shrink-0">
          <div>
            {status === "available" && targetVersion && (
              <button
                type="button"
                onClick={() => void skipCurrentUpdate()}
                className="px-2.5 py-1 text-[11px] text-[#595959] hover:text-[#000000] hover:bg-[#DFDFDF] rounded-[3px]"
              >
                {t("modal.update.skip")}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {(status === "up-to-date" || status === "error" || status === "idle") && (
              <button
                type="button"
                onClick={() => void checkForUpdates({ silent: false })}
                className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-[#B5B5B5] text-[#1D1D1D] rounded-[3px] hover:bg-[#EAEAEA]"
              >
                <RefreshCw size={11} />
                <span>{t("modal.update.checkAgain")}</span>
              </button>
            )}

            {status === "available" && (
              <>
                <button
                  type="button"
                  onClick={() => setVisible(false)}
                  className="px-3 py-1 bg-white border border-[#B5B5B5] text-[#1D1D1D] rounded-[3px] hover:bg-[#EAEAEA]"
                >
                  {t("modal.update.remindLater")}
                </button>
                <button
                  type="button"
                  onClick={() => void (canAutoInstall ? installUpdate() : openReleasePage())}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] font-medium"
                >
                  {canAutoInstall ? <Download size={12} /> : <ExternalLink size={12} />}
                  <span>
                    {canAutoInstall
                      ? t("modal.update.updateAndRestart")
                      : isMobile
                        ? t("modal.update.downloadApk")
                        : t("modal.update.openReleasePage")}
                  </span>
                </button>
              </>
            )}

            {status !== "available" && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setVisible(false)}
                className="px-4 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] font-medium disabled:opacity-50"
              >
                {isBusy ? t("modal.update.updating") : t("common.close")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
