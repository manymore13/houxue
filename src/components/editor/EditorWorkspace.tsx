import { useRef, useState } from "react";
import { EditorView } from "@codemirror/view";
import {
  cursorCharLeft,
  cursorCharRight,
  cursorLineDown,
  cursorLineUp,
  indentMore,
  insertNewlineAndIndent,
} from "@codemirror/commands";
import {
  FolderOpen,
  FolderPlus,
  Search,
  AlignCenter,
  Maximize2,
  RotateCw,
  ExternalLink,
  Download,
} from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { requestOpenProject } from "../../utils/openProject";
import { useMobileLayout, useNarrowViewport, useTouchInput } from "../../hooks/useNarrowViewport";
import { usePlatform } from "../../hooks/usePlatform";
import { TouchKeyBar } from "./TouchKeyBar";
import { CodeMirrorEditor } from "./CodeMirrorEditor";
import { LargeFileViewer } from "./LargeFileViewer";
import { MarkdownPreview } from "./MarkdownPreview";
import { HtmlPreview } from "./HtmlPreview";
import { TabBar } from "./TabBar";
import { ImageViewer } from "../common/ImageViewer";
import {
  IdeaLogoIcon,
  IdeaMdEditorOnlyIcon,
  IdeaMdSplitIcon,
  IdeaMdPreviewOnlyIcon,
  IdeaToolGitIcon,
} from "../icons/IdeaIcons";

