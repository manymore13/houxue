import { useEffect, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  FilePlus,
  FolderOpen,
  History,
  ListTree,
  Lock,
  MoreHorizontal,
  Pencil,
  Redo2,
  Save,
  Search,
  Settings,
  Sparkles,
  Undo2,
  Unlock,
} from "lucide-react";
import { useT } from "../../i18n";
import { openContextMenu } from "../../stores/contextMenuStore";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { exportMarkdownToHtml } from "../../utils/exportHtml";
import { triggerHaptic } from "../../utils/haptics";
import { EditorWorkspace } from "../editor/EditorWorkspace";

const READ_SCALE_KEY = "houxue.mobile.readScale.v1";

function loadReadScale(): number {
  try {
    const n = Number(window.localStorage.getItem(READ_SCALE_KEY));
    return !Number.isNaN(n) && n >= 0.85 && n <= 1.4 ? n : 1;
  } catch {
    return 1;
  }
}

interface MobileEditorViewProps {
  keyboardInset: number;
  orientation: "portrait" | "landscape";
  onGoFiles: () => void;
  onOpenTabsSheet: () => void;
  onOpenOutlineSheet: () => void;
  onOpenNewNoteSheet: () => void;
}

export function MobileEditorView({
  keyboardInset,
  orientation,
  onGoFiles,
  onOpenTabsSheet,
  onOpenOutlineSheet,
  onOpenNewNoteSheet,
}: MobileEditorViewProps) {
  const t = useT();
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const saveAllDirty = useEditorStore((s) => s.saveAllDirty);
  const reformatActiveFile = useEditorStore((s) => s.reformatActiveFile);
  const toggleReadOnly = useEditorStore((s) => s.toggleReadOnly);

  const projectName = useWorkspaceStore((s) => s.projectName);
  const markdownMode = useUiStore((s) => s.markdownMode);
  const setMarkdownMode = useUiStore((s) => s.setMarkdownMode);
  const htmlPreviewMode = useUiStore((s) => s.htmlPreviewMode);
  const setHtmlPreviewMode = useUiStore((s) => s.setHtmlPreviewMode);
  const tabSize = useUiStore((s) => s.tabSize);
  const setSettingsModalTab = useUiStore((s) => s.setSettingsModalTab);
  const setLocalHistoryVisible = useUiStore((s) => s.setLocalHistoryVisible);
  const pushToast = useUiStore((s) => s.pushToast);

  const [readScale, setReadScale] = useState<number>(loadReadScale);

  useEffect(() => {
    document.documentElement.style.setProperty("--m-read-scale", String(readScale));
  }, [readScale]);

  const adjustReadScale = (delta: number) => {
    setReadScale((prev) => {
      const next = Math.min(1.35, Math.max(0.85, Math.round((prev + delta) * 100) / 100));
      try {
        window.localStorage.setItem(READ_SCALE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const activeTab = tabs.find((tab) => tab.path === activeTabPath) ?? null;
  const isTextTab = !!(activeTab && !activeTab.isBinary && !activeTab.isImage);
  const isMarkdown = !!(
    isTextTab &&
    activeTab &&
    (activeTab.name.toLowerCase().endsWith(".md") ||
      activeTab.name.toLowerCase().endsWith(".markdown"))
  );
  const isHtml = !!(
    isTextTab &&
    activeTab &&
    (activeTab.name.toLowerCase().endsWith(".html") ||
      activeTab.name.toLowerCase().endsWith(".htm"))
  );

  const isPreviewMode = isMarkdown
    ? markdownMode === "preview"
    : isHtml
      ? htmlPreviewMode === "preview"
      : false;

  const toggleReadEdit = (mode: "preview" | "edit") => {
    if (isMarkdown) setMarkdownMode(mode);
    else if (isHtml) setHtmlPreviewMode(mode);
    triggerHaptic("light");
  };

  const dispatchEditorAction = (action: string) => {
    window.dispatchEvent(new CustomEvent("houxue:editor-action", { detail: { action } }));
  };

  const openMoreActions = () => {
    openContextMenu(0, 0, [
      {
        label: t("menu.file.saveAll"),
        icon: <Save size={15} />,
        disabled: !tabs.some((tab) => tab.isDirty),
        onClick: async () => {
          await saveAllDirty();
          triggerHaptic("success");
          pushToast("success", t("mobile.editor.saved"));
        },
      },
      {
        label: t("menu.edit.find"),
        icon: <Search size={15} />,
        disabled: !isTextTab,
        onClick: () => {
          if (isPreviewMode) toggleReadEdit("edit");
          window.setTimeout(() => dispatchEditorAction("find"), 60);
        },
      },
      ...(isMarkdown
        ? [
            {
              label: `${t("mobile.editor.readSize")} + (${Math.round(readScale * 100)}%)`,
              icon: <BookOpen size={15} />,
              onClick: () => adjustReadScale(0.1),
            },
            {
              label: `${t("mobile.editor.readSize")} − (${Math.round(readScale * 100)}%)`,
              icon: <BookOpen size={15} />,
              onClick: () => adjustReadScale(-0.1),
            },
          ]
        : []),
      { divider: true },
      {
        label: t("menu.code.reformatFile"),
        icon: <Sparkles size={15} />,
        disabled: !isTextTab || activeTab?.isReadOnly,
        onClick: () => void reformatActiveFile(tabSize),
      },
      ...(isMarkdown && activeTab
        ? [
            {
              label: t("menu.file.exportHtml"),
              icon: <FilePlus size={15} />,
              onClick: async () => {
                try {
                  const savedPath = await exportMarkdownToHtml(
                    activeTab.name,
                    activeTab.path,
                    activeTab.content,
                  );
                  if (savedPath) {
                    pushToast("success", t("status.exportedHtml", { path: savedPath }));
                  }
                } catch (err) {
                  pushToast("error", t("status.exportFailed", { error: String(err) }));
                }
              },
            },
          ]
        : []),
      {
        label: t("menu.file.showHistory"),
        icon: <History size={15} />,
        disabled: !activeTab,
        onClick: () => setLocalHistoryVisible(true),
      },
      {
        label: activeTab?.isReadOnly
          ? t("menu.file.makeWritable")
          : t("menu.file.makeReadOnly"),
        icon: activeTab?.isReadOnly ? <Unlock size={15} /> : <Lock size={15} />,
        disabled: !isTextTab,
        onClick: () => activeTab && toggleReadOnly(activeTab.path),
      },
      { divider: true },
      {
        label: t("menu.file.settings"),
        icon: <Settings size={15} />,
        onClick: () => setSettingsModalTab("appearance"),
      },
    ]);
  };

  const headerHeight = orientation === "landscape" ? "h-[44px]" : "h-[52px]";
  const isEditingWithKeyboard = keyboardInset > 0 && activeTab && !isPreviewMode;

  return (
    <div
      className="h-full w-full flex flex-col overflow-hidden"
      style={{ backgroundColor: "var(--m-surface)", color: "var(--m-text)" }}
    >
      {/* Single Clean 52px Editor Header (switches to Undo/Redo/Done when keyboard is open) */}
      <header
        className={`houxue-no-print m-glass-bar ${headerHeight} px-2 flex items-center justify-between gap-1.5 shrink-0 select-none`}
        style={{
          borderBottom: "1px solid var(--m-border)",
        }}
      >
        {isEditingWithKeyboard ? (
          <>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => dispatchEditorAction("undo")}
                className="m-pressable w-[40px] h-[40px] rounded-full flex items-center justify-center"
                style={{ color: "var(--m-text)" }}
                aria-label={t("menu.edit.undo")}
              >
                <Undo2 size={18} />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => dispatchEditorAction("redo")}
                className="m-pressable w-[40px] h-[40px] rounded-full flex items-center justify-center"
                style={{ color: "var(--m-text)" }}
                aria-label={t("menu.edit.redo")}
              >
                <Redo2 size={18} />
              </button>
            </div>

            <span
              className="text-[12px] font-medium truncate"
              style={{ color: "var(--m-text-secondary)" }}
            >
              {activeTab.isDirty ? t("mobile.editor.unsaved") : t("mobile.editor.saved")}
            </span>

            <button
              type="button"
              onClick={() => {
                (document.activeElement as HTMLElement | null)?.blur();
                if (activeTab.isDirty) void saveAllDirty();
              }}
              className="m-pressable h-[34px] px-3.5 rounded-full text-[13.5px] font-semibold"
              style={{ backgroundColor: "var(--m-accent)", color: "#FFFFFF" }}
            >
              {t("mobile.done")}
            </button>
          </>
        ) : (
          <>
            {/* Left: Back to Files + File Switcher Pill */}
            <div className="flex items-center gap-1 min-w-0 flex-1">
              <button
                type="button"
                onClick={onGoFiles}
                className="m-pressable w-[38px] h-[38px] rounded-full flex items-center justify-center shrink-0"
                style={{ color: "var(--m-text-secondary)" }}
                aria-label={t("mobile.nav.files")}
              >
                <ArrowLeft size={19} />
              </button>

              <button
                type="button"
                onClick={onOpenTabsSheet}
                className="m-pressable min-w-0 max-w-full h-[36px] px-2.5 rounded-[10px] flex items-center gap-1.5 text-left"
                style={{ backgroundColor: "var(--m-surface-subtle)" }}
              >
                <span className="text-[13.5px] font-semibold truncate">
                  {activeTab ? activeTab.name : projectName}
                </span>
                {activeTab?.isDirty && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: "var(--m-accent)" }}
                  />
                )}
                {tabs.length > 1 && (
                  <span
                    className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: "var(--m-accent-soft)",
                      color: "var(--m-accent)",
                    }}
                  >
                    {tabs.length}
                  </span>
                )}
                <ChevronDown
                  size={14}
                  style={{ color: "var(--m-text-secondary)" }}
                  className="shrink-0"
                />
              </button>
            </div>

            {/* Right: Integrated Read/Edit Pill + Outline + More */}
            <div className="flex items-center gap-1 shrink-0">
              {(isMarkdown || isHtml) && (
                <div
                  className="h-[34px] p-0.5 rounded-[10px] flex items-center"
                  style={{ backgroundColor: "var(--m-surface-subtle)" }}
                >
                  <button
                    type="button"
                    onClick={() => toggleReadEdit("preview")}
                    className="m-pressable h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium flex items-center gap-1"
                    style={{
                      backgroundColor: isPreviewMode ? "var(--m-surface)" : "transparent",
                      color: isPreviewMode ? "var(--m-accent)" : "var(--m-text-secondary)",
                      boxShadow: isPreviewMode ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
                    }}
                    aria-label={t("mobile.editor.read")}
                  >
                    <BookOpen size={14} />
                    <span className="hidden min-[380px]:inline">{t("mobile.editor.read")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleReadEdit("edit")}
                    className="m-pressable h-[30px] px-2.5 rounded-[8px] text-[12px] font-medium flex items-center gap-1"
                    style={{
                      backgroundColor: !isPreviewMode ? "var(--m-surface)" : "transparent",
                      color: !isPreviewMode ? "var(--m-accent)" : "var(--m-text-secondary)",
                      boxShadow: !isPreviewMode ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
                    }}
                    aria-label={t("mobile.editor.edit")}
                  >
                    <Pencil size={13} />
                    <span className="hidden min-[380px]:inline">{t("mobile.editor.edit")}</span>
                  </button>
                </div>
              )}

              {isMarkdown && (
                <button
                  type="button"
                  onClick={onOpenOutlineSheet}
                  className="m-pressable w-[36px] h-[36px] rounded-full flex items-center justify-center"
                  style={{ color: "var(--m-text-secondary)" }}
                  aria-label={t("outline.title")}
                >
                  <ListTree size={18} />
                </button>
              )}

              <button
                type="button"
                onClick={openMoreActions}
                className="m-pressable w-[36px] h-[36px] rounded-full flex items-center justify-center"
                style={{ color: "var(--m-text-secondary)" }}
                aria-label="More actions"
              >
                <MoreHorizontal size={19} />
              </button>
            </div>
          </>
        )}
      </header>

      {/* Document / Editor Body */}
      <div
        className="flex-1 min-h-0 flex flex-col overflow-hidden"
        onDoubleClick={(e) => {
          // Ignore interactive elements (task checkboxes, links, buttons)
          const el = e.target as HTMLElement | null;
          if (el?.closest("input, a, button")) return;
          // Reading-first: double-tap Markdown preview to jump straight into Edit mode
          if (isMarkdown && isPreviewMode) {
            toggleReadEdit("edit");
          }
        }}
      >
        {activeTab ? (
          <EditorWorkspace hideTabBar hideFloatingModeBar />
        ) : (
          <div
            className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-4"
            style={{ backgroundColor: "var(--m-bg)" }}
          >
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center"
              style={{ backgroundColor: "var(--m-accent-soft)", color: "var(--m-accent)" }}
            >
              <BookOpen size={26} />
            </div>
            <div>
              <div className="text-[16px] font-semibold">{t("mobile.editor.noOpenFile")}</div>
              <div className="text-[13px] mt-1" style={{ color: "var(--m-text-secondary)" }}>
                {t("mobile.editor.doubleTapHint")}
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onGoFiles}
                className="m-pressable h-[42px] px-4 rounded-[10px] text-[13.5px] font-medium flex items-center gap-2"
                style={{ backgroundColor: "var(--m-accent)", color: "#FFFFFF" }}
              >
                <FolderOpen size={16} />
                <span>{t("mobile.editor.pickFile")}</span>
              </button>
              <button
                type="button"
                onClick={onOpenNewNoteSheet}
                className="m-pressable h-[42px] px-4 rounded-[10px] text-[13.5px] font-medium flex items-center gap-2"
                style={{
                  backgroundColor: "var(--m-surface)",
                  border: "1px solid var(--m-border)",
                }}
              >
                <FilePlus size={16} style={{ color: "var(--m-accent)" }} />
                <span>{t("mobile.files.newNote")}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
