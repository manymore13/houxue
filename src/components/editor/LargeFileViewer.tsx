import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Hash,
  Search,
  X,
} from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import type {
  LargeFileInfo,
  LargeFileLine,
  LargeFileSearchMatch,
  TabItem,
} from "../../types/models";

const PAGE_SIZE = 120;
const MAX_CACHED_PAGES = 24;
const OVERSCAN_LINES = 25;
// Chromium/WebView2 caps DOM height around 16.7M px; keep virtual spacer safely under 8M px
const MAX_VIRTUAL_SCROLL_PX = 8_000_000;

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface Props {
  tab: TabItem;
}

export function LargeFileViewer({ tab }: Props) {
  const t = useT();
  const editorFontFamily = useUiStore((s) => s.editorFontFamily);
  const editorFontSize = useUiStore((s) => s.editorFontSize);
  const editorLineHeight = useUiStore((s) => s.editorLineHeight);
  const showLineNumbers = useUiStore((s) => s.showLineNumbers);
  const theme = useUiStore((s) => s.theme);
  const jumpRequest = useEditorStore((s) => s.jumpRequest);
  const updateCursor = useEditorStore((s) => s.updateCursor);

  const [info, setInfo] = useState<LargeFileInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [cacheVersion, setCacheVersion] = useState(0);

  // Jump to line
  const [jumpInput, setJumpInput] = useState("");
  const [activeLine, setActiveLine] = useState<number>(tab.cursorLine || 1);

  // Tail follow mode (live log tailing)
  const [tailFollow, setTailFollow] = useState(false);

  // Streaming search bar
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [matches, setMatches] = useState<LargeFileSearchMatch[]>([]);
  const [hasMoreMatches, setHasMoreMatches] = useState(false);
  const [matchIdx, setMatchIdx] = useState(0);

  const viewportRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const jumpInputRef = useRef<HTMLInputElement>(null);
  const pageCacheRef = useRef<Map<number, LargeFileLine[]>>(new Map());
  const inflightPagesRef = useRef<Set<number>>(new Set());
  const searchSeqRef = useRef(0);

  const rowHeight = Math.max(16, Math.round(editorFontSize * editorLineHeight));
  const totalLines = Math.max(1, info?.totalLines ?? 1);
  const naturalHeight = totalLines * rowHeight;
  const virtualHeight = Math.min(naturalHeight, MAX_VIRTUAL_SCROLL_PX);
  const isScaled = naturalHeight > MAX_VIRTUAL_SCROLL_PX;

  const fontStack = useMemo(
    () =>
      editorFontFamily === "System Monospace"
        ? `ui-monospace, "Cascadia Mono", Consolas, monospace`
        : `"${editorFontFamily}", "JetBrains Mono", "Cascadia Mono", Consolas, monospace`,
    [editorFontFamily],
  );

  // Map scrollTop <-> top virtual line (0-based)
  const maxScrollTop = Math.max(1, virtualHeight - viewportHeight);
  const maxStartLine = Math.max(0, totalLines - Math.floor(viewportHeight / rowHeight));
  const topLineIndex = isScaled
    ? Math.min(maxStartLine, Math.floor((scrollTop / maxScrollTop) * maxStartLine))
    : Math.min(maxStartLine, Math.floor(scrollTop / rowHeight));

  const visibleCount = Math.ceil(viewportHeight / rowHeight) + 2;
  const renderStart = Math.max(0, topLineIndex - OVERSCAN_LINES);
  const renderEnd = Math.min(totalLines, topLineIndex + visibleCount + OVERSCAN_LINES);

  const scrollToLine = useCallback(
    (line1Based: number) => {
      const el = viewportRef.current;
      if (!el) return;
      const clamped = Math.max(1, Math.min(line1Based, totalLines));
      const zeroIdx = clamped - 1;
      const targetLine = Math.max(0, zeroIdx - 3);
      const nextScroll = isScaled
        ? (targetLine / Math.max(1, maxStartLine)) * maxScrollTop
        : targetLine * rowHeight;
      el.scrollTop = nextScroll;
      setScrollTop(nextScroll);
      setActiveLine(clamped);
      updateCursor(tab.path, clamped, 1);
    },
    [isScaled, maxScrollTop, maxStartLine, rowHeight, tab.path, totalLines, updateCursor],
  );

  // Open large file session and poll background sparse indexer until complete
  useEffect(() => {
    let alive = true;
    pageCacheRef.current.clear();
    inflightPagesRef.current.clear();
    setError(null);
    setInfo(null);
    setMatches([]);
    setMatchIdx(0);
    setCacheVersion((v) => v + 1);

    let pollTimer: number | null = null;

    const pollInfo = async () => {
      try {
        const nextInfo = await backend.largeFileInfo(tab.path);
        if (!alive) return;
        setInfo(nextInfo);
        if (!nextInfo.indexed) {
          pollTimer = window.setTimeout(() => void pollInfo(), 280);
        }
      } catch {
        // ignore transient poll error
      }
    };

    void backend
      .largeFileOpen(tab.path)
      .then((initial) => {
        if (!alive) return;
        setInfo(initial);
        if (!initial.indexed) {
          pollTimer = window.setTimeout(() => void pollInfo(), 250);
        }
      })
      .catch((err) => {
        if (!alive) return;
        setError(String(err));
      });

    return () => {
      alive = false;
      if (pollTimer) window.clearTimeout(pollTimer);
    };
  }, [tab.path]);

  // Tail follow polling
  useEffect(() => {
    if (!tailFollow) return;
    let alive = true;
    const timer = window.setInterval(async () => {
      try {
        const next = await backend.largeFileInfo(tab.path);
        if (!alive) return;
        setInfo((prev) => {
          if (prev && (next.size !== prev.size || next.totalLines !== prev.totalLines)) {
            // Invalidate last cached page so newly appended lines load fresh
            const lastPage = Math.floor(Math.max(0, prev.totalLines - 1) / PAGE_SIZE);
            pageCacheRef.current.delete(lastPage);
            pageCacheRef.current.delete(lastPage + 1);
            setCacheVersion((v) => v + 1);
          }
          return next;
        });
        const el = viewportRef.current;
        if (el) {
          el.scrollTop = el.scrollHeight;
          setScrollTop(el.scrollTop);
        }
      } catch {
        // ignore
      }
    }, 1200);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [tailFollow, tab.path]);

  // Measure viewport height
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => setViewportHeight(el.clientHeight || 600);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fetch needed pages for current visible window
  useEffect(() => {
    if (!info) return;
    const firstPage = Math.floor(renderStart / PAGE_SIZE);
    const lastPage = Math.floor(Math.max(0, renderEnd - 1) / PAGE_SIZE);

    for (let p = firstPage; p <= lastPage; p++) {
      if (pageCacheRef.current.has(p) || inflightPagesRef.current.has(p)) continue;
      inflightPagesRef.current.add(p);
      const startLine = p * PAGE_SIZE;
      void backend
        .largeFileReadLines(tab.path, startLine, PAGE_SIZE)
        .then((payload) => {
          inflightPagesRef.current.delete(p);
          const cache = pageCacheRef.current;
          cache.set(p, payload.lines);
          // Evict oldest pages beyond MAX_CACHED_PAGES
          if (cache.size > MAX_CACHED_PAGES) {
            const firstKey = cache.keys().next().value;
            if (typeof firstKey === "number") cache.delete(firstKey);
          }
          setCacheVersion((v) => v + 1);
        })
        .catch(() => {
          inflightPagesRef.current.delete(p);
        });
    }
  }, [info, renderStart, renderEnd, tab.path, cacheVersion]);

  // Handle jump-to-line requests (from GlobalSearch, QuickOpen `:line`, etc.)
  useEffect(() => {
    if (!info || !jumpRequest || jumpRequest.path !== tab.path) return;
    scrollToLine(jumpRequest.line);
  }, [info, jumpRequest, scrollToLine, tab.path]);

  // Keyboard shortcuts inside LargeFileViewer (Ctrl+F, Ctrl+G, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "f" && !e.shiftKey) {
        e.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
      } else if (mod && e.key.toLowerCase() === "g") {
        e.preventDefault();
        jumpInputRef.current?.focus();
        jumpInputRef.current?.select();
      } else if (e.key === "Escape" && searchOpen) {
        setSearchOpen(false);
      }
    };
    const onEditorAction = (e: Event) => {
      const action = (e as CustomEvent<{ action?: string }>).detail?.action;
      if (action === "find") {
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("houxue:editor-action", onEditorAction);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("houxue:editor-action", onEditorAction);
    };
  }, [searchOpen]);

  // Streaming search with sequence guard
  useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (!q) {
      setMatches([]);
      setHasMoreMatches(false);
      setSearchError(null);
      setSearching(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await backend.largeFileSearch(tab.path, q, caseSensitive, useRegex, 0, 200);
        if (seq !== searchSeqRef.current || res.cancelled) return;
        setMatches(res.matches);
        setHasMoreMatches(res.hasMore);
        setMatchIdx(0);
        if (res.matches.length > 0) {
          scrollToLine(res.matches[0].line);
        }
      } catch (err) {
        if (seq !== searchSeqRef.current) return;
        setMatches([]);
        setSearchError(String(err));
      } finally {
        if (seq === searchSeqRef.current) setSearching(false);
      }
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchOpen, searchQuery, caseSensitive, useRegex, tab.path, scrollToLine]);

  const stepMatch = (delta: number) => {
    if (matches.length === 0) return;
    const next = (matchIdx + delta + matches.length) % matches.length;
    setMatchIdx(next);
    scrollToLine(matches[next].line);
  };

  const activeMatchByLine = useMemo(() => {
    const map = new Map<number, LargeFileSearchMatch>();
    for (const m of matches) {
      if (!map.has(m.line)) map.set(m.line, m);
    }
    return map;
  }, [matches]);

  const isDark = theme === "darcula";
  const gutterWidth = Math.max(52, String(totalLines).length * 8 + 20);

  const visibleLines: Array<{ lineNumber: number; text: string; truncated: boolean; loading: boolean }> = [];
  for (let i = renderStart; i < renderEnd; i++) {
    const p = Math.floor(i / PAGE_SIZE);
    const offsetInPage = i - p * PAGE_SIZE;
    const cachedPage = pageCacheRef.current.get(p);
    const item = cachedPage?.[offsetInPage];
    if (item) {
      visibleLines.push({
        lineNumber: item.lineNumber,
        text: item.text,
        truncated: item.truncated,
        loading: false,
      });
    } else {
      visibleLines.push({
        lineNumber: i + 1,
        text: "",
        truncated: false,
        loading: true,
      });
    }
  }

  // Offset of the rendered window inside the virtual spacer
  const windowTopPx = isScaled
    ? scrollTop - (topLineIndex - renderStart) * rowHeight
    : renderStart * rowHeight;

  const indexPct =
    info && info.size > 0
      ? Math.min(100, Math.round((info.indexedBytes / info.size) * 100))
      : 100;

  return (
    <div
      className={`h-full w-full flex flex-col ${
        isDark ? "bg-[#2B2B2B] text-[#A9B7C6]" : "bg-[#FFFFFF] text-[#080808]"
      }`}
    >
      {/* Top Info & Control Bar */}
      <div
        className={`houxue-no-print px-3 py-1 border-b text-[11px] flex items-center gap-2.5 flex-wrap shrink-0 select-none ${
          isDark
            ? "bg-[#3C3F41] border-[#515151] text-[#BBBBBB]"
            : "bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]"
        }`}
      >
        <span className="font-semibold">{t("large.banner")}</span>
        <span className="opacity-80">{formatFileSize(info?.size ?? tab.size)}</span>
        <span className="opacity-80">
          {info
            ? info.indexed
              ? t("large.lines", { count: info.totalLines.toLocaleString() })
              : t("large.indexing", { count: info.totalLines.toLocaleString(), percent: indexPct })
            : t("large.opening")}
        </span>

        <div className="ml-auto flex items-center gap-1.5">
          {/* Jump to line */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const num = parseInt(jumpInput.trim(), 10);
              if (Number.isFinite(num) && num > 0) {
                setTailFollow(false);
                scrollToLine(num);
              }
            }}
            className="flex items-center gap-1"
          >
            <Hash size={11} className="opacity-70" />
            <input
              ref={jumpInputRef}
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              placeholder={t("large.linePlaceholder")}
              className={`w-[88px] h-[20px] px-1.5 text-[11px] rounded-[2px] border focus:outline-none ${
                isDark
                  ? "bg-[#2B2B2B] border-[#646464] text-[#BBBBBB]"
                  : "bg-white border-[#D1D1D1] text-[#000000]"
              }`}
            />
          </form>

          {/* Tail Follow */}
          <button
            type="button"
            onClick={() => {
              const next = !tailFollow;
              setTailFollow(next);
              if (next) scrollToLine(totalLines);
            }}
            className={`h-[20px] px-2 rounded-[2px] border flex items-center gap-1 text-[11px] transition-colors ${
              tailFollow
                ? "bg-[#2675BF] border-[#2675BF] text-white"
                : isDark
                  ? "border-[#646464] hover:bg-[#4E5254] text-[#BBBBBB]"
                  : "border-[#D1D1D1] bg-white/80 hover:bg-white text-[#1D1D1D]"
            }`}
            title={t("large.tailTitle")}
          >
            <ArrowDownToLine size={11} />
            <span>{t("large.tail")}</span>
          </button>

          {/* Find in Large File */}
          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => !v);
              window.setTimeout(() => searchInputRef.current?.focus(), 20);
            }}
            className={`h-[20px] px-2 rounded-[2px] border flex items-center gap-1 text-[11px] transition-colors ${
              searchOpen
                ? "bg-[#2675BF] border-[#2675BF] text-white"
                : isDark
                  ? "border-[#646464] hover:bg-[#4E5254] text-[#BBBBBB]"
                  : "border-[#D1D1D1] bg-white/80 hover:bg-white text-[#1D1D1D]"
            }`}
            title={t("large.findTitle")}
          >
            <Search size={11} />
            <span>{t("large.find")}</span>
          </button>

          <button
            type="button"
            onClick={() => void backend.revealInExplorer(tab.path)}
            className={`h-[20px] px-1.5 rounded-[2px] border flex items-center gap-1 text-[11px] ${
              isDark
                ? "border-[#646464] hover:bg-[#4E5254] text-[#BBBBBB]"
                : "border-[#D1D1D1] bg-white/80 hover:bg-white text-[#1D1D1D]"
            }`}
            title={t("large.reveal")}
          >
            <FolderOpen size={11} />
          </button>
        </div>
      </div>

      {/* Streaming Search Bar */}
      {searchOpen && (
        <div
          className={`houxue-no-print px-3 py-1.5 border-b flex items-center gap-1.5 text-[12px] shrink-0 ${
            isDark
              ? "bg-[#313335] border-[#515151] text-[#BBBBBB]"
              : "bg-[#F2F2F2] border-[#D1D1D1] text-[#1D1D1D]"
          }`}
        >
          <Search size={13} className="opacity-65 shrink-0" />
          <input
            ref={searchInputRef}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                stepMatch(e.shiftKey ? -1 : 1);
              } else if (e.key === "Escape") {
                setSearchOpen(false);
              }
            }}
            placeholder={t("large.searchPlaceholder")}
            className={`w-[260px] h-[22px] px-2 text-[12px] rounded-[2px] border focus:outline-none ${
              isDark
                ? "bg-[#2B2B2B] border-[#646464] text-[#A9B7C6]"
                : "bg-white border-[#C4C4C4] text-[#000000]"
            }`}
          />
          <button
            type="button"
            onClick={() => setCaseSensitive((v) => !v)}
            className={`px-1.5 h-[22px] rounded-[2px] font-mono text-[11px] border ${
              caseSensitive
                ? "bg-[#2675BF] border-[#2675BF] text-white"
                : "border-transparent hover:bg-black/10"
            }`}
            title={t("large.matchCase")}
          >
            Aa
          </button>
          <button
            type="button"
            onClick={() => setUseRegex((v) => !v)}
            className={`px-1.5 h-[22px] rounded-[2px] font-mono text-[11px] border ${
              useRegex
                ? "bg-[#2675BF] border-[#2675BF] text-white"
                : "border-transparent hover:bg-black/10"
            }`}
            title={t("large.regex")}
          >
            .*
          </button>
          <span className="text-[11px] opacity-75 px-1 font-mono">
            {searchError
              ? searchError
              : searching
                ? t("large.searching")
                : matches.length > 0
                  ? `${matchIdx + 1} / ${matches.length}${hasMoreMatches ? "+" : ""}`
                  : searchQuery.trim()
                    ? t("large.zeroMatches")
                    : ""}
          </span>
          <button
            type="button"
            disabled={matches.length === 0}
            onClick={() => stepMatch(-1)}
            className="w-[22px] h-[22px] rounded-[2px] hover:bg-black/10 disabled:opacity-35 flex items-center justify-center"
            title={t("large.prevMatch")}
          >
            <ChevronUp size={13} />
          </button>
          <button
            type="button"
            disabled={matches.length === 0}
            onClick={() => stepMatch(1)}
            className="w-[22px] h-[22px] rounded-[2px] hover:bg-black/10 disabled:opacity-35 flex items-center justify-center"
            title={t("large.nextMatch")}
          >
            <ChevronDown size={13} />
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            className="ml-auto w-[22px] h-[22px] rounded-[2px] hover:bg-black/10 flex items-center justify-center"
            title={t("common.closeEsc")}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {error ? (
        <div className="flex-1 flex items-center justify-center text-[12px] text-[#D51010] p-6">
          {t("large.openFailed", { error })}
        </div>
      ) : (
        <div
          ref={viewportRef}
          onScroll={(e) => {
            const top = e.currentTarget.scrollTop;
            setScrollTop(top);
            // If user scrolls up manually, turn off tailFollow
            if (tailFollow && e.currentTarget.scrollHeight - top - viewportHeight > rowHeight * 4) {
              setTailFollow(false);
            }
          }}
          style={{
            fontFamily: fontStack,
            fontSize: `${editorFontSize}px`,
            lineHeight: `${rowHeight}px`,
          }}
          className="flex-1 min-h-0 overflow-auto relative select-text"
        >
          <div style={{ height: `${virtualHeight}px`, position: "relative", minWidth: "100%" }}>
            <div
              style={{
                position: "absolute",
                top: `${Math.max(0, windowTopPx)}px`,
                left: 0,
                right: 0,
              }}
            >
              {visibleLines.map((line) => {
                const isCurrent = line.lineNumber === activeLine;
                const hit = activeMatchByLine.get(line.lineNumber);
                return (
                  <div
                    key={line.lineNumber}
                    onClick={() => {
                      setActiveLine(line.lineNumber);
                      updateCursor(tab.path, line.lineNumber, 1);
                    }}
                    style={{ height: `${rowHeight}px` }}
                    className={`flex items-baseline whitespace-pre ${
                      isCurrent
                        ? isDark
                          ? "bg-[#323232]"
                          : "bg-[#FCFAED]"
                        : ""
                    }`}
                  >
                    {showLineNumbers && (
                      <span
                        style={{ width: `${gutterWidth}px` }}
                        className={`shrink-0 pr-3 text-right select-none border-r mr-3 ${
                          isDark
                            ? "bg-[#313335] text-[#606366] border-[#3C3F41]"
                            : "bg-[#F7F7F7] text-[#999999] border-[#EBEBEB]"
                        }`}
                      >
                        {line.lineNumber}
                      </span>
                    )}
                    <span className="flex-1 pr-6">
                      {line.loading ? (
                        <span className="opacity-30">...</span>
                      ) : hit ? (
                        <>
                          {line.text.slice(0, hit.matchStart)}
                          <mark className="bg-[#FFE58F] text-[#000000] rounded-[1px]">
                            {line.text.slice(hit.matchStart, hit.matchEnd)}
                          </mark>
                          {line.text.slice(hit.matchEnd)}
                        </>
                      ) : (
                        line.text
                      )}
                      {line.truncated && (
                        <span className="ml-2 text-[10px] opacity-60 italic select-none">
                          {t("large.truncatedSlice")}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
