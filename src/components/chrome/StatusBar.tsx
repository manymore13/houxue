import { Download, Lock, Unlock, Maximize2, Zap } from "lucide-react";
import { useEditorStore } from "../../stores/editorStore";
import { useGitStore } from "../../stores/gitStore";
import { useUiStore } from "../../stores/uiStore";
import { useUpdateStore } from "../../stores/updateStore";
import { BranchDropdown } from "./BranchDropdown";
import { IdeaToolGitIcon } from "../icons/IdeaIcons";

export function StatusBar() {
  const statusMessage = useUiStore((s) => s.statusMessage);
  const zenMode = useUiStore((s) => s.zenMode);
  const toggleZenMode = useUiStore((s) => s.toggleZenMode);
  const tabSize = useUiStore((s) => s.tabSize);
  const updateSettings = useUiStore((s) => s.updateSettings);
  const powerSaveMode = useUiStore((s) => s.powerSaveMode);
  const togglePowerSaveMode = useUiStore((s) => s.togglePowerSaveMode);
  const skippedUpdateVersion = useUiStore((s) => s.skippedUpdateVersion);
  const setUpdateModalVisible = useUiStore((s) => s.setUpdateModalVisible);

  const updateStatus = useUpdateStore((s) => s.status);
  const updateInfo = useUpdateStore((s) => s.updateInfo);
  const updateProgress = useUpdateStore((s) => s.progress);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabPath = useEditorStore((s) => s.activeTabPath);
  const activeTab = tabs.find((t) => t.path === activeTabPath);
  const toggleReadOnly = useEditorStore((s) => s.toggleReadOnly);
  const convertLineSeparator = useEditorStore((s) => s.convertLineSeparator);

  const isRepo = useGitStore((s) => s.isRepo);
  const branch = useGitStore((s) => s.branch);
  const ahead = useGitStore((s) => s.ahead);
  const behind = useGitStore((s) => s.behind);
  const busyAction = useGitStore((s) => s.busyAction);

  return (
    <footer className="houxue-no-print h-[22px] bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-between px-3 text-[11px] text-[#595959] shrink-0 select-none">
      <div className="flex items-center gap-2 min-w-0 truncate">
        <span className="truncate text-[#1D1D1D]">{busyAction || statusMessage}</span>
      </div>

      <div className="flex items-center gap-3.5 shrink-0 text-[#1D1D1D]">
        {((updateStatus === "available" &&
          updateInfo?.version &&
          updateInfo.version !== skippedUpdateVersion) ||
          updateStatus === "downloading" ||
          updateStatus === "installing") && (
          <button
            type="button"
            onClick={() => setUpdateModalVisible(true)}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[#E8F2FC] border border-[#2675BF]/40 text-[#1E63A6] hover:bg-[#D4E7FA]"
            title="Click to open Software Update"
          >
            <Download size={10} strokeWidth={1.8} />
            <span>
              {updateStatus === "installing"
                ? "Installing Update..."
                : updateStatus === "downloading"
                  ? `Updating${updateProgress?.percent != null ? ` ${Math.round(updateProgress.percent)}%` : "..."}`
                  : `Update v${updateInfo?.version}`}
            </span>
          </button>
        )}

        {powerSaveMode && (
          <button
            type="button"
            onClick={togglePowerSaveMode}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[#FEF3C7] border border-[#F59E0B]/40 text-[#92400E] hover:bg-[#FDE68A]"
            title="Power Save Mode is ON — click to disable"
          >
            <Zap size={10} strokeWidth={1.8} />
            <span>Power Save</span>
          </button>
        )}

        {activeTab && !activeTab.isBinary && !activeTab.isImage && (
          <>
            <span className="hover:bg-[#DFDFDF] px-1 rounded-[2px] cursor-default">
              {activeTab.cursorLine}:{activeTab.cursorCol}
            </span>
            <button
              type="button"
              onClick={() => {
                const nextEol = activeTab.eol === "LF" ? "CRLF" : "LF";
                void convertLineSeparator(activeTab.path, nextEol);
              }}
              className="hover:bg-[#DFDFDF] px-1 rounded-[2px]"
              title="Line Separator (click to toggle LF / CRLF)"
            >
              {activeTab.eol}
            </button>
            <span className="hover:bg-[#DFDFDF] px-1 rounded-[2px] cursor-default">
              UTF-8
            </span>
            <button
              type="button"
              onClick={() => updateSettings({ tabSize: tabSize === 2 ? 4 : 2 })}
              className="hover:bg-[#DFDFDF] px-1 rounded-[2px]"
              title="Indent Size (click to toggle 2 / 4 spaces)"
            >
              {tabSize} spaces
            </button>
          </>
        )}

        {zenMode && (
          <button
            type="button"
            onClick={toggleZenMode}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[#2675BF] text-white hover:opacity-90"
            title="Exit Zen Mode (Ctrl+Shift+Enter)"
          >
            <Maximize2 size={10} strokeWidth={1.6} />
            <span>Zen</span>
          </button>
        )}

        {isRepo && (
          <BranchDropdown
            align="right"
            direction="up"
            trigger={({ onClick }) => (
              <button
                type="button"
                onClick={onClick}
                className="inline-flex items-center gap-1 px-1.5 h-[18px] rounded-[2px] hover:bg-[#DFDFDF] text-[#000000]"
                title="Git Branches"
              >
                <IdeaToolGitIcon size={12} />
                <span>{branch}</span>
                {(ahead > 0 || behind > 0) && (
                  <span className="text-[10px] text-[#0032A0] font-mono">
                    {ahead > 0 ? `↑${ahead}` : ""}
                    {behind > 0 ? `↓${behind}` : ""}
                  </span>
                )}
              </button>
            )}
          />
        )}

        {activeTab && !activeTab.isBinary && !activeTab.isImage ? (
          <button
            type="button"
            onClick={() => toggleReadOnly(activeTab.path)}
            className={`px-1 h-[18px] rounded-[2px] hover:bg-[#DFDFDF] flex items-center ${
              activeTab.isReadOnly ? "text-[#C93B3B]" : "text-[#6E6E6E]"
            }`}
            title={
              activeTab.isReadOnly
                ? "Read-Only (click to make writable)"
                : "Writable (click to make read-only)"
            }
          >
            {activeTab.isReadOnly ? (
              <Lock size={11} strokeWidth={1.8} />
            ) : (
              <Unlock size={11} strokeWidth={1.6} />
            )}
          </button>
        ) : (
          <span className="text-[#6E6E6E] flex items-center" title="Read/Write">
            <Unlock size={11} strokeWidth={1.6} />
          </span>
        )}
      </div>
    </footer>
  );
}
