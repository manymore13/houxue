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
import { ArrowUp, ArrowDown, Columns2, Rows2 } from "lucide-react";
import type { GitDiffPayload } from "../../types/models";
import { useGitStore } from "../../stores/gitStore";
import { intellijLightHighlight } from "../editor/CodeMirrorEditor";
import { ImageDiffViewer } from "./ImageDiffViewer";

function computeLineStats(oldText: string, newText: string): { added: number; removed: number } {
  const changes = presentableDiff(oldText, newText);
  let added = 0;
  let removed = 0;
  for (const ch of changes) {
    if (ch.toA > ch.fromA) {
      const slice = oldText.slice(ch.fromA, ch.toA);
      removed += slice.split("\n").length;
    }
    if (ch.toB > ch.fromB) {
      const slice = newText.slice(ch.fromB, ch.toB);
      added += slice.split("\n").length;
    }
  }
  return { added, removed };
}

export function DiffViewer({ diff }: { diff: GitDiffPayload | null }) {
  const diffMode = useGitStore((s) => s.diffMode);
  const setDiffMode = useGitStore((s) => s.setDiffMode);
  const diffLoading = useGitStore((s) => s.diffLoading);

  const hostRef = useRef<HTMLDivElement>(null);
  const unifiedViewRef = useRef<EditorView | null>(null);
  const mergeViewRef = useRef<MergeView | null>(null);

  const stats = useMemo(() => {
    if (!diff || diff.isImage || diff.isLarge) return { added: 0, removed: 0 };
    return computeLineStats(diff.oldText, diff.newText);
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
      <div className="h-full flex items-center justify-center text-[12px] text-inkMuted bg-editor">
        正在加载差异对比...
      </div>
    );
  }

  if (!diff) {
    return (
      <div className="h-full flex items-center justify-center text-[12px] text-inkMuted bg-editor">
        选择左侧变更文件查看词级 Diff 对比
      </div>
    );
  }

  if (diff.isImage) {
    return <ImageDiffViewer diff={diff} />;
  }

  if (diff.isLarge) {
    return (
      <div className="h-full flex items-center justify-center text-[12px] text-inkMuted bg-editor">
        文件 Diff 超过 1MB，已跳过内联对比以维持低内存占用（{diff.path}）
      </div>
    );
  }

  const isEolOnly =
    Boolean(diff) &&
    !diff!.isImage &&
    !diff!.isLarge &&
    diff!.oldText !== diff!.newText &&
    diff!.oldText.replace(/\r\n/g, "\n") === diff!.newText.replace(/\r\n/g, "\n");

  const bannerBg =
    diff.status === "A"
      ? "bg-[#EBF7EC] text-[#067D17]"
      : diff.status === "D"
        ? "bg-[#F3F4F6] text-[#6C707E]"
        : "bg-[#EEF4FF] text-[#0B57D0]";
  const bannerLabel =
    diff.status === "A"
      ? "Content added"
      : diff.status === "D"
        ? "Content deleted"
        : "Modified";

  return (
    <div className="h-full flex flex-col bg-editor overflow-hidden">
      {/* 顶部 Diff 工具栏 */}
      <div className="h-[26px] px-2 bg-chrome border-b border-subtle flex items-center justify-between text-[11px] shrink-0 select-none">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => jumpChunk("prev")}
            className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
            title="上一处变更"
          >
            <ArrowUp size={12} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => jumpChunk("next")}
            className="p-1 rounded-[4px] hover:bg-hover text-inkMuted hover:text-ink"
            title="下一处变更"
          >
            <ArrowDown size={12} strokeWidth={1.6} />
          </button>

          <span className={`px-1.5 py-0.5 rounded-[3px] font-medium ${bannerBg}`}>
            {bannerLabel}
          </span>
          {isEolOnly && (
            <span className="px-1.5 py-0.5 rounded-[3px] bg-[#FFF8E1] text-[#92400E] font-medium shrink-0">
              仅换行符变化 (LF ↔ CRLF)
            </span>
          )}
          <span className="text-ink font-mono truncate max-w-[260px]">{diff.path}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[11px]">
            <span className="text-[#067D17]">+{stats.added}</span>{" "}
            <span className="text-[#C93B3B]">-{stats.removed}</span>
          </span>

          <div className="flex items-center bg-[#ECEEF2] p-0.5 rounded-[4px] gap-0.5">
            <button
              type="button"
              onClick={() => setDiffMode("unified")}
              className={`px-1.5 py-0.5 rounded-[3px] flex items-center gap-1 ${
                diffMode === "unified"
                  ? "bg-white text-ink font-medium shadow-sm"
                  : "text-inkMuted hover:text-ink"
              }`}
              title="Unified 统一词级 Diff"
            >
              <Rows2 size={11} strokeWidth={1.5} />
              <span>Unified</span>
            </button>
            <button
              type="button"
              onClick={() => setDiffMode("side-by-side")}
              className={`px-1.5 py-0.5 rounded-[3px] flex items-center gap-1 ${
                diffMode === "side-by-side"
                  ? "bg-white text-ink font-medium shadow-sm"
                  : "text-inkMuted hover:text-ink"
              }`}
              title="Side-by-Side 左右对比"
            >
              <Columns2 size={11} strokeWidth={1.5} />
              <span>Side-by-Side</span>
            </button>
          </div>
        </div>
      </div>

      {/* @codemirror/merge Diff 主体 */}
      <div ref={hostRef} className="ider-diff-cm flex-1 min-h-0 overflow-auto" />
    </div>
  );
}
