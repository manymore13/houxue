import { FileText, FolderTree, GitBranch, Terminal } from "lucide-react";
import { useT } from "../../i18n";
import { usePlatform } from "../../hooks/usePlatform";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { triggerHaptic } from "../../utils/haptics";
import type { MobilePane } from "../../types/models";

interface MobileTabBarProps {
  activePane: MobilePane;
  onSelectPane: (pane: MobilePane) => void;
  orientation: "portrait" | "landscape";
}

export function MobileTabBar({
  activePane,
  onSelectPane,
  orientation,
}: MobileTabBarProps) {
  const t = useT();
  const { supportsTerminal } = usePlatform();
  const hasDirtyTab = useEditorStore((s) => s.tabs.some((tab) => tab.isDirty));
  const gitChangesCount = useGitStore((s) => s.staged.length + s.unstaged.length);

  const items: Array<{
    id: MobilePane;
    label: string;
    icon: typeof FolderTree;
    badge?: number;
    dot?: boolean;
  }> = [
    { id: "files", label: t("mobile.nav.files"), icon: FolderTree },
    { id: "editor", label: t("mobile.nav.editor"), icon: FileText, dot: hasDirtyTab },
    {
      id: "git",
      label: t("mobile.nav.git"),
      icon: GitBranch,
      badge: gitChangesCount > 0 ? gitChangesCount : undefined,
    },
    ...(supportsTerminal
      ? [{ id: "terminal" as const, label: t("mobile.nav.terminal"), icon: Terminal }]
      : []),
  ];

  const isLandscape = orientation === "landscape";

  return (
    <nav
      role="tablist"
      aria-label="Mobile navigation"
      className={`houxue-no-print m-glass-bar shrink-0 select-none flex ${
        isLandscape
          ? "w-[66px] h-full flex-col justify-center gap-2 px-1 py-2"
          : "w-full h-[56px] flex-row items-stretch px-2"
      }`}
      style={{
        borderTop: isLandscape ? undefined : "1px solid var(--m-border)",
        borderRight: isLandscape ? "1px solid var(--m-border)" : undefined,
      }}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = activePane === item.id;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={active}
            aria-current={active ? "page" : undefined}
            onClick={() => {
              if (!active) triggerHaptic("light");
              onSelectPane(item.id);
            }}
            className={`m-pressable relative flex flex-col items-center justify-center gap-1 rounded-[10px] ${
              isLandscape ? "h-[50px] w-full" : "flex-1 my-1"
            }`}
            style={{
              color: active ? "var(--m-accent)" : "var(--m-text-secondary)",
              backgroundColor: active ? "var(--m-accent-soft)" : "transparent",
              fontWeight: active ? 600 : 500,
            }}
          >
            <span className="relative inline-flex items-center justify-center">
              <Icon size={20} strokeWidth={active ? 2.1 : 1.75} />
              {item.dot && (
                <span
                  className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full"
                  style={{ backgroundColor: "var(--m-accent)" }}
                />
              )}
              {item.badge !== undefined && (
                <span
                  className="absolute -top-1.5 -right-3 min-w-[16px] h-[16px] px-1 rounded-full text-white text-[10px] leading-[16px] font-semibold text-center"
                  style={{ backgroundColor: "var(--m-accent)" }}
                >
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              )}
            </span>
            <span className="text-[10.5px] leading-none truncate max-w-full px-0.5">
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
