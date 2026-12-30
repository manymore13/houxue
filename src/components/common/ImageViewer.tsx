import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  Copy,
  FolderOpen,
  Grid3X3,
  Maximize2,
  Palette,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useT } from "../../i18n";
import { backend } from "../../services/backend";
import { openContextMenu, type ContextMenuItem } from "../../stores/contextMenuStore";
import { useUiStore } from "../../stores/uiStore";
import {
  IdeaActualSizeIcon,
  IdeaCanvasBgIcon,
  IdeaChessboardIcon,
  IdeaFitToWindowIcon,
  IdeaGridIcon,
  IdeaZoomInIcon,
  IdeaZoomOutIcon,
} from "../icons/IdeaIcons";

export type ImageZoomMode = "smart-fit" | "fit" | "actual" | "custom";
export type ImageCanvasBg = "white" | "light" | "dark";

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 32;

export const ZOOM_STEPS = [
  0.05, 0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32,
];

const ZOOM_PRESETS = [
  { label: "25%", value: 0.25 },
  { label: "50%", value: 0.5 },
  { label: "75%", value: 0.75 },
  { label: "100% (1:1)", value: 1 },
  { label: "150%", value: 1.5 },
  { label: "200%", value: 2 },
  { label: "400%", value: 4 },
  { label: "800%", value: 8 },
];

export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

export function getNextZoomIn(current: number): number {
  const next = ZOOM_STEPS.find((step) => step > current * 1.02);
  return next ?? MAX_ZOOM;
}

export function getNextZoomOut(current: number): number {
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
    if (ZOOM_STEPS[i] < current * 0.98) {
      return ZOOM_STEPS[i];
    }
  }
  return MIN_ZOOM;
}

export function computeFitZoom(
  viewportW: number,
  viewportH: number,
  naturalW: number,
  naturalH: number,
  padding = 28,
): number {
  if (viewportW <= 0 || viewportH <= 0 || naturalW <= 0 || naturalH <= 0) {
    return 1;
  }
  const availW = Math.max(32, viewportW - padding * 2);
  const availH = Math.max(32, viewportH - padding * 2);
  return clampZoom(Math.min(availW / naturalW, availH / naturalH));
}

export function formatImageBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractFormatLabel(pathOrName?: string, fallback?: string): string {
  if (pathOrName) {
    const ext = pathOrName.split(".").pop()?.trim().toUpperCase();
    if (ext && ext.length <= 5 && /^[A-Z0-9]+$/.test(ext)) {
      return ext;
    }
  }
  return fallback || "IMG";
}

export function formatDimensions(w?: number, h?: number): string {
  if (!w || !h) return "";
  return `${w.toLocaleString()}×${h.toLocaleString()}`;
}

export function getCanvasBgClass(bg: ImageCanvasBg): string {
  if (bg === "dark") return "bg-[#2B2D30]";
  if (bg === "light") return "bg-[#F2F2F2]";
  return "bg-[#FFFFFF]";
}

export function nextCanvasBg(bg: ImageCanvasBg): ImageCanvasBg {
  if (bg === "white") return "light";
  if (bg === "light") return "dark";
  return "white";
}

export function canvasBgLabel(bg: ImageCanvasBg): string {
  if (bg === "white") return "Background: White";
  if (bg === "light") return "Background: Light Gray";
  return "Background: Dark";
}

export interface ImageViewerToolbarProps {
  zoom: number;
  zoomMode: ImageZoomMode;
  isAtFit: boolean;
  showChessboard: boolean;
  showGrid: boolean;
  canvasBg: ImageCanvasBg;
  onToggleChessboard: () => void;
  onToggleGrid: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onActualSize: () => void;
  onFitToWindow: () => void;
  onSelectZoom: (zoom: number) => void;
  onCycleCanvasBg: () => void;
  metadataText?: string;
  extraLeft?: React.ReactNode;
  extraRight?: React.ReactNode;
}

