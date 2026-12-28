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
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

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
}: CinemaVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [internalAdjust, setInternalAdjust] = useState<ScreenAdjustState>(DEFAULT_SCREEN_ADJUST);
  const [useNativeControls, setUseNativeControls] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeAdjust = screenAdjust ?? internalAdjust;
  const setActiveAdjust = (next: ScreenAdjustState) => {
    if (onScreenAdjustChange) onScreenAdjustChange(next);
    else setInternalAdjust(next);
  };
  const anyMenuOpen = settingsOpen || adjustOpen;

  // Reset state whenever source changes
  useEffect(() => {
    setPlaying(false);
    setWaiting(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setErrorMsg(null);
    setSettingsOpen(false);
    setAdjustOpen(false);
    setControlsVisible(true);
  }, [src, mimeType]);

  // Listen to fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Auto-hide controls while playing
  const scheduleHideControls = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    if (playing && !anyMenuOpen) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 2800);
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

  const seekBy = useCallback((deltaSeconds: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + deltaSeconds));
    scheduleHideControls();
  }, [scheduleHideControls]);

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    const nextTime = Number(e.target.value);
    if (!video || !Number.isFinite(nextTime)) return;
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    const nextVol = Number(e.target.value);
    if (!video) return;
    video.volume = nextVol;
    video.muted = nextVol === 0;
    setVolume(nextVol);
    setMuted(nextVol === 0);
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
  }, [muted, volume]);

  const handleSpeedChange = (rate: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = rate;
    setPlaybackRate(rate);
    setSettingsOpen(false);
  };

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  }, []);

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
        seekBy(-10);
        break;
      case 'arrowright':
      case 'l':
        e.preventDefault();
        seekBy(10);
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
          const next = Math.min(1, volume + 0.1);
          videoRef.current.volume = next;
          videoRef.current.muted = false;
          setVolume(next);
          setMuted(false);
        }
        break;
      case 'arrowdown':
        e.preventDefault();
        if (videoRef.current) {
          const next = Math.max(0, volume - 0.1);
          videoRef.current.volume = next;
          setVolume(next);
          setMuted(next === 0);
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
    mimeType !== 'video/youtube' &&
    mimeType !== 'video/vimeo'
      ? mimeType
      : undefined;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const pipSupported = typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseMove={scheduleHideControls}
      onMouseLeave={() => {
        if (playing && !anyMenuOpen) setControlsVisible(false);
      }}
      className="relative w-full h-full bg-black select-none group focus:outline-none overflow-hidden"
      aria-label={`Video player: ${title}`}
    >
      <video
        ref={videoRef}
        key={`${src}|${safeMime || 'auto'}`}
        poster={poster || undefined}
        playsInline
        preload="metadata"
        controls={useNativeControls}
        onClick={() => {
          if (!useNativeControls) {
            if (anyMenuOpen) {
              setSettingsOpen(false);
              setAdjustOpen(false);
            } else {
              togglePlay();
            }
          }
        }}
        onDoubleClick={() => {
          if (!useNativeControls) toggleFullscreen();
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
          setErrorMsg(
            'This link could not play directly in the built-in video player. The host may return a webpage instead of a direct video stream, or use an unsupported codec.'
          );
        }}
        style={getMediaTransformAndFilter(activeAdjust, false)}
        className={`w-full h-full ${getVideoObjectFitClass(activeAdjust.fitMode)} bg-black cursor-pointer`}
      >
        {safeMime && <source src={src} type={safeMime} />}
        <source src={src} />
      </video>

      {/* Buffering spinner */}
      {waiting && !errorMsg && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
          <Loader2 className="w-10 h-10 text-white animate-spin" />
        </div>
      )}

      {/* Center play button when paused (custom controls mode) */}
      {!useNativeControls && !playing && !waiting && !errorMsg && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label="Play video"
          className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/65 hover:bg-[#e5484d] border border-white/20 text-white flex items-center justify-center transition-colors shadow-2xl cursor-pointer"
        >
          <Play className="w-7 h-7 fill-current ml-0.5" />
        </button>
      )}

      {/* Friendly error state with fallback actions */}
      {errorMsg && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0c0d10]/94 p-6 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-[#e5484d]" />
          <div className="max-w-md space-y-1.5">
            <p className="font-display text-base font-semibold text-[#f4f5f7]">
              Unable to play directly
            </p>
            <p className="text-xs text-[#9ea3ae] leading-relaxed">{errorMsg}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {onSwitchToEmbed && (
              <button
                type="button"
                onClick={onSwitchToEmbed}
                className="px-4 py-2 text-xs font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors cursor-pointer"
              >
                Try Embed Player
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
            {originalUrl && (
              <a
                href={originalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7] rounded-lg transition-colors"
              >
                Open Link
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Chrome-inspired bottom control bar */}
      {!useNativeControls && !errorMsg && (
        <div
          className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/55 to-transparent pt-10 pb-2.5 px-3 sm:px-4 transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Timeline seek bar */}
          <div className="relative h-5 flex items-center group/seek">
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
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1 sm:gap-2 min-w-0">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                className="p-1.5 text-white hover:bg-white/10 rounded-md cursor-pointer"
              >
                {playing ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
              </button>

              <button
                type="button"
                onClick={() => seekBy(-10)}
                aria-label="Rewind 10 seconds"
                className="hidden sm:inline-flex p-1.5 text-white/90 hover:text-white hover:bg-white/10 rounded-md cursor-pointer"
                title="Back 10s"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => seekBy(10)}
                aria-label="Forward 10 seconds"
                className="hidden sm:inline-flex p-1.5 text-white/90 hover:text-white hover:bg-white/10 rounded-md cursor-pointer"
                title="Forward 10s"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              {/* Volume */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
                  className="p-1.5 text-white hover:bg-white/10 rounded-md cursor-pointer"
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
                  aria-label="Volume"
                  className="hidden sm:block w-16 accent-[#e5484d] cursor-pointer"
                />
              </div>

              {/* Timestamp */}
              <span className="font-mono text-[11px] sm:text-xs text-white/90 tabular-nums pl-1 whitespace-nowrap">
                {formatDuration(Math.floor(currentTime))} / {duration > 0 ? formatDuration(Math.floor(duration)) : '0:00'}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0 relative">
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
                className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-md cursor-pointer transition-colors ${
                  activeAdjust.fitMode !== 'contain'
                    ? 'bg-[#e5484d]/30 text-white'
                    : 'text-white/90 hover:text-white hover:bg-white/10'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden xs:inline sm:inline">{getFitModeLabel(activeAdjust.fitMode)}</span>
              </button>

              {/* Screen Adjustment popover button */}
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setAdjustOpen((p) => !p);
                }}
                aria-label="Screen adjustments"
                title="Screen fit, aspect ratio, rotation, brightness & contrast"
                className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs rounded-md cursor-pointer transition-colors ${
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
                  setSettingsOpen((p) => !p);
                }}
                aria-label="Playback settings"
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-white/90 hover:text-white hover:bg-white/10 rounded-md cursor-pointer"
              >
                <Settings className="w-4 h-4" />
                {playbackRate !== 1 && (
                  <span className="font-mono text-[11px]">{playbackRate}×</span>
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
                  className="hidden sm:inline-flex p-1.5 text-white/90 hover:text-white hover:bg-white/10 rounded-md cursor-pointer"
                  title="Picture in Picture"
                >
                  <PictureInPicture2 className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="p-1.5 text-white hover:bg-white/10 rounded-md cursor-pointer"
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
