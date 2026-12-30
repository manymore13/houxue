import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useT } from "../../i18n";
import { persistSessionNow } from "../../services/sessionPersistence";
import { useUiStore } from "../../stores/uiStore";
import { extractBaseName } from "../../stores/workspaceStore";
import { openProjectInNewWindow, openProjectInThisWindow } from "../../utils/openProject";

export function OpenProjectModal() {
  const t = useT();
  const pending = useUiStore((s) => s.pendingOpenProject);
  const setPending = useUiStore((s) => s.setPendingOpenProject);
  const updateSettings = useUiStore((s) => s.updateSettings);

  const [dontAskAgain, setDontAskAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const thisWindowBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!pending) return;
    setDontAskAgain(false);
    setBusy(false);
    const timer = window.setTimeout(() => {
      thisWindowBtnRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [pending]);

  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        setPending(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pending, busy, setPending]);

  if (!pending) return null;

  const projectName = extractBaseName(pending.path) || pending.path;
  const dialogTitle = pending.title
    ? pending.title === "New Project"
      ? t("modal.openProject.newTitle")
      : pending.title
    : t("modal.openProject.title");

  const handleThisWindow = async () => {
    if (busy) return;
    setBusy(true);
    const targetPath = pending.path;
    if (dontAskAgain) {
      updateSettings({ projectOpenMode: "this-window" });
      void persistSessionNow();
    }
    setPending(null);
    await openProjectInThisWindow(targetPath);
  };

  const handleNewWindow = async () => {
    if (busy) return;
    setBusy(true);
    const targetPath = pending.path;
    if (dontAskAgain) {
      updateSettings({ projectOpenMode: "new-window" });
      void persistSessionNow();
    }
    setPending(null);
    await openProjectInNewWindow(targetPath);
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) setPending(null);
      }}
      className="fixed inset-0 z-50 bg-black/25 flex items-center justify-center p-4 select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="open-project-modal-title"
    >
      <div className="w-[420px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl rounded-[4px] text-[12px] text-[#000000] relative">
        <button
          type="button"
          disabled={busy}
          onClick={() => setPending(null)}
          aria-label={t("common.close")}
          className="absolute top-2 right-2 w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959] disabled:opacity-40"
        >
          <X size={13} />
        </button>

        <div className="px-5 pt-5 pb-4 flex items-start gap-4">
          {/* Classic IntelliJ blue question mark badge */}
          <div
            className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-white font-bold text-[18px] leading-none shadow-sm"
            style={{
              background: "linear-gradient(135deg, #38BDF8 0%, #2563EB 100%)",
            }}
            aria-hidden="true"
          >
            ?
          </div>

          <div className="min-w-0 flex-1 pr-3">
            <h2
              id="open-project-modal-title"
              className="text-[13px] font-semibold text-[#000000] leading-snug"
            >
              {dialogTitle}
            </h2>
            <p
              className="mt-1.5 text-[12px] text-[#333333] leading-relaxed break-words"
              title={pending.path}
            >
              {t("modal.openProject.question", { name: projectName })}
            </p>

            <label className="mt-3.5 inline-flex items-center gap-2 cursor-pointer text-[12px] text-[#333333]">
              <input
                type="checkbox"
                checked={dontAskAgain}
                disabled={busy}
                onChange={(e) => setDontAskAgain(e.target.checked)}
                className="accent-[#3672B8]"
              />
              <span>{t("modal.openProject.dontAsk")}</span>
            </label>
          </div>
        </div>

        <div className="px-5 pb-4 pt-1 flex items-center justify-end gap-2">
          <button
            ref={thisWindowBtnRef}
            type="button"
            disabled={busy}
            onClick={() => void handleThisWindow()}
            className="px-3.5 py-1 idea-btn-primary font-medium disabled:opacity-50"
          >
            {t("modal.openProject.thisWindow")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleNewWindow()}
            className="px-3.5 py-1 idea-btn-default disabled:opacity-50"
          >
            {t("modal.openProject.newWindow")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setPending(null)}
            className="px-3.5 py-1 idea-btn-default disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
