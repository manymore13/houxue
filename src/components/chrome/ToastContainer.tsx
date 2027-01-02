import { X } from "lucide-react";
import { useT } from "../../i18n";
import { useMobileLayout } from "../../hooks/useNarrowViewport";
import { useUiStore, type ToastKind } from "../../stores/uiStore";

const KIND_STYLES: Record<ToastKind, { border: string; accent: string; badge: string }> = {
  info: {
    border: "border-[#B8D0EB]",
    accent: "bg-[#4083C9]",
    badge: "text-[#0032A0]",
  },
  success: {
    border: "border-[#B6DFB3]",
    accent: "bg-[#0A7700]",
    badge: "text-[#0A7700]",
  },
  warning: {
    border: "border-[#E6C98A]",
    accent: "bg-[#B45309]",
    badge: "text-[#92400E]",
  },
  error: {
    border: "border-[#E8B4B4]",
    accent: "bg-[#D51010]",
    badge: "text-[#D51010]",
  },
};

export function ToastContainer() {
  const t = useT();
  const mobileLayout = useMobileLayout();
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  if (mobileLayout !== "none") {
    return (
      <div
        aria-live="polite"
        style={{ top: "calc(env(safe-area-inset-top) + 10px)" }}
        className="fixed inset-x-3 z-[140] flex flex-col items-center gap-2 pointer-events-none select-none"
      >
        {toasts.map((item) => {
          const style = KIND_STYLES[item.kind];
          return (
            <div
              key={item.id}
              onClick={() => dismissToast(item.id)}
              style={{
                backgroundColor: "var(--m-surface)",
                borderColor: "var(--m-border)",
                color: "var(--m-text)",
              }}
              className="m-anim-fade pointer-events-auto w-full max-w-[380px] flex items-center gap-2.5 px-3 py-2.5 border shadow-lg rounded-[12px] text-[13px]"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${style.accent}`} />
              <div className="flex-1 min-w-0 leading-snug break-words">{item.message}</div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  dismissToast(item.id);
                }}
                className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                style={{ color: "var(--m-text-secondary)" }}
                aria-label={t("common.dismiss")}
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      aria-live="polite"
      className="fixed right-7 bottom-12 z-50 flex flex-col gap-1.5 max-w-[360px] pointer-events-none select-none"
    >
      {toasts.map((item) => {
        const style = KIND_STYLES[item.kind];
        return (
          <div
            key={item.id}
            className={`pointer-events-auto flex items-stretch bg-[#FFFFFF] border ${style.border} shadow-md rounded-[2px] overflow-hidden text-[12px] text-[#000000]`}
          >
            <div className={`w-[3px] shrink-0 ${style.accent}`} />
            <div className="flex-1 px-2.5 py-1.5 leading-[1.4] break-words">
              <span className={`font-semibold mr-1.5 ${style.badge}`}>
                {item.kind === "error"
                  ? t("common.toast.error")
                  : item.kind === "warning"
                    ? t("common.toast.warning")
                    : item.kind === "success"
                      ? t("common.toast.success")
                      : t("common.toast.info")}
              </span>
              <span>{item.message}</span>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              className="px-1.5 text-[#787878] hover:text-[#000000] hover:bg-[#F2F2F2] flex items-center justify-center shrink-0"
              title={t("common.dismiss")}
            >
              <X size={12} strokeWidth={1.6} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
