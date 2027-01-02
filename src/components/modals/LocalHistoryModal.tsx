import { useEffect, useMemo, useRef, useState } from "react";
import { Clock, RotateCcw, Tag, X } from "lucide-react";
import { useT } from "../../i18n";
import { useEditorStore } from "../../stores/editorStore";
import { useLocalHistoryStore } from "../../stores/localHistoryStore";
import { useUiStore } from "../../stores/uiStore";
import { pathKey } from "../../utils/pathUtils";

function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

interface DiffLine {
  kind: "same" | "added" | "removed";
  text: string;
}

function computeSimpleLineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText.replace(/\r\n/g, "\n").split("\n");
  const b = newText.replace(/\r\n/g, "\n").split("\n");
  const maxLines = 400;
  if (a.length > maxLines || b.length > maxLines) {
    return a.slice(0, maxLines).map((line) => ({ kind: "same", text: line }));
  }

  // Standard LCS DP for clean line diff
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: "removed", text: a[i] });
      i++;
    } else {
      out.push({ kind: "added", text: b[j] });
      j++;
    }
  }
  while (i < m) {
    out.push({ kind: "removed", text: a[i++] });
  }
  while (j < n) {
    out.push({ kind: "added", text: b[j++] });
  }
  return out;
}

export function LocalHistoryModal() {
  const visible = useUiStore((s) => s.localHistoryVisible);
  const setVisible = useUiStore((s) => s.setLocalHistoryVisible);
  const putLabelVisible = useUiStore((s) => s.putLabelVisible);
  const setPutLabelVisible = useUiStore((s) => s.setPutLabelVisible);
  const pushToast = useUiStore((s) => s.pushToast);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const revertTabContent = useEditorStore((s) => s.revertTabContent);
  const activeTab = tabs.find((t) => t.path === activeTabPath);

  const historyByPath = useLocalHistoryStore((s) => s.historyByPath);
  const putLabel = useLocalHistoryStore((s) => s.putLabel);

  const entries = useMemo(() => {
    if (!activeTab) return [];
    const key = pathKey(activeTab.path);
    return historyByPath[key] ?? [];
  }, [activeTab, historyByPath]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"diff" | "snapshot">("diff");
  const [labelText, setLabelText] = useState("");
  const labelInputRef = useRef<HTMLInputElement>(null);
  const t = useT();

  useEffect(() => {
    if (visible) {
      setSelectedId(entries[0]?.id ?? null);
    }
  }, [visible, entries]);

  useEffect(() => {
    if (putLabelVisible) {
      setLabelText("");
      window.setTimeout(() => labelInputRef.current?.focus(), 20);
    }
  }, [putLabelVisible]);

  const selectedEntry = entries.find((e) => e.id === selectedId) ?? entries[0] ?? null;

  const diffLines = useMemo(() => {
    if (!selectedEntry || !activeTab) return [];
    return computeSimpleLineDiff(selectedEntry.content, activeTab.content);
  }, [selectedEntry, activeTab]);

  const handlePutLabelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTab) return;
    const trimmed = labelText.trim();
    if (!trimmed) return;
    putLabel(activeTab.path, activeTab.content, trimmed);
    setPutLabelVisible(false);
    pushToast("success", t("modal.history.labelAdded", { label: trimmed }));
  };

  return (
    <>
      {visible && activeTab && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setVisible(false);
          }}
          className="fixed inset-0 z-50 bg-black/25 flex items-center justify-center p-2 sm:p-4 select-none"
        >
          <div className="w-full sm:w-[820px] max-w-[96vw] sm:max-w-[95vw] h-[90dvh] sm:h-[520px] sm:max-h-[86vh] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl flex flex-col text-[12px] text-[#000000]">
            {/* Header */}
            <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-1.5 font-semibold truncate">
                <Clock size={13} className="text-[#2675BF] shrink-0" />
                <span className="truncate">{t("modal.history.title", { name: activeTab.name })}</span>
              </div>
              <button
                type="button"
                onClick={() => setVisible(false)}
                className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
              >
                <X size={13} />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
              {/* Left Revisions List */}
              <aside className="w-full sm:w-[240px] max-h-[38%] sm:max-h-none bg-[#FFFFFF] border-b sm:border-b-0 sm:border-r border-[#D1D1D1] flex flex-col shrink-0">
                <div className="px-2.5 py-1.5 bg-[#F7F7F7] border-b border-[#E5E5E5] text-[11px] font-medium text-[#595959] flex items-center justify-between">
                  <span>{t("modal.history.revisions", { count: entries.length })}</span>
                  <button
                    type="button"
                    onClick={() => setPutLabelVisible(true)}
                    className="inline-flex items-center gap-1 text-[#2675BF] hover:underline"
                    title={t("modal.history.putLabelTitle")}
                  >
                    <Tag size={11} />
                    <span>{t("modal.history.putLabel")}</span>
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-[#F0F0F0]">
                  {entries.length === 0 ? (
                    <div className="p-4 text-[11px] text-[#787878] text-center">
                      {t("modal.history.empty")}
                    </div>
                  ) : (
                    entries.map((entry) => {
                      const isSel = selectedEntry?.id === entry.id;
                      const reasonLabel =
                        entry.reason === "open"
                          ? t("modal.history.reasonOpen")
                          : entry.reason === "save"
                            ? t("modal.history.reasonSave")
                            : entry.reason === "revert"
                              ? t("modal.history.reasonRevert")
                              : t("modal.history.reasonLabel");
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => setSelectedId(entry.id)}
                          className={`w-full px-2.5 py-2 text-left transition-colors ${
                            isSel
                              ? "bg-[#2675BF] text-white"
                              : "hover:bg-[#EDF5FC] text-[#1D1D1D]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px]">
                              {formatTimestamp(entry.timestamp)}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded-[2px] ${
                                isSel
                                  ? "bg-white/20 text-white"
                                  : "bg-[#EAEAEA] text-[#595959]"
                              }`}
                            >
                              {reasonLabel}
                            </span>
                          </div>
                          {entry.label && (
                            <div
                              className={`mt-1 text-[11px] font-medium truncate flex items-center gap-1 ${
                                isSel ? "text-white" : "text-[#2675BF]"
                              }`}
                            >
                              <Tag size={10} />
                              <span className="truncate">{entry.label}</span>
                            </div>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </aside>

              {/* Right Diff / Snapshot Content */}
              <div className="flex-1 min-w-0 bg-[#FFFFFF] flex flex-col">
                <div className="h-[28px] px-3 bg-[#F7F7F7] border-b border-[#E5E5E5] flex items-center justify-between shrink-0 text-[11px]">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setViewMode("diff")}
                      className={`px-2 py-0.5 rounded-[2px] ${
                        viewMode === "diff"
                          ? "bg-[#D5D5D5] text-[#000000] font-medium"
                          : "text-[#595959] hover:bg-[#E5E5E5]"
                      }`}
                    >
                      {t("modal.history.diffVsCurrent")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("snapshot")}
                      className={`px-2 py-0.5 rounded-[2px] ${
                        viewMode === "snapshot"
                          ? "bg-[#D5D5D5] text-[#000000] font-medium"
                          : "text-[#595959] hover:bg-[#E5E5E5]"
                      }`}
                    >
                      {t("modal.history.snapshotContent")}
                    </button>
                  </div>
                  {selectedEntry && (
                    <span className="text-[#787878]">
                      {t("modal.history.chars", { count: selectedEntry.content.length })}
                    </span>
                  )}
                </div>

                <div className="flex-1 overflow-auto font-mono text-[12px] leading-[1.5] p-2 select-text">
                  {!selectedEntry ? (
                    <div className="h-full flex items-center justify-center text-[#787878] font-sans">
                      {t("modal.history.selectRevision")}
                    </div>
                  ) : viewMode === "snapshot" ? (
                    <pre className="whitespace-pre-wrap break-words text-[#1D1D1D] m-0">
                      {selectedEntry.content}
                    </pre>
                  ) : selectedEntry.content === activeTab.content ? (
                    <div className="h-full flex items-center justify-center text-[#787878] font-sans">
                      {t("modal.history.identical")}
                    </div>
                  ) : (
                    <div className="space-y-0">
                      {diffLines.map((line, idx) => (
                        <div
                          key={idx}
                          className={`px-2 whitespace-pre-wrap break-all ${
                            line.kind === "added"
                              ? "bg-[#E6FFEC] text-[#067D17]"
                              : line.kind === "removed"
                                ? "bg-[#FFEBE9] text-[#C93B3B]"
                                : "text-[#333333]"
                          }`}
                        >
                          <span className="inline-block w-4 select-none opacity-70">
                            {line.kind === "added" ? "+" : line.kind === "removed" ? "-" : " "}
                          </span>
                          {line.text || " "}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="h-[38px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-between shrink-0">
              <span className="text-[11px] text-[#787878]">
                {t("modal.history.footerHint")}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!selectedEntry || selectedEntry.content === activeTab.content}
                  onClick={async () => {
                    if (!selectedEntry) return;
                    await revertTabContent(
                      activeTab.path,
                      selectedEntry.content,
                      selectedEntry.label ?? formatTimestamp(selectedEntry.timestamp),
                    );
                    setVisible(false);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-45 font-medium"
                >
                  <RotateCcw size={12} />
                  <span>{t("modal.history.revert")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVisible(false)}
                  className="px-4 py-1 bg-white border border-[#C4C4C4] rounded-[3px] hover:bg-[#EAEAEA]"
                >
                  {t("common.close")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Put Label Dialog */}
      {putLabelVisible && activeTab && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPutLabelVisible(false);
          }}
          className="fixed inset-0 z-[60] bg-black/20 flex items-center justify-center p-4 select-none"
        >
          <form
            onSubmit={handlePutLabelSubmit}
            className="w-[380px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]"
          >
            <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold">
                <Tag size={13} className="text-[#2675BF]" />
                <span>{t("modal.history.putLabelDialogTitle")}</span>
              </div>
              <button
                type="button"
                onClick={() => setPutLabelVisible(false)}
                className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
              >
                <X size={13} />
              </button>
            </div>
            <div className="p-3.5 bg-white space-y-2">
              <div className="text-[11px] text-[#595959]">
                {t("modal.history.labelPrompt")} <span className="font-semibold text-[#000000]">{activeTab.name}</span>:
              </div>
              <input
                ref={labelInputRef}
                type="text"
                value={labelText}
                onChange={(e) => setLabelText(e.target.value)}
                placeholder={t("modal.history.labelPlaceholder")}
                className="w-full px-2.5 py-1.5 border border-[#C4C4C4] rounded-[2px] text-[12px] focus:outline-none focus:border-[#2675BF]"
              />
            </div>
            <div className="h-[38px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-end gap-2">
              <button
                type="submit"
                disabled={!labelText.trim()}
                className="px-4 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] disabled:opacity-45 font-medium"
              >
                {t("common.ok")}
              </button>
              <button
                type="button"
                onClick={() => setPutLabelVisible(false)}
                className="px-4 py-1 bg-white border border-[#C4C4C4] rounded-[3px] hover:bg-[#EAEAEA]"
              >
                {t("common.cancel")}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
