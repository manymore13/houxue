import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon } from "../../utils/fileIcons";

function fuzzyMatch(query: string, target: string): { score: number; indices: number[] } | null {
  if (!query) return { score: 0, indices: [] };
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  const indices: number[] = [];
  let qi = 0;
  let score = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      indices.push(ti);
      if (ti === 0 || t[ti - 1] === "/" || t[ti - 1] === "-" || t[ti - 1] === "_") {
        score += 5;
      }
      if (indices.length > 1 && indices[indices.length - 1] === indices[indices.length - 2] + 1) {
        score += 3;
      }
      qi++;
    }
  }
  if (qi < q.length) return null;
  return { score: score - target.length * 0.05, indices };
}

export function QuickOpenModal() {
  const visible = useUiStore((s) => s.quickOpenVisible);
  const setVisible = useUiStore((s) => s.setQuickOpenVisible);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const recentFiles = useEditorStore((s) => s.recentFiles);
  const openFile = useEditorStore((s) => s.openFile);

  const [query, setQuery] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    if (!visible || !rootPath) return;
    setQuery("");
    setSelectedIdx(0);
    void backend.listWorkspaceFiles(rootPath).then(setFiles).catch(() => setFiles([]));
  }, [visible, rootPath]);

  const ranked = useMemo(() => {
    const recentSet = new Map<string, number>();
    recentFiles.forEach((r, idx) => recentSet.set(r, 100 - idx));

    const out: Array<{ rel: string; score: number; indices: number[] }> = [];
    for (const rel of files) {
      const m = fuzzyMatch(query.trim(), rel);
      if (!m) continue;
      const boost = recentSet.get(rel) ?? 0;
      out.push({ rel, score: m.score + boost, indices: m.indices });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 40);
  }, [files, query, recentFiles]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!visible) return null;

  const openTarget = async (rel: string) => {
    if (!rootPath) return;
    setVisible(false);
    const full = `${rootPath}\\${rel.replace(/\//g, "\\")}`;
    await openFile(full, rootPath);
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setVisible(false);
      }}
      className="fixed inset-0 z-50 bg-black/15 flex items-start justify-center pt-[12vh]"
    >
      <div className="w-[560px] max-w-[92vw] bg-white border border-[#C4C4C4] rounded-[2px] shadow-xl overflow-hidden text-[12px]">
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
                setSelectedIdx((i) => Math.min(ranked.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && ranked[selectedIdx]) {
                e.preventDefault();
                void openTarget(ranked[selectedIdx].rel);
              }
            }}
            placeholder="Search files by name (recent files first)..."
            className="flex-1 bg-transparent text-[13px] text-ink focus:outline-none"
          />
          <span className="text-[11px] text-inkMuted font-mono">ESC</span>
        </div>

        <div className="max-h-[340px] overflow-y-auto py-1">
          {!rootPath ? (
            <div className="px-4 py-6 text-center text-inkMuted">Open a workspace folder first (Ctrl+O)</div>
          ) : ranked.length === 0 ? (
            <div className="px-4 py-6 text-center text-inkMuted">No matching workspace files</div>
          ) : (
            ranked.map((item, idx) => {
              const name = item.rel.split("/").pop() || item.rel;
              const dir = item.rel.includes("/") ? item.rel.slice(0, item.rel.lastIndexOf("/")) : "";
              const active = idx === selectedIdx;
              const idxSet = new Set(item.indices);
              const nameOffset = item.rel.length - name.length;

              return (
                <div
                  key={item.rel}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => void openTarget(item.rel)}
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
      </div>
    </div>
  );
}
