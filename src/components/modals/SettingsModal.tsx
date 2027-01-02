import { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Minus, Plus, RotateCcw, Search, X } from "lucide-react";
import { LANGUAGE_OPTIONS, translate, useT, type LanguageId, type MessageKey } from "../../i18n";
import { useMobileLayout } from "../../hooks/useNarrowViewport";
import { DEFAULT_IDE_SETTINGS, type IdeSettings, useUiStore } from "../../stores/uiStore";
import { useUpdateStore } from "../../stores/updateStore";
import { GitCredentialsSection } from "./GitCredentialsSection";
import { persistSessionNow } from "../../services/sessionPersistence";
import type { MarkdownViewMode, SettingsTab, ThemeId } from "../../types/models";
import {
  formatKeyEvent,
  getActiveShortcut,
  KEYMAP_ACTIONS,
  type KeymapActionId,
} from "../../utils/keymap";
import {
  resolveUiFontStack,
  UI_FONT_FAMILIES,
  UI_FONT_SIZE_DEFAULT,
  UI_FONT_SIZE_MAX,
  UI_FONT_SIZE_MIN,
  UI_FONT_SIZE_PRESETS,
} from "../../utils/uiFont";

const NAV_ITEMS: Array<{ id: SettingsTab; labelKey: MessageKey }> = [
  { id: "appearance", labelKey: "settings.nav.appearance" },
  { id: "editor", labelKey: "settings.nav.editor" },
  { id: "markdown", labelKey: "settings.nav.markdown" },
  { id: "git", labelKey: "settings.nav.git" },
  { id: "keymap", labelKey: "settings.nav.keymap" },
];

const THEME_OPTIONS: Array<{
  id: ThemeId;
  label: string;
  descKey: MessageKey;
  chrome: string;
  editor: string;
  accent: string;
}> = [
  {
    id: "intellij-light",
    label: "IntelliJ Light",
    descKey: "settings.appearance.themeLightDesc",
    chrome: "#F2F2F2",
    editor: "#FFFFFF",
    accent: "#2675BF",
  },
  {
    id: "darcula",
    label: "Darcula",
    descKey: "settings.appearance.themeDarkDesc",
    chrome: "#3C3F41",
    editor: "#2B2B2B",
    accent: "#4B6EAF",
  },
  {
    id: "high-contrast-light",
    label: "High Contrast Light",
    descKey: "settings.appearance.themeHcDesc",
    chrome: "#FFFFFF",
    editor: "#FFFFFF",
    accent: "#0044AA",
  },
];

const FONT_FAMILIES = [
  "JetBrains Mono",
  "Cascadia Mono",
  "Consolas",
  "Fira Code",
  "Source Code Pro",
  "Courier New",
  "System Monospace",
];

