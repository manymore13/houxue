import { useRef, useState } from "react";
import { EditorView } from "@codemirror/view";
import { FolderOpen, Search, GitBranch } from "lucide-react";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { CodeMirrorEditor } from "./CodeMirrorEditor";
import { MarkdownPreview } from "./MarkdownPreview";
import { TabBar } from "./TabBar";

export function EditorWorkspace() {
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const activeTab = tabs.find((t) => t.path === activeTabPath);

  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);

  const markdownMode = useUiStore((s) => s.markdownMode);
  const setQuickOpenVisible = useUiStore((s) => s.setQuickOpenVisible);
  const setGlobalSearchVisible = useUiStore((s) => s.setGlobalSearchVisible);

  const [splitRatio, setSplitRatio] = useState(0.5);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [syncLineForPreview, setSyncLineForPreview] = useState<number | null>(null);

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

  const startSplitDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    setDraggingSplit(true);
    const onMove = (ev: MouseEvent) => {
      if (!splitBoxRef.current) return;
      const rect = splitBoxRef.current.getBoundingClientRect();
      const ratio = (ev.clientX - rect.left) / Math.max(1, rect.width);
      setSplitRatio(Math.min(0.8, Math.max(0.2, ratio)));
    };
    const onUp = () => {
      setDraggingSplit(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const isMarkdown =
    activeTab &&
    !activeTab.isLarge &&
    !activeTab.isBinary &&
    (activeTab.name.toLowerCase().endsWith(".md") ||
      activeTab.name.toLowerCase().endsWith(".markdown"));

  const showEditor = !isMarkdown || markdownMode === "edit" || markdownMode === "split";
  const showPreview = isMarkdown && (markdownMode === "split" || markdownMode === "preview");

  return (
    <section className="flex-1 min-w-0 min-h-0 flex flex-col bg-editor">
      {tabs.length > 0 && <TabBar />}

      <div ref={splitBoxRef} className="flex-1 min-h-0 flex relative overflow-hidden">
        {!activeTab ? (
          <div className="flex-1 flex flex-col items-center justify-center bg-editor text-inkMuted select-none px-6">
            <div className="w-11 h-11 rounded-lg bg-chrome border border-subtle flex items-center justify-center text-accent font-bold text-[18px] mb-3">
              I
            </div>
            <div className="text-[14px] font-semibold text-ink mb-1">
              IDER · Classic Light Workspace
            </div>
            <p className="text-[12px] text-inkMuted mb-5 text-center max-w-md">
              极度轻量的 Markdown 文档写作与 Git 工作台。从左侧选择文档，或使用下方快捷键快速直达。
            </p>
            <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-[12px]">
              <button
                type="button"
                onClick={async () => {
                  const chosen = await backend.pickFolder();
                  if (chosen) {
                    await openWorkspace(chosen);
                    await useGitStore.getState().refreshStatus(chosen);
                  }
                }}
                className="flex items-center gap-2 hover:text-ink text-left"
              >
                <FolderOpen size={14} strokeWidth={1.5} />
                <span>打开本地目录</span>
                <span className="font-mono text-[11px] text-inkMuted ml-2">Ctrl+O</span>
              </button>
              <button
                type="button"
                onClick={() => setQuickOpenVisible(true)}
                className="flex items-center gap-2 hover:text-ink text-left"
              >
                <Search size={14} strokeWidth={1.5} />
                <span>快速打开文件</span>
                <span className="font-mono text-[11px] text-inkMuted ml-2">Ctrl+P</span>
              </button>
              <button
                type="button"
                onClick={() => setGlobalSearchVisible(true)}
                className="flex items-center gap-2 hover:text-ink text-left"
              >
                <Search size={14} strokeWidth={1.5} />
                <span>工作区全文搜索</span>
                <span className="font-mono text-[11px] text-inkMuted ml-2">Ctrl+Shift+F</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (rootPath) useUiStore.getState().openGitAndFocusCommit();
                }}
                className="flex items-center gap-2 hover:text-ink text-left"
              >
                <GitBranch size={14} strokeWidth={1.5} />
                <span>打开 Git 提交面板</span>
                <span className="font-mono text-[11px] text-inkMuted ml-2">Ctrl+K</span>
              </button>
            </div>
          </div>
        ) : activeTab.isImage && activeTab.imageDataUrl ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 checkerboard-bg overflow-auto">
            <img
              src={activeTab.imageDataUrl}
              alt={activeTab.name}
              className="max-w-full max-h-[82%] object-contain rounded border border-subtle shadow-sm"
            />
            <div className="mt-3 px-3 py-1 bg-chrome border border-subtle rounded text-[11px] text-inkMuted font-mono">
              {activeTab.name} · {(activeTab.size / 1024).toFixed(1)} KB
            </div>
          </div>
        ) : activeTab.isBinary ? (
          <div className="flex-1 flex items-center justify-center text-[12px] text-inkMuted">
            二进制文件不支持以纯文本编辑（{activeTab.name}）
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
                  onRegisterView={(v) => {
                    cmViewRef.current = v;
                  }}
                  onEditorScroll={showPreview ? handleEditorScroll : undefined}
                />
              </div>
            )}

            {showEditor && showPreview && (
              <div
                onMouseDown={startSplitDrag}
                onDoubleClick={() => setSplitRatio(0.5)}
                title="拖拽调整分栏比例，双击还原 50/50"
                className={`ider-splitter-v ${draggingSplit ? "dragging" : ""}`}
              />
            )}

            {showPreview && (
              <div className="flex-1 min-w-0 h-full overflow-hidden">
                <MarkdownPreview
                  path={activeTab.path}
                  content={activeTab.content}
                  syncTargetLine={markdownMode === "split" ? syncLineForPreview : null}
                  onPreviewScroll={markdownMode === "split" ? handlePreviewScroll : undefined}
                />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
