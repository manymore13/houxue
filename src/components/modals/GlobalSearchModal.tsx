import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { backend } from "../../services/backend";
import type { SearchMatchFile } from "../../types/models";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon } from "../../utils/fileIcons";

export function GlobalSearchModal() {
  const visible = useUiStore((s) => s.globalSearchVisible);
  const setVisible = useUiStore((s) => s.setGlobalSearchVisible);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const openFile = useEditorStore((s) => s.openFile);

  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [results, setResults] = useState<SearchMatchFile[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!visible || !rootPath) return;
    if (!query.trim()) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await backend.searchInFiles(rootPath, query, caseSensitive, useRegex);
        setResults(res);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [visible, rootPath, query, caseSensitive, useRegex]);

  if (!visible) return null;

  const totalHits = results.reduce((acc, f) => acc + f.matches.length, 0);

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setVisible(false);
      }}
      className="fixed inset-0 z-50 bg-black/15 flex items-start justify-center pt-[10vh]"
    >
      <div className="w-[680px] max-w-[94vw] bg-white border border-[#C4C4C4] rounded-[2px] shadow-xl overflow-hidden text-[12px]">
        <div className="h-[36px] px-3 border-b border-[#D1D1D1] flex items-center gap-2 bg-[#F2F2F2]">
          <Search size={14} strokeWidth={1.6} className="text-inkMuted shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setVisible(false);
            }}
            placeholder="在工作区所有文本文件中全文搜索..."
            className="flex-1 bg-transparent text-[13px] text-ink focus:outline-none"
          />

          <button
            type="button"
            onClick={() => setCaseSensitive((v) => !v)}
            className={`px-1.5 py-0.5 rounded-[2px] font-mono text-[11px] border ${
              caseSensitive
                ? "bg-[#D5D5D5] border-[#87AFDA] text-[#000000] font-semibold"
                : "border-transparent text-[#595959] hover:bg-[#DFDFDF]"
            }`}
            title="Match Case"
          >
            Aa
          </button>
          <button
            type="button"
            onClick={() => setUseRegex((v) => !v)}
            className={`px-1.5 py-0.5 rounded-[2px] font-mono text-[11px] border ${
              useRegex
                ? "bg-[#D5D5D5] border-[#87AFDA] text-[#000000] font-semibold"
                : "border-transparent text-[#595959] hover:bg-[#DFDFDF]"
            }`}
            title="Regex"
          >
            .*
          </button>

          <button
            type="button"
            onClick={() => setVisible(false)}
            className="p-1 rounded hover:bg-hover text-inkMuted"
          >
            <X size={14} />
          </button>
        </div>

        <div className="px-3 py-1 bg-[#FAFBFD] border-b border-subtle text-[11px] text-inkMuted flex justify-between">
          <span>
            {searching
              ? "正在搜索..."
              : query.trim()
                ? `共 ${results.length} 个文件命中 ${totalHits} 处`
                : "输入关键词开始检索（已自动跳过 .gitignore 与 >2MB 大文件）"}
          </span>
        </div>

        <div className="max-h-[380px] overflow-y-auto py-1">
          {results.map((file) => {
            const name = file.relativePath.split("/").pop() || file.relativePath;
            return (
              <div key={file.path} className="mb-1">
                <div className="h-[22px] px-3 flex items-center gap-1.5 bg-chrome/60 font-medium text-ink">
                  <FileTypeIcon name={name} size={13} />
                  <span className="truncate">{file.relativePath}</span>
                  <span className="ml-auto text-[10px] text-inkMuted font-mono">
                    {file.matches.length}
                  </span>
                </div>
                {file.matches.map((m, i) => {
                  const before = m.text.slice(0, m.matchStart);
                  const hit = m.text.slice(m.matchStart, m.matchEnd);
                  const after = m.text.slice(m.matchEnd);
                  return (
                    <button
                      key={`${file.path}-${m.line}-${i}`}
                      type="button"
                      onClick={async () => {
                        setVisible(false);
                        await openFile(file.path, rootPath, m.line);
                      }}
                      className="group w-full px-5 py-1 text-left flex items-center gap-2 hover:bg-[#2675BF] hover:text-white text-[12px]"
                    >
                      <span className="text-[11px] text-[#787878] group-hover:text-white/85 font-mono w-10 shrink-0">
                        :{m.line}
                      </span>
                      <span className="font-mono text-[12px] truncate">
                        {before}
                        <mark className="bg-[#FFE58F] text-ink rounded-[2px] px-0.5">
                          {hit}
                        </mark>
                        {after}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
