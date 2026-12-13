import { useEffect, useMemo, useRef, useState } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { syntaxHighlighting } from "@codemirror/language";
import {
  MergeView,
  unifiedMergeView,
  goToNextChunk,
  goToPreviousChunk,
  presentableDiff,
} from "@codemirror/merge";
import { ArrowUp, ArrowDown, ChevronDown, HelpCircle } from "lucide-react";
import type { GitDiffPayload } from "../../types/models";
import { openContextMenu } from "../../stores/contextMenuStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import {
  darculaEditorTheme,
  intellijDarculaHighlight,
  intellijLightHighlight,
} from "../editor/CodeMirrorEditor";
import { ImageDiffViewer } from "./ImageDiffViewer";
import { IdeaSettingsIcon } from "../icons/IdeaIcons";

function computeDiffStats(
  oldText: string,
  newText: string,
): { added: number; removed: number; hunks: number } {
  const changes = presentableDiff(oldText, newText);
  let added = 0;
  let removed = 0;
  for (const ch of changes) {
    if (ch.toA > ch.fromA) {
      removed += oldText.slice(ch.fromA, ch.toA).split("\n").length;
    }
    if (ch.toB > ch.fromB) {
      added += newText.slice(ch.fromB, ch.toB).split("\n").length;
    }
  }
  return { added, removed, hunks: changes.length };
}

