import { useEffect, useRef, useState } from "react";
import { AlignCenter, Copy, FileCode, TextSelect } from "lucide-react";
import { openContextMenu } from "../../stores/contextMenuStore";
import { exportMarkdownToHtml } from "../../utils/exportHtml";
import { hydrateMermaidBlocks, renderMarkdownDocument } from "../../utils/markdownRenderer";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";

interface Props {
  path: string;
  content: string;
  syncTargetLine: number | null;
  onPreviewScroll?: (topLine: number) => void;
}

export function MarkdownPreview({ path, content, syncTargetLine, onPreviewScroll }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [html, setHtml] = useState("");
  const previewCentered = useUiStore((s) => s.previewCentered);
  const markdownMode = useUiStore((s) => s.markdownMode);
  const updateContent = useEditorStore((s) => s.updateContent);
  const saveTab = useEditorStore((s) => s.saveTab);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const rendered = await renderMarkdownDocument(content, path);
      if (cancelled) return;
      setHtml(rendered.html);
      if (rendered.hasMermaid && contentRef.current) {
        requestAnimationFrame(() => {
          if (!cancelled && contentRef.current) {
            void hydrateMermaidBlocks(contentRef.current);
          }
        });
      }
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [content, path]);

  // Editor -> Preview line-mapped sync scroll
  useEffect(() => {
    if (syncTargetLine === null || !scrollRef.current || !contentRef.current) return;
    const container = scrollRef.current;
    const nodes = Array.from(
      contentRef.current.querySelectorAll<HTMLElement>("[data-line-start]"),
    );
    if (nodes.length === 0) return;

    // Binary search for closest block <= syncTargetLine
    let lo = 0;
    let hi = nodes.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const line = Number(nodes[mid].dataset.lineStart || 1);
      if (line <= syncTargetLine) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    const curNode = nodes[best];
    const nextNode = nodes[best + 1];
    const curStart = Number(curNode.dataset.lineStart || 1);
    const curTop = curNode.offsetTop;

    let targetTop = curTop;
    if (nextNode) {
      const nextStart = Number(nextNode.dataset.lineStart || curStart + 1);
      const ratio = Math.max(0, Math.min(1, (syncTargetLine - curStart) / Math.max(1, nextStart - curStart)));
      targetTop = curTop + ratio * (nextNode.offsetTop - curTop);
    }

    container.scrollTop = Math.max(0, targetTop - 16);
  }, [syncTargetLine]);

  // Preview -> Editor sync scroll
  const handleScroll = () => {
    if (!onPreviewScroll || !scrollRef.current || !contentRef.current) return;
    const top = scrollRef.current.scrollTop + 20;
    const nodes = Array.from(
      contentRef.current.querySelectorAll<HTMLElement>("[data-line-start]"),
    );
    for (const n of nodes) {
      if (n.offsetTop + n.offsetHeight >= top) {
        onPreviewScroll(Number(n.dataset.lineStart || 1));
        break;
      }
    }
  };

  // Interactive checkbox click writes back to Markdown source line
  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName === "INPUT" && (target as HTMLInputElement).type === "checkbox") {
      const lineStr = target.dataset.taskLine;
      if (!lineStr) return;
      const lineNum = Number(lineStr);
      const lines = content.split(/\r?\n/);
      const idx = lineNum - 1;
      if (idx >= 0 && idx < lines.length) {
        const checked = (target as HTMLInputElement).checked;
        lines[idx] = lines[idx].replace(/^(\s*[-*+]\s+\[)[ xX](\])/, `$1${checked ? "x" : " "}$2`);
        const updated = lines.join("\n");
        updateContent(path, updated);
        void saveTab(path);
      }
    }
  };

  const useCenteredMeasure = previewCentered && markdownMode === "preview";

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const selectedText = window.getSelection()?.toString() ?? "";
    const ui = useUiStore.getState();
    const fileName = path.replace(/\\/g, "/").split("/").pop() || "document.md";

    openContextMenu(e.clientX, e.clientY, [
      {
        label: "Copy",
        shortcut: "Ctrl+C",
        icon: <Copy size={13} strokeWidth={1.6} />,
        disabled: selectedText.length === 0,
        onClick: async () => {
          try {
            await navigator.clipboard?.writeText(selectedText);
          } catch {
            // ignore
          }
        },
      },
      {
        label: "Select All",
        icon: <TextSelect size={13} strokeWidth={1.6} />,
        onClick: () => {
          const el = contentRef.current;
          if (!el) return;
          const range = document.createRange();
          range.selectNodeContents(el);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
        },
      },
      { divider: true },
      {
        label: "Export as HTML...",
        icon: <FileCode size={13} strokeWidth={1.6} />,
        onClick: async () => {
          try {
            const saved = await exportMarkdownToHtml(fileName, path, content);
            if (saved) ui.pushToast("success", `Exported HTML: ${saved}`);
          } catch (err) {
            ui.pushToast("error", `Export failed: ${String(err)}`);
          }
        },
      },
      {
        label: "Centered Reading Width",
        icon: <AlignCenter size={13} strokeWidth={1.6} />,
        checked: previewCentered,
        onClick: () => ui.togglePreviewCentered(),
      },
      { divider: true },
      {
        label: "View Mode",
        children: [
          {
            label: "Editor Only",
            checked: markdownMode === "edit",
            onClick: () => ui.setMarkdownMode("edit"),
          },
          {
            label: "Editor and Preview",
            checked: markdownMode === "split",
            onClick: () => ui.setMarkdownMode("split"),
          },
          {
            label: "Preview Only",
            checked: markdownMode === "preview",
            onClick: () => ui.setMarkdownMode("preview"),
          },
        ],
      },
    ]);
  };

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      onContextMenu={handleContextMenu}
      className="h-full w-full overflow-y-auto bg-[var(--bg-editor)] px-7 py-6"
    >
      <div
        ref={contentRef}
        onClick={handleClick}
        className={`md-preview ${useCenteredMeasure ? "max-w-[780px] mx-auto" : "w-full"}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
