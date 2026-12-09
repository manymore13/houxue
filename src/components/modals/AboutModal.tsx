import { RefreshCw, X } from "lucide-react";
import { useUiStore } from "../../stores/uiStore";
import { useUpdateStore } from "../../stores/updateStore";
import { HouxueLogoIcon } from "../icons/IdeaIcons";

export function AboutModal() {
  const visible = useUiStore((s) => s.aboutModalVisible);
  const setVisible = useUiStore((s) => s.setAboutModalVisible);
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);
  const updateStatus = useUpdateStore((s) => s.status);

  if (!visible) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setVisible(false);
      }}
      className="fixed inset-0 z-50 bg-black/25 flex items-center justify-center p-4 select-none"
    >
      <div className="w-[430px] max-w-[92vw] bg-[#F2F2F2] border border-[#A0A0A0] shadow-xl text-[12px] text-[#000000]">
        <div className="h-[30px] px-3 border-b border-[#D1D1D1] flex items-center justify-between">
          <span className="font-semibold">About Houxue</span>
          <button
            type="button"
            onClick={() => setVisible(false)}
            className="w-5 h-5 flex items-center justify-center rounded-[2px] hover:bg-[#DFDFDF] text-[#595959]"
          >
            <X size={13} />
          </button>
        </div>

        <div className="p-5 bg-white flex items-start gap-4">
          <div className="shrink-0 mt-0.5">
            <HouxueLogoIcon size={48} />
          </div>
          <div className="space-y-1.5 min-w-0">
            <div className="text-[15px] font-semibold text-[#000000]">
              Houxue
            </div>
            <div className="text-[12px] text-[#595959]">
              Version {__APP_VERSION__} · Classic Desktop Workbench
            </div>
            <div className="pt-1 text-[11px] text-[#6E6E6E] space-y-0.5">
              <div>Runtime: Tauri 2 + Rust + Native WebView</div>
              <div>Editor: CodeMirror 6 + @codemirror/merge</div>
              <div>Markdown: markdown-it + KaTeX + Mermaid</div>
              <div>License: Apache-2.0 · github.com/manymore13/houxue</div>
            </div>
          </div>
        </div>

        <div className="h-[38px] px-3 bg-[#F2F2F2] border-t border-[#D1D1D1] flex items-center justify-between">
          <button
            type="button"
            disabled={updateStatus === "checking"}
            onClick={() => {
              setVisible(false);
              void checkForUpdates({ silent: false });
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-[#B5B5B5] text-[#1D1D1D] rounded-[3px] hover:bg-[#EAEAEA] disabled:opacity-50"
          >
            <RefreshCw size={11} className={updateStatus === "checking" ? "animate-spin" : ""} />
            <span>Check for Updates...</span>
          </button>
          <button
            type="button"
            onClick={() => setVisible(false)}
            className="px-4 py-1 bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6] font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