export function ImageViewerToolbar({
  zoom,
  isAtFit,
  showChessboard,
  showGrid,
  canvasBg,
  onToggleChessboard,
  onToggleGrid,
  onZoomIn,
  onZoomOut,
  onActualSize,
  onFitToWindow,
  onSelectZoom,
  onCycleCanvasBg,
  metadataText,
  extraLeft,
  extraRight,
}: ImageViewerToolbarProps) {
  const t = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ left: number; top?: number; bottom?: number }>({
    left: 0,
    top: 0,
  });
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const menuPopupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuBtnRef.current?.contains(target) ||
        menuPopupRef.current?.contains(target)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
      }
    };
    const onWindowChange = () => setMenuOpen(false);
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onWindowChange);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onWindowChange);
    };
  }, [menuOpen]);

  const toggleMenu = () => {
    setMenuOpen((prev) => {
      const next = !prev;
      if (next && menuBtnRef.current) {
        const rect = menuBtnRef.current.getBoundingClientRect();
        const menuHeight = 240;
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        const left = Math.min(rect.left, Math.max(8, window.innerWidth - 140));
        if (spaceBelow < menuHeight && spaceAbove > spaceBelow) {
          setMenuPos({ left, bottom: window.innerHeight - rect.top + 2 });
        } else {
          setMenuPos({ left, top: rect.bottom + 2 });
        }
      }
      return next;
    });
  };

  const isActual = Math.abs(zoom - 1) < 0.005;
  const canZoomIn = zoom < MAX_ZOOM - 0.001;
  const canZoomOut = zoom > MIN_ZOOM + 0.001;
  const zoomPercent = Math.round(zoom * 100);

  return (
    <div className="h-[26px] px-2 bg-[#F2F2F2] border-b border-[#D1D1D1] flex items-center justify-between gap-2 text-[11px] shrink-0 select-none">
      <div className="flex items-center gap-0.5 shrink-0">
        {/* Show Transparency Chessboard */}
        <button
          type="button"
          onClick={onToggleChessboard}
          className={`w-[22px] h-[20px] shrink-0 rounded-[2px] flex items-center justify-center transition-colors ${
            showChessboard ? "bg-[#D5D5D5] border border-[#BFBFBF]" : "hover:bg-[#DFDFDF]"
          }`}
          title={t("image.showChessboard") + " (C)"}
          aria-pressed={showChessboard}
        >
          <IdeaChessboardIcon size={14} />
        </button>

        {/* Show Grid */}
        <button
          type="button"
          onClick={onToggleGrid}
          className={`w-[22px] h-[20px] shrink-0 rounded-[2px] flex items-center justify-center transition-colors ${
            showGrid ? "bg-[#D5D5D5] border border-[#BFBFBF]" : "hover:bg-[#DFDFDF]"
          }`}
          title={t("image.showGrid") + " (G)"}
          aria-pressed={showGrid}
        >
          <IdeaGridIcon size={14} />
        </button>

        <div className="w-[1px] h-[14px] bg-[#D1D1D1] mx-1 shrink-0" />

        {/* Zoom In */}
        <button
          type="button"
          onClick={onZoomIn}
          disabled={!canZoomIn}
          className="w-[22px] h-[20px] shrink-0 rounded-[2px] flex items-center justify-center hover:bg-[#DFDFDF] disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
          title={t("image.zoomIn") + " (+ / Ctrl+Wheel)"}
        >
          <IdeaZoomInIcon size={14} />
        </button>

        {/* Zoom Out */}
        <button
          type="button"
          onClick={onZoomOut}
          disabled={!canZoomOut}
          className="w-[22px] h-[20px] shrink-0 rounded-[2px] flex items-center justify-center hover:bg-[#DFDFDF] disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
          title={t("image.zoomOut") + " (- / Ctrl+Wheel)"}
        >
          <IdeaZoomOutIcon size={14} />
        </button>

        {/* Actual Size 1:1 */}
        <button
          type="button"
          onClick={onActualSize}
          className={`w-[22px] h-[20px] shrink-0 rounded-[2px] flex items-center justify-center transition-colors ${
            isActual ? "bg-[#D5D5D5] border border-[#BFBFBF]" : "hover:bg-[#DFDFDF]"
          }`}
          title={t("image.actualSize") + " (1 / Ctrl+0)"}
          aria-pressed={isActual}
        >
          <IdeaActualSizeIcon size={14} />
        </button>

        {/* Fit Zoom to Window */}
        <button
          type="button"
          onClick={onFitToWindow}
          className={`w-[22px] h-[20px] shrink-0 rounded-[2px] flex items-center justify-center transition-colors ${
            isAtFit ? "bg-[#D5D5D5] border border-[#BFBFBF]" : "hover:bg-[#DFDFDF]"
          }`}
          title={t("image.fitToWindow") + " (F / 0)"}
          aria-pressed={isAtFit}
        >
          <IdeaFitToWindowIcon size={14} />
        </button>

        {/* Compact Zoom % Dropdown */}
        <div className="relative ml-0.5 shrink-0">
          <button
            ref={menuBtnRef}
            type="button"
            onClick={toggleMenu}
            className="h-[20px] px-1.5 rounded-[2px] hover:bg-[#DFDFDF] text-[#1D1D1D] font-mono text-[11px] flex items-center gap-0.5 tabular-nums whitespace-nowrap"
            title="Select Zoom Level"
          >
            <span>{zoomPercent}%</span>
            <ChevronDown size={10} className="text-[#6E6E6E]" />
          </button>

          {menuOpen &&
            createPortal(
              <div
                ref={menuPopupRef}
                style={{
                  left: `${menuPos.left}px`,
                  top: menuPos.top !== undefined ? `${menuPos.top}px` : undefined,
                  bottom: menuPos.bottom !== undefined ? `${menuPos.bottom}px` : undefined,
                }}
                className="fixed z-50 w-[136px] max-h-[260px] overflow-y-auto bg-[#FFFFFF] border border-[#C4C4C4] rounded-[2px] shadow-md py-0.5 text-[11.5px] select-none"
              >
                <button
                  type="button"
                  onClick={() => {
                    onFitToWindow();
                    setMenuOpen(false);
                  }}
                  className={`w-full px-2.5 py-1 text-left flex items-center justify-between hover:bg-[#2675BF] hover:text-[#FFFFFF] ${
                    isAtFit ? "font-semibold text-[#000000]" : "text-[#1D1D1D]"
                  }`}
                >
                  <span>{t("image.fitToWindow")}</span>
                  <span className="text-[10px] opacity-70">F</span>
                </button>
                <div className="my-0.5 h-[1px] bg-[#E5E5E5]" />
                {ZOOM_PRESETS.map((preset) => {
                  const active = Math.abs(zoom - preset.value) < 0.005;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => {
                        onSelectZoom(preset.value);
                        setMenuOpen(false);
                      }}
                      className={`w-full px-2.5 py-1 text-left flex items-center justify-between hover:bg-[#2675BF] hover:text-[#FFFFFF] ${
                        active ? "font-semibold text-[#000000] bg-[#EDF5FC]" : "text-[#1D1D1D]"
                      }`}
                    >
                      <span>{preset.label}</span>
                      {preset.value === 1 && <span className="text-[10px] opacity-70">1</span>}
                    </button>
                  );
                })}
              </div>,
              document.body,
            )}
        </div>

        <div className="w-[1px] h-[14px] bg-[#D1D1D1] mx-1 shrink-0" />

        {/* Canvas Background Toggle */}
        <button
          type="button"
          onClick={onCycleCanvasBg}
          className={`w-[22px] h-[20px] shrink-0 rounded-[2px] flex items-center justify-center transition-colors ${
            canvasBg !== "white" ? "bg-[#D5D5D5] border border-[#BFBFBF]" : "hover:bg-[#DFDFDF]"
          }`}
          title={`${canvasBgLabel(canvasBg)} (click to switch)`}
        >
          <IdeaCanvasBgIcon size={14} />
        </button>

        {extraLeft}
      </div>

      <div className="flex items-center gap-2 min-w-0">
        {extraRight}
        {metadataText && (
          <span className="text-[11px] text-[#595959] font-normal truncate tabular-nums">
            {metadataText}
          </span>
        )}
      </div>
    </div>
  );
}

