import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

interface MobilePageProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  rightSlot?: ReactNode;
  children: ReactNode;
}

/**
 * Full-screen pushed mobile page with 52px header, Back button, and smooth entrance.
 */
export function MobilePage({
  title,
  subtitle,
  onBack,
  rightSlot,
  children,
}: MobilePageProps) {
  return (
    <div
      className="m-anim-push h-full w-full flex flex-col overflow-hidden"
      style={{ backgroundColor: "var(--m-bg)", color: "var(--m-text)" }}
    >
      <header
        className="h-[52px] px-2 flex items-center justify-between gap-2 shrink-0 select-none"
        style={{
          backgroundColor: "var(--m-surface)",
          borderBottom: "1px solid var(--m-border)",
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            className="m-pressable w-[42px] h-[42px] rounded-full flex items-center justify-center shrink-0"
            style={{ color: "var(--m-text)" }}
            aria-label="Back"
          >
            <ArrowLeft size={20} strokeWidth={2} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold truncate leading-tight">{title}</div>
            {subtitle && (
              <div
                className="text-[11.5px] truncate leading-tight mt-0.5"
                style={{ color: "var(--m-text-secondary)" }}
              >
                {subtitle}
              </div>
            )}
          </div>
        </div>
        {rightSlot && <div className="flex items-center gap-1 shrink-0">{rightSlot}</div>}
      </header>
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
    </div>
  );
}
