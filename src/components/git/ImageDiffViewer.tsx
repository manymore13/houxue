import { useCallback, useEffect, useRef, useState } from "react";
import { Columns2, SlidersHorizontal } from "lucide-react";
import type { GitDiffPayload } from "../../types/models";
import {
  ImageCanvasViewport,
  ImageViewer,
  ImageViewerToolbar,
  clampZoom,
  computeFitZoom,
  extractFormatLabel,
  formatDimensions,
  formatImageBytes,
  getCanvasBgClass,
  getNextZoomIn,
  getNextZoomOut,
  nextCanvasBg,
  type ImageCanvasBg,
  type ImageZoomMode,
} from "../common/ImageViewer";

function StatusBanner({
  status,
  hidden,
  onHide,
}: {
  status: GitDiffPayload["status"];
  hidden: boolean;
  onHide: () => void;
}) {
  if (hidden) return null;

  const isAdded = status === "A" || status === "U";
  const isDeleted = status === "D";

  const bgClass = isAdded
    ? "bg-[#C9EBC9] border-[#B4DFB4]"
    : isDeleted
      ? "bg-[#FADCDC] border-[#EBC0C0]"
      : "bg-[#D9EAFD] border-[#BED8F6]";

  const label = isAdded
    ? "Content added"
    : isDeleted
      ? "Content deleted"
      : "Image modified";

  return (
    <div
      className={`idea-diff-banner h-[26px] px-3 border-b flex items-center justify-between text-[12px] shrink-0 select-none ${bgClass}`}
    >
      <span className="text-[#1D1D1D] font-normal">{label}</span>
      <button
        type="button"
        onClick={onHide}
        className="text-[#2470B3] hover:underline text-[11.5px] font-normal"
      >
        Hide
      </button>
    </div>
  );
}

