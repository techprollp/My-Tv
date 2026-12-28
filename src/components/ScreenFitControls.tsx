import React from 'react';
import { Maximize2, RotateCw, RotateCcw, SlidersHorizontal, X } from 'lucide-react';

export type ScreenFitMode = 'contain' | 'cover' | 'fill' | 'zoom125' | 'zoom150';
export type ScreenAspectRatio = 'auto' | '16/9' | '4/3' | '21/9' | '9/16';

export interface ScreenAdjustState {
  fitMode: ScreenFitMode;
  aspectRatio: ScreenAspectRatio;
  brightness: number; // 50 - 150
  contrast: number; // 50 - 150
  saturation: number; // 0 - 200
  rotation: 0 | 90 | 180 | 270;
}

export const DEFAULT_SCREEN_ADJUST: ScreenAdjustState = {
  fitMode: 'contain',
  aspectRatio: 'auto',
  brightness: 100,
  contrast: 100,
  saturation: 100,
  rotation: 0,
};

export const SCREEN_FIT_OPTIONS: { id: ScreenFitMode; label: string; short: string }[] = [
  { id: 'contain', label: 'Fit (Original)', short: 'Fit' },
  { id: 'cover', label: 'Fill Screen', short: 'Fill' },
  { id: 'fill', label: 'Stretch', short: 'Stretch' },
  { id: 'zoom125', label: 'Zoom 125%', short: '125%' },
  { id: 'zoom150', label: 'Zoom 150%', short: '150%' },
];

export const ASPECT_RATIO_OPTIONS: { id: ScreenAspectRatio; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: '16/9', label: '16:9' },
  { id: '4/3', label: '4:3' },
  { id: '21/9', label: '21:9' },
  { id: '9/16', label: '9:16' },
];

export function isScreenAdjustModified(state: ScreenAdjustState): boolean {
  return (
    state.fitMode !== 'contain' ||
    state.aspectRatio !== 'auto' ||
    state.brightness !== 100 ||
    state.contrast !== 100 ||
    state.saturation !== 100 ||
    state.rotation !== 0
  );
}

export function cycleFitMode(current: ScreenFitMode): ScreenFitMode {
  const idx = SCREEN_FIT_OPTIONS.findIndex((o) => o.id === current);
  return SCREEN_FIT_OPTIONS[(idx + 1) % SCREEN_FIT_OPTIONS.length].id;
}

export function getFitModeLabel(mode: ScreenFitMode): string {
  return SCREEN_FIT_OPTIONS.find((o) => o.id === mode)?.short ?? 'Fit';
}

export function getContainerAspectClass(aspectRatio: ScreenAspectRatio, isFullscreen: boolean): string {
  if (isFullscreen) return 'w-full h-full';
  switch (aspectRatio) {
    case '4/3':
      return 'aspect-[4/3]';
    case '21/9':
      return 'aspect-[21/9]';
    case '9/16':
      return 'aspect-[9/16] max-h-[76vh] mx-auto';
    case '16/9':
    case 'auto':
    default:
      return 'aspect-video';
  }
}

export function getVideoObjectFitClass(fitMode: ScreenFitMode): string {
  switch (fitMode) {
    case 'cover':
      return 'object-cover';
    case 'fill':
      return 'object-fill';
    case 'contain':
    case 'zoom125':
    case 'zoom150':
    default:
      return 'object-contain';
  }
}

export function getMediaTransformAndFilter(
  state: ScreenAdjustState,
  isIframe: boolean
): React.CSSProperties {
  let scaleX = 1;
  let scaleY = 1;

  if (state.fitMode === 'zoom125') {
    scaleX = 1.25;
    scaleY = 1.25;
  } else if (state.fitMode === 'zoom150') {
    scaleX = 1.5;
    scaleY = 1.5;
  } else if (isIframe && state.fitMode === 'cover') {
    scaleX = 1.18;
    scaleY = 1.18;
  } else if (isIframe && state.fitMode === 'fill') {
    scaleX = 1.25;
    scaleY = 1.0;
  }

  const transforms: string[] = [];
  if (state.rotation !== 0) {
    transforms.push(`rotate(${state.rotation}deg)`);
  }
  if (scaleX !== 1 || scaleY !== 1) {
    transforms.push(scaleX === scaleY ? `scale(${scaleX})` : `scale(${scaleX}, ${scaleY})`);
  }

  const filters: string[] = [];
  if (state.brightness !== 100) filters.push(`brightness(${state.brightness}%)`);
  if (state.contrast !== 100) filters.push(`contrast(${state.contrast}%)`);
  if (state.saturation !== 100) filters.push(`saturate(${state.saturation}%)`);

  return {
    transform: transforms.length > 0 ? transforms.join(' ') : undefined,
    filter: filters.length > 0 ? filters.join(' ') : undefined,
    transformOrigin: 'center center',
    transition: 'transform 180ms ease, filter 120ms ease',
  };
}

