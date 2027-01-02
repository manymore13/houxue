import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import {
  ChevronDown,
  Clipboard,
  Copy,
  Eraser,
  Minus,
  Plus,
  Terminal,
  TextSelect,
  X,
} from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { openContextMenu } from "../../stores/contextMenuStore";
import type { TerminalShell } from "../../types/models";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { useMobileLayout, useTouchInput } from "../../hooks/useNarrowViewport";
import { usePlatform } from "../../hooks/usePlatform";

interface TermTab {
  id: string;
  title: string;
  shell: TerminalShell;
  ptyId?: string;
}

const LIGHT_XTERM_THEME = {
  background: "#FFFFFF",
  foreground: "#080808",
  cursor: "#4083C9",
  selectionBackground: "#A6D2FF",
  black: "#080808",
  red: "#D51010",
  green: "#0A7700",
  yellow: "#B45309",
  blue: "#0032A0",
  magenta: "#871094",
  cyan: "#00627A",
  white: "#6E6E6E",
  brightBlack: "#787878",
  brightRed: "#DC2626",
  brightGreen: "#16A34A",
  brightYellow: "#D97706",
  brightBlue: "#2675BF",
  brightMagenta: "#A21CAF",
  brightCyan: "#0891B2",
  brightWhite: "#080808",
};

const DARCULA_XTERM_THEME = {
  background: "#2B2B2B",
  foreground: "#BBBBBB",
  cursor: "#BBBBBB",
  selectionBackground: "#214283",
  black: "#2B2B2B",
  red: "#FF6B68",
  green: "#6A8759",
  yellow: "#FFC66D",
  blue: "#6897BB",
  magenta: "#9876AA",
  cyan: "#299999",
  white: "#BBBBBB",
  brightBlack: "#808080",
  brightRed: "#FF8785",
  brightGreen: "#85A970",
  brightYellow: "#FFD993",
  brightBlue: "#7AB3E0",
  brightMagenta: "#B897CC",
  brightCyan: "#4AB8B8",
  brightWhite: "#FFFFFF",
};

