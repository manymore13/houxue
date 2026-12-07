import { useEffect, useMemo, useRef } from "react";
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
import { useGitStore } from "../../stores/gitStore";
import { intellijLightHighlight } from "../editor/CodeMirrorEditor";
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

export function DiffViewer({ diff }: { diff: GitDiffPayload | null }) {
  const diffMode = useGitStore((s) => s.diffMode);
  const setDiffMode = useGitStore((s) => s.setDiffMode);
  const diffLoading = useGitStore((s) => s.diffLoading);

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

    if (!diff || diff.isImage || diff.isLarge) return;

    if (diffMode === "unified") {
      const view = new EditorView({
        state: EditorState.create({
          doc: diff.newText,
          extensions: [
            EditorState.readOnly.of(true),
            EditorView.editable.of(false),
            lineNumbers(),
            syntaxHighlighting(intellijLightHighlight),
            unifiedMergeView({
              original: diff.oldText,
              highlightChanges: true,
              gutter: true,
              mergeControls: false,
              collapseUnchanged: { margin: 3, minSize: 4 },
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
            lineNumbers(),
            syntaxHighlighting(intellijLightHighlight),
          ],
        },
        b: {
          doc: diff.newText,
          extensions: [
            EditorState.readOnly.of(true),
            EditorView.editable.of(false),
            lineNumbers(),
            syntaxHighlighting(intellijLightHighlight),
          ],
        },
        parent: host,
        highlightChanges: true,
        gutter: true,
        collapseUnchanged: { margin: 3, minSize: 4 },
      });
      mergeViewRef.current = mv;
    }

    return () => {
      unifiedViewRef.current?.destroy();
      unifiedViewRef.current = null;
      mergeViewRef.current?.destroy();
      mergeViewRef.current = null;
    };
  }, [diff, diffMode]);

  const jumpChunk = (dir: "prev" | "next") => {
    const view = unifiedViewRef.current ?? mergeViewRef.current?.b;
    if (!view) return;
    if (dir === "next") goToNextChunk(view);
    else goToPreviousChunk(view);
  };

  if (diffLoading) {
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
      <div className="h-[26px] px-2 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between text-[11.5px] shrink-0 select-none">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => jumpChunk("prev")}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] flex items-center justify-center"
            title="Previous Difference (Shift+F7)"
          >
            <ArrowUp size={13} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => jumpChunk("next")}
            className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] text-[#595959] flex items-center justify-center"
            title="Next Difference (F7)"
          >
            <ArrowDown size={13} strokeWidth={1.6} />
          </button>

          <div className="w-[1px] h-[14px] bg-[#D1D1D1] mx-0.5" />

          {/* Unified / Side-by-side 经典下拉样式切换 */}
          <button
            type="button"
            onClick={() => setDiffMode(diffMode === "unified" ? "side-by-side" : "unified")}
            className="h-[20px] px-2 bg-white border border-[#C4C4C4] hover:border-[#87AFDA] rounded-[2px] flex items-center gap-1.5 text-[11px] text-[#000000]"
            title="Switch Diff Viewer Mode"
          >
            <span>{diffMode === "unified" ? "Unified viewer" : "Side-by-side viewer"}</span>
            <ChevronDown size={10} className="text-[#6E6E6E]" />
          </button>

          <span className="h-[20px] px-2 bg-white border border-[#C4C4C4] rounded-[2px] hidden md:inline-flex items-center gap-1.5 text-[11px] text-[#000000]">
            <span>Highlight words</span>
            <ChevronDown size={10} className="text-[#6E6E6E]" />
          </span>

          <span className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] text-[#6E6E6E] hidden lg:flex items-center justify-center">
            <IdeaSettingsIcon size={13} />
          </span>
          <span className="w-[22px] h-[20px] rounded-[3px] hover:bg-[#DFDFDF] text-[#6E6E6E] hidden lg:flex items-center justify-center">
            <HelpCircle size={13} strokeWidth={1.5} />
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-[11px] text-[#595959]">
          <span>
            {stats.hunks} {stats.hunks === 1 ? "difference" : "differences"}
          </span>
        </div>
      </div>

      {/* IntelliJ 经典 Diff 文件版本头 (HEAD + Current version + CRLF/LF) */}
      <div className="px-2.5 py-1 bg-[#F2F2F2] border-b border-[#D1D1D1] text-[11.5px] leading-[1.45] shrink-0 select-none">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-medium text-[#000000]">HEAD</span>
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
          <span className="text-[#000000]">Current version</span>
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
      <div ref={hostRef} className="ider-diff-cm flex-1 min-h-0 overflow-auto" />
    </div>
  );
}
