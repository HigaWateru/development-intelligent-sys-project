import { Contrast, Layers, RotateCcw, SunMedium, ZoomIn, ZoomOut } from "lucide-react";

interface PacsControlsToolbarProps {
  hasImage: boolean;
  hasHeatmap: boolean;
  showHeatmap: boolean;
  onShowHeatmapChange: (val: boolean) => void;
  opacity: number;
  onOpacityChange: (val: number) => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
  brightness: number;
  onBrightnessChange: (val: number) => void;
  contrast: number;
  onContrastChange: (val: number) => void;
  inverted: boolean;
  onToggleInvert: () => void;
}

export function PacsControlsToolbar({
  hasImage,
  hasHeatmap,
  showHeatmap,
  onShowHeatmapChange,
  opacity,
  onOpacityChange,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetView,
  brightness,
  onBrightnessChange,
  contrast,
  onContrastChange,
  inverted,
  onToggleInvert,
}: PacsControlsToolbarProps) {
  return (
    <div className="space-y-2.5 border-t border-[#252C27] bg-[#181D1A] px-4 py-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-1.5 font-medium text-[#E5EAE6]">
            <input
              type="checkbox"
              checked={showHeatmap}
              onChange={(e) => onShowHeatmapChange(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#4A564D] bg-[#222924] accent-[#8BB888]"
            />
            <Layers className="h-3.5 w-3.5 text-[#B8D4B2]" />
            Vùng nghi ngờ (AI)
          </label>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[#9AA59D]">Độ đậm</span>
            <input
              type="range"
              min={0}
              max={100}
              value={opacity}
              disabled={!showHeatmap || !hasHeatmap}
              onChange={(e) => onOpacityChange(Number(e.target.value))}
              aria-label="Độ đậm vùng nghi ngờ AI"
              className="h-1.5 w-24 cursor-pointer accent-[#9BC095] disabled:opacity-35"
            />
            <span className="w-8 text-right font-mono text-[11px] text-[#D8DFDA] tabular-nums">
              {opacity}%
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!hasImage}
            onClick={onZoomOut}
            title="Thu nhỏ"
            className="rounded-full bg-[#242B26] p-1.5 text-[#CBD3CD] transition hover:bg-[#313B34] hover:text-white disabled:opacity-35"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-[11px] text-[#D8DFDA] tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            disabled={!hasImage}
            onClick={onZoomIn}
            title="Phóng to"
            className="rounded-full bg-[#242B26] p-1.5 text-[#CBD3CD] transition hover:bg-[#313B34] hover:text-white disabled:opacity-35"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!hasImage}
            onClick={onResetView}
            title="Đặt lại góc nhìn & độ sáng/tương phản"
            className="ml-1 inline-flex items-center gap-1 rounded-full bg-[#242B26] px-2.5 py-1 text-[11px] font-medium text-[#CBD3CD] transition hover:bg-[#313B34] hover:text-white disabled:opacity-35"
          >
            <RotateCcw className="h-3 w-3" />
            Đặt lại
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#262E28] pt-2.5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1.5">
            <SunMedium className="h-3.5 w-3.5 text-[#9AA59D]" />
            <span className="text-[11px] text-[#9AA59D]">Sáng</span>
            <input
              type="range"
              min={50}
              max={150}
              value={brightness}
              disabled={!hasImage}
              onChange={(e) => onBrightnessChange(Number(e.target.value))}
              aria-label="Độ sáng"
              className="h-1.5 w-20 cursor-pointer accent-[#C5DEC0] disabled:opacity-35"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <Contrast className="h-3.5 w-3.5 text-[#9AA59D]" />
            <span className="text-[11px] text-[#9AA59D]">Tương phản</span>
            <input
              type="range"
              min={50}
              max={200}
              value={contrast}
              disabled={!hasImage}
              onChange={(e) => onContrastChange(Number(e.target.value))}
              aria-label="Độ tương phản"
              className="h-1.5 w-20 cursor-pointer accent-[#C5DEC0] disabled:opacity-35"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={!hasImage}
          onClick={onToggleInvert}
          className={`rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:opacity-35 ${
            inverted
              ? "bg-[#DCE9D5] text-[#181C19]"
              : "bg-[#242B26] text-[#CBD3CD] ring-1 ring-[#353F38] hover:bg-[#313B34]"
          }`}
        >
          {inverted ? "Đang đảo âm bản" : "Đảo âm bản"}
        </button>
      </div>
    </div>
  );
}