export function DiffViewer({
  diff,
  loading,
  oldLabel = "HEAD",
  newLabel = "Current version",
}: {
  diff: GitDiffPayload | null;
  loading?: boolean;
  oldLabel?: string;
  newLabel?: string;
}) {
  const diffMode = useGitStore((s) => s.diffMode);
  const setDiffMode = useGitStore((s) => s.setDiffMode);
  const storeDiffLoading = useGitStore((s) => s.diffLoading);
  const effectiveLoading = loading ?? storeDiffLoading;
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);
  const theme = useUiStore((s) => s.theme);

  const [highlightMode, setHighlightMode] = useState<"lines" | "words">("lines");
  const [collapseUnchanged, setCollapseUnchanged] = useState(true);

  const hostRef = useRef<HTMLDivElement>(null);
  const unifiedViewRef = useRef<EditorView | null>(null);
  const mergeViewRef = useRef<MergeView | null>(null);

  const stats = useMemo(() => {
    if (!diff || diff.isImage || diff.isLarge) return { added: 0, removed: 0, hunks: 0 };
    return computeDiffStats(diff.oldText, diff.newText);
  }, [diff]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    unifiedViewRef.current?.destroy();
    unifiedViewRef.current = null;
    mergeViewRef.current?.destroy();
    mergeViewRef.current = null;
    host.innerHTML = "";

    if (effectiveLoading || !diff || diff.isImage || diff.isLarge) return;

    const themeExtensions =
      theme === "darcula"
        ? [darculaEditorTheme, syntaxHighlighting(intellijDarculaHighlight)]
        : [syntaxHighlighting(intellijLightHighlight)];

    if (diffMode === "unified") {
      const view = new EditorView({
        state: EditorState.create({
          doc: diff.newText,
          extensions: [
            EditorState.readOnly.of(true),
            EditorView.editable.of(false),
            EditorView.lineWrapping,
            lineNumbers(),
            ...themeExtensions,
            unifiedMergeView({
              original: diff.oldText,
              highlightChanges: true,
              gutter: true,
              mergeControls: false,
              collapseUnchanged: collapseUnchanged ? { margin: 3, minSize: 4 } : undefined,
            }),
          ],
        }),
        parent: host,
      });
      unifiedViewRef.current = view;
    } else {
      const mv = new MergeView({
        a: {
          doc: diff.oldText,
          extensions: [
            EditorState.readOnly.of(true),
            EditorView.editable.of(false),
            EditorView.lineWrapping,
            lineNumbers(),
            ...themeExtensions,
          ],
        },
        b: {
          doc: diff.newText,
          extensions: [
            EditorState.readOnly.of(true),
            EditorView.editable.of(false),
            EditorView.lineWrapping,
            lineNumbers(),
            ...themeExtensions,
          ],
        },
        parent: host,
        highlightChanges: true,
        gutter: true,
        collapseUnchanged: collapseUnchanged ? { margin: 3, minSize: 4 } : undefined,
      });
      mergeViewRef.current = mv;
    }

    return () => {
      unifiedViewRef.current?.destroy();
      unifiedViewRef.current = null;
      mergeViewRef.current?.destroy();
      mergeViewRef.current = null;
    };
  }, [diff, diffMode, effectiveLoading, collapseUnchanged, theme]);

  const jumpChunk = (dir: "prev" | "next") => {
    const view = unifiedViewRef.current ?? mergeViewRef.current?.b;
    if (!view) return;
    if (dir === "next") goToNextChunk(view);
    else goToPreviousChunk(view);
  };

  if (effectiveLoading) {
    return (
      <div className="h-full flex items-center justify-center text-[12px] text-[#787878] bg-[#FFFFFF]">
        Loading diff...
      </div>
    );
  }

  if (!diff) {
    return (
      <div className="h-full flex items-center justify-center text-[12px] text-[#787878] bg-[#FFFFFF]">
        Select a file in Local Changes to view diff
      </div>
    );
  }

  if (diff.isImage) {
    return <ImageDiffViewer diff={diff} />;
  }

  if (diff.isLarge) {
    return (
      <div className="h-full flex items-center justify-center text-[12px] text-[#787878] bg-[#FFFFFF]">
        Diff exceeds 1MB limit ({diff.path})
      </div>
    );
  }

  const oldEol = diff.oldText.includes("\r\n") ? "CRLF" : "LF";
  const newEol = diff.newText.includes("\r\n") ? "CRLF" : "LF";

  return (
    <div className="h-full flex flex-col bg-[#FFFFFF] overflow-hidden">
      {/* 顶部经典 IntelliJ Diff 工具栏 */}
      <div className="h-[26px] px-2 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between gap-2 text-[11.5px] shrink-0 select-none overflow-hidden">
        <div className="flex items-center gap-1 min-w-0 overflow-hidden">
          <button
            type="button"
            onClick={() => jumpChunk("prev")}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] flex items-center justify-center shrink-0"
            title="Previous Difference (Shift+F7)"
          >
            <ArrowUp size={13} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => jumpChunk("next")}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] flex items-center justify-center shrink-0"
            title="Next Difference (F7)"
          >
            <ArrowDown size={13} strokeWidth={1.6} />
          </button>

          <div className="w-[1px] h-[14px] bg-[#D1D1D1] mx-0.5 shrink-0" />

          {/* Unified / Side-by-side 经典下拉样式切换 */}
          <button
            type="button"
            onClick={() => setDiffMode(diffMode === "unified" ? "side-by-side" : "unified")}
            className="idea-control-surface h-[20px] px-2 bg-white border border-[#C4C4C4] hover:border-[#87AFDA] rounded-[2px] flex items-center gap-1.5 text-[11px] text-[#000000] whitespace-nowrap shrink-0"
            title="Switch Diff Viewer Mode"
          >
            <span>{diffMode === "unified" ? "Unified viewer" : "Side-by-side viewer"}</span>
            <ChevronDown size={10} className="text-[#6E6E6E] shrink-0" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              openContextMenu(rect.left, rect.bottom + 2, [
                {
                  label: "Highlight lines",
                  checked: highlightMode === "lines",
                  onClick: () => setHighlightMode("lines"),
                },
                {
                  label: "Highlight words",
                  checked: highlightMode === "words",
                  onClick: () => setHighlightMode("words"),
                },
              ]);
            }}
            className="idea-control-surface h-[20px] px-2 bg-white border border-[#C4C4C4] hover:border-[#87AFDA] rounded-[2px] hidden sm:inline-flex items-center gap-1.5 text-[11px] text-[#000000] whitespace-nowrap shrink-0"
            title="Diff highlighting level"
          >
            <span>{highlightMode === "lines" ? "Highlight lines" : "Highlight words"}</span>
            <ChevronDown size={10} className="text-[#6E6E6E] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => {
              setCollapseUnchanged((v) => {
                const next = !v;
                setStatusMessage(
                  next ? "Diff: Collapsed unchanged regions" : "Diff: Showing full file context",
                );
                return next;
              });
            }}
            className={`w-[22px] h-[20px] rounded-[3px] hidden lg:flex items-center justify-center shrink-0 ${
              !collapseUnchanged ? "bg-[#D5D5D5] text-[#000000]" : "hover:bg-[#DFDFDF] text-[#6E6E6E]"
            }`}
            title={collapseUnchanged ? "Show full file context" : "Collapse unchanged lines"}
          >
            <IdeaSettingsIcon size={13} />
          </button>
          <button
            type="button"
            onClick={() =>
              setStatusMessage("Diff Viewer: Click ↑/↓ to jump differences · Toggle Unified / Side-by-side")
            }
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] text-[#6E6E6E] hidden lg:flex items-center justify-center shrink-0"
            title="Diff Shortcuts Help"
          >
            <HelpCircle size={13} strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap text-[11px] text-[#595959]">
          <span>
            {stats.hunks} {stats.hunks === 1 ? "difference" : "differences"}
          </span>
        </div>
      </div>

      {/* IntelliJ 经典 Diff 文件版本头 */}
      <div className="px-2.5 py-1 bg-[#F2F2F2] border-b border-[#D1D1D1] text-[11.5px] leading-[1.45] shrink-0 select-none overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-medium text-[#000000] whitespace-nowrap shrink-0">{oldLabel}</span>
            <span className="text-[#787878] truncate">{diff.path}</span>
          </div>
          <span
            className={`font-semibold text-[11px] shrink-0 ${
              oldEol === "CRLF" ? "text-[#C93B3B]" : "text-[#2675BF]"
            }`}
          >
            {oldEol}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#000000] truncate">{newLabel}</span>
          <span
            className={`font-semibold text-[11px] shrink-0 ${
              newEol === "CRLF" ? "text-[#C93B3B]" : "text-[#2675BF]"
            }`}
          >
            {newEol}
          </span>
        </div>
      </div>

      {/* @codemirror/merge Diff 主体 */}
      <div
        ref={hostRef}
        className={`houxue-diff-cm flex-1 min-h-0 overflow-auto ${
          highlightMode === "lines" ? "houxue-diff-highlight-lines" : ""
        }`}
      />
    </div>
  );
}