export interface ImageCanvasViewportProps {
  src: string;
  alt: string;
  zoom: number;
  showChessboard: boolean;
  showGrid: boolean;
  canvasBg: ImageCanvasBg;
  onNaturalSize?: (w: number, h: number) => void;
  onViewportResize?: (w: number, h: number) => void;
  onWheelZoom?: (deltaY: number, anchorX: number, anchorY: number) => void;
  onDoubleClickToggle?: () => void;
  /** Optional ref to expose scroll container for synchronized side-by-side panning */
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  onScrollSync?: (scrollLeft: number, scrollTop: number) => void;
  /** Optional caption header inside pane */
  paneHeader?: React.ReactNode;
}

export function ImageCanvasViewport({
  src,
  alt,
  zoom,
  showChessboard,
  showGrid,
  canvasBg,
  onNaturalSize,
  onViewportResize,
  onWheelZoom,
  onDoubleClickToggle,
  scrollRef,
  onScrollSync,
  paneHeader,
}: ImageCanvasViewportProps) {
  const internalRef = useRef<HTMLDivElement>(null);
  const viewportRef = scrollRef ?? internalRef;

  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);
  const [pannable, setPannable] = useState(false);
  const prevZoomRef = useRef(zoom);
  const zoomAnchorRef = useRef<{ relX: number; relY: number; clientOffsetX: number; clientOffsetY: number } | null>(
    null,
  );

  const onViewportResizeRef = useRef(onViewportResize);
  onViewportResizeRef.current = onViewportResize;
  const onWheelZoomRef = useRef(onWheelZoom);
  onWheelZoomRef.current = onWheelZoom;

  // Reset natural size when src changes
  useEffect(() => {
    setNaturalSize({ w: 0, h: 0 });
  }, [src]);

  // Observe viewport size for Fit Zoom to Window
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const report = () => {
      onViewportResizeRef.current?.(el.clientWidth, el.clientHeight);
      setPannable(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewportRef]);

  // Re-check pannable and preserve focal point when zoom changes
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const prevZoom = prevZoomRef.current;
    if (prevZoom > 0 && Math.abs(prevZoom - zoom) > 0.0001) {
      const ratio = zoom / prevZoom;
      const anchor = zoomAnchorRef.current;
      if (anchor) {
        el.scrollLeft = Math.max(0, anchor.relX * ratio - anchor.clientOffsetX);
        el.scrollTop = Math.max(0, anchor.relY * ratio - anchor.clientOffsetY);
        zoomAnchorRef.current = null;
      } else {
        const centerX = el.scrollLeft + el.clientWidth / 2;
        const centerY = el.scrollTop + el.clientHeight / 2;
        el.scrollLeft = Math.max(0, centerX * ratio - el.clientWidth / 2);
        el.scrollTop = Math.max(0, centerY * ratio - el.clientHeight / 2);
      }
    }
    prevZoomRef.current = zoom;
    setPannable(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
  }, [zoom, naturalSize, viewportRef]);

  // Non-passive wheel listener so Ctrl+Wheel zooms smoothly without browser page zoom
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (!onWheelZoomRef.current) return;
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const clientOffsetX = e.clientX - rect.left;
      const clientOffsetY = e.clientY - rect.top;
      zoomAnchorRef.current = {
        relX: el.scrollLeft + clientOffsetX,
        relY: el.scrollTop + clientOffsetY,
        clientOffsetX,
        clientOffsetY,
      };
      onWheelZoomRef.current(e.deltaY, clientOffsetX, clientOffsetY);
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [viewportRef]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = viewportRef.current;
    if (!el) return;
    const canScroll = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    if (!canScroll) return;

    e.preventDefault();
    setDragging(true);
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = el.scrollLeft;
    const startTop = el.scrollTop;

    const onMove = (ev: MouseEvent) => {
      el.scrollLeft = startLeft - (ev.clientX - startX);
      el.scrollTop = startTop - (ev.clientY - startY);
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("blur", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("blur", onUp);
  };

  const displayW = naturalSize.w > 0 ? Math.max(1, Math.round(naturalSize.w * zoom)) : undefined;
  const displayH = naturalSize.h > 0 ? Math.max(1, Math.round(naturalSize.h * zoom)) : undefined;

  // Pixel grid when zoomed >= 400%, clean reference grid below 400%
  const gridStep = zoom >= 4 ? zoom : Math.max(16, Math.min(48, Math.round(16 * zoom)));
  const gridLineColor = canvasBg === "dark" ? "rgba(255, 255, 255, 0.22)" : "rgba(100, 100, 100, 0.28)";

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
      {paneHeader}
      <div
        ref={viewportRef}
        onMouseDown={handleMouseDown}
        onDoubleClick={onDoubleClickToggle}
        onScroll={(e) => {
          onScrollSync?.(e.currentTarget.scrollLeft, e.currentTarget.scrollTop);
        }}
        className={`flex-1 min-h-0 overflow-auto relative select-none ${getCanvasBgClass(canvasBg)} ${
          dragging ? "cursor-grabbing" : pannable ? "cursor-grab" : "cursor-default"
        }`}
      >
        <div className="min-w-full min-h-full w-fit h-fit flex items-center justify-center p-4">
          <div
            style={displayW && displayH ? { width: `${displayW}px`, height: `${displayH}px` } : undefined}
            className={`relative shrink-0 ${
              showChessboard ? "checkerboard-bg" : ""
            } ${
              canvasBg === "dark"
                ? "ring-1 ring-white/15 shadow-sm"
                : "ring-1 ring-[#D1D1D1]/80 shadow-[0_1px_4px_rgba(0,0,0,0.06)]"
            }`}
          >
            <img
              src={src}
              alt={alt}
              draggable={false}
              onLoad={(e) => {
                const img = e.currentTarget;
                const w = img.naturalWidth || img.width;
                const h = img.naturalHeight || img.height;
                setNaturalSize({ w, h });
                onNaturalSize?.(w, h);
              }}
              style={{
                width: displayW ? `${displayW}px` : "auto",
                height: displayH ? `${displayH}px` : "auto",
                imageRendering: zoom >= 2 ? "pixelated" : "auto",
              }}
              className="block max-w-none pointer-events-none"
            />
            {showGrid && displayW && displayH && (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none"
                style={{
                  backgroundImage: `linear-gradient(to right, ${gridLineColor} 1px, transparent 1px), linear-gradient(to bottom, ${gridLineColor} 1px, transparent 1px)`,
                  backgroundSize: `${gridStep}px ${gridStep}px`,
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export interface ImageViewerProps {
  src: string;
  alt: string;
  filePath?: string;
  fileSize?: number;
  formatFallback?: string;
  extraToolbarLeft?: React.ReactNode;
  extraToolbarRight?: React.ReactNode;
}

export function ImageViewer({
  src,
  alt,
  filePath,
  fileSize,
  formatFallback,
  extraToolbarLeft,
  extraToolbarRight,
}: ImageViewerProps) {
  const t = useT();
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoomMode, setZoomMode] = useState<ImageZoomMode>("smart-fit");
  const [customZoom, setCustomZoom] = useState(1);
  const [showChessboard, setShowChessboard] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [canvasBg, setCanvasBg] = useState<ImageCanvasBg>("white");

  // Reset to smart-fit when switching to a different image
  useEffect(() => {
    setZoomMode("smart-fit");
    setCustomZoom(1);
    setNaturalSize({ w: 0, h: 0 });
  }, [src]);

  const fitZoom = computeFitZoom(viewportSize.w, viewportSize.h, naturalSize.w, naturalSize.h);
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

  const handleDoubleClickToggle = useCallback(() => {
    if (Math.abs(effectiveZoom - 1) < 0.005) {
      setZoomMode("fit");
    } else {
      setZoomMode("actual");
      setCustomZoom(1);
    }
  }, [effectiveZoom]);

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

  const dims = formatDimensions(naturalSize.w, naturalSize.h);
  const fmt = extractFormatLabel(filePath || alt, formatFallback);
  const sizeStr = formatImageBytes(fileSize);
  const metadataParts = [dims, fmt, sizeStr].filter(Boolean);
  const metadataText = metadataParts.join("  ");

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const items: ContextMenuItem[] = [
      {
        label: t("image.zoomIn"),
        shortcut: "+",
        icon: <ZoomIn size={13} strokeWidth={1.6} />,
        onClick: handleZoomIn,
      },
      {
        label: t("image.zoomOut"),
        shortcut: "-",
        icon: <ZoomOut size={13} strokeWidth={1.6} />,
        onClick: handleZoomOut,
      },
      {
        label: t("image.actualSize"),
        shortcut: "1",
        onClick: handleActualSize,
      },
      {
        label: t("image.fitToWindow"),
        shortcut: "0",
        icon: <Maximize2 size={13} strokeWidth={1.6} />,
        onClick: handleFitToWindow,
      },
      { divider: true },
      {
        label: t("image.showGrid"),
        shortcut: "G",
        icon: <Grid3X3 size={13} strokeWidth={1.6} />,
        checked: showGrid,
        onClick: () => setShowGrid((v) => !v),
      },
      {
        label: t("image.showChessboard"),
        shortcut: "C",
        checked: showChessboard,
        onClick: () => setShowChessboard((v) => !v),
      },
      {
        label: canvasBgLabel(canvasBg),
        icon: <Palette size={13} strokeWidth={1.6} />,
        onClick: () => setCanvasBg((v) => nextCanvasBg(v)),
      },
    ];

    if (filePath) {
      items.push(
        { divider: true },
        {
          label: t("image.copyPath"),
          icon: <Copy size={13} strokeWidth={1.6} />,
          onClick: () => {
            void navigator.clipboard?.writeText(filePath);
            useUiStore.getState().setStatusMessage(t("status.copiedPath", { path: filePath }));
          },
        },
        {
          label: t("image.openExplorer"),
          icon: <FolderOpen size={13} strokeWidth={1.6} />,
          onClick: () => void backend.revealInExplorer(filePath),
        },
      );
    }

    openContextMenu(e.clientX, e.clientY, items);
  };

  return (
    <div
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onContextMenu={handleContextMenu}
      className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden focus:outline-none"
    >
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
        metadataText={metadataText}
        extraLeft={extraToolbarLeft}
        extraRight={extraToolbarRight}
      />

      <ImageCanvasViewport
        src={src}
        alt={alt}
        zoom={effectiveZoom}
        showChessboard={showChessboard}
        showGrid={showGrid}
        canvasBg={canvasBg}
        onNaturalSize={(w, h) =>
          setNaturalSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
        }
        onViewportResize={(w, h) =>
          setViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
        }
        onWheelZoom={handleWheelZoom}
        onDoubleClickToggle={handleDoubleClickToggle}
      />
    </div>
  );
}
