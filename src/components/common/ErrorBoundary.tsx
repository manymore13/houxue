import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "../../i18n";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Houxue unhandled UI error:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="h-screen w-screen flex flex-col items-center justify-center bg-[#F2F2F2] text-[#1D1D1D] p-6 select-text">
          <div className="max-w-lg w-full bg-white border border-[#C4C4C4] shadow-md p-5 rounded-[3px]">
            <h1 className="text-[14px] font-semibold mb-2">
              {t("errorBoundary.title")}
            </h1>
            <p className="text-[12px] text-[#595959] mb-3 break-words font-mono bg-[#F7F7F7] border border-[#E5E5E5] p-2.5 rounded-[2px]">
              {this.state.error.message || String(this.state.error)}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3 py-1 text-[12px] bg-[#2675BF] text-white rounded-[3px] hover:bg-[#1E63A6]"
              >
                {t("errorBoundary.reload")}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
