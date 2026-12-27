import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ExternalLink,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Pencil,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { MovieRecord, WatchProgressRecord } from '../types';
import { DriveAuthError, fetchDriveMediaBlobUrl } from '../lib/driveApi';
import { formatBytes, formatDuration, formatTimecode } from '../lib/format';
import { MovieCard } from './MovieCard';

type StreamMode = 'direct' | 'adaptive';

interface MoviePlayerViewProps {
  movie: MovieRecord;
  relatedMovies: MovieRecord[];
  token: string;
  progress?: WatchProgressRecord;
  inWatchlist: boolean;
  canEdit: boolean;
  watchlistIds: Set<string>;
  progressMap: Record<string, WatchProgressRecord>;
  onBack: () => void;
  onSelectMovie: (movie: MovieRecord) => void;
  onToggleWatchlist: (movie: MovieRecord) => void;
  onEdit: (movie: MovieRecord) => void;
  onSaveProgress: (movieId: string, pos: number, dur: number) => void;
  onAuthExpired: () => void;
}

const DIRECT_AUTO_LIMIT_BYTES = 180 * 1024 * 1024; // 180 MB

export function MoviePlayerView({
  movie,
  relatedMovies,
  token,
  progress,
  inWatchlist,
  canEdit,
  watchlistIds,
  progressMap,
  onBack,
  onSelectMovie,
  onToggleWatchlist,
  onEdit,
  onSaveProgress,
  onAuthExpired,
}: MoviePlayerViewProps) {
  const [streamMode, setStreamMode] = useState<StreamMode>(() =>
    movie.fileSizeBytes > 0 && movie.fileSizeBytes <= DIRECT_AUTO_LIMIT_BYTES
      ? 'direct'
      : 'adaptive'
  );
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [bufferingPct, setBufferingPct] = useState<number>(0);
  const [loadingDirect, setLoadingDirect] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastSavedRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(movie.durationSeconds || 0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const hideTimerRef = useRef<number | null>(null);

  // Reset stream mode when movie changes
  useEffect(() => {
    setStreamMode(
      movie.fileSizeBytes > 0 && movie.fileSizeBytes <= DIRECT_AUTO_LIMIT_BYTES
        ? 'direct'
        : 'adaptive'
    );
    setStreamError(null);
    setCurrentTime(0);
    setDuration(movie.durationSeconds || 0);
    setIsPlaying(false);
    lastSavedRef.current = 0;
  }, [movie.id, movie.fileSizeBytes, movie.durationSeconds]);

  // Fetch authenticated direct video blob URL when in direct mode
  useEffect(() => {
    if (streamMode !== 'direct') {
      return;
    }
    let active = true;
    let createdUrl: string | null = null;
    const controller = new AbortController();

    setLoadingDirect(true);
    setStreamError(null);
    setBufferingPct(0);

    fetchDriveMediaBlobUrl(token, movie.driveFileId, {
      signal: controller.signal,
      onProgress: (loaded, total) => {
        if (!active) return;
        const denom = total || movie.fileSizeBytes;
        if (denom > 0) {
          setBufferingPct(Math.min(100, Math.round((loaded / denom) * 100)));
        }
      },
    })
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        if (err instanceof DriveAuthError) {
          onAuthExpired();
          return;
        }
        setStreamError(
          err instanceof Error
            ? err.message
            : 'Direct playback failed. Try switching to Drive Adaptive mode.'
        );
      })
      .finally(() => {
        if (active) setLoadingDirect(false);
      });

    return () => {
      active = false;
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
      setBlobUrl(null);
    };
  }, [streamMode, movie.driveFileId, movie.fileSizeBytes, token, onAuthExpired]);

  const scheduleHideControls = useCallback(() => {
    setShowControls(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (isPlaying) {
      hideTimerRef.current = window.setTimeout(() => {
        setShowControls(false);
      }, 2800);
    }
  }, [isPlaying]);

  useEffect(() => {
    if (!isPlaying) {
      setShowControls(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    }
  }, [isPlaying]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
    } else {
      v.pause();
    }
  }, []);

  const skip = useCallback((delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void el.requestFullscreen();
    }
  }, []);

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  }, []);

  const handlePiP = async () => {
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await v.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP rejection
    }
  };

  // Keyboard shortcuts in Direct mode
  useEffect(() => {
    if (streamMode !== 'direct') return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        skip(10);
      } else if (e.code === 'ArrowLeft') {
        skip(-10);
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'm') {
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [streamMode, togglePlay, skip, toggleFullscreen, toggleMute]);

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    setCurrentTime(v.currentTime);
    const dur = Number.isFinite(v.duration) ? v.duration : movie.durationSeconds;
    if (dur > 0 && Math.abs(v.currentTime - lastSavedRef.current) >= 10) {
      lastSavedRef.current = v.currentTime;
      onSaveProgress(movie.id, v.currentTime, dur);
    }
  };

  const handleLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v) return;
    if (Number.isFinite(v.duration) && v.duration > 0) {
      setDuration(v.duration);
    }
    if (
      progress &&
      !progress.completed &&
      progress.positionSeconds > 5 &&
      progress.positionSeconds < (v.duration || Infinity) - 10
    ) {
      v.currentTime = progress.positionSeconds;
    }
    v.playbackRate = playbackRate;
    v.volume = volume;
    v.muted = muted;
  };

  const previewUrl = `https://drive.google.com/file/d/${encodeURIComponent(
    movie.driveFileId
  )}/preview`;

  const driveOpenUrl =
    movie.driveWebViewLink ||
    `https://drive.google.com/file/d/${encodeURIComponent(movie.driveFileId)}/view`;

  return (
    <div className="max-w-[1400px] mx-auto px-6 md:px-10 py-6 space-y-8">
      {/* Back + Stream mode bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2.5 min-h-[44px] px-4 py-2.5 rounded-lg bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-base font-medium text-[#f4f5f7] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
          Back to Library
        </button>

        <div className="flex items-center gap-1 p-1 bg-[#14161b] border border-white/[0.08] rounded-lg">
          <button
            type="button"
            onClick={() => setStreamMode('adaptive')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              streamMode === 'adaptive'
                ? 'bg-[#252933] text-[#f4f5f7]'
                : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
            }`}
          >
            Drive Adaptive
          </button>
          <button
            type="button"
            onClick={() => setStreamMode('direct')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              streamMode === 'direct'
                ? 'bg-[#252933] text-[#f4f5f7]'
                : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
            }`}
          >
            Direct HD Player
          </button>
        </div>
      </div>

      {/* Player surface */}
      <div
        ref={containerRef}
        onMouseMove={scheduleHideControls}
        className="relative w-full aspect-video bg-black rounded-xl overflow-hidden border border-white/[0.08]"
      >
        {streamMode === 'adaptive' ? (
          <iframe
            key={previewUrl}
            src={previewUrl}
            title={movie.title}
            allow="autoplay; fullscreen; encrypted-media"
            allowFullScreen
            className="w-full h-full border-0"
          />
        ) : (
          <>
            {loadingDirect && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0c0d10] text-center px-6">
                <Loader2 className="w-8 h-8 text-[#e5484d] animate-spin" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[#f4f5f7]">
                    Loading video stream from Google Drive…
                  </p>
                  <p className="text-xs font-mono tabular-nums text-[#9ea3ae]">
                    {bufferingPct > 0
                      ? `${bufferingPct}% buffered`
                      : formatBytes(movie.fileSizeBytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStreamMode('adaptive')}
                  className="mt-2 px-4 py-2 text-xs font-medium text-[#f4f5f7] bg-white/[0.08] hover:bg-white/[0.14] rounded-lg transition-colors cursor-pointer"
                >
                  Switch to instant Drive Adaptive stream
                </button>
              </div>
            )}

            {streamError && !loadingDirect && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#0c0d10] text-center px-6">
                <p className="text-sm text-[#ffd5d6] max-w-md">{streamError}</p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setStreamMode('adaptive')}
                    className="px-4 py-2 text-sm font-medium text-white bg-[#e5484d] hover:bg-[#f2555a] rounded-lg transition-colors cursor-pointer"
                  >
                    Use Drive Adaptive Stream
                  </button>
                  <a
                    href={driveOpenUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-4 py-2 text-sm font-medium text-[#f4f5f7] bg-white/[0.08] hover:bg-white/[0.14] rounded-lg transition-colors"
                  >
                    Open in Google Drive
                  </a>
                </div>
              </div>
            )}

            {blobUrl && (
              <>
                <video
                  ref={videoRef}
                  src={blobUrl}
                  onClick={togglePlay}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => {
                    setIsPlaying(false);
                    const v = videoRef.current;
                    if (v && Number.isFinite(v.duration) && v.duration > 0) {
                      onSaveProgress(movie.id, v.currentTime, v.duration);
                    }
                  }}
                  onTimeUpdate={handleTimeUpdate}
                  onLoadedMetadata={handleLoadedMetadata}
                  playsInline
                  className="w-full h-full object-contain cursor-pointer"
                />

                {/* Custom cinema overlay controls */}
                <div
                  className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-5 pt-12 pb-4 transition-opacity duration-200 ${
                    showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                >
                  {/* Scrubber */}
                  <div className="flex items-center gap-3 mb-3">
                    <span className="text-xs font-mono tabular-nums text-[#f4f5f7] w-12">
                      {formatTimecode(currentTime)}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={duration || 1}
                      step={0.1}
                      value={Math.min(currentTime, duration || 1)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setCurrentTime(val);
                        if (videoRef.current) videoRef.current.currentTime = val;
                      }}
                      className="cinema-range flex-1"
                      style={{
                        background: `linear-gradient(to right, #e5484d ${
                          duration > 0 ? (currentTime / duration) * 100 : 0
                        }%, rgba(255,255,255,0.22) 0%)`,
                      }}
                      aria-label="Seek video"
                    />
                    <span className="text-xs font-mono tabular-nums text-[#9ea3ae] w-12 text-right">
                      {formatTimecode(duration)}
                    </span>
                  </div>

                  {/* Control buttons */}
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={togglePlay}
                        className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                      >
                        {isPlaying ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => skip(-10)}
                        className="text-white/85 hover:text-white transition-colors cursor-pointer"
                        aria-label="Rewind 10 seconds"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => skip(10)}
                        className="text-white/85 hover:text-white transition-colors cursor-pointer"
                        aria-label="Forward 10 seconds"
                      >
                        <RotateCw className="w-4 h-4" />
                      </button>

                      <div className="flex items-center gap-2 ml-1">
                        <button
                          type="button"
                          onClick={toggleMute}
                          className="text-white/85 hover:text-white transition-colors cursor-pointer"
                          aria-label={muted ? 'Unmute' : 'Mute'}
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
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setVolume(val);
                            setMuted(val === 0);
                            if (videoRef.current) {
                              videoRef.current.volume = val;
                              videoRef.current.muted = val === 0;
                            }
                          }}
                          className="cinema-range w-20 hidden sm:block"
                          style={{
                            background: `linear-gradient(to right, #f4f5f7 ${
                              (muted ? 0 : volume) * 100
                            }%, rgba(255,255,255,0.22) 0%)`,
                          }}
                          aria-label="Volume"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <select
                        value={playbackRate}
                        onChange={(e) => {
                          const rate = Number(e.target.value);
                          setPlaybackRate(rate);
                          if (videoRef.current) videoRef.current.playbackRate = rate;
                        }}
                        className="bg-white/10 hover:bg-white/20 text-white text-xs font-mono rounded-md px-2 py-1 focus:outline-none cursor-pointer"
                        aria-label="Playback speed"
                      >
                        {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                          <option key={r} value={r} className="bg-[#14161b]">
                            {r}x
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handlePiP}
                        className="text-white/85 hover:text-white transition-colors cursor-pointer hidden sm:block"
                        aria-label="Picture in Picture"
                      >
                        <PictureInPicture2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={toggleFullscreen}
                        className="text-white/85 hover:text-white transition-colors cursor-pointer"
                        aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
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
              </>
            )}
          </>
        )}
      </div>

      {/* Movie info & actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-10 pb-8 border-b border-white/[0.08]">
        <div className="lg:col-span-2 space-y-4">
          <div className="space-y-2">
            <h1 className="font-display text-3xl md:text-4xl font-bold text-[#f4f5f7] tracking-tight text-balance">
              {movie.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-sm text-[#9ea3ae] tabular-nums">
              <span>{movie.releaseYear}</span>
              <span aria-hidden="true">·</span>
              <span>{movie.genre}</span>
              <span aria-hidden="true">·</span>
              <span>{movie.rating}</span>
              {movie.durationSeconds > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatDuration(movie.durationSeconds)}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{movie.viewCount} views</span>
            </div>
          </div>

          <p className="text-[15px] text-[#c7cbd3] leading-relaxed max-w-2xl">
            {movie.synopsis || 'No synopsis added for this film yet.'}
          </p>

          {movie.tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9ea3ae] pt-1">
              {movie.tags.map((tag, i) => (
                <span key={`${tag}-${i}`}>
                  {i > 0 && <span className="mr-2 text-[#6c727f]">/</span>}
                  {tag}
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onToggleWatchlist(movie)}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                inWatchlist
                  ? 'bg-[#e5484d] text-white hover:bg-[#f2555a]'
                  : 'bg-white/[0.08] text-[#f4f5f7] hover:bg-white/[0.14]'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${inWatchlist ? 'fill-current' : ''}`} />
              {inWatchlist ? 'Saved to Watchlist' : 'Add to Watchlist'}
            </button>

            <a
              href={driveOpenUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-white/[0.06] hover:bg-white/[0.12] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-4 h-4" />
              Open in Drive
            </a>

            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(movie)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-white/[0.06] hover:bg-white/[0.12] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
                Edit Details
              </button>
            )}
          </div>
        </div>

        {/* File & Drive archive metadata */}
        <div className="space-y-4 bg-[#14161b] border border-white/[0.08] rounded-xl p-6 h-fit">
          <h2 className="font-display text-sm font-semibold text-[#f4f5f7]">Source File</h2>
          <dl className="space-y-3 text-xs">
            <div className="flex justify-between gap-4">
              <dt className="text-[#6c727f]">Drive Folder</dt>
              <dd className="text-[#f4f5f7] truncate text-right">{movie.driveFolderName || 'My Drive'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[#6c727f]">File Name</dt>
              <dd className="text-[#f4f5f7] font-mono truncate text-right">{movie.fileName}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[#6c727f]">File Size</dt>
              <dd className="text-[#f4f5f7] font-mono tabular-nums text-right">
                {formatBytes(movie.fileSizeBytes)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[#6c727f]">Format</dt>
              <dd className="text-[#f4f5f7] font-mono text-right">{movie.mimeType}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[#6c727f]">Visibility</dt>
              <dd className="text-[#f4f5f7] capitalize text-right">{movie.visibility}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* More in Library */}
      {relatedMovies.length > 0 && (
        <section className="space-y-5">
          <h2 className="font-display text-xl font-semibold text-[#f4f5f7]">More in Library</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
            {relatedMovies.slice(0, 5).map((item) => (
              <MovieCard
                key={item.id}
                movie={item}
                token={token}
                progress={progressMap[item.id]}
                inWatchlist={watchlistIds.has(item.id)}
                onWatch={onSelectMovie}
                onToggleWatchlist={onToggleWatchlist}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