/** Dual-image diff viewer (Modified images: Side-by-Side & Slider with shared zoom/pan) */
function DualImageDiffViewer({ diff }: { diff: GitDiffPayload }) {
  const [mode, setMode] = useState<"side" | "slider">("side");
  const [sliderPos, setSliderPos] = useState(50);
  const [bannerHidden, setBannerHidden] = useState(false);

  const [zoomMode, setZoomMode] = useState<ImageZoomMode>("smart-fit");
  const [customZoom, setCustomZoom] = useState(1);
  const [showChessboard, setShowChessboard] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [canvasBg, setCanvasBg] = useState<ImageCanvasBg>("white");

  const [oldNat, setOldNat] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [newNat, setNewNat] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [paneViewport, setPaneViewport] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [sliderViewport, setSliderViewport] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);
  const sliderViewportRef = useRef<HTMLDivElement>(null);
  const syncingScrollRef = useRef<"left" | "right" | null>(null);

  useEffect(() => {
    setBannerHidden(false);
    setZoomMode("smart-fit");
    setCustomZoom(1);
    setSliderPos(50);
    setOldNat({ w: 0, h: 0 });
    setNewNat({ w: 0, h: 0 });
  }, [diff.path, diff.oldImageUrl, diff.newImageUrl]);

  // Observe slider viewport size when in slider mode
  useEffect(() => {
    if (mode !== "slider") return;
    const el = sliderViewportRef.current;
    if (!el) return;
    const report = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSliderViewport((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode]);

  const refW = Math.max(oldNat.w, newNat.w);
  const refH = Math.max(oldNat.h, newNat.h);
  const activeVp = mode === "slider" ? sliderViewport : paneViewport;
  const fitZoom = computeFitZoom(activeVp.w, activeVp.h, refW, refH);
  const effectiveZoom =
    zoomMode === "fit"
      ? fitZoom
      : zoomMode === "smart-fit"
        ? Math.min(1, fitZoom)
        : zoomMode === "actual"
          ? 1
          : customZoom;

  const isAtFit =
    zoomMode === "fit" || (zoomMode === "smart-fit" && fitZoom <= 1.001) || Math.abs(effectiveZoom - fitZoom) < 0.005;

  const handleZoomIn = useCallback(() => {
    setZoomMode("custom");
    setCustomZoom(getNextZoomIn(effectiveZoom));
  }, [effectiveZoom]);

  const handleZoomOut = useCallback(() => {
    setZoomMode("custom");
    setCustomZoom(getNextZoomOut(effectiveZoom));
  }, [effectiveZoom]);

  const handleActualSize = useCallback(() => {
    setZoomMode("actual");
    setCustomZoom(1);
  }, []);

  const handleFitToWindow = useCallback(() => {
    setZoomMode("fit");
  }, []);

  const handleSelectZoom = useCallback((z: number) => {
    if (Math.abs(z - 1) < 0.001) {
      setZoomMode("actual");
      setCustomZoom(1);
    } else {
      setZoomMode("custom");
      setCustomZoom(clampZoom(z));
    }
  }, []);

  const handleWheelZoom = useCallback(
    (deltaY: number) => {
      setZoomMode("custom");
      setCustomZoom((prev) => {
        const base = zoomMode === "custom" ? prev : effectiveZoom;
        const factor = deltaY < 0 ? 1.15 : 1 / 1.15;
        return clampZoom(base * factor);
      });
    },
    [zoomMode, effectiveZoom],
  );

  // Non-passive Ctrl+Wheel on slider viewport
  useEffect(() => {
    if (mode !== "slider") return;
    const el = sliderViewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      handleWheelZoom(e.deltaY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [mode, handleWheelZoom]);

  const handleDoubleClickToggle = useCallback(() => {
    if (Math.abs(effectiveZoom - 1) < 0.005) {
      setZoomMode("fit");
    } else {
      setZoomMode("actual");
      setCustomZoom(1);
    }
  }, [effectiveZoom]);

  const syncScrollFromLeft = useCallback((scrollLeft: number, scrollTop: number) => {
    if (syncingScrollRef.current === "right") return;
    syncingScrollRef.current = "left";
    if (rightScrollRef.current) {
      rightScrollRef.current.scrollLeft = scrollLeft;
      rightScrollRef.current.scrollTop = scrollTop;
    }
    requestAnimationFrame(() => {
      if (syncingScrollRef.current === "left") syncingScrollRef.current = null;
    });
  }, []);

  const syncScrollFromRight = useCallback((scrollLeft: number, scrollTop: number) => {
    if (syncingScrollRef.current === "left") return;
    syncingScrollRef.current = "right";
    if (leftScrollRef.current) {
      leftScrollRef.current.scrollLeft = scrollLeft;
      leftScrollRef.current.scrollTop = scrollTop;
    }
    requestAnimationFrame(() => {
      if (syncingScrollRef.current === "right") syncingScrollRef.current = null;
    });
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      handleZoomIn();
    } else if (e.key === "-") {
      e.preventDefault();
      handleZoomOut();
    } else if (e.key === "1" || ((e.ctrlKey || e.metaKey) && e.key === "0")) {
      e.preventDefault();
      handleActualSize();
    } else if (e.key === "0" || e.key === "f" || e.key === "F") {
      e.preventDefault();
      handleFitToWindow();
    } else if (e.key === "g" || e.key === "G") {
      e.preventDefault();
      setShowGrid((v) => !v);
    } else if (e.key === "c" || e.key === "C") {
      e.preventDefault();
      setShowChessboard((v) => !v);
    }
  };

  const fmt = extractFormatLabel(diff.path, diff.newDimensions);
  const oldDims = formatDimensions(oldNat.w, oldNat.h);
  const newDims = formatDimensions(newNat.w, newNat.h);
  const oldInfo = [oldDims, formatImageBytes(diff.oldSize)].filter(Boolean).join(" · ");
  const newInfo = [newDims, formatImageBytes(diff.newSize)].filter(Boolean).join(" · ");

  const sliderW = refW > 0 ? Math.max(1, Math.round(refW * effectiveZoom)) : 320;
  const sliderH = refH > 0 ? Math.max(1, Math.round(refH * effectiveZoom)) : 240;
  const gridStep = effectiveZoom >= 4 ? effectiveZoom : Math.max(16, Math.min(48, Math.round(16 * effectiveZoom)));
  const gridLineColor = canvasBg === "dark" ? "rgba(255, 255, 255, 0.22)" : "rgba(100, 100, 100, 0.28)";

  return (
    <div
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="h-full flex flex-col bg-[#FFFFFF] overflow-hidden focus:outline-none"
    >
      <StatusBanner
        status={diff.status}
        hidden={bannerHidden}
        onHide={() => setBannerHidden(true)}
      />

      {/* Path subtitle bar + Side-by-Side / Slider mode switcher */}
      <div className="h-[24px] px-2.5 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between gap-2 text-[11.5px] shrink-0 select-none">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[#000000] font-normal shrink-0">Before / Current</span>
          <span className="text-[#787878] truncate">{diff.path.replace(/\//g, "\\")}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center bg-white border border-[#C4C4C4] rounded-[2px] p-0.5 gap-0.5">
            <button
              type="button"
              onClick={() => setMode("side")}
              className={`px-1.5 py-0 rounded-[2px] flex items-center gap-1 text-[10.5px] leading-[16px] ${
                mode === "side"
                  ? "bg-[#D5D5D5] text-[#000000] font-medium"
                  : "text-[#595959] hover:text-[#000000]"
              }`}
              title="Side-by-side comparison"
            >
              <Columns2 size={11} strokeWidth={1.5} />
              <span>Side-by-Side</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("slider")}
              className={`px-1.5 py-0 rounded-[2px] flex items-center gap-1 text-[10.5px] leading-[16px] ${
                mode === "slider"
                  ? "bg-[#D5D5D5] text-[#000000] font-medium"
                  : "text-[#595959] hover:text-[#000000]"
              }`}
              title="Slider comparison"
            >
              <SlidersHorizontal size={11} strokeWidth={1.5} />
              <span>Slider</span>
            </button>
          </div>
        </div>
      </div>

      {/* Shared IntelliJ Image Toolbar */}
      <ImageViewerToolbar
        zoom={effectiveZoom}
        zoomMode={zoomMode}
        isAtFit={isAtFit}
        showChessboard={showChessboard}
        showGrid={showGrid}
        canvasBg={canvasBg}
        onToggleChessboard={() => setShowChessboard((v) => !v)}
        onToggleGrid={() => setShowGrid((v) => !v)}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onActualSize={handleActualSize}
        onFitToWindow={handleFitToWindow}
        onSelectZoom={handleSelectZoom}
        onCycleCanvasBg={() => setCanvasBg((v) => nextCanvasBg(v))}
        metadataText={fmt}
      />

      {mode === "side" ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <ImageCanvasViewport
            src={diff.oldImageUrl!}
            alt="Before"
            zoom={effectiveZoom}
            showChessboard={showChessboard}
            showGrid={showGrid}
            canvasBg={canvasBg}
            scrollRef={leftScrollRef}
            onScrollSync={syncScrollFromLeft}
            onNaturalSize={(w, h) =>
              setOldNat((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
            }
            onViewportResize={(w, h) =>
              setPaneViewport((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
            }
            onWheelZoom={handleWheelZoom}
            onDoubleClickToggle={handleDoubleClickToggle}
            paneHeader={
              <div className="h-[22px] px-2 bg-[#F7F7F7] border-b border-[#D1D1D1] flex items-center justify-between gap-2 text-[11px] shrink-0 select-none overflow-hidden whitespace-nowrap">
                <span className="font-medium text-[#595959] shrink-0">Before (HEAD)</span>
                {oldInfo && <span className="text-[#787878] tabular-nums truncate min-w-0">{oldInfo}</span>}
              </div>
            }
          />
          <div className="w-[1px] bg-[#D1D1D1] shrink-0" />
          <ImageCanvasViewport
            src={diff.newImageUrl!}
            alt="Current version"
            zoom={effectiveZoom}
            showChessboard={showChessboard}
            showGrid={showGrid}
            canvasBg={canvasBg}
            scrollRef={rightScrollRef}
            onScrollSync={syncScrollFromRight}
            onNaturalSize={(w, h) =>
              setNewNat((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
            }
            onWheelZoom={handleWheelZoom}
            onDoubleClickToggle={handleDoubleClickToggle}
            paneHeader={
              <div className="h-[22px] px-2 bg-[#F7F7F7] border-b border-[#D1D1D1] flex items-center justify-between gap-2 text-[11px] shrink-0 select-none overflow-hidden whitespace-nowrap">
                <span className="font-medium text-[#067D17] shrink-0">Current version</span>
                {newInfo && <span className="text-[#595959] tabular-nums truncate min-w-0">{newInfo}</span>}
              </div>
            }
          />
        </div>
      ) : (
        <div
          ref={sliderViewportRef}
          onDoubleClick={handleDoubleClickToggle}
          className={`flex-1 min-h-0 overflow-auto relative select-none ${getCanvasBgClass(canvasBg)}`}
        >
          <div className="min-w-full min-h-full w-fit h-fit flex flex-col items-center justify-center p-4 gap-2">
            <div
              style={{ width: `${sliderW}px`, height: `${sliderH}px` }}
              className={`relative shrink-0 overflow-hidden ${
                showChessboard ? "checkerboard-bg" : ""
              } ${
                canvasBg === "dark"
                  ? "ring-1 ring-white/15 shadow-sm"
                  : "ring-1 ring-[#D1D1D1] shadow-[0_1px_4px_rgba(0,0,0,0.06)]"
              }`}
            >
              {/* After image (base) */}
              <img
                src={diff.newImageUrl}
                alt="After"
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  setNewNat({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
                }}
                style={{
                  width: `${sliderW}px`,
                  height: `${sliderH}px`,
                  imageRendering: effectiveZoom >= 2 ? "pixelated" : "auto",
                }}
                className="absolute inset-0 object-contain pointer-events-none"
              />
              {/* Before image (clipped left side) */}
              <div
                style={{ width: `${sliderPos}%` }}
                className="absolute inset-y-0 left-0 overflow-hidden border-r-2 border-[#2675BF]"
              >
                <img
                  src={diff.oldImageUrl}
                  alt="Before"
                  draggable={false}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    setOldNat({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
                  }}
                  style={{
                    width: `${sliderW}px`,
                    height: `${sliderH}px`,
                    maxWidth: "none",
                    imageRendering: effectiveZoom >= 2 ? "pixelated" : "auto",
                  }}
                  className="object-contain pointer-events-none"
                />
              </div>

              {showGrid && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    backgroundImage: `linear-gradient(to right, ${gridLineColor} 1px, transparent 1px), linear-gradient(to bottom, ${gridLineColor} 1px, transparent 1px)`,
                    backgroundSize: `${gridStep}px ${gridStep}px`,
                  }}
                />
              )}

              <span className="absolute left-2 top-2 px-1.5 py-0.5 rounded-[2px] bg-black/60 text-white text-[10px] pointer-events-none">
                Before
              </span>
              <span className="absolute right-2 top-2 px-1.5 py-0.5 rounded-[2px] bg-[#2675BF]/90 text-white text-[10px] pointer-events-none">
                Current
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

            {(oldInfo || newInfo) && (
              <div className="flex items-center gap-2 text-[11px] text-[#595959] bg-[#F2F2F2] px-2.5 py-0.5 rounded-[2px] border border-[#D1D1D1] tabular-nums whitespace-nowrap max-w-full overflow-hidden">
                <span className="truncate">Before: {oldInfo || "—"}</span>
                <span className="shrink-0">→</span>
                <span className="text-[#000000] truncate">Current: {newInfo || "—"}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ImageDiffViewer({ diff }: { diff: GitDiffPayload }) {
  const [bannerHidden, setBannerHidden] = useState(false);

  useEffect(() => {
    setBannerHidden(false);
  }, [diff.path, diff.status]);

  const hasBoth = Boolean(diff.oldImageUrl && diff.newImageUrl);
  if (hasBoth) {
    return <DualImageDiffViewer diff={diff} />;
  }

  const isDeleted = !diff.newImageUrl && Boolean(diff.oldImageUrl);
  const activeUrl = isDeleted ? diff.oldImageUrl : diff.newImageUrl;
  const activeSize = isDeleted ? diff.oldSize : diff.newSize;
  const activeFormatFallback = isDeleted ? diff.oldDimensions : diff.newDimensions;
  const versionLabel = isDeleted ? "HEAD (deleted)" : "Current version";

  return (
    <div className="h-full flex flex-col bg-[#FFFFFF] overflow-hidden">
      <StatusBanner
        status={diff.status}
        hidden={bannerHidden}
        onHide={() => setBannerHidden(true)}
      />

      {/* Version + file path bar (matches IntelliJ IDEA Classic Diff header) */}
      <div className="h-[22px] px-2.5 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center gap-1.5 text-[11.5px] shrink-0 select-none">
        <span className="text-[#000000] font-normal shrink-0">{versionLabel}</span>
        <span className="text-[#787878] truncate">{diff.path.replace(/\//g, "\\")}</span>
      </div>

      {activeUrl ? (
        <ImageViewer
          src={activeUrl}
          alt={diff.path}
          filePath={diff.path}
          fileSize={activeSize}
          formatFallback={activeFormatFallback}
        />
      ) : (
        <div className="flex-1 flex items-center justify-center text-[12px] text-[#787878] bg-[#FFFFFF]">
          No image preview available
        </div>
      )}
    </div>
  );
}
