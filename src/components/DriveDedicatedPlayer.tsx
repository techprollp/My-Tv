import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  HardDrive,
  Loader2,
  Maximize,
  Maximize2,
  Minimize,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
import {
  DriveAuthError,
  fetchDriveMediaBlobUrl,
  getDriveFileMetadata,
} from '../lib/driveApi';
import { formatBytes } from '../lib/format';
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

type DriveEngine = 'adaptive' | 'direct' | 'api';

const LARGE_BLOB_WARN_BYTES = 450 * 1024 * 1024; // 450 MB

interface DriveDedicatedPlayerProps {
  driveFileId: string;
  title: string;
  originalUrl: string;
  token?: string | null;
  onAuthExpired?: () => void;
  posterUrl?: string;
  mimeType?: string;
  maxQuality?: string;
  isPublicShared?: boolean;
  canFixSharing?: boolean;
  fixingSharing?: boolean;
  onFixSharing?: () => void;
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
  token = null,
  onAuthExpired,
  posterUrl,
  mimeType,
  maxQuality,
  isPublicShared,
  canFixSharing = false,
  fixingSharing = false,
  onFixSharing,
  screenAdjust,
  onScreenAdjustChange,
  onDurationDetected,
  onNotify,
}: DriveDedicatedPlayerProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const apiAbortRef = useRef<AbortController | null>(null);
  const apiBlobUrlRef = useRef<string | null>(null);

  const [engine, setEngine] = useState<DriveEngine>('adaptive');
  const [directUrlAttempt, setDirectUrlAttempt] = useState<0 | 1>(0);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [isNativeFs, setIsNativeFs] = useState(false);
  const [isPseudoFs, setIsPseudoFs] = useState(false);

  // Drive metadata / processing probe state
  const [fileSize, setFileSize] = useState<number>(0);
  const [resolvedMime, setResolvedMime] = useState<string | undefined>(mimeType);
  const [processingLikely, setProcessingLikely] = useState(false);

  // Authenticated Drive API raw playback state
  const [apiBlobUrl, setApiBlobUrl] = useState<string | null>(null);
  const [apiLoading, setApiLoading] = useState(false);
  const [apiLoadedBytes, setApiLoadedBytes] = useState(0);
  const [apiTotalBytes, setApiTotalBytes] = useState(0);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiNeedsLargeConfirm, setApiNeedsLargeConfirm] = useState(false);

  const isFullscreen = isNativeFs || isPseudoFs;

  const safeId = encodeURIComponent(driveFileId);
  const adaptiveUrl = `https://drive.google.com/file/d/${safeId}/preview`;
  const downloadUrl = `https://drive.google.com/uc?export=download&id=${safeId}`;
  const directStreamUrls = [
    `https://drive.usercontent.google.com/download?id=${safeId}&export=download&confirm=t`,
    downloadUrl,
  ];
  const activeDirectUrl = directStreamUrls[directUrlAttempt] || directStreamUrls[0];

  const revokeApiBlob = () => {
    apiAbortRef.current?.abort();
    apiAbortRef.current = null;
    if (apiBlobUrlRef.current) {
      URL.revokeObjectURL(apiBlobUrlRef.current);
      apiBlobUrlRef.current = null;
    }
    setApiBlobUrl(null);
    setApiLoading(false);
    setApiLoadedBytes(0);
    setApiTotalBytes(0);
    setApiError(null);
    setApiNeedsLargeConfirm(false);
  };

  // Reset state cleanly when changing movie/Drive file
  useEffect(() => {
    revokeApiBlob();
    setEngine('adaptive');
    setDirectUrlAttempt(0);
    setIframeLoaded(false);
    setIframeKey((k) => k + 1);
    setAdjustOpen(false);
    setFileSize(0);
    setResolvedMime(mimeType);
    setProcessingLikely(false);
    return () => {
      apiAbortRef.current?.abort();
      apiAbortRef.current = null;
      if (apiBlobUrlRef.current) {
        URL.revokeObjectURL(apiBlobUrlRef.current);
        apiBlobUrlRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driveFileId]);

  useEffect(() => {
    if (mimeType) setResolvedMime(mimeType);
  }, [mimeType]);

  // Quietly inspect Drive metadata when signed in to detect processing state & file size
  useEffect(() => {
    if (!token || !driveFileId) return;
    let active = true;
    getDriveFileMetadata(token, driveFileId)
      .then((meta) => {
        if (!active) return;
        if (meta.size > 0) setFileSize(meta.size);
        if (meta.mimeType && meta.mimeType !== 'video/google-drive') {
          setResolvedMime(meta.mimeType);
        }
        const durationMs = Number(meta.videoMediaMetadata?.durationMillis ?? 0);
        if (durationMs > 0) {
          onDurationDetected?.(Math.round(durationMs / 1000));
        }
        const hasVideoMeta = Boolean(
          (meta.videoMediaMetadata?.durationMillis && Number(meta.videoMediaMetadata.durationMillis) > 0) ||
            (meta.videoMediaMetadata?.width && meta.videoMediaMetadata.width > 0)
        );
        setProcessingLikely(!hasVideoMeta);
      })
      .catch((err) => {
        if (err instanceof DriveAuthError) {
          onAuthExpired?.();
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, driveFileId]);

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

  const startApiRawPlayback = async (bypassSizeGuard = false) => {
    if (!token) {
      onNotify?.('info', 'Sign in with Google Drive to use Drive API raw playback.');
      return;
    }
    setEngine('api');
    setAdjustOpen(false);
    setApiError(null);

    if (apiBlobUrlRef.current) {
      setApiNeedsLargeConfirm(false);
      return;
    }

    if (!bypassSizeGuard && fileSize > LARGE_BLOB_WARN_BYTES) {
      setApiNeedsLargeConfirm(true);
      setApiLoading(false);
      return;
    }

    setApiNeedsLargeConfirm(false);
    apiAbortRef.current?.abort();
    const controller = new AbortController();
    apiAbortRef.current = controller;

    setApiLoading(true);
    setApiLoadedBytes(0);
    setApiTotalBytes(fileSize);

    try {
      const url = await fetchDriveMediaBlobUrl(token, driveFileId, {
        signal: controller.signal,
        onProgress: (loaded, total) => {
          setApiLoadedBytes(loaded);
          if (total > 0) setApiTotalBytes(total);
        },
      });
      if (controller.signal.aborted) {
        URL.revokeObjectURL(url);
        return;
      }
      apiBlobUrlRef.current = url;
      setApiBlobUrl(url);
      setApiLoading(false);
      onNotify?.('success', 'Raw video loaded directly from Google Drive API.');
    } catch (err) {
      if (controller.signal.aborted) return;
      setApiLoading(false);
      if (err instanceof DriveAuthError) {
        setApiError('Your Google Drive session expired. Please reconnect Drive and try again.');
        onAuthExpired?.();
        return;
      }
      setApiError(
        err instanceof Error
          ? err.message
          : 'Unable to load the raw video from Google Drive API.'
      );
    }
  };

  const handleEngineSwitch = (next: DriveEngine) => {
    setAdjustOpen(false);
    if (next === 'adaptive') {
      setEngine('adaptive');
      setIframeLoaded(false);
      setIframeKey((k) => k + 1);
      return;
    }
    if (next === 'direct') {
      setEngine('direct');
      setDirectUrlAttempt(0);
      onNotify?.(
        'info',
        'Trying raw Direct Stream (-10s/+10s, volume slider, speed). Works immediately for many files even while Drive is processing.'
      );
      return;
    }
    void startApiRawPlayback(false);
  };

  const handleDirectAttemptFallback = () => {
    if (directUrlAttempt === 0) {
      setDirectUrlAttempt(1);
    }
  };

  const handleReloadAdaptive = () => {
    setIframeLoaded(false);
    setIframeKey((k) => k + 1);
  };

  const effectiveTotalBytes = apiTotalBytes || fileSize;
  const apiPercent =
    effectiveTotalBytes > 0
      ? Math.min(100, Math.round((apiLoadedBytes / effectiveTotalBytes) * 100))
      : 0;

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
            src={activeDirectUrl}
            mimeType={resolvedMime || 'video/mp4'}
            poster={posterUrl}
            title={title}
            originalUrl={originalUrl}
            downloadUrl={downloadUrl}
            screenAdjust={screenAdjust}
            onScreenAdjustChange={onScreenAdjustChange}
            onDurationDetected={onDurationDetected}
            onSwitchToEmbed={() => handleEngineSwitch('adaptive')}
            onTryDriveApi={token ? () => void startApiRawPlayback(false) : undefined}
            tryDriveApiLabel="Play Raw (Drive API)"
            onAutoFallback={directUrlAttempt === 0 ? handleDirectAttemptFallback : undefined}
            autoFallbackTimeoutMs={14000}
          />
        ) : engine === 'api' ? (
          apiBlobUrl ? (
            <CinemaVideoPlayer
              src={apiBlobUrl}
              mimeType={resolvedMime || 'video/mp4'}
              poster={posterUrl}
              title={title}
              originalUrl={originalUrl}
              downloadUrl={downloadUrl}
              screenAdjust={screenAdjust}
              onScreenAdjustChange={onScreenAdjustChange}
              onDurationDetected={onDurationDetected}
              onSwitchToEmbed={() => handleEngineSwitch('adaptive')}
            />
          ) : apiNeedsLargeConfirm ? (
            <div className="relative w-full h-full flex flex-col items-center justify-center bg-[#0c0d10] p-5 sm:p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-[#e6a23c]/15 border border-[#e6a23c]/40 flex items-center justify-center text-[#f3bd63]">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="max-w-md space-y-1.5">
                <p className="font-display text-base font-semibold text-[#f4f5f7]">
                  Large Drive video ({formatBytes(fileSize)})
                </p>
                <p className="text-xs text-[#9ea3ae] leading-relaxed">
                  Loading the entire file into browser memory can use a lot of RAM on phones. Try{' '}
                  <strong className="text-[#f4f5f7]">Direct Stream</strong> or{' '}
                  <strong className="text-[#f4f5f7]">Download</strong> first — or load it anyway on a desktop browser.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => handleEngineSwitch('direct')}
                  className="px-4 py-2 text-xs font-semibold bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors cursor-pointer"
                >
                  Try Direct Stream
                </button>
                <button
                  type="button"
                  onClick={() => void startApiRawPlayback(true)}
                  className="px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-[#f4f5f7] rounded-lg transition-colors cursor-pointer"
                >
                  Load Anyway
                </button>
                <a
                  href={downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-[#f4f5f7] rounded-lg transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
              </div>
            </div>
          ) : apiError ? (
            <div className="relative w-full h-full flex flex-col items-center justify-center bg-[#0c0d10] p-5 sm:p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-[#e5484d]/15 border border-[#e5484d]/40 flex items-center justify-center text-[#f2555a]">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="max-w-md space-y-1.5">
                <p className="font-display text-base font-semibold text-[#f4f5f7]">
                  Drive API playback failed
                </p>
                <p className="text-xs text-[#9ea3ae] leading-relaxed">{apiError}</p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void startApiRawPlayback(true)}
                  className="px-4 py-2 text-xs font-semibold bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors cursor-pointer"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => handleEngineSwitch('direct')}
                  className="px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7] rounded-lg transition-colors cursor-pointer"
                >
                  Try Direct Stream
                </button>
                <a
                  href={downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7] rounded-lg transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
              </div>
            </div>
          ) : (
            <div className="relative w-full h-full flex flex-col items-center justify-center bg-[#0c0d10] p-6 text-center">
              {posterUrl && (
                <img
                  src={posterUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-20"
                />
              )}
              <div className="relative z-10 w-full max-w-sm space-y-3.5">
                <div className="w-12 h-12 mx-auto rounded-full bg-black/75 border border-white/15 flex items-center justify-center">
                  <Loader2 className="w-5 h-5 text-[#e5484d] animate-spin" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[#f4f5f7]">
                    Loading raw video from Google Drive…
                  </p>
                  <p className="text-xs text-[#9ea3ae] tabular-nums">
                    {effectiveTotalBytes > 0
                      ? `${formatBytes(apiLoadedBytes)} / ${formatBytes(effectiveTotalBytes)} · ${apiPercent}%`
                      : `${formatBytes(apiLoadedBytes)} loaded`}
                  </p>
                </div>
                <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full bg-[#e5484d] transition-all duration-200 ${
                      effectiveTotalBytes > 0 ? '' : 'animate-pulse w-1/3'
                    }`}
                    style={effectiveTotalBytes > 0 ? { width: `${Math.max(4, apiPercent)}%` } : undefined}
                  />
                </div>
                <p className="text-[11px] text-[#8b92a1]">
                  Bypasses Google Drive&apos;s &ldquo;still being processed&rdquo; screen completely.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    revokeApiBlob();
                    setEngine('adaptive');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.1] text-[#f4f5f7] rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
              </div>
            </div>
          )
        ) : (
          <div className="relative w-full h-full bg-black overflow-hidden">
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

      {/* Dedicated Drive Player Control Bar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 bg-[#14161b] border border-white/[0.08] rounded-xl px-2.5 sm:px-3 py-2">
        {/* Engine Switcher */}
        <div
          className={`grid ${token ? 'grid-cols-3' : 'grid-cols-2'} sm:flex items-center gap-1 bg-[#0c0d10] border border-white/[0.06] rounded-lg p-0.5 w-full sm:w-auto`}
        >
          <button
            type="button"
            onClick={() => handleEngineSwitch('adaptive')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-2 sm:px-2.5 py-1.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              engine === 'adaptive'
                ? 'bg-[#e5484d] text-white'
                : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
            }`}
            title="Official Google Drive adaptive streaming (HD–360p)"
          >
            <HardDrive className="w-3.5 h-3.5 shrink-0" />
            Adaptive
          </button>
          <button
            type="button"
            onClick={() => handleEngineSwitch('direct')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-2 sm:px-2.5 py-1.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              engine === 'direct'
                ? 'bg-[#e5484d] text-white'
                : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
            }`}
            title="Stream raw file directly (works even while Drive is processing)"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            Direct
          </button>
          {token && (
            <button
              type="button"
              onClick={() => handleEngineSwitch('api')}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-2 sm:px-2.5 py-1.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                engine === 'api'
                  ? 'bg-[#e5484d] text-white'
                  : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
              }`}
              title="Authenticated Drive API raw playback — bypasses 'still being processed'"
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              Drive API
            </button>
          )}
        </div>

        {/* Right Quick Controls */}
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {canFixSharing && onFixSharing && (
            <button
              type="button"
              disabled={fixingSharing}
              onClick={onFixSharing}
              title="Enable Anyone-with-link access on Google Drive so viewers can play this file"
              className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium bg-[#e6a23c]/20 hover:bg-[#e6a23c]/30 border border-[#e6a23c]/40 text-[#f3bd63] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {fixingSharing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              {fixingSharing ? 'Fixing…' : 'Enable Public Play'}
            </button>
          )}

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
            href={downloadUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-[#d6d9e0] hover:text-white rounded-lg transition-colors whitespace-nowrap"
            title="Download raw video file"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Save</span>
          </a>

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

      {/* Bypass Helper Strip for "This video file is still being processed for playback" */}
      {engine === 'adaptive' && (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 border ${
            processingLikely
              ? 'bg-[#e6a23c]/12 border-[#e6a23c]/35 text-[#f3bd63]'
              : 'bg-[#14161b] border-white/[0.06] text-[#9ea3ae]'
          }`}
        >
          <div className="space-y-0.5 text-[11px] leading-relaxed">
            <p className={`font-medium ${processingLikely ? 'text-[#f3bd63]' : 'text-[#d6d9e0]'}`}>
              {processingLikely
                ? 'Google Drive is still processing this video for adaptive streaming.'
                : 'Seeing “This video file is still being processed for playback”?'}
            </p>
            <p className="text-[11px] text-[#9ea3ae]">
              {isPublicShared === false
                ? 'Enable Public Play first if viewers cannot access the file, or play the raw file right now below.'
                : 'Google Drive can take minutes to hours to transcode new, large, or MKV/HEVC uploads. Play the raw file now instead of waiting:'}
              {fileSize > 0 ? ` (${formatBytes(fileSize)})` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {token && (
              <button
                type="button"
                onClick={() => void startApiRawPlayback(false)}
                className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 text-xs font-semibold bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                Play Raw Now
              </button>
            )}
            <button
              type="button"
              onClick={() => handleEngineSwitch('direct')}
              className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                token
                  ? 'bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.1] text-[#f4f5f7]'
                  : 'bg-[#e5484d] hover:bg-[#f2555a] text-white font-semibold'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              Try Direct Stream
            </button>
            <a
              href={downloadUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.1] text-[#d6d9e0] hover:text-white rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </a>
          </div>
        </div>
      )}

      {engine === 'direct' && (
        <p className="text-[11px] text-[#6c727f] px-1">
          Streaming the raw Google Drive file directly (attempt {directUrlAttempt + 1}/2). If Google Drive blocks public streaming for large files,{' '}
          {token ? 'tap Drive API to play it directly with your Google sign-in, ' : ''}
          tap Save to download, or wait for Drive Adaptive to finish processing.
        </p>
      )}

      {engine === 'api' && apiBlobUrl && (
        <p className="text-[11px] text-[#6c727f] px-1">
          Playing the raw original file loaded straight from Google Drive API — instant seeking, -10s/+10s, volume, speed &amp; screen fit active.
        </p>
      )}
    </div>
  );
}