export function EditorWorkspace({
  hideTabBar = false,
  hideFloatingModeBar = false,
}: {
  hideTabBar?: boolean;
  hideFloatingModeBar?: boolean;
} = {}) {
  const t = useT();
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const activeTab = tabs.find((t) => t.path === activeTabPath);

  const rootPath = useWorkspaceStore((s) => s.rootPath);

  const markdownMode = useUiStore((s) => s.markdownMode);
  const setMarkdownMode = useUiStore((s) => s.setMarkdownMode);
  const htmlPreviewMode = useUiStore((s) => s.htmlPreviewMode);
  const setHtmlPreviewMode = useUiStore((s) => s.setHtmlPreviewMode);
  const htmlPreviewVersion = useUiStore((s) => s.htmlPreviewVersion);
  const previewCentered = useUiStore((s) => s.previewCentered);
  const togglePreviewCentered = useUiStore((s) => s.togglePreviewCentered);
  const zenMode = useUiStore((s) => s.zenMode);
  const toggleZenMode = useUiStore((s) => s.toggleZenMode);
  const setQuickOpenVisible = useUiStore((s) => s.setQuickOpenVisible);
  const setGlobalSearchVisible = useUiStore((s) => s.setGlobalSearchVisible);
  const setGitCloneModalOpen = useUiStore((s) => s.setGitCloneModalOpen);
  const mobileLayout = useMobileLayout();
  const isCompact = mobileLayout !== "none";
  const isNarrow = useNarrowViewport();
  const isTouchInput = useTouchInput();
  const platform = usePlatform();
  const theme = useUiStore((s) => s.theme);

  const [splitRatio, setSplitRatio] = useState(0.5);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [syncLineForPreview, setSyncLineForPreview] = useState<number | null>(null);
  const [manualHtmlReload, setManualHtmlReload] = useState(0);

  const splitBoxRef = useRef<HTMLDivElement>(null);
  const cmViewRef = useRef<EditorView | null>(null);
  const scrollLockRef = useRef<"editor" | "preview" | null>(null);
  const scrollTimerRef = useRef<number | null>(null);

  const lockScrollSource = (source: "editor" | "preview") => {
    scrollLockRef.current = source;
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => {
      scrollLockRef.current = null;
    }, 90);
  };

  const handleEditorScroll = (topLine: number) => {
    if (scrollLockRef.current === "preview") return;
    lockScrollSource("editor");
    setSyncLineForPreview(topLine);
  };

  const handlePreviewScroll = (topLine: number) => {
    if (scrollLockRef.current === "editor") return;
    lockScrollSource("preview");
    const view = cmViewRef.current;
    if (!view) return;
    const clamped = Math.max(1, Math.min(topLine, view.state.doc.lines));
    const lineInfo = view.state.doc.line(clamped);
    view.dispatch({
      effects: EditorView.scrollIntoView(lineInfo.from, { y: "start", yMargin: 12 }),
    });
  };

  const startSplitDrag = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    setDraggingSplit(true);
    document.body.classList.add("houxue-resizing-col");
    const onMove = (ev: PointerEvent) => {
      if (!splitBoxRef.current) return;
      const rect = splitBoxRef.current.getBoundingClientRect();
      const ratio = (ev.clientX - rect.left) / Math.max(1, rect.width);
      setSplitRatio(Math.min(0.8, Math.max(0.2, ratio)));
    };
    const onUp = () => {
      setDraggingSplit(false);
      document.body.classList.remove("houxue-resizing-col");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", onUp);
  };

  const isMarkdown =
    activeTab &&
    !activeTab.isLarge &&
    !activeTab.isVirtual &&
    !activeTab.isBinary &&
    (activeTab.name.toLowerCase().endsWith(".md") ||
      activeTab.name.toLowerCase().endsWith(".markdown"));

  const isHtml =
    activeTab &&
    !activeTab.isLarge &&
    !activeTab.isVirtual &&
    !activeTab.isBinary &&
    (activeTab.name.toLowerCase().endsWith(".html") ||
      activeTab.name.toLowerCase().endsWith(".htm"));

  // On narrow viewports a side-by-side split leaves both panes unusable, so
  // "split" degrades to the editor pane; preview stays reachable via toggle.
  const effectiveMdMode = isNarrow && markdownMode === "split" ? "edit" : markdownMode;
  const effectiveHtmlMode =
    isNarrow && htmlPreviewMode === "split" ? "edit" : htmlPreviewMode;

  const showEditor = isMarkdown
    ? effectiveMdMode === "edit" || effectiveMdMode === "split"
    : isHtml
      ? effectiveHtmlMode === "edit" || effectiveHtmlMode === "split"
      : true;
  const showMdPreview =
    isMarkdown && (effectiveMdMode === "split" || effectiveMdMode === "preview");
  const showHtmlPreview =
    isHtml && (effectiveHtmlMode === "split" || effectiveHtmlMode === "preview");
  const showPreview = showMdPreview || showHtmlPreview;

  const handleOpenHtmlInBrowser = async () => {
    if (!activeTab) return;
    if (activeTab.isDirty) {
      await useEditorStore.getState().saveTab(activeTab.path);
    }
    try {
      const url = await backend.startPreviewServer(rootPath, activeTab.path);
      if (url) {
        await backend.openExternalUrl(url);
        useUiStore.getState().setStatusMessage(t("editor.html.openedBrowser", { url }));
      } else {
        const blob = new Blob([activeTab.content], { type: "text/html;charset=utf-8" });
        const blobUrl = URL.createObjectURL(blob);
        window.open(blobUrl, "_blank", "noopener,noreferrer");
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      }
    } catch (err) {
      useUiStore.getState().pushToast("error", t("editor.html.openBrowserFailed", { error: String(err) }));
    }
  };

  return (
    <section className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#FFFFFF]">
      {!hideTabBar && tabs.length > 0 && (
        <div className="houxue-no-print">
          <TabBar />
        </div>
      )}

      <div ref={splitBoxRef} className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* IntelliJ IDEA 2024.3 经典右上角悬浮 Markdown 三态切换工具条 */}
        {!hideFloatingModeBar && isMarkdown && (
          <div
            className={`houxue-no-print absolute ${
              isCompact ? "top-2 right-2 gap-1 p-1 rounded-[6px]" : "top-2.5 right-4 gap-0.5 p-0.5 rounded-[3px]"
            } z-20 flex items-center bg-[#F2F2F2]/95 border border-[#D1D1D1] shadow-sm select-none`}
          >
            <button
              type="button"
              onClick={() => setMarkdownMode("edit")}
              className={`${
                isCompact ? "w-[36px] h-[32px] rounded-[4px]" : "w-[22px] h-[20px] rounded-[2px]"
              } flex items-center justify-center transition-colors ${
                effectiveMdMode === "edit" ? "bg-[#D5D5D5]" : "hover:bg-[#E2E2E2] active:bg-[#D5D5D5]"
              }`}
              title={t("editor.mode.editOnly")}
            >
              <IdeaMdEditorOnlyIcon size={isCompact ? 16 : 14} />
            </button>
            {!isNarrow && (
              <button
                type="button"
                onClick={() => setMarkdownMode("split")}
                className={`w-[22px] h-[20px] rounded-[2px] flex items-center justify-center transition-colors ${
                  markdownMode === "split" ? "bg-[#D5D5D5]" : "hover:bg-[#E2E2E2]"
                }`}
                title={t("editor.mode.split")}
              >
                <IdeaMdSplitIcon size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMarkdownMode("preview")}
              className={`${
                isCompact ? "w-[36px] h-[32px] rounded-[4px]" : "w-[22px] h-[20px] rounded-[2px]"
              } flex items-center justify-center transition-colors ${
                effectiveMdMode === "preview" ? "bg-[#D5D5D5]" : "hover:bg-[#E2E2E2] active:bg-[#D5D5D5]"
              }`}
              title={t("editor.mode.previewOnly")}
            >
              <IdeaMdPreviewOnlyIcon size={isCompact ? 16 : 14} />
            </button>

            <div className={`w-[1px] ${isCompact ? "h-[18px]" : "h-[14px]"} bg-[#D1D1D1] mx-0.5`} />

            {effectiveMdMode !== "edit" && (
              <button
                type="button"
                onClick={togglePreviewCentered}
                className={`${
                  isCompact ? "w-[36px] h-[32px] rounded-[4px]" : "w-[22px] h-[20px] rounded-[2px]"
                } flex items-center justify-center ${
                  previewCentered ? "bg-[#D5D5D5] text-[#000000]" : "text-[#6E6E6E] hover:bg-[#E2E2E2] active:bg-[#D5D5D5]"
                }`}
                title={previewCentered ? t("editor.mode.centered") : t("editor.mode.fullWidth")}
              >
                <AlignCenter size={isCompact ? 15 : 12} strokeWidth={1.6} />
              </button>
            )}
            <button
              type="button"
              onClick={toggleZenMode}
              className={`${
                isCompact ? "w-[36px] h-[32px] rounded-[4px]" : "w-[22px] h-[20px] rounded-[2px]"
              } flex items-center justify-center ${
                zenMode ? "bg-[#D5D5D5] text-[#000000]" : "text-[#6E6E6E] hover:bg-[#E2E2E2] active:bg-[#D5D5D5]"
              }`}
              title={t("editor.mode.zen")}
            >
              <Maximize2 size={isCompact ? 14 : 11} strokeWidth={1.6} />
            </button>
          </div>
        )}

        {/* IntelliJ IDEA 2024.3 经典右上角悬浮 HTML 三态切换 + 刷新 + 外部浏览器工具条 */}
        {!hideFloatingModeBar && isHtml && (
          <div
            className={`houxue-no-print absolute ${
              isCompact ? "top-2 right-2 gap-1 p-1 rounded-[6px]" : "top-2.5 right-4 gap-0.5 p-0.5 rounded-[3px]"
            } z-20 flex items-center bg-[#F2F2F2]/95 border border-[#D1D1D1] shadow-sm select-none`}
          >
            <button
              type="button"
              onClick={() => setHtmlPreviewMode("edit")}
              className={`${
                isCompact ? "w-[36px] h-[32px] rounded-[4px]" : "w-[22px] h-[20px] rounded-[2px]"
              } flex items-center justify-center transition-colors ${
                effectiveHtmlMode === "edit" ? "bg-[#D5D5D5]" : "hover:bg-[#E2E2E2] active:bg-[#D5D5D5]"
              }`}
              title={t("editor.mode.editOnly")}
            >
              <IdeaMdEditorOnlyIcon size={isCompact ? 16 : 14} />
            </button>
            {!isNarrow && (
              <button
                type="button"
                onClick={() => setHtmlPreviewMode("split")}
                className={`w-[22px] h-[20px] rounded-[2px] flex items-center justify-center transition-colors ${
                  htmlPreviewMode === "split" ? "bg-[#D5D5D5]" : "hover:bg-[#E2E2E2]"
                }`}
                title={t("editor.mode.split")}
              >
                <IdeaMdSplitIcon size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setHtmlPreviewMode("preview")}
              className={`${
                isCompact ? "w-[36px] h-[32px] rounded-[4px]" : "w-[22px] h-[20px] rounded-[2px]"
              } flex items-center justify-center transition-colors ${
                effectiveHtmlMode === "preview" ? "bg-[#D5D5D5]" : "hover:bg-[#E2E2E2] active:bg-[#D5D5D5]"
              }`}
              title={t("editor.mode.previewOnly")}
            >
              <IdeaMdPreviewOnlyIcon size={isCompact ? 16 : 14} />
            </button>

            <div className={`w-[1px] ${isCompact ? "h-[18px]" : "h-[14px]"} bg-[#D1D1D1] mx-0.5`} />

            {effectiveHtmlMode !== "edit" && (
              <button
                type="button"
                onClick={async () => {
                  if (activeTab?.isDirty) {
                    await useEditorStore.getState().saveTab(activeTab.path);
                  }
                  setManualHtmlReload((v) => v + 1);
                }}
                className={`${
                  isCompact ? "w-[36px] h-[32px] rounded-[4px]" : "w-[22px] h-[20px] rounded-[2px]"
                } flex items-center justify-center text-[#6E6E6E] hover:bg-[#E2E2E2] active:bg-[#D5D5D5] hover:text-[#000000]`}
                title={t("editor.html.refresh")}
              >
                <RotateCw size={isCompact ? 14 : 11} strokeWidth={1.7} />
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleOpenHtmlInBrowser()}
              className="w-[22px] h-[20px] rounded-[2px] flex items-center justify-center text-[#6E6E6E] hover:bg-[#E2E2E2] hover:text-[#000000]"
              title={t("editor.html.openExternal")}
            >
              <ExternalLink size={11} strokeWidth={1.7} />
            </button>
            <button
              type="button"
              onClick={toggleZenMode}
              className={`w-[22px] h-[20px] rounded-[2px] flex items-center justify-center ${
                zenMode ? "bg-[#D5D5D5] text-[#000000]" : "text-[#6E6E6E] hover:bg-[#E2E2E2]"
              }`}
              title={t("editor.mode.zen")}
            >
              <Maximize2 size={11} strokeWidth={1.6} />
            </button>
          </div>
        )}

        {!activeTab ? (
          <div className="flex-1 flex flex-col items-center justify-center bg-[#F2F2F2] text-[#787878] select-none px-6">
            <div className="mb-3">
              <IdeaLogoIcon size={40} />
            </div>
            <div className="text-[14px] font-semibold text-[#1D1D1D] mb-1">
              Houxue (
              {theme === "darcula"
                ? t("editor.empty.themeDarcula")
                : theme === "high-contrast-light"
                  ? t("editor.empty.themeHc")
                  : t("editor.empty.themeLight")}
              )
            </div>
            <p className="text-[12px] text-[#787878] mb-5 text-center max-w-md">
              {t("editor.empty.hint")}
            </p>
            <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-[12px]">
              <button
                type="button"
                onClick={async () => {
                  if (platform.isMobile) {
                    useUiStore.getState().setWorkspacePickerOpen(true);
                    return;
                  }
                  const chosen = await backend.pickFolder();
                  if (chosen) {
                    await requestOpenProject(chosen);
                  }
                }}
                className="flex items-center gap-2 hover:text-[#000000] text-left"
              >
                <FolderOpen size={14} strokeWidth={1.5} />
                <span>{platform.isMobile ? t("editor.empty.openWorkspace") : t("editor.empty.openFolder")}</span>
                {!platform.isMobile && (
                  <span className="font-mono text-[11px] text-[#787878] ml-2">Ctrl+O</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setGitCloneModalOpen(true)}
                className="flex items-center gap-2 hover:text-[#000000] text-left"
              >
                <Download size={14} strokeWidth={1.5} />
                <span>{t("editor.empty.cloneRepo")}</span>
              </button>
              {platform.isMobile && (
                <button
                  type="button"
                  onClick={() => useUiStore.getState().setNewWorkspaceModalOpen(true)}
                  className="flex items-center gap-2 hover:text-[#000000] text-left"
                >
                  <FolderPlus size={14} strokeWidth={1.5} />
                  <span>{t("editor.empty.newWorkspace")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setQuickOpenVisible(true)}
                className="flex items-center gap-2 hover:text-[#000000] text-left"
              >
                <Search size={14} strokeWidth={1.5} />
                <span>{t("editor.empty.searchEverywhere")}</span>
                <span className="font-mono text-[11px] text-[#787878] ml-2">Ctrl+P</span>
              </button>
              <button
                type="button"
                onClick={() => setGlobalSearchVisible(true)}
                className="flex items-center gap-2 hover:text-[#000000] text-left"
              >
                <Search size={14} strokeWidth={1.5} />
                <span>{t("editor.empty.findInFiles")}</span>
                <span className="font-mono text-[11px] text-[#787878] ml-2">Ctrl+Shift+F</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (rootPath) useUiStore.getState().openGitAndFocusCommit();
                }}
                className="flex items-center gap-2 hover:text-[#000000] text-left"
              >
                <IdeaToolGitIcon size={14} />
                <span>{t("editor.empty.commitChanges")}</span>
                <span className="font-mono text-[11px] text-[#787878] ml-2">Ctrl+K</span>
              </button>
            </div>
          </div>
        ) : activeTab.isVirtual ? (
          <LargeFileViewer tab={activeTab} />
        ) : activeTab.isImage && activeTab.imageDataUrl ? (
          <ImageViewer
            src={activeTab.imageDataUrl}
            alt={activeTab.name}
            filePath={activeTab.relativePath || activeTab.path}
            fileSize={activeTab.size}
          />
        ) : activeTab.isBinary ? (
          <div className="flex-1 flex flex-col items-center justify-center bg-[#FFFFFF] text-[12px] text-[#595959] px-6 select-none">
            <div className="px-5 py-4 bg-[#F2F2F2] border border-[#D1D1D1] rounded-[3px] text-center max-w-sm">
              <div className="font-semibold text-[#000000] mb-1 truncate">{activeTab.name}</div>
              <p className="text-[#787878] mb-3">
                {t("editor.binary.message", { size: (activeTab.size / 1024).toFixed(1) })}
              </p>
              <button
                type="button"
                onClick={() => void backend.revealInExplorer(activeTab.path)}
                className="px-3 py-1 idea-btn-default text-[12px]"
              >
                {t("editor.binary.openExplorer")}
              </button>
            </div>
          </div>
        ) : (
          <>
            {showEditor && (
              <div
                style={showPreview ? { width: `${splitRatio * 100}%` } : undefined}
                className={`${showPreview ? "shrink-0" : "flex-1"} min-w-0 h-full overflow-hidden`}
              >
                <CodeMirrorEditor
                  tab={activeTab}
                  hideLineNumbers={isCompact && !!isMarkdown}
                  onRegisterView={(v) => {
                    cmViewRef.current = v;
                  }}
                  onEditorScroll={showMdPreview ? handleEditorScroll : undefined}
                />
              </div>
            )}

            {showEditor && showPreview && (
              <div
                onPointerDown={startSplitDrag}
                onDoubleClick={() => setSplitRatio(0.5)}
                title={t("editor.split.resizeTitle")}
                className={`houxue-splitter-v ${draggingSplit ? "dragging" : ""}`}
              />
            )}

            {showMdPreview && (
              <div className="flex-1 min-w-0 h-full overflow-hidden">
                <MarkdownPreview
                  path={activeTab.path}
                  content={activeTab.content}
                  syncTargetLine={effectiveMdMode === "split" ? syncLineForPreview : null}
                  onPreviewScroll={effectiveMdMode === "split" ? handlePreviewScroll : undefined}
                />
              </div>
            )}

            {showHtmlPreview && (
              <div className="flex-1 min-w-0 h-full overflow-hidden">
                <HtmlPreview
                  rootPath={rootPath}
                  filePath={activeTab.path}
                  content={activeTab.content}
                  reloadToken={htmlPreviewVersion + manualHtmlReload}
                  disablePointerEvents={draggingSplit}
                />
              </div>
            )}
          </>
        )}
      </div>

      {(platform.isMobile || isCompact || isTouchInput) &&
        activeTab &&
        showEditor &&
        !activeTab.isVirtual &&
        !activeTab.isBinary && (
        <TouchKeyBar
          onUndo={() =>
            window.dispatchEvent(new CustomEvent("houxue:editor-action", { detail: { action: "undo" } }))
          }
          onRedo={() =>
            window.dispatchEvent(new CustomEvent("houxue:editor-action", { detail: { action: "redo" } }))
          }
          onInsertSnippet={(spec) => {
            const view = cmViewRef.current;
            if (!view) return;
            view.focus();
            const sel = view.state.selection.main;
            if (spec.wrapSuffix) {
              const selected = view.state.sliceDoc(sel.from, sel.to);
              const insert = `${spec.text}${selected}${spec.wrapSuffix}`;
              let anchor = sel.from + spec.text.length + selected.length;
              let head = anchor;
              if (spec.selectRange === "suffix-inner" && selected.length > 0) {
                // e.g. [selected](url) -> select "url" so user can immediately type/paste URL
                const openParen = spec.wrapSuffix.indexOf("(");
                const closeParen = spec.wrapSuffix.lastIndexOf(")");
                if (openParen >= 0 && closeParen > openParen) {
                  const base = sel.from + spec.text.length + selected.length;
                  anchor = base + openParen + 1;
                  head = base + closeParen;
                }
              } else if (selected.length === 0) {
                anchor = sel.from + spec.text.length;
                head = anchor;
              } else {
                anchor = sel.from + insert.length;
                head = anchor;
              }
              view.dispatch({
                changes: { from: sel.from, to: sel.to, insert },
                selection: { anchor, head },
              });
              return;
            }
            view.dispatch(view.state.replaceSelection(spec.text));
          }}
          onInsertText={(text) => {
            const view = cmViewRef.current;
            if (!view) return;
            view.focus();
            view.dispatch(view.state.replaceSelection(text));
          }}
          onControlKey={(key) => {
            const view = cmViewRef.current;
            if (!view) return;
            view.focus();
            switch (key) {
              case "Tab":
                indentMore(view);
                break;
              case "Enter":
                insertNewlineAndIndent(view);
                break;
              case "ArrowLeft":
                cursorCharLeft(view);
                break;
              case "ArrowRight":
                cursorCharRight(view);
                break;
              case "ArrowUp":
                cursorLineUp(view);
                break;
              case "ArrowDown":
                cursorLineDown(view);
                break;
              case "Escape":
                view.contentDOM.blur();
                break;
              default:
                break;
            }
          }}
        />
      )}
    </section>
  );
}