export function SettingsModal() {
  const t = useT();
  const mobileLayout = useMobileLayout();
  const isMobileUi = mobileLayout !== "none";
  const activeTab = useUiStore((s) => s.settingsModalTab);
  const setActiveTab = useUiStore((s) => s.setSettingsModalTab);
  const updateSettings = useUiStore((s) => s.updateSettings);
  const setMarkdownMode = useUiStore((s) => s.setMarkdownMode);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);
  const togglePreviewCentered = useUiStore((s) => s.togglePreviewCentered);

  const [draft, setDraft] = useState<IdeSettings>({ ...DEFAULT_IDE_SETTINGS, keybindings: {} });
  const [draftMdMode, setDraftMdMode] = useState<MarkdownViewMode>("split");
  const [draftPreviewCentered, setDraftPreviewCentered] = useState(false);
  const [keymapQuery, setKeymapQuery] = useState("");
  const [recordingId, setRecordingId] = useState<KeymapActionId | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const isOpen = activeTab !== null;
    if (isOpen && !wasOpenRef.current) {
      const s = useUiStore.getState();
      setDraft({
        theme: s.theme,
        language: s.language,
        uiFontFamily: s.uiFontFamily,
        uiFontSize: s.uiFontSize,
        editorFontFamily: s.editorFontFamily,
        editorFontSize: s.editorFontSize,
        editorLineHeight: s.editorLineHeight,
        tabSize: s.tabSize,
        wordWrap: s.wordWrap,
        showLineNumbers: s.showLineNumbers,
        highlightActiveLine: s.highlightActiveLine,
        autoSaveOnBlur: s.autoSaveOnBlur,
        autoSaveDelayMs: s.autoSaveDelayMs,
        defaultEol: s.defaultEol,
        powerSaveMode: s.powerSaveMode,
        keybindings: { ...s.keybindings },
        autoCheckUpdates: s.autoCheckUpdates,
        updateMirrorPrefix: s.updateMirrorPrefix,
        projectOpenMode: s.projectOpenMode,
        localChangesViewMode: s.localChangesViewMode,
      });
      setDraftMdMode(s.markdownMode);
      setDraftPreviewCentered(s.previewCentered);
      setKeymapQuery("");
      setRecordingId(null);
    }
    wasOpenRef.current = isOpen;
  }, [activeTab]);

  // Capture keydown while recording a custom shortcut
  useEffect(() => {
    if (!recordingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setRecordingId(null);
        return;
      }
      if (e.key === "Backspace" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setDraft((d) => ({
          ...d,
          keybindings: { ...d.keybindings, [recordingId]: "" },
        }));
        setRecordingId(null);
        return;
      }
      const combo = formatKeyEvent(e);
      if (!combo) return;

      setDraft((d) => ({
        ...d,
        keybindings: { ...d.keybindings, [recordingId]: combo },
      }));
      setRecordingId(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingId]);

  const filteredKeymap = useMemo(() => {
    const q = keymapQuery.trim().toLowerCase();
    if (!q) return KEYMAP_ACTIONS;
    return KEYMAP_ACTIONS.filter((row) => {
      const sc = getActiveShortcut(row.id, draft.keybindings);
      const label = t(row.labelKey as MessageKey);
      const category = t(row.categoryKey as MessageKey);
      return (
        row.label.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        label.toLowerCase().includes(q) ||
        category.toLowerCase().includes(q) ||
        sc.toLowerCase().includes(q)
      );
    });
  }, [keymapQuery, draft.keybindings, t]);

  // Detect duplicate shortcuts across actions
  const conflictCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of KEYMAP_ACTIONS) {
      const sc = getActiveShortcut(row.id, draft.keybindings).toLowerCase();
      if (!sc) continue;
      counts.set(sc, (counts.get(sc) ?? 0) + 1);
    }
    return counts;
  }, [draft.keybindings]);

  if (!activeTab) return null;

  const applyChanges = () => {
    const s = useUiStore.getState();
    updateSettings(draft);
    setMarkdownMode(draftMdMode);
    if (draftPreviewCentered !== s.previewCentered) {
      togglePreviewCentered();
    }
    void persistSessionNow();
    setStatusMessage(translate(draft.language, "status.settingsSaved"));
  };

  const handleOk = () => {
    applyChanges();
    setActiveTab(null);
  };

  const handleReset = () => {
    setDraft({ ...DEFAULT_IDE_SETTINGS, keybindings: {} });
    setDraftMdMode("split");
    setDraftPreviewCentered(false);
    setRecordingId(null);
  };

  const previewUiFontStack = resolveUiFontStack(draft.uiFontFamily);
  const previewUiScale = Math.min(
    UI_FONT_SIZE_MAX,
    Math.max(UI_FONT_SIZE_MIN, draft.uiFontSize || UI_FONT_SIZE_DEFAULT),
  ) / UI_FONT_SIZE_DEFAULT;
  const previewUiPercent = Math.round(previewUiScale * 100);
  const previewIsDark = draft.theme === "darcula";

  const previewFontStack =
    draft.editorFontFamily === "System Monospace"
      ? `ui-monospace, "Cascadia Mono", Consolas, monospace`
      : `"${draft.editorFontFamily}", "JetBrains Mono", "Cascadia Mono", Consolas, monospace`;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setRecordingId(null);
          setActiveTab(null);
        }
      }}
      style={
        isMobileUi
          ? {
              backgroundColor: "var(--m-bg)",
              paddingTop: "env(safe-area-inset-top)",
              paddingBottom: "env(safe-area-inset-bottom)",
            }
          : undefined
      }
      className={`fixed inset-0 z-50 flex items-center justify-center ${
        isMobileUi ? "p-0" : "bg-black/35 p-4"
      } select-none`}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("settings.title")}
        style={
          isMobileUi
            ? {
                backgroundColor: "var(--m-bg)",
                color: "var(--m-text)",
              }
            : undefined
        }
        className={
          isMobileUi
            ? "m-anim-push w-full h-full flex flex-col text-[14px]"
            : "w-[740px] max-w-[95vw] h-[560px] max-h-[88vh] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl flex flex-col text-[12px] text-[#000000]"
        }
      >
        {/* Title Bar */}
        <div
          style={
            isMobileUi
              ? {
                  backgroundColor: "var(--m-surface)",
                  borderBottom: "1px solid var(--m-border)",
                }
              : undefined
          }
          className={
            isMobileUi
              ? "h-[52px] px-4 flex items-center justify-between shrink-0"
              : "h-[30px] px-3 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between shrink-0"
          }
        >
          <span className={isMobileUi ? "font-bold text-[17px]" : "font-semibold text-[12px]"}>
            {t("settings.title")}
          </span>
          <button
            type="button"
            onClick={() => {
              setRecordingId(null);
              setActiveTab(null);
            }}
            style={
              isMobileUi
                ? {
                    backgroundColor: "var(--m-surface-subtle)",
                    color: "var(--m-text-secondary)",
                  }
                : undefined
            }
            className={
              isMobileUi
                ? "m-pressable w-[36px] h-[36px] rounded-full flex items-center justify-center"
                : "w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
            }
            title={t("common.closeEsc")}
          >
            <X size={isMobileUi ? 18 : 13} />
          </button>
        </div>

        {/* Body */}
        <div
          className={`flex-1 min-h-0 flex ${
            isMobileUi ? "flex-col" : "flex-row"
          } overflow-hidden`}
        >
          {/* Left Category Sidebar (modern pill strip on mobile) */}
          <aside
            style={
              isMobileUi
                ? {
                    backgroundColor: "var(--m-surface)",
                    borderBottom: "1px solid var(--m-border)",
                  }
                : undefined
            }
            className={
              isMobileUi
                ? "w-full px-3 py-2 shrink-0 flex flex-row gap-1.5 overflow-x-auto m-no-scrollbar"
                : "w-[185px] bg-[#E8E8E8] border-r border-[#D1D1D1] py-2 shrink-0 flex flex-col gap-0.5"
            }
          >
            {(isMobileUi
              ? NAV_ITEMS.filter((item) => item.id !== "keymap")
              : NAV_ITEMS
            ).map((item) => {
              const selected = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setRecordingId(null);
                    setActiveTab(item.id);
                  }}
                  style={
                    isMobileUi
                      ? {
                          backgroundColor: selected
                            ? "var(--m-accent)"
                            : "var(--m-surface-subtle)",
                          color: selected ? "#FFFFFF" : "var(--m-text)",
                        }
                      : undefined
                  }
                  className={
                    isMobileUi
                      ? "m-pressable h-[34px] px-3.5 rounded-full text-[13px] font-medium whitespace-nowrap shrink-0"
                      : `mx-1.5 px-2.5 py-1.5 text-left rounded-[2px] text-[12px] ${
                          selected
                            ? "bg-[#2675BF] text-white font-medium"
                            : "text-[#1D1D1D] hover:bg-[#DADADA]"
                        }`
                  }
                >
                  {t(item.labelKey)}
                </button>
              );
            })}
          </aside>

          {/* Right Form Content */}
          <div
            style={isMobileUi ? { backgroundColor: "var(--m-bg)" } : undefined}
            className={
              isMobileUi
                ? "m-settings-body flex-1 p-4 overflow-y-auto"
                : "flex-1 bg-[#FFFFFF] p-5 overflow-y-auto"
            }
          >
            {activeTab === "appearance" && (
              <div className="space-y-4">
                <h3 className="text-[13px] font-semibold pb-1.5 border-b border-[#E5E5E5]">
                  {t("settings.appearance.heading")}
                </h3>

                {/* Language Selector */}
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <label className="w-[90px] text-[#333333] shrink-0">
                      {t("settings.appearance.language")}
                    </label>
                    <select
                      value={draft.language}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, language: e.target.value as LanguageId }))
                      }
                      className="w-56 px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white focus:outline-none focus:border-[#2675BF]"
                    >
                      {LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.nativeLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-[11px] text-[#787878] pl-[102px]">
                    {t("settings.appearance.languageHint")}
                  </p>
                </div>

                {/* Theme Selector */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center gap-3">
                    <label className="w-[90px] text-[#333333] shrink-0">
                      {t("settings.appearance.theme")}
                    </label>
                    <select
                      value={draft.theme}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, theme: e.target.value as ThemeId }))
                      }
                      className="w-56 px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white focus:outline-none focus:border-[#2675BF]"
                    >
                      {THEME_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 pt-1">
                    {THEME_OPTIONS.map((themeOpt) => {
                      const active = draft.theme === themeOpt.id;
                      return (
                        <button
                          key={themeOpt.id}
                          type="button"
                          onClick={() => setDraft((d) => ({ ...d, theme: themeOpt.id }))}
                          className={`p-2 rounded-[3px] border text-left transition-colors ${
                            active
                              ? "border-[#2675BF] ring-1 ring-[#2675BF]"
                              : "border-[#D1D1D1] hover:border-[#999999]"
                          }`}
                        >
                          <div className="h-8 rounded-[2px] border border-[#C4C4C4] overflow-hidden flex mb-1.5">
                            <div style={{ backgroundColor: themeOpt.chrome }} className="w-1/3 h-full" />
                            <div
                              style={{ backgroundColor: themeOpt.editor }}
                              className="flex-1 h-full flex items-center justify-center"
                            >
                              <span
                                style={{ backgroundColor: themeOpt.accent }}
                                className="w-6 h-1.5 rounded-[1px]"
                              />
                            </div>
                          </div>
                          <div className="font-medium text-[11px] truncate">{themeOpt.label}</div>
                          <div className="text-[10px] text-[#787878] truncate">{t(themeOpt.descKey)}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* IDE UI Font & Size (menus, toolbars, trees, tabs, status bar) */}
                <div className="pt-3 border-t border-[#EEEEEE] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[12px] text-[#1D1D1D]">
                      {t("settings.appearance.uiFontTitle")}
                    </span>
                    <span className="text-[11px] text-[#787878]">
                      {t("settings.appearance.uiFontScale", { percent: previewUiPercent })}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <div className="flex items-center gap-2.5">
                      <label className="w-[70px] text-[#333333] shrink-0">
                        {t("settings.appearance.uiFontLabel")}
                      </label>
                      <select
                        value={draft.uiFontFamily}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, uiFontFamily: e.target.value }))
                        }
                        className="w-48 px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white focus:outline-none focus:border-[#2675BF]"
                      >
                        {UI_FONT_FAMILIES.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="text-[#333333] shrink-0">
                        {t("settings.appearance.sizeLabel")}
                      </label>
                      <div className="inline-flex items-center border border-[#C4C4C4] rounded-[2px] overflow-hidden bg-white">
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((d) => ({
                              ...d,
                              uiFontSize: Math.max(
                                UI_FONT_SIZE_MIN,
                                Math.round((d.uiFontSize - 1) * 2) / 2,
                              ),
                            }))
                          }
                          disabled={draft.uiFontSize <= UI_FONT_SIZE_MIN}
                          className="px-1.5 py-1 hover:bg-[#EAEAEA] disabled:opacity-40 text-[#333333] border-r border-[#D9D9D9]"
                          title={t("settings.appearance.decreaseUiFont")}
                        >
                          <Minus size={11} />
                        </button>
                        <input
                          type="number"
                          min={UI_FONT_SIZE_MIN}
                          max={UI_FONT_SIZE_MAX}
                          step={0.5}
                          value={draft.uiFontSize}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setDraft((d) => ({
                              ...d,
                              uiFontSize: Number.isNaN(val) ? UI_FONT_SIZE_DEFAULT : val,
                            }));
                          }}
                          className="w-[54px] px-1.5 py-1 text-center bg-transparent border-0 focus:outline-none tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((d) => ({
                              ...d,
                              uiFontSize: Math.min(
                                UI_FONT_SIZE_MAX,
                                Math.round((d.uiFontSize + 1) * 2) / 2,
                              ),
                            }))
                          }
                          disabled={draft.uiFontSize >= UI_FONT_SIZE_MAX}
                          className="px-1.5 py-1 hover:bg-[#EAEAEA] disabled:opacity-40 text-[#333333] border-l border-[#D9D9D9]"
                          title={t("settings.appearance.increaseUiFont")}
                        >
                          <Plus size={11} />
                        </button>
                      </div>
                      <span className="text-[11px] text-[#787878]">px</span>
                    </div>
                  </div>

                  {/* Quick Size Presets */}
                  <div className="flex flex-wrap items-center gap-1.5 pl-[80px]">
                    {UI_FONT_SIZE_PRESETS.map((preset) => {
                      const active = Math.abs(draft.uiFontSize - preset.size) < 0.01;
                      return (
                        <button
                          key={preset.size}
                          type="button"
                          onClick={() =>
                            setDraft((d) => ({ ...d, uiFontSize: preset.size }))
                          }
                          className={`px-2 py-0.5 rounded-[2px] border text-[11px] transition-colors ${
                            active
                              ? "bg-[#2675BF] text-white border-[#2675BF]"
                              : "bg-white border-[#C4C4C4] text-[#333333] hover:bg-[#EAEAEA]"
                          }`}
                        >
                          {preset.size === UI_FONT_SIZE_DEFAULT
                            ? t("settings.appearance.defaultSizeSuffix", { size: preset.size })
                            : preset.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Live IDE Chrome Preview (desktop-only) */}
                  {!isMobileUi && (
                    <div
                      style={{
                        fontFamily: previewUiFontStack,
                        backgroundColor: previewIsDark ? "#3C3F41" : "#F2F2F2",
                        color: previewIsDark ? "#BBBBBB" : "#000000",
                        borderColor: previewIsDark ? "#515151" : "#D1D1D1",
                      }}
                      className="border rounded-[2px] overflow-hidden"
                    >
                      <div
                        style={{
                          fontSize: `${draft.uiFontSize}px`,
                          borderBottomColor: previewIsDark ? "#515151" : "#D1D1D1",
                        }}
                        className="px-2.5 py-1 border-b flex items-center gap-3 overflow-hidden whitespace-nowrap"
                      >
                        <span>{t("menu.file")}</span>
                        <span>{t("menu.edit")}</span>
                        <span>{t("menu.view")}</span>
                        <span>{t("menu.navigate")}</span>
                        <span>{t("menu.git")}</span>
                        <span
                          style={{ color: previewIsDark ? "#9A9A9A" : "#787878" }}
                          className="ml-auto"
                        >
                          {t("settings.appearance.previewTag")}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: `${draft.uiFontSize}px`,
                          backgroundColor: previewIsDark ? "#313335" : "#FFFFFF",
                        }}
                        className="px-2.5 py-1.5 flex items-center justify-between gap-2 overflow-hidden whitespace-nowrap"
                      >
                        <span>▾ src / components / SettingsModal.tsx</span>
                        <span
                          style={{
                            fontSize: `${Math.round(draft.uiFontSize * (11 / 12) * 10) / 10}px`,
                            color: previewIsDark ? "#9A9A9A" : "#595959",
                          }}
                        >
                          {t("common.ready")} · UTF-8 · LF
                        </span>
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-[#787878]">
                    {t("settings.appearance.uiFontHint")}
                  </p>
                </div>

                <div className="pt-2 border-t border-[#EEEEEE] space-y-2.5">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.autoSaveOnBlur}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, autoSaveOnBlur: e.target.checked }))
                      }
                    />
                    <span>{t("settings.appearance.autoSaveOnBlur")}</span>
                  </label>

                  <div className="flex items-center gap-3">
                    <label className="w-[175px] text-[#333333]">
                      {t("settings.appearance.autoSaveDelay")}
                    </label>
                    <input
                      type="number"
                      min={300}
                      max={10000}
                      step={100}
                      value={draft.autoSaveDelayMs}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          autoSaveDelayMs: Number(e.target.value) || 1000,
                        }))
                      }
                      className="w-24 px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white focus:outline-none focus:border-[#2675BF]"
                    />
                    <span className="text-[11px] text-[#787878]">300 – 10000 ms</span>
                  </div>

                  {/* Project Opening (desktop multi-window only) */}
                  {!isMobileUi && (
                    <div className="pt-2.5 border-t border-[#EEEEEE] space-y-1.5">
                      <div className="flex items-center gap-3 flex-wrap">
                        <label className="w-[175px] text-[#333333]">
                          {t("settings.appearance.openProjectIn")}
                        </label>
                        <div className="flex items-center gap-4">
                          {(
                            [
                              { value: "ask", labelKey: "settings.appearance.openAsk" },
                              { value: "this-window", labelKey: "settings.appearance.openThisWindow" },
                              { value: "new-window", labelKey: "settings.appearance.openNewWindow" },
                            ] as const
                          ).map((opt) => (
                            <label
                              key={opt.value}
                              className="inline-flex items-center gap-1.5 cursor-pointer text-[12px]"
                            >
                              <input
                                type="radio"
                                name="projectOpenMode"
                                checked={draft.projectOpenMode === opt.value}
                                onChange={() =>
                                  setDraft((d) => ({ ...d, projectOpenMode: opt.value }))
                                }
                                className="accent-[#3672B8]"
                              />
                              <span>{t(opt.labelKey)}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <p className="text-[11px] text-[#787878]">
                        {t("settings.appearance.openProjectHint")}
                      </p>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[#EEEEEE]">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.powerSaveMode}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, powerSaveMode: e.target.checked }))
                        }
                      />
                      <span>{t("settings.appearance.powerSave")}</span>
                    </label>
                    <p className="text-[11px] text-[#787878] ml-5 mt-0.5">
                      {t("settings.appearance.powerSaveHint")}
                    </p>
                  </div>

                  {/* Software Updates (desktop OTA only) */}
                  {!isMobileUi && (
                    <div className="pt-3 border-t border-[#EEEEEE] space-y-2.5">
                      <div className="text-[12px] font-semibold text-[#1D1D1D]">
                        {t("settings.appearance.updatesTitle")}
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.autoCheckUpdates}
                          onChange={(e) =>
                            setDraft((d) => ({ ...d, autoCheckUpdates: e.target.checked }))
                          }
                        />
                        <span>{t("settings.appearance.autoCheckUpdates")}</span>
                      </label>

                      <div className="space-y-1">
                        <div className="flex items-center gap-3">
                          <label className="w-[175px] text-[#333333] shrink-0">
                            {t("settings.appearance.mirrorPrefix")}
                          </label>
                          <input
                            type="text"
                            value={draft.updateMirrorPrefix}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, updateMirrorPrefix: e.target.value }))
                            }
                            placeholder={t("settings.appearance.mirrorPlaceholder")}
                            className="flex-1 min-w-0 px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white focus:outline-none focus:border-[#2675BF] font-mono text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              updateSettings({
                                autoCheckUpdates: draft.autoCheckUpdates,
                                updateMirrorPrefix: draft.updateMirrorPrefix,
                              });
                              void persistSessionNow();
                              setActiveTab(null);
                              void useUpdateStore.getState().checkForUpdates({ silent: false });
                            }}
                            className="px-2.5 py-1 bg-white border border-[#B5B5B5] text-[#1D1D1D] rounded-[3px] hover:bg-[#EAEAEA] shrink-0"
                          >
                            {t("settings.appearance.checkNow")}
                          </button>
                        </div>
                        <p className="text-[11px] text-[#787878] ml-[187px]">
                          {t("settings.appearance.mirrorHint")}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === "editor" && (
              <div className="space-y-4">
                <h3 className="text-[13px] font-semibold pb-1.5 border-b border-[#E5E5E5]">
                  {t("settings.editor.heading")}
                </h3>

                {/* IntelliJ IDEA Classic Font / Size / Line height layout */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <label className="w-[52px] text-[#333333] shrink-0">
                      {t("settings.editor.font")}
                    </label>
                    <select
                      value={draft.editorFontFamily}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, editorFontFamily: e.target.value }))
                      }
                      className="flex-1 max-w-[360px] px-2.5 py-1 border border-[#C4C4C4] rounded-[3px] bg-white focus:outline-none focus:border-[#2675BF]"
                    >
                      {FONT_FAMILIES.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-5">
                    <div className="flex items-center gap-2.5">
                      <label className="w-[52px] text-[#333333] shrink-0">
                        {t("settings.editor.size")}
                      </label>
                      <input
                        type="number"
                        min={9}
                        max={28}
                        step={0.5}
                        value={draft.editorFontSize}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            editorFontSize: parseFloat(e.target.value) || 13.0,
                          }))
                        }
                        className="w-[74px] px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white focus:outline-none focus:border-[#2675BF]"
                      />
                    </div>

                    <div className="flex items-center gap-2.5">
                      <label className="text-[#333333] shrink-0">
                        {t("settings.editor.lineHeight")}
                      </label>
                      <input
                        type="number"
                        min={1.0}
                        max={2.6}
                        step={0.1}
                        value={draft.editorLineHeight}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            editorLineHeight: parseFloat(e.target.value) || 1.2,
                          }))
                        }
                        className="w-[74px] px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white focus:outline-none focus:border-[#2675BF]"
                      />
                    </div>
                  </div>

                  {/* Live Typography Preview */}
                  <div
                    style={{
                      fontFamily: previewFontStack,
                      fontSize: `${draft.editorFontSize}px`,
                      lineHeight: String(draft.editorLineHeight),
                      backgroundColor: draft.theme === "darcula" ? "#2B2B2B" : "#FFFFFF",
                      color: draft.theme === "darcula" ? "#A9B7C6" : "#080808",
                    }}
                    className="mt-2 p-2.5 border border-[#D1D1D1] rounded-[2px] overflow-x-auto select-text"
                  >
                    <div>
                      <span style={{ color: draft.theme === "darcula" ? "#CC7832" : "#0033B3" }}>
                        export function
                      </span>{" "}
                      <span style={{ color: draft.theme === "darcula" ? "#FFC66D" : "#00627A" }}>
                        greet
                      </span>
                      (name: string) &#123;
                    </div>
                    <div className="pl-4">
                      <span style={{ color: draft.theme === "darcula" ? "#CC7832" : "#0033B3" }}>
                        return
                      </span>{" "}
                      <span style={{ color: draft.theme === "darcula" ? "#6A8759" : "#067D17" }}>
                        `Hello, $&#123;name&#125;! // 中文排版预览 0123`
                      </span>
                      ;
                    </div>
                    <div>&#125;</div>
                  </div>
                </div>

                {/* General Editor Options */}
                <div className="pt-2 border-t border-[#EEEEEE] space-y-2.5">
                  <div className="flex items-center gap-3">
                    <label className="w-[155px] text-[#333333]">
                      {t("settings.editor.indentSize")}
                    </label>
                    <select
                      value={draft.tabSize}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, tabSize: Number(e.target.value) }))
                      }
                      className="w-32 px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white focus:outline-none focus:border-[#2675BF]"
                    >
                      <option value={2}>{t("settings.editor.spaces2")}</option>
                      <option value={4}>{t("settings.editor.spaces4")}</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-3">
                    <label className="w-[155px] text-[#333333]">
                      {t("settings.editor.defaultEol")}
                    </label>
                    <select
                      value={draft.defaultEol}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          defaultEol: e.target.value === "CRLF" ? "CRLF" : "LF",
                        }))
                      }
                      className="w-60 px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white focus:outline-none focus:border-[#2675BF]"
                    >
                      <option value="LF">{t("menu.file.eolLf")}</option>
                      <option value="CRLF">{t("menu.file.eolCrlf")}</option>
                    </select>
                  </div>

                  <div className="pt-1 space-y-1.5">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.wordWrap}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, wordWrap: e.target.checked }))
                        }
                      />
                      <span>{t("settings.editor.wordWrap")}</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.showLineNumbers}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, showLineNumbers: e.target.checked }))
                        }
                      />
                      <span>{t("settings.editor.lineNumbers")}</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.highlightActiveLine}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, highlightActiveLine: e.target.checked }))
                        }
                      />
                      <span>{t("settings.editor.highlightActiveLine")}</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "markdown" && (
              <div className="space-y-4">
                <h3 className="text-[13px] font-semibold pb-1.5 border-b border-[#E5E5E5]">
                  {t("settings.markdown.heading")}
                </h3>

                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <label className="w-[170px] text-[#333333]">
                      {t("settings.markdown.defaultLayout")}
                    </label>
                    <select
                      value={draftMdMode}
                      onChange={(e) => setDraftMdMode(e.target.value as MarkdownViewMode)}
                      className="w-48 px-2 py-1 border border-[#C4C4C4] rounded-[2px] bg-white focus:outline-none focus:border-[#2675BF]"
                    >
                      <option value="edit">{t("settings.markdown.editOnly")}</option>
                      <option value="split">{t("settings.markdown.split")}</option>
                      <option value="preview">{t("settings.markdown.previewOnly")}</option>
                    </select>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftPreviewCentered}
                      onChange={(e) => setDraftPreviewCentered(e.target.checked)}
                    />
                    <span>{t("settings.markdown.centerPreview")}</span>
                  </label>
                </div>
              </div>
            )}

            {activeTab === "git" && (
              <div className="space-y-4">
                <div className="space-y-2.5">
                  <h3 className="text-[13px] font-semibold pb-1.5 border-b border-[#E5E5E5]">
                    {t("settings.git.localChangesHeading")}
                  </h3>
                  <div className="flex items-center gap-3 flex-wrap">
                    <label className="w-[140px] text-[#333333] shrink-0">
                      {t("settings.git.defaultView")}
                    </label>
                    <div className="flex items-center gap-4">
                      {(
                        [
                          { value: "flat", labelKey: "settings.git.viewFlat" },
                          { value: "tree", labelKey: "settings.git.viewTree" },
                        ] as const
                      ).map((opt) => (
                        <label
                          key={opt.value}
                          className="inline-flex items-center gap-1.5 cursor-pointer text-[12px]"
                        >
                          <input
                            type="radio"
                            name="localChangesViewMode"
                            checked={draft.localChangesViewMode === opt.value}
                            onChange={() =>
                              setDraft((d) => ({ ...d, localChangesViewMode: opt.value }))
                            }
                            className="accent-[#3672B8]"
                          />
                          <span>{t(opt.labelKey)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-[#787878]">
                    {t("settings.git.defaultViewHint")}
                  </p>
                </div>
                <GitCredentialsSection />
              </div>
            )}

            {activeTab === "keymap" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E5E5E5]">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[13px] font-semibold">{t("settings.keymap.heading")}</h3>
                    <span className="text-[11px] text-[#787878]">
                      {t("settings.keymap.subtitle")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search
                        size={12}
                        className="absolute left-2 top-1/2 -translate-y-1/2 text-[#787878]"
                      />
                      <input
                        type="text"
                        value={keymapQuery}
                        onChange={(e) => setKeymapQuery(e.target.value)}
                        placeholder={t("settings.keymap.filterPlaceholder")}
                        className="pl-6 pr-2 py-0.5 w-40 text-[11px] border border-[#C4C4C4] rounded-[2px] focus:outline-none focus:border-[#2675BF]"
                      />
                    </div>
                    {Object.keys(draft.keybindings).length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraft((d) => ({ ...d, keybindings: {} }));
                          setRecordingId(null);
                        }}
                        className="px-2 py-0.5 text-[11px] border border-[#C4C4C4] rounded-[2px] hover:bg-[#EAEAEA]"
                        title={t("settings.keymap.resetAllTitle")}
                      >
                        {t("settings.keymap.resetAll")}
                      </button>
                    )}
                  </div>
                </div>

                <div className="border border-[#D9D9D9] rounded-[2px] overflow-hidden">
                  <table className="w-full text-[11px] border-collapse">
                    <thead>
                      <tr className="bg-[#F2F2F2] border-b border-[#D9D9D9] text-[#595959]">
                        <th className="py-1.5 px-2.5 text-left font-medium w-24">
                          {t("settings.keymap.colCategory")}
                        </th>
                        <th className="py-1.5 px-2.5 text-left font-medium">
                          {t("settings.keymap.colAction")}
                        </th>
                        <th className="py-1.5 px-2.5 text-right font-medium w-44">
                          {t("settings.keymap.colShortcut")}
                        </th>
                        <th className="py-1.5 px-1.5 w-7" />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredKeymap.map((row) => {
                        const isRecording = recordingId === row.id;
                        const activeShortcut = getActiveShortcut(row.id, draft.keybindings);
                        const isCustomized = draft.keybindings[row.id] !== undefined;
                        const hasConflict =
                          !!activeShortcut &&
                          (conflictCounts.get(activeShortcut.toLowerCase()) ?? 0) > 1;

                        return (
                          <tr
                            key={row.id}
                            className="border-b border-[#F0F0F0] last:border-b-0 hover:bg-[#EDF5FC]"
                          >
                            <td className="py-1.5 px-2.5 text-[#787878]">
                              {t(row.categoryKey as MessageKey)}
                            </td>
                            <td className="py-1.5 px-2.5 text-[#000000]">
                              <span>{t(row.labelKey as MessageKey)}</span>
                              {hasConflict && (
                                <span
                                  className="ml-1.5 text-[10px] text-[#C93B3B] font-medium"
                                  title={t("settings.keymap.conflictTitle")}
                                >
                                  {t("settings.keymap.conflict")}
                                </span>
                              )}
                            </td>
                            <td className="py-1 px-2 text-right">
                              <button
                                type="button"
                                onClick={() => setRecordingId(isRecording ? null : row.id)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] font-mono text-[11px] border transition-colors ${
                                  isRecording
                                    ? "bg-[#2675BF] text-white border-[#2675BF]"
                                    : hasConflict
                                      ? "border-[#C93B3B] text-[#C93B3B] bg-[#FFF5F5]"
                                      : isCustomized
                                        ? "border-[#2675BF] text-[#2675BF] bg-[#EDF5FC]"
                                        : "border-[#D1D1D1] text-[#333333] hover:border-[#2675BF]"
                                }`}
                                title={
                                  isRecording
                                    ? t("settings.keymap.recordingTitle")
                                    : t("settings.keymap.changeTitle")
                                }
                              >
                                {isRecording ? (
                                  <>
                                    <Keyboard size={11} />
                                    <span>{t("settings.keymap.pressKeys")}</span>
                                  </>
                                ) : (
                                  <span>{activeShortcut || t("settings.keymap.unassigned")}</span>
                                )}
                              </button>
                            </td>
                            <td className="py-1 px-1.5 text-center">
                              {isCustomized && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDraft((d) => {
                                      const next = { ...d.keybindings };
                                      delete next[row.id];
                                      return { ...d, keybindings: next };
                                    });
                                  }}
                                  className="p-0.5 text-[#787878] hover:text-[#000000] rounded-[2px] hover:bg-[#DFDFDF]"
                                  title={t("settings.keymap.resetOneTitle", {
                                    shortcut: row.defaultShortcut,
                                  })}
                                >
                                  <RotateCcw size={11} />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {filteredKeymap.length === 0 && (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-[#787878]">
                            {t("settings.keymap.noMatches")}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] text-[#787878]">
                  {t("settings.keymap.tip")}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={
            isMobileUi
              ? {
                  backgroundColor: "var(--m-surface)",
                  borderTop: "1px solid var(--m-border)",
                }
              : undefined
          }
          className={
            isMobileUi
              ? "px-3 py-2.5 flex items-center justify-between gap-2 shrink-0"
              : "h-[40px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-between shrink-0"
          }
        >
          <button
            type="button"
            onClick={handleReset}
            style={isMobileUi ? { color: "var(--m-text-secondary)" } : undefined}
            className={
              isMobileUi
                ? "m-pressable inline-flex items-center gap-1.5 h-[40px] px-3 text-[13px] rounded-[10px]"
                : "inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-[#595959] hover:text-[#000000] hover:bg-[#E2E2E2] rounded-[2px]"
            }
            title={t("settings.resetDefaultsTitle")}
          >
            <RotateCcw size={isMobileUi ? 15 : 12} />
            <span>{t("settings.resetDefaults")}</span>
          </button>

          <div className="flex items-center gap-2">
            {!isMobileUi && (
              <button
                type="button"
                onClick={applyChanges}
                className="px-4 py-1 bg-white border border-[#C4C4C4] rounded-[3px] hover:bg-[#EAEAEA]"
              >
                {t("common.apply")}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setRecordingId(null);
                setActiveTab(null);
              }}
              style={
                isMobileUi
                  ? {
                      backgroundColor: "var(--m-surface-subtle)",
                      color: "var(--m-text)",
                    }
                  : undefined
              }
              className={
                isMobileUi
                  ? "m-pressable h-[42px] px-4 rounded-[10px] text-[14px] font-medium"
                  : "px-4 py-1 bg-white border border-[#C4C4C4] rounded-[3px] hover:bg-[#EAEAEA]"
              }
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              onClick={handleOk}
              style={
                isMobileUi
                  ? { backgroundColor: "var(--m-accent)", color: "#FFFFFF" }
                  : undefined
              }
              className={
                isMobileUi
                  ? "m-pressable h-[42px] px-5 rounded-[10px] text-[14px] font-semibold"
                  : "px-4 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] font-medium"
              }
            >
              {t("common.ok")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
