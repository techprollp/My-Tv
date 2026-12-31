import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  Maximize,
  Maximize2,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatDuration } from '../lib/format';
import {
  cycleFitMode,
  DEFAULT_SCREEN_ADJUST,
  getFitModeLabel,
  getMediaTransformAndFilter,
  getVideoObjectFitClass,
  isScreenAdjustModified,
  ScreenAdjustPopover,
  type ScreenAdjustState,
} from './ScreenFitControls';

interface CinemaVideoPlayerProps {
  src: string;
  mimeType?: string;
  poster?: string;
  title: string;
  originalUrl?: string;
  screenAdjust?: ScreenAdjustState;
  onScreenAdjustChange?: (next: ScreenAdjustState) => void;
  onDurationDetected?: (seconds: number) => void;
  onSwitchToEmbed?: () => void;
  onAutoFallback?: () => void;
  autoFallbackTimeoutMs?: number;
  onTryDriveApi?: () => void;
  tryDriveApiLabel?: string;
  downloadUrl?: string;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

type WebkitVideoElement = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
};

type WebkitDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type WebkitDivElement = HTMLDivElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function CinemaVideoPlayer({
  src,
  mimeType,
  poster,
  title,
  originalUrl,
  screenAdjust,
  onScreenAdjustChange,
  onDurationDetected,
  onSwitchToEmbed,
  onAutoFallback,
  autoFallbackTimeoutMs = 14000,
  onTryDriveApi,
  tryDriveApiLabel = 'Play via Drive API',
  downloadUrl,
}: CinemaVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const seekFlashTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'center' | 'right' }>({
    time: 0,
    side: 'center',
  });
  const fallbackFiredRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isNativeFs, setIsNativeFs] = useState(false);
  const [isPseudoFs, setIsPseudoFs] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [internalAdjust, setInternalAdjust] = useState<ScreenAdjustState>(DEFAULT_SCREEN_ADJUST);
  const [useNativeControls, setUseNativeControls] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [seekFlash, setSeekFlash] = useState<{ side: 'left' | 'right'; text: string } | null>(null);

  const isFullscreen = isNativeFs || isPseudoFs;

  const activeAdjust = screenAdjust ?? internalAdjust;
  const setActiveAdjust = (next: ScreenAdjustState) => {
    if (onScreenAdjustChange) onScreenAdjustChange(next);
    else setInternalAdjust(next);
  };
  const anyMenuOpen = settingsOpen || adjustOpen || volumeOpen;

  // Reset state whenever source changes
  useEffect(() => {
    fallbackFiredRef.current = false;
    setPlaying(false);
    setWaiting(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setErrorMsg(null);
    setSettingsOpen(false);
    setAdjustOpen(false);
    setVolumeOpen(false);
    setControlsVisible(true);
  }, [src, mimeType]);

  // Safety timeout: if an auto-fallback source stalls without metadata, fall back smoothly
  useEffect(() => {
    if (!onAutoFallback || duration > 0 || playing || errorMsg) return;
    const timer = window.setTimeout(() => {
      if (!fallbackFiredRef.current && videoRef.current && videoRef.current.readyState === 0) {
        fallbackFiredRef.current = true;
        onAutoFallback();
      }
    }, autoFallbackTimeoutMs);
    return () => window.clearTimeout(timer);
  }, [src, onAutoFallback, autoFallbackTimeoutMs, duration, playing, errorMsg]);

  // Listen to fullscreen changes (standard + webkit)
  useEffect(() => {
    const doc = document as WebkitDocument;
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      setIsNativeFs(active);
      if (!active) setIsPseudoFs(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isPseudoFs) {
        setIsPseudoFs(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange as EventListener);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange as EventListener);
      document.removeEventListener('keydown', onEsc);
    };
  }, [isPseudoFs]);

  // Lock page scroll while in CSS cinema fullscreen fallback
  useEffect(() => {
    if (!isPseudoFs) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isPseudoFs]);

  // Clean up timers
  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (seekFlashTimerRef.current) window.clearTimeout(seekFlashTimerRef.current);
    };
  }, []);

  // Auto-hide controls while playing
  const scheduleHideControls = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    if (playing && !anyMenuOpen) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    }
  }, [playing, anyMenuOpen]);

  useEffect(() => {
    if (!playing || anyMenuOpen) {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      setControlsVisible(true);
    } else {
      scheduleHideControls();
    }
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [playing, anyMenuOpen, scheduleHideControls]);

  const flashSeek = useCallback((side: 'left' | 'right', text: string) => {
    if (seekFlashTimerRef.current) window.clearTimeout(seekFlashTimerRef.current);
    setSeekFlash({ side, text });
    seekFlashTimerRef.current = window.setTimeout(() => {
      setSeekFlash(null);
    }, 650);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || errorMsg) return;
    if (video.paused || video.ended) {
      void video.play().catch(() => {
        setErrorMsg(
          'Playback could not start. The link may not be a direct video file or may block cross-origin streaming.'
        );
      });
    } else {
      video.pause();
    }
  }, [errorMsg]);

  const seekBy = useCallback(
    (deltaSeconds: number, showOverlay = false) => {
      const video = videoRef.current;
      if (!video) return;
      const maxTime = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Number.MAX_SAFE_INTEGER;
      const next = Math.max(0, Math.min(maxTime, video.currentTime + deltaSeconds));
      video.currentTime = next;
      setCurrentTime(next);
      if (showOverlay) {
        flashSeek(
          deltaSeconds < 0 ? 'left' : 'right',
          deltaSeconds < 0 ? `${deltaSeconds}s` : `+${deltaSeconds}s`
        );
      }
      scheduleHideControls();
    },
    [scheduleHideControls, flashSeek]
  );

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    const nextTime = Number(e.target.value);
    if (!video || !Number.isFinite(nextTime)) return;
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
    scheduleHideControls();
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    const nextVol = Number(e.target.value);
    if (!video) return;
    video.volume = nextVol;
    video.muted = nextVol === 0;
    setVolume(nextVol);
    setMuted(nextVol === 0);
    scheduleHideControls();
  };

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !muted;
    video.muted = nextMuted;
    setMuted(nextMuted);
    if (!nextMuted && volume === 0) {
      video.volume = 0.8;
      setVolume(0.8);
    }
    scheduleHideControls();
  }, [muted, volume, scheduleHideControls]);

  const handleSpeedChange = (rate: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = rate;
    setPlaybackRate(rate);
    setSettingsOpen(false);
  };

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current as WebkitDivElement | null;
    const doc = document as WebkitDocument;
    if (!el) return;

    if (document.fullscreenElement || doc.webkitFullscreenElement) {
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
      attempt
        .then(() => {
          // Try locking landscape on mobile fullscreen when supported
          const orientation = (screen as Screen & { orientation?: { lock?: (mode: string) => Promise<void> } }).orientation;
          void orientation?.lock?.('landscape').catch(() => {});
        })
        .catch(() => {
          const v = videoRef.current as WebkitVideoElement | null;
          if (v?.webkitEnterFullscreen) {
            try {
              v.webkitEnterFullscreen();
              return;
            } catch {
              // fall through to CSS fullscreen
            }
          }
          setIsPseudoFs(true);
        });
    } else {
      const v = videoRef.current as WebkitVideoElement | null;
      if (v?.webkitEnterFullscreen) {
        try {
          v.webkitEnterFullscreen();
          return;
        } catch {
          // fall through to CSS fullscreen
        }
      }
      setIsPseudoFs(true);
    }
  }, [isPseudoFs]);

  const togglePiP = async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // PiP not allowed on current source
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLVideoElement>) => {
    if (useNativeControls) return;
    if (anyMenuOpen) {
      setSettingsOpen(false);
      setAdjustOpen(false);
      setVolumeOpen(false);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
    const side: 'left' | 'center' | 'right' =
      relX < 0.35 ? 'left' : relX > 0.65 ? 'right' : 'center';

    if (e.pointerType === 'touch') {
      const now = Date.now();
      if (now - lastTapRef.current.time < 300 && lastTapRef.current.side === side) {
        if (side === 'left') {
          seekBy(-10, true);
        } else if (side === 'right') {
          seekBy(10, true);
        } else {
          toggleFullscreen();
        }
        lastTapRef.current = { time: 0, side: 'center' };
        return;
      }
      lastTapRef.current = { time: now, side };
      // Toggle controls visibility on single touch tap when playing
      if (playing && controlsVisible) {
        setControlsVisible(false);
      } else {
        scheduleHideControls();
      }
      return;
    }

    // Desktop mouse click toggles play/pause
    togglePlay();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    switch (e.key.toLowerCase()) {
      case ' ':
      case 'k':
        e.preventDefault();
        togglePlay();
        break;
      case 'arrowleft':
      case 'j':
        e.preventDefault();
        seekBy(-10, true);
        break;
      case 'arrowright':
      case 'l':
        e.preventDefault();
        seekBy(10, true);
        break;
      case 'm':
        e.preventDefault();
        toggleMute();
        break;
      case 'f':
        e.preventDefault();
        toggleFullscreen();
        break;
      case 'arrowup':
        e.preventDefault();
        if (videoRef.current) {
          const next = Math.min(1, Number((volume + 0.1).toFixed(2)));
          videoRef.current.volume = next;
          videoRef.current.muted = false;
          setVolume(next);
          setMuted(false);
          scheduleHideControls();
        }
        break;
      case 'arrowdown':
        e.preventDefault();
        if (videoRef.current) {
          const next = Math.max(0, Number((volume - 0.1).toFixed(2)));
          videoRef.current.volume = next;
          setVolume(next);
          setMuted(next === 0);
          scheduleHideControls();
        }
        break;
    }
  };

  const updateBuffered = () => {
    const video = videoRef.current;
    if (!video || video.buffered.length === 0) return;
    try {
      setBufferedEnd(video.buffered.end(video.buffered.length - 1));
    } catch {
      // ignore
    }
  };

  const safeMime =
    mimeType &&
    mimeType.startsWith('video/') &&
    mimeType !== 'video/external-link' &&
    mimeType !== 'video/google-drive' &&
    mimeType !== 'video/terabox' &&
    mimeType !== 'video/youtube' &&
    mimeType !== 'video/vimeo' &&
    mimeType !== 'video/upcoming'
      ? mimeType
      : undefined;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const pipSupported = typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);
  const volumePercent = muted ? 0 : Math.round(volume * 100);

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseMove={scheduleHideControls}
      onMouseLeave={() => {
        if (playing && !anyMenuOpen) setControlsVisible(false);
      }}
      className={`${
        isPseudoFs
          ? 'fixed inset-0 z-[100] w-screen h-[100dvh] rounded-none border-0'
          : 'relative w-full h-full'
      } bg-black select-none group focus:outline-none overflow-hidden touch-manipulation`}
      aria-label={`Video player: ${title}`}
    >
      <video
        ref={videoRef}
        key={`${src}|${safeMime || 'auto'}`}
        src={src}
        poster={poster || undefined}
        playsInline
        preload="metadata"
        controls={useNativeControls}
        onPointerUp={handleStagePointerUp}
        onDoubleClick={(e) => {
          if (useNativeControls) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
          if (relX < 0.35) {
            seekBy(-10, true);
          } else if (relX > 0.65) {
            seekBy(10, true);
          } else {
            toggleFullscreen();
          }
        }}
        onPlay={() => {
          setPlaying(true);
          setErrorMsg(null);
        }}
        onPause={() => setPlaying(false)}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration) && v.duration > 0) {
            setDuration(v.duration);
            onDurationDetected?.(Math.round(v.duration));
          }
          setErrorMsg(null);
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
          updateBuffered();
        }}
        onProgress={updateBuffered}
        onError={() => {
          setWaiting(false);
          setPlaying(false);
          if (onAutoFallback && !fallbackFiredRef.current) {
            fallbackFiredRef.current = true;
            onAutoFallback();
            return;
          }
          setErrorMsg(
            'This link could not play directly in the built-in video player. The host may return a webpage instead of a direct video stream, or use an unsupported codec.'
          );
        }}
        style={getMediaTransformAndFilter(activeAdjust, false)}
        className={`w-full h-full ${getVideoObjectFitClass(activeAdjust.fitMode)} bg-black cursor-pointer`}
      />

      {/* Double-tap seek feedback ripple */}
      {seekFlash && (
        <div
          className={`pointer-events-none absolute inset-y-0 w-1/3 flex items-center justify-center z-20 ${
            seekFlash.side === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          <div className="flex flex-col items-center gap-1 px-4 py-3 rounded-full bg-black/65 backdrop-blur-sm border border-white/15 text-white animate-pulse">
            {seekFlash.side === 'left' ? (
              <RotateCcw className="w-6 h-6" />
            ) : (
              <RotateCw className="w-6 h-6" />
            )}
            <span className="font-mono text-xs font-semibold tabular-nums">{seekFlash.text}</span>
          </div>
        </div>
      )}

      {/* Buffering spinner */}
      {waiting && !errorMsg && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 z-10">
          <Loader2 className="w-10 h-10 text-white animate-spin" />
        </div>
      )}

      {/* Center playback & quick seek overlay (visible when paused, or when controls are shown on touch/mobile) */}
      {!useNativeControls && !errorMsg && !waiting && (
        <div
          className={`pointer-events-none absolute inset-0 flex items-center justify-center gap-5 sm:gap-9 z-10 transition-opacity duration-200 ${
            !playing || controlsVisible ? 'opacity-100' : 'opacity-0'
          } ${playing ? 'sm:hidden' : ''}`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              seekBy(-10, true);
            }}
            aria-label="Rewind 10 seconds"
            className="pointer-events-auto flex flex-col items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-white active:scale-95 transition-all cursor-pointer"
          >
            <RotateCcw className="w-5 h-5" />
            <span className="font-mono text-[9px] font-semibold leading-none mt-0.5">-10</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            aria-label={playing ? 'Pause video' : 'Play video'}
            className="pointer-events-auto w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-black/65 hover:bg-[#e5484d] border border-white/20 text-white flex items-center justify-center transition-colors shadow-2xl active:scale-95 cursor-pointer"
          >
            {playing ? (
              <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-current" />
            ) : (
              <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              seekBy(10, true);
            }}
            aria-label="Forward 10 seconds"
            className="pointer-events-auto flex flex-col items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-white active:scale-95 transition-all cursor-pointer"
          >
            <RotateCw className="w-5 h-5" />
            <span className="font-mono text-[9px] font-semibold leading-none mt-0.5">+10</span>
          </button>
        </div>
      )}

      {/* Friendly error state with fallback actions */}
      {errorMsg && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0c0d10]/94 p-5 sm:p-6 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-[#e5484d]" />
          <div className="max-w-md space-y-1.5">
            <p className="font-display text-base font-semibold text-[#f4f5f7]">
              Unable to play directly
            </p>
            <p className="text-xs text-[#9ea3ae] leading-relaxed">{errorMsg}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {onTryDriveApi && (
              <button
                type="button"
                onClick={onTryDriveApi}
                className="px-4 py-2 text-xs font-semibold bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors cursor-pointer"
              >
                {tryDriveApiLabel}
              </button>
            )}
            {onSwitchToEmbed && (
              <button
                type="button"
                onClick={onSwitchToEmbed}
                className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  onTryDriveApi
                    ? 'bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7]'
                    : 'bg-[#e5484d] hover:bg-[#f2555a] text-white'
                }`}
              >
                Drive Adaptive
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setUseNativeControls(true);
                videoRef.current?.load();
              }}
              className="px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7] rounded-lg transition-colors cursor-pointer"
            >
              Use Browser Controls
            </button>
            {downloadUrl && (
              <a
                href={downloadUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7] rounded-lg transition-colors"
              >
                Download
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {originalUrl && (
              <a
                href={originalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7] rounded-lg transition-colors"
              >
                Open in Drive
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Chrome-inspired all-device bottom control bar */}
      {!useNativeControls && !errorMsg && (
        <div
          className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/65 to-transparent pt-10 pb-[max(0.625rem,env(safe-area-inset-bottom))] px-2.5 sm:px-4 transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Timeline seek bar */}
          <div className="relative h-6 flex items-center group/seek">
            <div className="w-full h-1 group-hover/seek:h-1.5 transition-all rounded-full bg-white/25 overflow-hidden relative">
              <div
                className="absolute inset-y-0 left-0 bg-white/40"
                style={{ width: `${bufferedPct}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 bg-[#e5484d]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.1}
              value={currentTime}
              onChange={handleSeekChange}
              aria-label="Seek video timeline"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          {/* Control buttons */}
          <div className="flex items-center justify-between gap-1 sm:gap-2 pt-0.5">
            <div className="flex items-center gap-0.5 sm:gap-1.5 min-w-0">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] p-1.5 text-white hover:bg-white/10 rounded-md cursor-pointer"
              >
                {playing ? (
                  <Pause className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
                ) : (
                  <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
                )}
              </button>

              {/* Backward 10s — ALWAYS visible on all devices */}
              <button
                type="button"
                onClick={() => seekBy(-10, true)}
                aria-label="Rewind 10 seconds"
                className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] p-1.5 text-white/90 hover:text-white hover:bg-white/10 rounded-md cursor-pointer"
                title="Back 10s"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              {/* Forward 10s — ALWAYS visible on all devices */}
              <button
                type="button"
                onClick={() => seekBy(10, true)}
                aria-label="Forward 10 seconds"
                className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] p-1.5 text-white/90 hover:text-white hover:bg-white/10 rounded-md cursor-pointer"
                title="Forward 10s"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              {/* Volume: inline slider on sm+, expandable popover on mobile */}
              <div className="relative flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (window.matchMedia('(max-width: 639px)').matches) {
                      setSettingsOpen(false);
                      setAdjustOpen(false);
                      setVolumeOpen((p) => !p);
                    } else {
                      toggleMute();
                    }
                  }}
                  aria-label={muted || volume === 0 ? 'Unmute / Volume' : 'Mute / Volume'}
                  aria-expanded={volumeOpen}
                  className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] p-1.5 text-white hover:bg-white/10 rounded-md cursor-pointer"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>

                {/* Mobile volume slider popover */}
                {volumeOpen && (
                  <div className="sm:hidden absolute left-0 bottom-11 bg-[#14161b]/96 backdrop-blur-md border border-white/15 rounded-xl shadow-2xl px-3 py-2.5 flex items-center gap-2.5 z-30 min-w-[180px]">
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={muted ? 'Unmute' : 'Mute'}
                      className="text-white/90 hover:text-white shrink-0 cursor-pointer"
                    >
                      {muted || volume === 0 ? (
                        <VolumeX className="w-4 h-4" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      onChange={handleVolumeChange}
                      aria-label="Volume level"
                      className="flex-1 accent-[#e5484d] cursor-pointer"
                    />
                    <span className="font-mono text-[11px] text-[#d6d9e0] tabular-nums w-8 text-right">
                      {volumePercent}%
                    </span>
                  </div>
                )}

                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={handleVolumeChange}
                  aria-label="Volume"
                  className="hidden sm:block w-16 md:w-20 accent-[#e5484d] cursor-pointer"
                />
              </div>

              {/* Timestamp */}
              <span className="font-mono text-[10px] sm:text-xs text-white/90 tabular-nums pl-0.5 sm:pl-1 whitespace-nowrap truncate">
                {formatDuration(Math.floor(currentTime))}
                <span className="hidden xs:inline sm:inline">
                  {' / '}
                  {duration > 0 ? formatDuration(Math.floor(duration)) : '0:00'}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0 relative">
              {/* Quick Screen Fit cycle button */}
              <button
                type="button"
                onClick={() =>
                  setActiveAdjust({
                    ...activeAdjust,
                    fitMode: cycleFitMode(activeAdjust.fitMode),
                  })
                }
                aria-label={`Screen fit: ${getFitModeLabel(activeAdjust.fitMode)}`}
                title="Cycle screen fit (Fit / Fill / Stretch / 125% / 150%)"
                className={`inline-flex items-center justify-center gap-1 min-w-[34px] min-h-[34px] px-1.5 sm:px-2 py-1.5 text-[11px] font-medium rounded-md cursor-pointer transition-colors ${
                  activeAdjust.fitMode !== 'contain'
                    ? 'bg-[#e5484d]/30 text-white'
                    : 'text-white/90 hover:text-white hover:bg-white/10'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{getFitModeLabel(activeAdjust.fitMode)}</span>
              </button>

              {/* Screen Adjustment popover button */}
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setVolumeOpen(false);
                  setAdjustOpen((p) => !p);
                }}
                aria-label="Screen adjustments"
                title="Screen fit, aspect ratio, rotation, brightness & contrast"
                className={`inline-flex items-center justify-center gap-1 min-w-[34px] min-h-[34px] px-1.5 sm:px-2 py-1.5 text-xs rounded-md cursor-pointer transition-colors ${
                  adjustOpen || isScreenAdjustModified(activeAdjust)
                    ? 'bg-[#e5484d]/30 text-white'
                    : 'text-white/90 hover:text-white hover:bg-white/10'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              {adjustOpen && (
                <ScreenAdjustPopover
                  state={activeAdjust}
                  onChange={setActiveAdjust}
                  onClose={() => setAdjustOpen(false)}
                  placement="up"
                />
              )}

              {/* Settings / Speed menu */}
              <button
                type="button"
                onClick={() => {
                  setAdjustOpen(false);
                  setVolumeOpen(false);
                  setSettingsOpen((p) => !p);
                }}
                aria-label="Playback settings"
                className="inline-flex items-center justify-center gap-1 min-w-[34px] min-h-[34px] px-1.5 sm:px-2 py-1.5 text-xs text-white/90 hover:text-white hover:bg-white/10 rounded-md cursor-pointer"
              >
                <Settings className="w-4 h-4" />
                {playbackRate !== 1 && (
                  <span className="font-mono text-[10px] sm:text-[11px]">{playbackRate}×</span>
                )}
              </button>

              {settingsOpen && (
                <div className="absolute right-0 bottom-11 w-48 bg-[#14161b]/96 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl py-1.5 z-30">
                  <p className="px-3 py-1 text-[10px] font-medium uppercase tracking-wider text-[#9ea3ae]">
                    Playback Speed
                  </p>
                  <div className="grid grid-cols-3 gap-1 px-2 pb-2 border-b border-white/[0.08]">
                    {SPEED_OPTIONS.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => handleSpeedChange(rate)}
                        className={`px-2 py-1 rounded text-xs font-mono tabular-nums cursor-pointer ${
                          playbackRate === rate
                            ? 'bg-[#e5484d] text-white'
                            : 'text-[#f4f5f7] hover:bg-white/10'
                        }`}
                      >
                        {rate}×
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      setUseNativeControls(true);
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-[#f4f5f7] hover:bg-white/10 cursor-pointer"
                  >
                    Switch to Chrome controls
                  </button>
                  {onSwitchToEmbed && (
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        onSwitchToEmbed();
                      }}
                      className="w-full text-left px-3 py-2 text-xs text-[#f4f5f7] hover:bg-white/10 cursor-pointer"
                    >
                      Switch to Embed player
                    </button>
                  )}
                </div>
              )}

              {pipSupported && (
                <button
                  type="button"
                  onClick={() => void togglePiP()}
                  aria-label="Picture in Picture"
                  className="hidden sm:inline-flex items-center justify-center min-w-[34px] min-h-[34px] p-1.5 text-white/90 hover:text-white hover:bg-white/10 rounded-md cursor-pointer"
                  title="Picture in Picture"
                >
                  <PictureInPicture2 className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] p-1.5 text-white hover:bg-white/10 rounded-md cursor-pointer"
                title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              >
                {isFullscreen ? (
                  <Minimize className="w-4 h-4" />
                ) : (
                  <Maximize className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
