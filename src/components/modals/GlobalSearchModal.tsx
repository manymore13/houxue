import { useEffect, useRef, useState } from "react";
import { Filter, Search, X } from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import type { SearchMatchFile } from "../../types/models";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { FileTypeIcon } from "../../utils/fileIcons";

export function GlobalSearchModal() {
  const t = useT();
  const visible = useUiStore((s) => s.globalSearchVisible);
  const setVisible = useUiStore((s) => s.setGlobalSearchVisible);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const openFile = useEditorStore((s) => s.openFile);

  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [fileMask, setFileMask] = useState("");
  const [includeLargeFiles, setIncludeLargeFiles] = useState(false);

  const [results, setResults] = useState<SearchMatchFile[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [skippedLargeFiles, setSkippedLargeFiles] = useState(0);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const searchSeqRef = useRef(0);

  const flatHits = results.flatMap((file) =>
    file.matches.map((m) => ({ path: file.path, line: m.line })),
  );

  useEffect(() => {
    if (!visible || !rootPath) return;
    if (!query.trim()) {
      searchSeqRef.current++;
      setResults([]);
      setTotalMatches(0);
      setTruncated(false);
      setSkippedLargeFiles(0);
      setElapsedMs(null);
      setSearchError(null);
      setSearching(false);
      setSelectedIdx(0);
      return;
    }

    const seq = ++searchSeqRef.current;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await backend.searchInFiles(rootPath, query, caseSensitive, useRegex, {
          wholeWord,
          fileMask: fileMask.trim() || undefined,
          includeLargeFiles,
        });
        if (seq !== searchSeqRef.current || res.cancelled) return;
        setResults(res.files);
        setTotalMatches(res.totalMatches);
        setTruncated(res.truncated);
        setSkippedLargeFiles(res.skippedLargeFiles);
        setElapsedMs(res.elapsedMs);
        setSelectedIdx(0);
      } catch (err) {
        if (seq !== searchSeqRef.current) return;
        setResults([]);
        setTotalMatches(0);
        setTruncated(false);
        setSkippedLargeFiles(0);
        setSearchError(String(err));
      } finally {
        if (seq === searchSeqRef.current) {
          setSearching(false);
        }
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [visible, rootPath, query, caseSensitive, useRegex, wholeWord, fileMask, includeLargeFiles]);

  if (!visible) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setVisible(false);
      }}
      className="fixed inset-0 z-50 bg-black/15 flex items-start justify-center pt-2 sm:pt-[10vh] px-2 sm:px-0"
    >
      <div className="w-full sm:w-[720px] max-w-[96vw] sm:max-w-[94vw] max-h-[90dvh] flex flex-col bg-white border border-[#C4C4C4] rounded-[2px] shadow-xl overflow-hidden text-[12px]">
        {/* Row 1: Query + Flags */}
        <div className="h-[36px] px-3 border-b border-[#D1D1D1] flex items-center gap-1.5 bg-[#F2F2F2]">
          <Search size={14} strokeWidth={1.6} className="text-inkMuted shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setVisible(false);
              } else if (e.key === "ArrowDown" && flatHits.length > 0) {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(flatHits.length - 1, i + 1));
              } else if (e.key === "ArrowUp" && flatHits.length > 0) {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && flatHits[selectedIdx]) {
                e.preventDefault();
                const hit = flatHits[selectedIdx];
                setVisible(false);
                void openFile(hit.path, rootPath, hit.line);
              }
            }}
            placeholder={t("modal.search.placeholder")}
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
            title={t("modal.search.matchCase")}
          >
            Aa
          </button>
          <button
            type="button"
            onClick={() => setWholeWord((v) => !v)}
            className={`px-1.5 py-0.5 rounded-[2px] font-mono text-[11px] border ${
              wholeWord
                ? "bg-[#D5D5D5] border-[#87AFDA] text-[#000000] font-semibold"
                : "border-transparent text-[#595959] hover:bg-[#DFDFDF]"
            }`}
            title={t("modal.search.wholeWord")}
          >
            W
          </button>
          <button
            type="button"
            onClick={() => setUseRegex((v) => !v)}
            className={`px-1.5 py-0.5 rounded-[2px] font-mono text-[11px] border ${
              useRegex
                ? "bg-[#D5D5D5] border-[#87AFDA] text-[#000000] font-semibold"
                : "border-transparent text-[#595959] hover:bg-[#DFDFDF]"
            }`}
            title={t("modal.search.regex")}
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

        {/* Row 2: File Mask + Large Files Toggle */}
        <div className="px-3 py-1.5 bg-[#F7F7F7] border-b border-[#D1D1D1] flex flex-wrap items-center gap-2 sm:gap-3 text-[11px]">
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <Filter size={12} className="text-[#6E6E6E] shrink-0" />
            <span className="text-[#595959] shrink-0">{t("modal.search.fileMask")}</span>
            <input
              value={fileMask}
              onChange={(e) => setFileMask(e.target.value)}
              placeholder="*.ts, *.md, !*.lock"
              className="flex-1 min-w-0 h-[20px] px-1.5 bg-white border border-[#C4C4C4] rounded-[2px] font-mono text-[11px] text-[#000000] focus:outline-none focus:border-[#4F9EE3]"
            />
          </div>
          <label className="flex items-center gap-1.5 text-[#595959] cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={includeLargeFiles}
              onChange={(e) => setIncludeLargeFiles(e.target.checked)}
              className="accent-[#2675BF]"
            />
            <span>{t("modal.search.includeLarge")}</span>
          </label>
        </div>

        {/* Row 3: Status / Truncation / Skipped Summary */}
        <div className="px-3 py-1 bg-[#F2F2F2] border-b border-[#D1D1D1] text-[11px] text-[#595959] flex items-center justify-between gap-2">
          <span className={searchError ? "text-[#D51010]" : ""}>
            {!rootPath
              ? t("modal.search.openFirst")
              : searchError
                ? t("modal.search.failed", { error: searchError })
                : searching
                  ? t("modal.search.searching")
                  : query.trim()
                    ? `${t("modal.search.summary", {
                        matches: `${totalMatches}${truncated ? "+" : ""}`,
                        files: `${results.length}${truncated ? "+" : ""}`,
                      })}${elapsedMs !== null ? ` · ${elapsedMs} ms` : ""}`
                    : t("modal.search.idleHint")}
          </span>
          <div className="flex items-center gap-2 shrink-0 text-[10px]">
            {truncated && (
              <span className="px-1.5 py-0.5 rounded-[2px] bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]">
                {t("modal.search.truncated")}
              </span>
            )}
            {skippedLargeFiles > 0 && !includeLargeFiles && (
              <span className="text-[#787878]">
                {t("modal.search.skippedLarge", { count: skippedLargeFiles })}
              </span>
            )}
          </div>
        </div>

        <div className="max-h-[380px] overflow-y-auto py-1">
          {!searching && !searchError && query.trim() && results.length === 0 ? (
            <div className="px-4 py-8 text-center text-[#787878] text-[12px]">
              {t("modal.search.noMatches")} &ldquo;<span className="font-mono text-[#000000]">{query}</span>&rdquo;
            </div>
          ) : null}
          {(() => {
            let flatCursor = 0;
            return results.map((file) => {
              const name = file.relativePath.split("/").pop() || file.relativePath;
              return (
                <div key={file.path} className="mb-1">
                  <div className="h-[22px] px-3 flex items-center gap-1.5 bg-[#F2F2F2]/70 font-medium text-[#000000]">
                    <FileTypeIcon name={name} size={13} />
                    <span className="truncate">{file.relativePath}</span>
                    <span className="ml-auto text-[10px] text-[#787878] font-mono">
                      {file.matches.length}
                    </span>
                  </div>
                  {file.matches.map((m, i) => {
                    const hitIndex = flatCursor++;
                    const isSelected = hitIndex === selectedIdx;
                    const before = m.text.slice(0, m.matchStart);
                    const hit = m.text.slice(m.matchStart, m.matchEnd);
                    const after = m.text.slice(m.matchEnd);
                    return (
                      <button
                        key={`${file.path}-${m.line}-${i}`}
                        type="button"
                        onMouseEnter={() => setSelectedIdx(hitIndex)}
                        onClick={async () => {
                          setVisible(false);
                          await openFile(file.path, rootPath, m.line);
                        }}
                        className={`group w-full px-5 py-1 text-left flex items-center gap-2 text-[12px] ${
                          isSelected
                            ? "bg-[#2675BF] text-white"
                            : "hover:bg-[#EDF5FC] text-[#000000]"
                        }`}
                      >
                        <span
                          className={`text-[11px] font-mono w-10 shrink-0 ${
                            isSelected ? "text-white/85" : "text-[#787878]"
                          }`}
                        >
                          :{m.line}
                        </span>
                        <span className="font-mono text-[12px] truncate">
                          {before}
                          <mark className="bg-[#FFE58F] text-[#000000] rounded-[2px] px-0.5">
                            {hit}
                          </mark>
                          {after}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            });
          })()}
        </div>
      </div>
    </div>
  );
}
