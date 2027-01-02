import { useEffect, useRef, useState } from "react";
import { AlignCenter, Copy, ExternalLink, FileCode, Link2, TextSelect } from "lucide-react";
import { useT } from "../../i18n";
import { openContextMenu, type ContextMenuItem } from "../../stores/contextMenuStore";
import { exportMarkdownToHtml } from "../../utils/exportHtml";
import { triggerHaptic } from "../../utils/haptics";
import { openMarkdownLink, slugifyHeading } from "../../utils/markdownLinks";
import { hydrateMermaidBlocks, renderMarkdownDocument } from "../../utils/markdownRenderer";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";

interface Props {
  path: string;
  content: string;
  syncTargetLine: number | null;
  onPreviewScroll?: (topLine: number) => void;
}

export function MarkdownPreview({ path, content, syncTargetLine, onPreviewScroll }: Props) {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [html, setHtml] = useState("");
  const previewCentered = useUiStore((s) => s.previewCentered);
  const markdownMode = useUiStore((s) => s.markdownMode);
  const theme = useUiStore((s) => s.theme);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const jumpRequest = useEditorStore((s) => s.jumpRequest);
  const updateContent = useEditorStore((s) => s.updateContent);
  const saveTab = useEditorStore((s) => s.saveTab);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const rendered = await renderMarkdownDocument(content, path, rootPath);
      if (cancelled) return;
      setHtml(rendered.html);
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [content, path, rootPath]);

  useEffect(() => {
    const container = contentRef.current;
    if (!container || !html.includes("mermaid-block")) return;
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      if (!cancelled && contentRef.current) {
        void hydrateMermaidBlocks(contentRef.current);
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [html, theme]);

  const scrollToLine = (targetLine: number, smooth = false) => {
    if (!scrollRef.current || !contentRef.current) return;
    const container = scrollRef.current;
    const nodes = Array.from(
      contentRef.current.querySelectorAll<HTMLElement>("[data-line-start]"),
    );
    if (nodes.length === 0) return;

    // Binary search for closest block <= targetLine
    let lo = 0;
    let hi = nodes.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const line = Number(nodes[mid].dataset.lineStart || 1);
      if (line <= targetLine) {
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
      const ratio = Math.max(0, Math.min(1, (targetLine - curStart) / Math.max(1, nextStart - curStart)));
      targetTop = curTop + ratio * (nextNode.offsetTop - curTop);
    }

    const finalTop = Math.max(0, targetTop - 16);
    if (smooth) {
      container.scrollTo({ top: finalTop, behavior: "smooth" });
    } else {
      container.scrollTop = finalTop;
    }
  };

  // Editor -> Preview line-mapped sync scroll
  useEffect(() => {
    if (syncTargetLine === null) return;
    scrollToLine(syncTargetLine, false);
  }, [syncTargetLine]);

  // Handle jump-to-line requests (Outline, Search, cross-file anchor) in Preview mode
  useEffect(() => {
    if (!jumpRequest || jumpRequest.path !== path) return;
    const raf = requestAnimationFrame(() => {
      scrollToLine(jumpRequest.line, true);
    });
    return () => cancelAnimationFrame(raf);
  }, [jumpRequest, path, html]);

  const scrollToAnchor = (anchor: string): boolean => {
    if (!scrollRef.current || !contentRef.current) return false;
    const targetLower = anchor.toLowerCase();
    const targetSlug = slugifyHeading(anchor);
    const candidates = Array.from(
      contentRef.current.querySelectorAll<HTMLElement>("[id], a[name]"),
    );
    const matched = candidates.find((el) => {
      const id = (el.getAttribute("id") || el.getAttribute("name") || "").trim();
      if (!id) return false;
      const idLower = id.toLowerCase();
      return id === anchor || idLower === targetLower || idLower === targetSlug;
    });
    if (!matched) return false;

    const container = scrollRef.current;
    const containerRect = container.getBoundingClientRect();
    const targetRect = matched.getBoundingClientRect();
    const top = Math.max(0, container.scrollTop + (targetRect.top - containerRect.top) - 16);
    container.scrollTo({ top, behavior: "smooth" });

    const lineStart = Number(matched.dataset.lineStart || 0);
    if (lineStart > 0 && onPreviewScroll) {
      onPreviewScroll(lineStart);
    }
    return true;
  };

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

  // Intercept links and interactive checkboxes inside Markdown preview
  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const anchorEl = target.closest("a") as HTMLAnchorElement | null;
    if (anchorEl) {
      e.preventDefault();
      e.stopPropagation();
      const rawHref = anchorEl.getAttribute("data-href") ?? anchorEl.getAttribute("href") ?? "";
      if (rawHref) {
        void openMarkdownLink(rawHref, {
          docPath: path,
          rootPath,
          onSameDocAnchor: scrollToAnchor,
        });
      }
      return;
    }

    if (target.tagName === "INPUT" && (target as HTMLInputElement).type === "checkbox") {
      e.stopPropagation();
      const lineStr = target.dataset.taskLine;
      if (!lineStr) return;
      const lineNum = Number(lineStr);
      const eol = content.includes("\r\n") ? "\r\n" : "\n";
      const lines = content.split(/\r?\n/);
      const idx = lineNum - 1;
      if (idx >= 0 && idx < lines.length) {
        const checked = (target as HTMLInputElement).checked;
        lines[idx] = lines[idx].replace(/^(\s*[-*+]\s+\[)[ xX](\])/, `$1${checked ? "x" : " "}$2`);
        const updated = lines.join(eol);
        updateContent(path, updated);
        void saveTab(path);
        triggerHaptic("light");
      }
    }
  };

  // Prevent middle-click from navigating the WebView away from the app
  const handleAuxClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const anchorEl = target?.closest("a") as HTMLAnchorElement | null;
    if (!anchorEl) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.button === 1) {
      const rawHref = anchorEl.getAttribute("data-href") ?? anchorEl.getAttribute("href") ?? "";
      if (rawHref) {
        void openMarkdownLink(rawHref, {
          docPath: path,
          rootPath,
          onSameDocAnchor: scrollToAnchor,
        });
      }
    }
  };

  const useCenteredMeasure = previewCentered && markdownMode === "preview";

  const handleContextMenu = (e: React.MouseEvent) => {
    const mobileAttr = document.documentElement.dataset.mobileLayout;
    const isMobileEnv =
      mobileAttr === "portrait" ||
      mobileAttr === "landscape" ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const anchorEl = (e.target as HTMLElement | null)?.closest("a") as HTMLAnchorElement | null;
    if (isMobileEnv && !anchorEl) {
      // Allow native mobile text selection & copy popup on reading surfaces.
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    const selectedText = window.getSelection()?.toString() ?? "";
    const ui = useUiStore.getState();
    const fileName = path.replace(/\\/g, "/").split("/").pop() || "document.md";
    const rawHref = anchorEl
      ? (anchorEl.getAttribute("data-href") ?? anchorEl.getAttribute("href") ?? "").trim()
      : "";

    const linkItems: ContextMenuItem[] = rawHref
      ? [
          {
            label: t("md.ctx.openLink"),
            icon: <ExternalLink size={13} strokeWidth={1.6} />,
            onClick: () => {
              void openMarkdownLink(rawHref, {
                docPath: path,
                rootPath,
                onSameDocAnchor: scrollToAnchor,
              });
            },
          },
          {
            label: t("md.ctx.copyLink"),
            icon: <Link2 size={13} strokeWidth={1.6} />,
            onClick: async () => {
              try {
                await navigator.clipboard?.writeText(rawHref);
                ui.setStatusMessage(t("md.ctx.copiedLink", { url: rawHref }));
              } catch {
                // ignore
              }
            },
          },
          { divider: true },
        ]
      : [];

    openContextMenu(e.clientX, e.clientY, [
      ...linkItems,
      {
        label: t("md.ctx.copy"),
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
        label: t("md.ctx.selectAll"),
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
        label: t("md.ctx.exportHtml"),
        icon: <FileCode size={13} strokeWidth={1.6} />,
        onClick: async () => {
          try {
            const saved = await exportMarkdownToHtml(fileName, path, content);
            if (saved) ui.pushToast("success", t("status.exportedHtml", { path: saved }));
          } catch (err) {
            ui.pushToast("error", t("status.exportFailed", { error: String(err) }));
          }
        },
      },
      {
        label: t("md.ctx.centeredWidth"),
        icon: <AlignCenter size={13} strokeWidth={1.6} />,
        checked: previewCentered,
        onClick: () => ui.togglePreviewCentered(),
      },
      { divider: true },
      {
        label: t("md.ctx.viewMode"),
        children: [
          {
            label: t("md.ctx.editOnly"),
            checked: markdownMode === "edit",
            onClick: () => ui.setMarkdownMode("edit"),
          },
          {
            label: t("md.ctx.split"),
            checked: markdownMode === "split",
            onClick: () => ui.setMarkdownMode("split"),
          },
          {
            label: t("md.ctx.previewOnly"),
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
        onAuxClick={handleAuxClick}
        className={`md-preview ${useCenteredMeasure ? "max-w-[780px] mx-auto" : "w-full"}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