interface ScreenAdjustPopoverProps {
  state: ScreenAdjustState;
  onChange: (next: ScreenAdjustState) => void;
  onClose: () => void;
  placement?: 'up' | 'down';
}

export function ScreenAdjustPopover({
  state,
  onChange,
  onClose,
  placement = 'up',
}: ScreenAdjustPopoverProps) {
  const modified = isScreenAdjustModified(state);

  const rotateNext = () => {
    const next = ((state.rotation + 90) % 360) as 0 | 90 | 180 | 270;
    onChange({ ...state, rotation: next });
  };

  return (
    <div
      className={`absolute right-0 ${
        placement === 'up' ? 'bottom-11' : 'top-11'
      } w-72 sm:w-80 bg-[#14161b]/96 backdrop-blur-xl border border-white/12 rounded-xl shadow-2xl p-4 z-40 space-y-3.5 text-left`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#f4f5f7]">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#e5484d]" />
          Screen Fit &amp; Adjustments
        </div>
        <div className="flex items-center gap-1.5">
          {modified && (
            <button
              type="button"
              onClick={() => onChange(DEFAULT_SCREEN_ADJUST)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#e5484d] hover:bg-white/[0.08] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close screen adjustments"
            className="p-1 text-[#9ea3ae] hover:text-white rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Screen Fit Modes */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-[#9ea3ae]">
          <span className="inline-flex items-center gap-1 font-medium uppercase tracking-wider">
            <Maximize2 className="w-3 h-3" />
            Screen Fit
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {SCREEN_FIT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange({ ...state, fitMode: opt.id })}
              className={`px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                state.fitMode === opt.id
                  ? 'bg-[#e5484d] text-white'
                  : 'bg-white/[0.06] text-[#d6d9e0] hover:bg-white/[0.12]'
              }`}
            >
              {opt.short}
            </button>
          ))}
          <button
            type="button"
            onClick={rotateNext}
            className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              state.rotation !== 0
                ? 'bg-[#e5484d]/25 text-[#ffd5d6] border border-[#e5484d]/40'
                : 'bg-white/[0.06] text-[#d6d9e0] hover:bg-white/[0.12]'
            }`}
            title="Rotate video 90 degrees"
          >
            <RotateCw className="w-3 h-3" />
            {state.rotation}°
          </button>
        </div>
      </div>

      {/* Aspect Ratio */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium uppercase tracking-wider text-[#9ea3ae]">
          Aspect Ratio
        </p>
        <div className="grid grid-cols-5 gap-1">
          {ASPECT_RATIO_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange({ ...state, aspectRatio: opt.id })}
              className={`px-1.5 py-1.5 rounded-md text-[11px] font-mono tabular-nums transition-colors cursor-pointer ${
                state.aspectRatio === opt.id
                  ? 'bg-[#e5484d] text-white'
                  : 'bg-white/[0.06] text-[#d6d9e0] hover:bg-white/[0.12]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Picture Adjustments */}
      <div className="space-y-2.5 pt-1 border-t border-white/[0.08]">
        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#c7cbd3]">Brightness</span>
            <span className="font-mono tabular-nums text-[#9ea3ae]">{state.brightness}%</span>
          </div>
          <input
            type="range"
            min={50}
            max={150}
            step={5}
            value={state.brightness}
            onChange={(e) => onChange({ ...state, brightness: Number(e.target.value) })}
            className="w-full h-1.5 accent-[#e5484d] cursor-pointer"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#c7cbd3]">Contrast</span>
            <span className="font-mono tabular-nums text-[#9ea3ae]">{state.contrast}%</span>
          </div>
          <input
            type="range"
            min={50}
            max={150}
            step={5}
            value={state.contrast}
            onChange={(e) => onChange({ ...state, contrast: Number(e.target.value) })}
            className="w-full h-1.5 accent-[#e5484d] cursor-pointer"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#c7cbd3]">Saturation</span>
            <span className="font-mono tabular-nums text-[#9ea3ae]">{state.saturation}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={200}
            step={5}
            value={state.saturation}
            onChange={(e) => onChange({ ...state, saturation: Number(e.target.value) })}
            className="w-full h-1.5 accent-[#e5484d] cursor-pointer"
          />
        </label>
      </div>
    </div>
  );
}
