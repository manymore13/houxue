import { useState } from "react";
import { ArrowLeft, Download, X } from "lucide-react";
import { useT } from "../../i18n";

/**
 * Compact, dismissible web sandbox notice rendered exclusively when built
 * with `VITE_WEB_DEMO=true` for the GitHub Pages `/demo/` live playground.
 */
export function WebDemoBanner() {
  const t = useT();
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  return (
    <div
      role="region"
      aria-label={t("webDemo.ariaLabel")}
      className="houxue-no-print h-[26px] shrink-0 px-3 flex items-center justify-between gap-3 bg-[#EDF5FC] border-b border-[#CFE0F0] text-ink text-[11px] leading-none"
    >
      <div className="flex items-center gap-2 min-w-0 truncate">
        <span
          aria-hidden="true"
          className="inline-block w-1.5 h-1.5 rounded-full bg-[#0EA5E9] shrink-0 animate-pulse"
        />
        <span className="truncate font-medium">
          {t("webDemo.message")}
        </span>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <a
          href="../"
          className="inline-flex items-center gap-1 text-[#0032A0] hover:underline font-medium"
        >
          <ArrowLeft className="w-3 h-3" />
          <span>{t("webDemo.website")}</span>
        </a>
        <span aria-hidden="true" className="text-[#999999]">
          |
        </span>
        <a
          href="https://github.com/manymore13/houxue/releases"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[#0032A0] hover:underline font-medium"
        >
          <Download className="w-3 h-3" />
          <span>{t("webDemo.downloadDesktop")}</span>
        </a>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          title={t("webDemo.dismiss")}
          aria-label={t("webDemo.dismissAria")}
          className="p-0.5 rounded hover:bg-[#E2E2E2] text-[#6E6E6E] hover:text-ink transition-colors"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
