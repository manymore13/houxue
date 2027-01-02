import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import type { QuickOpenItem } from "../../types/models";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon } from "../../utils/fileIcons";
import { joinPath } from "../../utils/pathUtils";

export function QuickOpenModal() {
  const t = useT();
  const visible = useUiStore((s) => s.quickOpenVisible);
  const setVisible = useUiStore((s) => s.setQuickOpenVisible);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const recentFiles = useEditorStore((s) => s.recentFiles);
  const openFile = useEditorStore((s) => s.openFile);

  const [query, setQuery] = useState("");
  const [items, setItems] = useState<QuickOpenItem[]>([]);
  const [totalIndexed, setTotalIndexed] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [jumpLine, setJumpLine] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const reqSeqRef = useRef(0);

  useEffect(() => {
    if (!visible) return;
    setQuery("");
    setSelectedIdx(0);
  }, [visible]);

  useEffect(() => {
    if (!visible || !rootPath) return;
    const seq = ++reqSeqRef.current;
    const delay = query.trim() ? 30 : 0;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await backend.searchWorkspaceFiles(rootPath, query, 50, recentFiles);
        if (seq !== reqSeqRef.current) return;
        setItems(res.items);
        setTotalIndexed(res.totalIndexed);
        setTruncated(res.truncated);
        setJumpLine(res.jumpLine ?? null);
        setSelectedIdx(0);
      } catch {
        if (seq !== reqSeqRef.current) return;
        setItems([]);
      } finally {
        if (seq === reqSeqRef.current) setLoading(false);
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [visible, rootPath, query, recentFiles]);

  if (!visible) return null;

  const openTarget = async (rel: string) => {
    if (!rootPath) return;
    setVisible(false);
    const full = joinPath(rootPath, rel);
    await openFile(full, rootPath, jumpLine ?? undefined);
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setVisible(false);
      }}
      className="fixed inset-0 z-50 bg-black/15 flex items-start justify-center pt-2 sm:pt-[12vh] px-2 sm:px-0"
    >
      <div className="w-full sm:w-[580px] max-w-[96vw] sm:max-w-[92vw] max-h-[88dvh] flex flex-col bg-white border border-[#C4C4C4] rounded-[2px] shadow-xl overflow-hidden text-[12px]">
        <div className="h-[34px] px-3 border-b border-[#D1D1D1] flex items-center gap-2 bg-[#F2F2F2]">
          <Search size={14} strokeWidth={1.6} className="text-inkMuted shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setVisible(false);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && items[selectedIdx]) {
                e.preventDefault();
                void openTarget(items[selectedIdx].relativePath);
              }
            }}
            placeholder={t("modal.quickOpen.placeholder")}
            className="flex-1 bg-transparent text-[13px] text-ink focus:outline-none"
          />
          {jumpLine && (
            <span className="px-1.5 py-0.5 rounded-[2px] bg-[#DCEBFC] text-[#0032A0] font-mono text-[10px]">
              :{jumpLine}
            </span>
          )}
          <span className="text-[11px] text-inkMuted font-mono">ESC</span>
        </div>

        <div className="max-h-[340px] overflow-y-auto py-1">
          {!rootPath ? (
            <div className="px-4 py-6 text-center text-inkMuted">{t("modal.quickOpen.openFirst")}</div>
          ) : items.length === 0 ? (
            <div className="px-4 py-6 text-center text-inkMuted">
              {loading ? t("modal.quickOpen.indexing") : t("modal.quickOpen.noMatches")}
            </div>
          ) : (
            items.map((item, idx) => {
              const rel = item.relativePath;
              const name = rel.split("/").pop() || rel;
              const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
              const active = idx === selectedIdx;
              const idxSet = new Set(item.matchIndices);
              const nameOffset = rel.length - name.length;

              return (
                <div
                  key={rel}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => void openTarget(rel)}
                  className={`h-[24px] px-3 flex items-center gap-2 cursor-pointer ${
                    active ? "bg-[#2675BF] text-white" : "hover:bg-[#EDF5FC] text-[#000000]"
                  }`}
                >
                  <FileTypeIcon name={name} size={14} />
                  <span className="truncate">
                    {name.split("").map((ch, i) =>
                      idxSet.has(nameOffset + i) ? (
                        <strong
                          key={i}
                          className={active ? "text-white underline font-semibold" : "text-[#0032A0] font-semibold"}
                        >
                          {ch}
                        </strong>
                      ) : (
                        <span key={i}>{ch}</span>
                      ),
                    )}
                  </span>
                  {dir && (
                    <span
                      className={`text-[11px] truncate ml-auto ${
                        active ? "text-white/85" : "text-[#787878]"
                      }`}
                    >
                      {dir}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>

        {rootPath && (
          <div className="px-3 py-1 bg-[#F2F2F2] border-t border-[#D1D1D1] text-[10px] text-[#6E6E6E] flex items-center justify-between">
            <span>
              {truncated
                ? t("modal.quickOpen.indexedCapped", { count: totalIndexed.toLocaleString() })
                : t("modal.quickOpen.indexed", { count: totalIndexed.toLocaleString() })}
            </span>
            <span>{t("modal.quickOpen.tip")}</span>
          </div>
        )}
      </div>
    </div>
  );
}