function XtermInstance({
  tab,
  active,
  cwd,
  onReadyPty,
  onNewTab,
  onCloseTab,
}: {
  tab: TermTab;
  active: boolean;
  cwd: string;
  onReadyPty: (tabId: string, ptyId: string) => void;
  onNewTab: (shell: TerminalShell) => void;
  onCloseTab: (tabId: string) => void;
}) {
  const theme = useUiStore((s) => s.theme);
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const ptyIdRef = useRef<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const currentTheme = useUiStore.getState().theme;
    const term = new XTerm({
      scrollback: 2000,
      fontSize: 13,
      lineHeight: 1.35,
      fontFamily: '"JetBrains Mono", "Consolas", "Cascadia Mono", monospace',
      cursorStyle: "bar",
      cursorBlink: true,
      theme: currentTheme === "darcula" ? DARCULA_XTERM_THEME : LIGHT_XTERM_THEME,
    });
    termRef.current = term;

    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    fitRef.current = fit;

    const safeFit = () => {
      if (!host || !termRef.current || !fitRef.current || host.clientWidth < 20 || host.clientHeight < 20) {
        return false;
      }
      try {
        fitRef.current.fit();
        return true;
      } catch {
        return false;
      }
    };

    let unlistenOut: (() => void) | null = null;
    let unlistenExit: (() => void) | null = null;
    let disposed = false;

    const initPty = async () => {
      safeFit();
      const cols = term.cols || 80;
      const rows = term.rows || 24;
      try {
        const ptyId = await backend.ptySpawn(tab.shell, cwd, cols, rows);
        if (disposed) {
          void backend.ptyKill(ptyId);
          return;
        }
        ptyIdRef.current = ptyId;
        onReadyPty(tab.id, ptyId);

        unlistenOut = await backend.onPtyOutput(ptyId, (chunk) => {
          term.write(chunk);
        });
        unlistenExit = await backend.onPtyExit(ptyId, () => {
          term.writeln("\r\n[Terminal process exited]");
        });
      } catch (err) {
        term.writeln(`\r\n[Failed to start terminal: ${String(err)}]`);
      }
    };

    const rafId = requestAnimationFrame(() => {
      if (!disposed) void initPty();
    });

    const dataDisp = term.onData((data) => {
      if (ptyIdRef.current) {
        void backend.ptyWrite(ptyIdRef.current, data);
      }
    });

    const ro = new ResizeObserver(() => {
      if (safeFit() && ptyIdRef.current) {
        void backend.ptyResize(ptyIdRef.current, term.cols, term.rows);
      }
    });
    ro.observe(host);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      dataDisp.dispose();
      unlistenOut?.();
      unlistenExit?.();
      if (ptyIdRef.current) {
        void backend.ptyKill(ptyIdRef.current);
      }
      term.dispose();
      fitRef.current = null;
      termRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dynamically update xterm theme when IDE theme switches
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme =
        theme === "darcula" ? DARCULA_XTERM_THEME : LIGHT_XTERM_THEME;
    }
  }, [theme]);

  useEffect(() => {
    if (!active || !hostRef.current || hostRef.current.clientWidth < 20 || hostRef.current.clientHeight < 20) {
      return;
    }
    const raf = requestAnimationFrame(() => {
      const term = termRef.current;
      const fit = fitRef.current;
      if (!term || !fit) return;
      try {
        fit.fit();
      } catch {
        // ignore
      }
      term.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [active]);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const term = termRef.current;
    const hasSelection = !!term?.hasSelection();

    openContextMenu(e.clientX, e.clientY, [
      {
        label: "Copy",
        shortcut: "Ctrl+Shift+C",
        icon: <Copy size={13} strokeWidth={1.6} />,
        disabled: !hasSelection,
        onClick: async () => {
          const text = term?.getSelection();
          if (text) {
            try {
              await navigator.clipboard?.writeText(text);
            } catch {
              // ignore
            }
          }
          term?.focus();
        },
      },
      {
        label: "Paste",
        shortcut: "Ctrl+Shift+V",
        icon: <Clipboard size={13} strokeWidth={1.6} />,
        onClick: async () => {
          try {
            const text = await navigator.clipboard?.readText();
            if (text && ptyIdRef.current) {
              await backend.ptyWrite(ptyIdRef.current, text);
            }
          } catch {
            // ignore
          }
          term?.focus();
        },
      },
      {
        label: "Select All",
        icon: <TextSelect size={13} strokeWidth={1.6} />,
        onClick: () => {
          term?.selectAll();
          term?.focus();
        },
      },
      { divider: true },
      {
        label: "Clear Buffer",
        icon: <Eraser size={13} strokeWidth={1.6} />,
        onClick: () => {
          term?.clear();
          term?.focus();
        },
      },
      { divider: true },
      {
        label: "New Session",
        icon: <Terminal size={13} strokeWidth={1.6} />,
        children: [
          {
            label: "PowerShell",
            onClick: () => onNewTab("powershell"),
          },
          {
            label: "Command Prompt (cmd)",
            onClick: () => onNewTab("cmd"),
          },
        ],
      },
      {
        label: "Close Session",
        icon: <X size={13} strokeWidth={1.6} />,
        onClick: () => onCloseTab(tab.id),
      },
    ]);
  };

  return (
    <div
      ref={hostRef}
      onContextMenu={handleContextMenu}
      className={`h-full w-full px-2 py-1 bg-editor ${active ? "block" : "hidden"}`}
    />
  );
}

export function TerminalPanel() {
  const mobileLayout = useMobileLayout();
  const isMobileUi = mobileLayout !== "none";
  const isTouchInput = useTouchInput();
  const rootPath = useWorkspaceStore((s) => s.rootPath) ?? "";
  const setBottomOpen = useUiStore((s) => s.setBottomOpen);
  const { supportsLocalPty } = usePlatform();

  const [tabs, setTabs] = useState<TermTab[]>(() => [
    {
      id: "term-1",
      title: supportsLocalPty ? "PowerShell" : "Workspace Shell",
      shell: "powershell",
    },
  ]);
  const [activeId, setActiveId] = useState<string>("term-1");
  const [menuOpen, setMenuOpen] = useState(false);
  const t = useT();
  const menuRef = useRef<HTMLDivElement>(null);
  const counterRef = useRef(2);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onEscape = () => setMenuOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("houxue:escape", onEscape);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("houxue:escape", onEscape);
    };
  }, [menuOpen]);

  const spawnTab = (shell: TerminalShell) => {
    setMenuOpen(false);
    const id = `term-${counterRef.current++}`;
    const label = !supportsLocalPty
      ? "Workspace Shell"
      : shell === "cmd"
        ? "cmd"
        : "PowerShell";
    setTabs((prev) => [...prev, { id, title: `${label} #${counterRef.current - 1}`, shell }]);
    setActiveId(id);
  };

  const closeTab = (id: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeId === id) {
        setActiveId(next[next.length - 1]?.id ?? "");
      }
      if (next.length === 0) {
        setBottomOpen(false);
      }
      return next;
    });
  };

  return (
    <div className="h-full flex flex-col bg-[#F2F2F2]">
      <div className="h-[26px] px-2 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-0.5 h-full">
          <span className="text-[12px] text-[#000000] mr-2 pl-0.5">{t("terminal.prefix")}</span>
          {!supportsLocalPty && (
            <span
              className="mr-1.5 px-1.5 py-0.5 rounded-[2px] bg-[#E3ECF7] text-[#2F65CA] text-[10px] leading-none"
              title={t("terminal.builtinShellTitle")}
            >
              {t("terminal.builtinShell")}
            </span>
          )}
          {tabs.map((termTab) => {
            const isActive = termTab.id === activeId;
            return (
              <div
                key={termTab.id}
                onClick={() => setActiveId(termTab.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openContextMenu(e.clientX, e.clientY, [
                    {
                      label: t("terminal.newPowershell"),
                      icon: <Plus size={13} strokeWidth={1.6} />,
                      onClick: () => spawnTab("powershell"),
                    },
                    {
                      label: t("terminal.newCmd"),
                      icon: <Terminal size={13} strokeWidth={1.6} />,
                      onClick: () => spawnTab("cmd"),
                    },
                    { divider: true },
                    {
                      label: t("terminal.closeSession"),
                      icon: <X size={13} strokeWidth={1.6} />,
                      onClick: () => closeTab(termTab.id),
                    },
                  ]);
                }}
                className={`relative h-full px-2.5 flex items-center gap-1.5 cursor-pointer text-[12px] ${
                  isActive
                    ? "bg-[#E2E2E2] text-[#000000] font-medium"
                    : "text-[#1D1D1D] hover:bg-[#E5E5E5]"
                }`}
              >
                <span>{termTab.title}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(termTab.id);
                  }}
                  className="p-0.5 rounded-[2px] hover:bg-[#CFCFCF]"
                  title={t("terminal.closeSession")}
                >
                  <X size={11} strokeWidth={1.6} />
                </button>
                {isActive && (
                  <span className="absolute left-0 right-0 bottom-0 h-[3px] bg-[#4083C9]" />
                )}
              </div>
            );
          })}

          <div ref={menuRef} className="relative ml-1 flex items-center">
            <button
              type="button"
              onClick={() => spawnTab("powershell")}
              className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
              title={supportsLocalPty ? t("terminal.newPowershell") : t("terminal.newWorkspaceShell")}
            >
              <Plus size={12} strokeWidth={1.6} />
            </button>
            {supportsLocalPty && (
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="p-0.5 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
                title={t("terminal.selectShell")}
              >
                <ChevronDown size={11} strokeWidth={1.6} />
              </button>
            )}

            {menuOpen && (
              <div className="idea-menu-surface absolute left-0 top-full mt-0.5 w-44 bg-white border border-[#C4C4C4] rounded-[2px] shadow-md py-1 z-50 text-[12px]">
                <button
                  type="button"
                  onClick={() => spawnTab("powershell")}
                  className="w-full px-3 py-1 text-left whitespace-nowrap hover:bg-[#2675BF] hover:text-white"
                >
                  PowerShell
                </button>
                <button
                  type="button"
                  onClick={() => spawnTab("cmd")}
                  className="w-full px-3 py-1 text-left whitespace-nowrap hover:bg-[#2675BF] hover:text-white"
                >
                  {t("terminal.cmdLabel")}
                </button>
              </div>
            )}
          </div>
        </div>

        {!isMobileUi && (
          <button
            type="button"
            onClick={() => setBottomOpen(false)}
            className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
            title={t("terminal.hideTitle")}
          >
            <Minus size={12} strokeWidth={1.5} />
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-hidden bg-editor">
        {tabs.map((t) => (
          <XtermInstance
            key={t.id}
            tab={t}
            active={t.id === activeId}
            cwd={rootPath}
            onReadyPty={(tabId, ptyId) => {
              setTabs((prev) => prev.map((x) => (x.id === tabId ? { ...x, ptyId } : x)));
            }}
            onNewTab={spawnTab}
            onCloseTab={closeTab}
          />
        ))}
      </div>

      {(isMobileUi || isTouchInput) && (
        <div
          className="houxue-touch-keybar houxue-no-print shrink-0 px-1.5 py-1.5 flex items-center gap-1 overflow-x-auto m-no-scrollbar select-none"
          style={{
            backgroundColor: "var(--m-surface)",
            borderTop: "1px solid var(--m-border)",
          }}
        >
          {[
            { label: "Esc", seq: "\x1b" },
            { label: "Tab", seq: "\t" },
            { label: "^C", seq: "\x03" },
            { label: "↑", seq: "\x1b[A" },
            { label: "↓", seq: "\x1b[B" },
            { label: "←", seq: "\x1b[D" },
            { label: "→", seq: "\x1b[C" },
            { label: "clear", seq: "clear\r" },
          ].map((k) => (
            <button
              key={k.label}
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                const activeTab = tabs.find((item) => item.id === activeId);
                if (activeTab?.ptyId) {
                  void backend.ptyWrite(activeTab.ptyId, k.seq);
                }
              }}
              style={{
                backgroundColor: "var(--m-surface-subtle)",
                borderColor: "var(--m-border)",
                color: "var(--m-text)",
              }}
              className="m-pressable flex-1 h-[34px] min-w-[34px] px-1.5 rounded-[8px] border text-[12px] font-mono flex items-center justify-center touch-manipulation"
            >
              {k.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
