import { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  HardDrive,
  Maximize,
  Maximize2,
  Minimize,
  Play,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { CinemaVideoPlayer } from './CinemaVideoPlayer';
import {
  cycleFitMode,
  getContainerAspectClass,
  getFitModeLabel,
  getMediaTransformAndFilter,
  isScreenAdjustModified,
  ScreenAdjustPopover,
  type ScreenAdjustState,
} from './ScreenFitControls';

type DriveEngine = 'adaptive' | 'direct';

interface DriveDedicatedPlayerProps {
  driveFileId: string;
  title: string;
  originalUrl: string;
  posterUrl?: string;
  maxQuality?: string;
  isPublicShared?: boolean;
  autoTryDirect?: boolean;
  screenAdjust: ScreenAdjustState;
  onScreenAdjustChange: (next: ScreenAdjustState) => void;
  onDurationDetected?: (seconds: number) => void;
  onNotify?: (type: 'success' | 'error' | 'info', text: string) => void;
}

type WebkitDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type WebkitDivElement = HTMLDivElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function DriveDedicatedPlayer({
  driveFileId,
  title,
  originalUrl,
  posterUrl,
  maxQuality,
  isPublicShared,
  autoTryDirect = true,
  screenAdjust,
  onScreenAdjustChange,
  onDurationDetected,
  onNotify,
}: DriveDedicatedPlayerProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const preferDirect = autoTryDirect && isPublicShared !== false;

  const [engine, setEngine] = useState<DriveEngine>(preferDirect ? 'direct' : 'adaptive');
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [isNativeFs, setIsNativeFs] = useState(false);
  const [isPseudoFs, setIsPseudoFs] = useState(false);
  const [fallbackUsed, setFallbackUsed] = useState(false);

  const isFullscreen = isNativeFs || isPseudoFs;

  const safeId = encodeURIComponent(driveFileId);
  const adaptiveUrl = `https://drive.google.com/file/d/${safeId}/preview`;
  const directStreamUrl = `https://drive.usercontent.google.com/download?id=${safeId}&export=download&confirm=t`;

  useEffect(() => {
    setEngine(preferDirect ? 'direct' : 'adaptive');
    setIframeLoaded(false);
    setIframeKey((k) => k + 1);
    setAdjustOpen(false);
    setFallbackUsed(false);
  }, [driveFileId, preferDirect]);

  useEffect(() => {
    const doc = document as WebkitDocument;
    const onFs = () => {
      const active =
        document.fullscreenElement === wrapperRef.current ||
        doc.webkitFullscreenElement === wrapperRef.current;
      setIsNativeFs(active);
      if (!active) setIsPseudoFs(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isPseudoFs) setIsPseudoFs(false);
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs as EventListener);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs as EventListener);
      document.removeEventListener('keydown', onEsc);
    };
  }, [isPseudoFs]);

  useEffect(() => {
    if (!isPseudoFs) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isPseudoFs]);

  const toggleFullscreen = () => {
    const el = wrapperRef.current as WebkitDivElement | null;
    const doc = document as WebkitDocument;
    if (!el) return;

    if (document.fullscreenElement === el || doc.webkitFullscreenElement === el) {
      if (document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      } else {
        void doc.webkitExitFullscreen?.();
      }
      return;
    }

    if (isPseudoFs) {
      setIsPseudoFs(false);
      return;
    }

    const attempt = el.requestFullscreen
      ? el.requestFullscreen()
      : el.webkitRequestFullscreen
      ? Promise.resolve(el.webkitRequestFullscreen())
      : null;

    if (attempt) {
      attempt.catch(() => setIsPseudoFs(true));
    } else {
      setIsPseudoFs(true);
    }
  };

  const handleEngineSwitch = (next: DriveEngine) => {
    setEngine(next);
    setAdjustOpen(false);
    if (next === 'adaptive') {
      setIframeLoaded(false);
      setIframeKey((k) => k + 1);
    } else {
      setFallbackUsed(false);
      onNotify?.(
        'info',
        'Direct Stream active: use -10s / +10s, volume slider, screen fit, and fullscreen controls.'
      );
    }
  };

  const handleAutoFallback = () => {
    setFallbackUsed(true);
    setEngine('adaptive');
    setIframeLoaded(false);
    setIframeKey((k) => k + 1);
    onNotify?.(
      'info',
      'Switched to Drive Adaptive player for smooth playback on this device.'
    );
  };

  const handleReloadAdaptive = () => {
    setIframeLoaded(false);
    setIframeKey((k) => k + 1);
  };

  return (
    <div className="space-y-2.5 w-full max-w-full">
      {/* Main Video Stage */}
      <div
        ref={wrapperRef}
        className={`${
          isPseudoFs
            ? 'fixed inset-0 z-[100] w-screen h-[100dvh] rounded-none border-0'
            : `relative w-full ${getContainerAspectClass(
                screenAdjust.aspectRatio,
                isFullscreen
              )} max-h-[82dvh] rounded-xl border border-white/[0.08]`
        } bg-black overflow-hidden shadow-2xl`}
      >
        {engine === 'direct' ? (
          <CinemaVideoPlayer
            src={directStreamUrl}
            mimeType="video/mp4"
            poster={posterUrl}
            title={title}
            originalUrl={originalUrl}
            screenAdjust={screenAdjust}
            onScreenAdjustChange={onScreenAdjustChange}
            onDurationDetected={onDurationDetected}
            onSwitchToEmbed={() => handleEngineSwitch('adaptive')}
            onAutoFallback={!fallbackUsed ? handleAutoFallback : undefined}
          />
        ) : (
          <div className="relative w-full h-full bg-black overflow-hidden">
            {/* Subtle loading shimmer while Google Drive initializes its adaptive player */}
            {!iframeLoaded && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#0c0d10]">
                {posterUrl && (
                  <img
                    src={posterUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover opacity-25"
                  />
                )}
                <div className="absolute inset-0 skeleton-shimmer opacity-60" />
                <div className="relative z-10 flex flex-col items-center gap-2.5 px-4 text-center">
                  <div className="w-12 h-12 rounded-full bg-black/70 border border-white/15 flex items-center justify-center">
                    <HardDrive className="w-5 h-5 text-[#e5484d] animate-pulse" />
                  </div>
                  <p className="text-xs font-medium text-[#f4f5f7]">
                    Loading Google Drive player…
                  </p>
                  <p className="text-[11px] text-[#9ea3ae]">
                    {maxQuality ? `Adaptive up to ${maxQuality}` : 'Adaptive HD streaming'}
                  </p>
                </div>
              </div>
            )}

            <iframe
              key={`${driveFileId}-${iframeKey}`}
              src={adaptiveUrl}
              title={title}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="no-referrer-when-downgrade"
              onLoad={() => setIframeLoaded(true)}
              style={getMediaTransformAndFilter(screenAdjust, true)}
              className={`w-full h-full border-0 transition-opacity duration-300 ${
                iframeLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          </div>
        )}

        {/* Fullscreen overlay controls for Adaptive mode */}
        {isFullscreen && engine === 'adaptive' && (
          <div className="fixed top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] z-[110] flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onScreenAdjustChange({
                  ...screenAdjust,
                  fitMode: cycleFitMode(screenAdjust.fitMode),
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-black/75 hover:bg-black/90 text-white text-xs font-medium border border-white/15 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              {getFitModeLabel(screenAdjust.fitMode)}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Exit fullscreen"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-black/75 hover:bg-black/90 text-white text-xs font-medium border border-white/15 cursor-pointer"
            >
              <Minimize className="w-4 h-4" />
              Exit
            </button>
          </div>
        )}
      </div>

      {/* Dedicated Drive Player Control Bar (responsive across phone / tablet / desktop) */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 bg-[#14161b] border border-white/[0.08] rounded-xl px-2.5 sm:px-3 py-2">
        {/* Engine Switcher */}
        <div className="grid grid-cols-2 sm:flex items-center gap-1 bg-[#0c0d10] border border-white/[0.06] rounded-lg p-0.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => handleEngineSwitch('direct')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              engine === 'direct'
                ? 'bg-[#e5484d] text-white'
                : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
            }`}
            title="Full dedicated player with -10s/+10s seek, volume slider, screen fit, speed & fullscreen"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            Direct Player
          </button>
          <button
            type="button"
            onClick={() => handleEngineSwitch('adaptive')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              engine === 'adaptive'
                ? 'bg-[#e5484d] text-white'
                : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
            }`}
            title="Official Google Drive adaptive streaming (HD–360p)"
          >
            <HardDrive className="w-3.5 h-3.5 shrink-0" />
            Drive Adaptive
          </button>
        </div>

        {/* Right Quick Controls */}
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {engine === 'adaptive' && (
            <button
              type="button"
              onClick={handleReloadAdaptive}
              title="Reload Drive player"
              className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-[#d6d9e0] rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reload</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onScreenAdjustChange({
                ...screenAdjust,
                fitMode: cycleFitMode(screenAdjust.fitMode),
              })
            }
            title="Cycle screen fit (Fit / Fill / Stretch / 125% / 150%)"
            className={`inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer border ${
              screenAdjust.fitMode !== 'contain'
                ? 'bg-[#e5484d]/20 border-[#e5484d]/45 text-white'
                : 'bg-[#1b1e25] hover:bg-[#272b35] border-white/[0.08] text-[#f4f5f7]'
            }`}
          >
            <Maximize2 className="w-3.5 h-3.5" />
            {getFitModeLabel(screenAdjust.fitMode)}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setAdjustOpen((p) => !p)}
              aria-expanded={adjustOpen}
              className={`inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer border ${
                adjustOpen || isScreenAdjustModified(screenAdjust)
                  ? 'bg-[#e5484d]/20 border-[#e5484d]/45 text-white'
                  : 'bg-[#1b1e25] hover:bg-[#272b35] border-white/[0.08] text-[#f4f5f7]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Screen
            </button>
            {adjustOpen && (
              <ScreenAdjustPopover
                state={screenAdjust}
                onChange={onScreenAdjustChange}
                onClose={() => setAdjustOpen(false)}
                placement="down"
              />
            )}
          </div>

          {engine === 'adaptive' && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Fullscreen with screen fit & picture adjustments"
              className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize className="w-3.5 h-3.5" />
              ) : (
                <Maximize className="w-3.5 h-3.5" />
              )}
              Full
            </button>
          )}

          <a
            href={originalUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-[#d6d9e0] hover:text-white rounded-lg transition-colors whitespace-nowrap"
            title="Open original file in Google Drive"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Drive</span>
          </a>
        </div>
      </div>

      {/* Subtle device tip when using Direct Player */}
      <p className="text-[11px] text-[#6c727f] px-1">
        {engine === 'direct'
          ? 'Double-tap left/right to rewind or forward 10s. Tap speaker for volume. If a video stalls on your device, switch to Drive Adaptive.'
          : fallbackUsed
          ? 'Using Drive Adaptive player automatically for smooth playback on this device. Tap Direct Player to retry custom controls.'
          : 'Drive Adaptive streams HD–360p directly from Google Drive. Switch to Direct Player for -10s/+10s seek, volume slider & speed controls.'}
      </p>
    </div>
  );
}
