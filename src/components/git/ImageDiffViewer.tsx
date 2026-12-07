import { useState } from "react";
import { Columns2, SlidersHorizontal } from "lucide-react";
import type { GitDiffPayload } from "../../types/models";

function formatBytes(bytes?: number): string {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ImageDiffViewer({ diff }: { diff: GitDiffPayload }) {
  const [mode, setMode] = useState<"side" | "slider">(
    diff.oldImageUrl && diff.newImageUrl ? "slider" : "side",
  );
  const [sliderPos, setSliderPos] = useState(50);

  const hasBoth = Boolean(diff.oldImageUrl && diff.newImageUrl);

  return (
    <div className="h-full flex flex-col bg-editor overflow-hidden">
      <div className="h-[26px] px-3 bg-[#EBF7EC] border-b border-subtle flex items-center justify-between text-[11px] shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[#067D17]">
            {diff.status === "A"
              ? "Content added"
              : diff.status === "D"
                ? "Content deleted"
                : "Image modified"}
          </span>
          <span className="text-inkMuted font-mono truncate max-w-[360px]">{diff.path}</span>
        </div>

        <div className="flex items-center gap-1">
          {hasBoth && (
            <div className="flex items-center bg-white border border-subtle rounded-[4px] p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() => setMode("slider")}
                className={`px-1.5 py-0.5 rounded-[3px] flex items-center gap-1 ${
                  mode === "slider" ? "bg-selected text-ink font-medium" : "text-inkMuted hover:text-ink"
                }`}
                title="左右滑动卷帘对比"
              >
                <SlidersHorizontal size={11} strokeWidth={1.5} />
                <span>卷帘对比</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("side")}
                className={`px-1.5 py-0.5 rounded-[3px] flex items-center gap-1 ${
                  mode === "side" ? "bg-selected text-ink font-medium" : "text-inkMuted hover:text-ink"
                }`}
                title="并排对比"
              >
                <Columns2 size={11} strokeWidth={1.5} />
                <span>并排</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4 flex flex-col items-center justify-center checkerboard-bg">
        {mode === "slider" && hasBoth ? (
          <div className="flex flex-col items-center gap-2 max-w-full">
            <div className="relative w-[340px] h-[220px] max-w-full border border-subtle rounded overflow-hidden bg-white shadow-sm select-none">
              {/* After image (base layer) */}
              <img
                src={diff.newImageUrl}
                alt="After"
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
              />
              {/* Before image (clipped left side) */}
              <div
                style={{ width: `${sliderPos}%` }}
                className="absolute inset-y-0 left-0 overflow-hidden border-r-2 border-accent"
              >
                <img
                  src={diff.oldImageUrl}
                  alt="Before"
                  style={{ width: "340px", maxWidth: "none" }}
                  className="h-full object-contain pointer-events-none"
                />
              </div>
              <span className="absolute left-2 top-1.5 px-1.5 py-0.5 rounded bg-black/55 text-white text-[10px]">
                Before
              </span>
              <span className="absolute right-2 top-1.5 px-1.5 py-0.5 rounded bg-accent/85 text-white text-[10px]">
                After
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={sliderPos}
                onChange={(e) => setSliderPos(Number(e.target.value))}
                className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                aria-label="Image diff slider"
              />
            </div>
            <div className="flex items-center gap-4 text-[11px] text-inkMuted bg-chrome px-3 py-1 rounded border border-subtle font-mono">
              <span>
                旧: {diff.oldDimensions} · {formatBytes(diff.oldSize)}
              </span>
              <span>→</span>
              <span className="text-ink">
                新: {diff.newDimensions} · {formatBytes(diff.newSize)}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-6 flex-wrap max-w-full">
            {diff.oldImageUrl && (
              <div className="flex flex-col items-center bg-white border border-subtle rounded p-2 shadow-sm">
                <span className="text-[10px] text-inkMuted mb-1">Before</span>
                <img
                  src={diff.oldImageUrl}
                  alt="Before"
                  className="max-h-[175px] max-w-[240px] object-contain"
                />
                <span className="mt-1 text-[10px] text-inkMuted font-mono">
                  {diff.oldDimensions} · {formatBytes(diff.oldSize)}
                </span>
              </div>
            )}
            {diff.newImageUrl && (
              <div className="flex flex-col items-center bg-white border border-subtle rounded p-2 shadow-sm">
                <span className="text-[10px] text-[#067D17] font-medium mb-1">
                  Current version
                </span>
                <img
                  src={diff.newImageUrl}
                  alt="Current"
                  className="max-h-[175px] max-w-[240px] object-contain"
                />
                <span className="mt-1 text-[10px] text-ink font-mono">
                  {diff.newDimensions} · {formatBytes(diff.newSize)}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
