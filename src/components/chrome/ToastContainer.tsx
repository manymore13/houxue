import { X } from "lucide-react";
import { useT } from "../../i18n";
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
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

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
