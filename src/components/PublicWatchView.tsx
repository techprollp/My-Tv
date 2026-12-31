import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  Clock,
  ExternalLink,
  Maximize,
  Maximize2,
  Minimize,
  Pencil,
  Play,
  Server,
  Settings2,
  Share2,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import type { MovieRecord } from '../types';
import {
  formatBytes,
  formatDuration,
  formatRelativeDate,
  formatReleaseDate,
  getAvailableQualityTiers,
} from '../lib/format';
import { DriveImage } from './DriveImage';
import { CinemaVideoPlayer } from './CinemaVideoPlayer';
import { DriveDedicatedPlayer } from './DriveDedicatedPlayer';
import { updateMovieRecord } from '../lib/catalogApi';
import {
  DriveAuthError,
  getPublicDriveThumbnailUrl,
  setDriveFilePublicReadable,
} from '../lib/driveApi';
import {
  isDirectVideoMime,
  resolveLinkEntry,
  resolveMoviePlayback,
  type ResolvedPlayback,
} from '../lib/watchLink';
import {
  cycleFitMode,
  DEFAULT_SCREEN_ADJUST,
  getContainerAspectClass,
  getFitModeLabel,
  getMediaTransformAndFilter,
  isScreenAdjustModified,
  ScreenAdjustPopover,
  type ScreenAdjustState,
} from './ScreenFitControls';

interface PublicWatchViewProps {
  movie: MovieRecord;
  upNextMovies: MovieRecord[];
  token: string | null;
  canEdit: boolean;
  isStarred: boolean;
  onToggleStar: (movie: MovieRecord) => void;
  onBack: () => void;
  onSelectMovie: (movie: MovieRecord) => void;
  onEdit?: (movie: MovieRecord) => void;
  onRefreshMovie?: () => Promise<void>;
  onAuthExpired?: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function PublicWatchView({
  movie,
  upNextMovies,
  token,
  canEdit,
  isStarred,
  onToggleStar,
  onBack,
  onSelectMovie,
  onEdit,
  onRefreshMovie,
  onAuthExpired,
  onNotify,
}: PublicWatchViewProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [selectedQuality, setSelectedQuality] = useState<string>('Auto');
  const [expandedDesc, setExpandedDesc] = useState(false);
  const [copied, setCopied] = useState(false);
  const [modeOverride, setModeOverride] = useState<'auto' | 'direct' | 'embed'>('auto');
  const [screenAdjust, setScreenAdjust] = useState<ScreenAdjustState>(DEFAULT_SCREEN_ADJUST);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [isStageFullscreen, setIsStageFullscreen] = useState(false);
  const [detectedDuration, setDetectedDuration] = useState<number>(0);
  const [teraboxTryEmbed, setTeraboxTryEmbed] = useState(false);
  const [activeLinkIndex, setActiveLinkIndex] = useState(0);
  const [fixingSharing, setFixingSharing] = useState(false);

  useEffect(() => {
    setSelectedQuality('Auto');
    setExpandedDesc(false);
    setCopied(false);
    setModeOverride('auto');
    setScreenAdjust(DEFAULT_SCREEN_ADJUST);
    setAdjustOpen(false);
    setDetectedDuration(0);
    setTeraboxTryEmbed(false);
    setActiveLinkIndex(0);
  }, [movie.id]);

  useEffect(() => {
    const onFs = () => setIsStageFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleStageFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  };

  const displayDuration = movie.durationSeconds > 0 ? movie.durationSeconds : detectedDuration;

  const qualityTiers = getAvailableQualityTiers(movie.maxQuality);
  const primaryPlayback = useMemo(() => resolveMoviePlayback(movie), [movie]);

  const allLinks = useMemo(() => {
    const list: {
      id: string;
      label: string;
      subLabel: string;
      playback: ResolvedPlayback;
      isPrimary: boolean;
    }[] = [];

    if (movie.mimeType !== 'video/upcoming') {
      list.push({
        id: 'primary',
        label: 'Server 1',
        subLabel: primaryPlayback.label,
        playback: primaryPlayback,
        isPrimary: true,
      });
    }

    if (Array.isArray(movie.extraLinks)) {
      movie.extraLinks.forEach((entry, idx) => {
        const resolved = resolveLinkEntry(entry);
        if (!resolved) return;
        list.push({
          id: `extra-${idx}`,
          label: entry.label || `Server ${list.length + 1}`,
          subLabel: resolved.label,
          playback: resolved,
          isPrimary: false,
        });
      });
    }

    return list;
  }, [movie.mimeType, movie.extraLinks, primaryPlayback]);

  const safeLinkIdx = allLinks.length > 0 ? Math.min(activeLinkIndex, allLinks.length - 1) : 0;
  const activeLink = allLinks[safeLinkIdx] || null;
  const playback = activeLink ? activeLink.playback : primaryPlayback;

  const activeKind =
    modeOverride === 'direct'
      ? 'direct'
      : modeOverride === 'embed' &&
        playback.kind !== 'drive' &&
        playback.kind !== 'youtube' &&
        playback.kind !== 'vimeo' &&
        playback.kind !== 'terabox'
      ? 'embed'
      : playback.kind;
  const previewUrl =
    activeKind === 'direct' ? playback.originalUrl : playback.playerUrl;
  const directMime = isDirectVideoMime(playback.mimeType) ? playback.mimeType : 'video/mp4';
  const driveOpenUrl = playback.originalUrl;
  const teraboxHasEmbed =
    activeKind === 'terabox' && playback.playerUrl.includes('/sharing/embed');
  const extractDriveIdFromUrl = (url: string): string | null => {
    const match = url.match(/\/file\/d\/([a-zA-Z0-9_-]{10,128})/);
    return match ? match[1] : null;
  };
  const resolvedDriveId =
    activeKind === 'drive'
      ? playback.driveFileId || extractDriveIdFromUrl(playback.playerUrl) || movie.driveFileId
      : movie.driveFileId;

  const handleSelectServer = (index: number) => {
    if (index === safeLinkIdx) return;
    setActiveLinkIndex(index);
    setModeOverride('auto');
    setTeraboxTryEmbed(false);
    setDetectedDuration(0);
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?watch=${encodeURIComponent(
      movie.id
    )}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onNotify('success', 'Watch link copied to clipboard.');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      onNotify('info', 'Copy the URL from your browser address bar to share.');
    }
  };

  const isUpcomingAnnouncement =
    movie.isUpcoming && movie.mimeType === 'video/upcoming' && allLinks.length === 0;
  const expectedReleaseLabel = formatReleaseDate(movie.expectedReleaseDate);

  return (
    <div className="max-w-[1600px] mx-auto px-3.5 sm:px-6 pt-5 pb-24">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2.5 min-h-[44px] px-4 py-2.5 rounded-lg bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-base font-medium text-[#f4f5f7] transition-colors mb-4 cursor-pointer"
      >
        <ArrowLeft className="w-5 h-5" />
        Back to Movies
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Main Watch Column (YouTube style) */}
        <div className="lg:col-span-8 space-y-4">
          {movie.isUpcoming && !isUpcomingAnnouncement && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#e6a23c]/12 border border-[#e6a23c]/35 rounded-xl px-4 py-2.5 text-xs text-[#f3bd63]">
              <span className="inline-flex items-center gap-2 font-medium">
                <CalendarClock className="w-4 h-4 shrink-0" />
                Upcoming Movie{expectedReleaseLabel ? ` · Expected ${expectedReleaseLabel}` : ''}
              </span>
              <span className="text-[#c7cbd3]">Preview / teaser playing below</span>
            </div>
          )}

          {isUpcomingAnnouncement ? (
            <div className="relative w-full aspect-video max-h-[75dvh] rounded-xl overflow-hidden bg-[#0c0d10] border border-[#e6a23c]/30 shadow-2xl flex flex-col items-center justify-center p-6 text-center">
              <DriveImage
                driveFileId={movie.posterDriveFileId || movie.driveFileId}
                posterUrl={movie.posterUrl}
                isPosterFile={Boolean(movie.posterDriveFileId)}
                alt={movie.title}
                seed={movie.driveFileId || movie.title}
                token={token}
                className="absolute inset-0 w-full h-full object-cover opacity-50"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/65 to-[#0c0d10]/40" />
              <div className="relative z-10 max-w-md space-y-3">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/75 border border-[#e6a23c]/45 text-[#f3bd63] text-xs font-semibold uppercase tracking-wide">
                  <CalendarClock className="w-3.5 h-3.5" />
                  Coming Soon
                </span>
                <h2 className="font-display text-xl sm:text-3xl font-bold text-[#f4f5f7] text-balance">
                  {movie.title}
                </h2>
                <p className="text-xs sm:text-sm text-[#d6d9e0]">
                  {expectedReleaseLabel
                    ? `Expected release: ${expectedReleaseLabel}`
                    : 'This movie is scheduled for release soon. Star it to keep it handy!'}
                </p>
              </div>
            </div>
          ) : activeKind === 'drive' ? (
            <DriveDedicatedPlayer
              key={resolvedDriveId}
              driveFileId={resolvedDriveId}
              title={movie.title}
              originalUrl={driveOpenUrl}
              token={token}
              onAuthExpired={onAuthExpired}
              mimeType={activeLink?.isPrimary ? movie.mimeType : playback.mimeType}
              posterUrl={
                movie.posterUrl ||
                (movie.posterDriveFileId
                  ? getPublicDriveThumbnailUrl(movie.posterDriveFileId, 1280)
                  : getPublicDriveThumbnailUrl(resolvedDriveId, 1280))
              }
              maxQuality={movie.maxQuality}
              isPublicShared={activeLink?.isPrimary ? movie.isPublicShared : true}
              canFixSharing={
                canEdit && Boolean(token) && Boolean(activeLink?.isPrimary) && movie.isPublicShared === false
              }
              fixingSharing={fixingSharing}
              onFixSharing={() => {
                if (!token) return;
                setFixingSharing(true);
                void (async () => {
                  try {
                    await setDriveFilePublicReadable(token, movie.driveFileId);
                    if (movie.posterDriveFileId) {
                      await setDriveFilePublicReadable(token, movie.posterDriveFileId).catch(() => {});
                    }
                    await updateMovieRecord(movie.id, { isPublicShared: true });
                    await onRefreshMovie?.();
                    onNotify('success', 'Public Google Drive playback enabled for this movie.');
                  } catch (err) {
                    if (err instanceof DriveAuthError) {
                      onAuthExpired?.();
                      return;
                    }
                    onNotify(
                      'error',
                      err instanceof Error ? err.message : 'Unable to update Google Drive sharing.'
                    );
                  } finally {
                    setFixingSharing(false);
                  }
                })();
              }}
              screenAdjust={screenAdjust}
              onScreenAdjustChange={setScreenAdjust}
              onDurationDetected={(sec) => {
                if (sec > 0) setDetectedDuration(sec);
              }}
              onNotify={onNotify}
            />
          ) : (
            <div
              ref={stageRef}
              className={`relative w-full ${getContainerAspectClass(
                screenAdjust.aspectRatio,
                isStageFullscreen
              )} bg-black rounded-xl overflow-hidden border border-white/[0.08]`}
            >
              {activeKind === 'redirect' ? (
                <div className="relative w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0c0d10]">
                  <DriveImage
                    driveFileId={movie.posterDriveFileId || movie.driveFileId}
                    posterUrl={movie.posterUrl}
                    isPosterFile={Boolean(movie.posterDriveFileId)}
                    alt={movie.title}
                    seed={movie.driveFileId || movie.title}
                    token={token}
                    className="absolute inset-0 w-full h-full object-cover opacity-40"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/70 to-[#0c0d10]/50" />
                  <div className="relative z-10 space-y-4 max-w-md">
                    <h2 className="font-display text-lg sm:text-xl font-bold text-[#f4f5f7] text-balance">
                      {movie.title}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#c7cbd3]">
                      Watch this video on its original page &amp; player in a new tab.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                      <a
                        href={driveOpenUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors shadow-lg"
                      >
                        <ExternalLink className="w-4 h-4" />
                        Open Original Page &amp; Player
                      </a>
                      <button
                        type="button"
                        onClick={() => setModeOverride('direct')}
                        className="px-4 py-3 text-xs font-medium bg-white/10 hover:bg-white/15 text-[#f4f5f7] rounded-lg transition-colors cursor-pointer"
                      >
                        Try In-App Player
                      </button>
                    </div>
                  </div>
                </div>
              ) : activeKind === 'terabox' ? (
                teraboxTryEmbed && teraboxHasEmbed ? (
                  <div className="relative w-full h-full bg-black overflow-hidden">
                    <iframe
                      key={playback.playerUrl}
                      src={playback.playerUrl}
                      title={movie.title}
                      allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                      allowFullScreen
                      referrerPolicy="no-referrer"
                      style={getMediaTransformAndFilter(screenAdjust, true)}
                      className="w-full h-full border-0"
                    />
                    <div className="absolute top-3 right-3 z-10 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTeraboxTryEmbed(false)}
                        className="px-2.5 py-1.5 text-[11px] font-medium bg-black/75 hover:bg-black text-white rounded-lg border border-white/15 cursor-pointer"
                      >
                        Watch Card
                      </button>
                      <a
                        href={driveOpenUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open in TeraBox
                      </a>
                    </div>
                  </div>
                ) : (
                  <div className="relative w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0c0d10]">
                    <DriveImage
                      driveFileId={movie.posterDriveFileId || movie.driveFileId}
                      posterUrl={movie.posterUrl}
                      isPosterFile={Boolean(movie.posterDriveFileId)}
                      alt={movie.title}
                      seed={movie.driveFileId || movie.title}
                      token={token}
                      className="absolute inset-0 w-full h-full object-cover opacity-40"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/70 to-[#0c0d10]/50" />
                    <div className="relative z-10 space-y-4 max-w-md">
                      <h2 className="font-display text-lg sm:text-xl font-bold text-[#f4f5f7] text-balance">
                        {movie.title}
                      </h2>
                      <p className="text-xs sm:text-sm text-[#c7cbd3]">
                        Open directly in TeraBox for smooth playback, or try the in-app embed
                        player below.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                        <a
                          href={driveOpenUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors shadow-lg"
                        >
                          <ExternalLink className="w-4 h-4" />
                          Open &amp; Play in TeraBox
                        </a>
                        {teraboxHasEmbed && (
                          <button
                            type="button"
                            onClick={() => setTeraboxTryEmbed(true)}
                            className="inline-flex items-center gap-1.5 px-4 py-3 text-xs font-medium bg-white/10 hover:bg-white/15 text-[#f4f5f7] rounded-lg transition-colors cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Try TeraBox Embed
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-[#9ea3ae]">
                        Some networks block embedded TeraBox frames — use Open &amp; Play in
                        TeraBox if the embed stays blank.
                      </p>
                    </div>
                  </div>
                )
              ) : activeKind === 'direct' ? (
                <CinemaVideoPlayer
                  src={previewUrl}
                  mimeType={directMime}
                  poster={movie.posterUrl || undefined}
                  title={movie.title}
                  originalUrl={driveOpenUrl}
                  screenAdjust={screenAdjust}
                  onScreenAdjustChange={setScreenAdjust}
                  onDurationDetected={(sec) => {
                    if (sec > 0) setDetectedDuration(sec);
                  }}
                  onSwitchToEmbed={
                    playback.kind !== 'drive' &&
                    playback.kind !== 'youtube' &&
                    playback.kind !== 'vimeo' &&
                    playback.kind !== 'terabox'
                      ? () => setModeOverride('embed')
                      : undefined
                  }
                />
              ) : (
                <div className="w-full h-full bg-black overflow-hidden">
                  <iframe
                    key={previewUrl}
                    src={previewUrl}
                    title={movie.title}
                    allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                    allowFullScreen
                    referrerPolicy={
                      activeKind === 'youtube' || activeKind === 'vimeo'
                        ? 'strict-origin-when-cross-origin'
                        : 'no-referrer'
                    }
                    style={getMediaTransformAndFilter(screenAdjust, true)}
                    className="w-full h-full border-0"
                  />
                </div>
              )}

              {isStageFullscreen && activeKind !== 'direct' && (
                <button
                  type="button"
                  onClick={toggleStageFullscreen}
                  aria-label="Exit fullscreen"
                  className="fixed top-4 right-4 z-50 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-black/75 hover:bg-black/90 text-white text-xs font-medium border border-white/15 cursor-pointer"
                >
                  <Minimize className="w-4 h-4" />
                  Exit Fullscreen
                </button>
              )}
            </div>
          )}

          {/* Multi-Link Server / Source Switcher */}
          {allLinks.length > 1 && (
            <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-3 sm:p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#f4f5f7]">
                  <Server className="w-3.5 h-3.5 text-[#e5484d]" />
                  Switch Watch Server / Link
                </span>
                <span className="text-[11px] font-mono tabular-nums text-[#6c727f]">
                  {allLinks.length} links available
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {allLinks.map((linkItem, idx) => {
                  const isActive = idx === safeLinkIdx;
                  return (
                    <button
                      key={linkItem.id}
                      type="button"
                      onClick={() => handleSelectServer(idx)}
                      aria-pressed={isActive}
                      className={`inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-medium transition-colors border cursor-pointer ${
                        isActive
                          ? 'bg-[#e5484d] border-[#e5484d] text-white shadow-sm'
                          : 'bg-[#0c0d10] hover:bg-[#1b1e25] border-white/10 text-[#d6d9e0]'
                      }`}
                    >
                      <Play className={`w-3 h-3 shrink-0 ${isActive ? 'fill-current' : ''}`} />
                      <span>{linkItem.label}</span>
                      <span
                        className={`text-[10px] font-normal ${
                          isActive ? 'text-white/85' : 'text-[#6c727f]'
                        }`}
                      >
                        {linkItem.subLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Title & Action Bar */}
          <div className="space-y-3">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#f4f5f7] leading-snug text-balance">
              {movie.title}
            </h1>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#1b1e25] text-[#f4f5f7] font-display text-sm font-bold flex items-center justify-center shrink-0">
                  {movie.title.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#f4f5f7] truncate">
                    {movie.genre} · {movie.releaseYear}
                  </p>
                  <p className="text-xs text-[#9ea3ae] tabular-nums">
                    {movie.rating} · {movie.viewCount} views ·{' '}
                    {formatRelativeDate(movie.createdAt?.toDate() ?? null)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Screen Fit cycle button (shown here for non-Drive playable players; Drive player has its own control bar) */}
                {!isUpcomingAnnouncement && activeKind !== 'redirect' && activeKind !== 'drive' && (
                  <button
                    type="button"
                    onClick={() =>
                      setScreenAdjust((prev) => ({
                        ...prev,
                        fitMode: cycleFitMode(prev.fitMode),
                      }))
                    }
                    title="Cycle screen fit (Fit / Fill / Stretch / 125% / 150%)"
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer border ${
                      screenAdjust.fitMode !== 'contain'
                        ? 'bg-[#e5484d]/20 border-[#e5484d]/45 text-white'
                        : 'bg-[#1b1e25] hover:bg-[#272b35] border-white/[0.08] text-[#f4f5f7]'
                    }`}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    {getFitModeLabel(screenAdjust.fitMode)}
                  </button>
                )}

                {/* Screen Fit & Picture Adjustment popover */}
                {!isUpcomingAnnouncement && activeKind !== 'redirect' && activeKind !== 'drive' && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setAdjustOpen((p) => !p)}
                      aria-expanded={adjustOpen}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer border ${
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
                        onChange={setScreenAdjust}
                        onClose={() => setAdjustOpen(false)}
                        placement="down"
                      />
                    )}
                  </div>
                )}

                {/* Fullscreen wrapper button for Embed/TeraBox players to preserve screen fit & filters */}
                {!isUpcomingAnnouncement &&
                  activeKind !== 'direct' &&
                  activeKind !== 'redirect' &&
                  activeKind !== 'drive' && (
                    <button
                      type="button"
                      onClick={toggleStageFullscreen}
                      title="Fullscreen with screen fit & adjustments"
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {isStageFullscreen ? (
                        <Minimize className="w-3.5 h-3.5" />
                      ) : (
                        <Maximize className="w-3.5 h-3.5" />
                      )}
                      Full
                    </button>
                  )}

                {/* Quality Selector reflecting full-quality upload down to 360p */}
                {!isUpcomingAnnouncement && (
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#1b1e25] border border-white/[0.08] text-xs text-[#f4f5f7]">
                    <Settings2 className="w-3.5 h-3.5 text-[#9ea3ae]" />
                    <select
                      value={selectedQuality}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedQuality(val);
                        if (val !== 'Auto') {
                          onNotify(
                            'info',
                            `Use the gear icon inside the video player to lock ${val}. Source uploaded at ${
                              movie.maxQuality || 'full'
                            } quality.`
                          );
                        }
                      }}
                      aria-label="Video quality preference"
                      className="bg-transparent text-[#f4f5f7] font-medium focus:outline-none cursor-pointer"
                    >
                      <option value="Auto" className="bg-[#14161b]">
                        Auto ({qualityTiers[0]}–360p)
                      </option>
                      {qualityTiers.map((q) => (
                        <option key={q} value={q} className="bg-[#14161b]">
                          {q}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <button
                  type="button"
                  onClick={() => onToggleStar(movie)}
                  aria-pressed={isStarred}
                  className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer border ${
                    isStarred
                      ? 'bg-[#e5484d]/15 border-[#e5484d]/40 text-[#ffd5d6]'
                      : 'bg-[#1b1e25] hover:bg-[#272b35] border-transparent text-[#f4f5f7]'
                  }`}
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      isStarred ? 'fill-[#e5484d] text-[#e5484d]' : ''
                    }`}
                  />
                  {isStarred ? 'Starred' : 'Star'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#46a758]" /> : <Share2 className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Share'}
                </button>

                {!isUpcomingAnnouncement &&
                  playback.kind !== 'drive' &&
                  playback.kind !== 'youtube' &&
                  playback.kind !== 'vimeo' &&
                  playback.kind !== 'terabox' && (
                    <button
                      type="button"
                      onClick={() =>
                        setModeOverride(activeKind === 'direct' ? 'embed' : 'direct')
                      }
                      className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {activeKind === 'direct' ? 'Embed Player' : 'Direct Player'}
                    </button>
                  )}

                {!isUpcomingAnnouncement && playback.kind !== 'drive' && (
                  <a
                    href={driveOpenUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {playback.kind === 'terabox' ? 'Open TeraBox' : 'Open Link'}
                  </a>
                )}

                {canEdit && onEdit && (
                  <button
                    type="button"
                    onClick={() => onEdit(movie)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* YouTube-style Description Box */}
          <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-4 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#f4f5f7] tabular-nums">
              <span>{movie.viewCount} views</span>
              <span aria-hidden="true">·</span>
              <span>{movie.releaseYear}</span>
              {displayDuration > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Clock className="w-3 h-3 text-[#9ea3ae]" />
                    {formatDuration(displayDuration)}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                Source: {movie.maxQuality || 'Full Quality'}
                {movie.sourceWidth && movie.sourceHeight
                  ? ` (${movie.sourceWidth}×${movie.sourceHeight})`
                  : ''}
              </span>
              {movie.fileSizeBytes > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(movie.fileSizeBytes)}</span>
                </>
              )}
            </div>

            <p
              className={`text-sm text-[#c7cbd3] leading-relaxed whitespace-pre-line ${
                expandedDesc ? '' : 'line-clamp-3'
              }`}
            >
              {movie.synopsis ||
                (isUpcomingAnnouncement
                  ? 'This title is coming soon to My TV Drive. Check back on the release date to stream it here.'
                  : playback.kind === 'drive'
                  ? 'Full-quality video streamed directly from Google Drive.'
                  : `Streaming via ${playback.label} link.`)}
            </p>

            {movie.synopsis.length > 140 && (
              <button
                type="button"
                onClick={() => setExpandedDesc((prev) => !prev)}
                className="text-xs font-semibold text-[#f4f5f7] hover:text-[#e5484d] transition-colors cursor-pointer"
              >
                {expandedDesc ? 'Show less' : 'Show more'}
              </button>
            )}

            <p className="text-xs text-[#6c727f] pt-1">
              {isUpcomingAnnouncement
                ? expectedReleaseLabel
                  ? `Scheduled for release around ${expectedReleaseLabel}. Star this movie to find it quickly when it goes live.`
                  : 'Scheduled for release soon. Star this movie to find it quickly when it goes live.'
                : playback.kind === 'drive'
                ? `Dedicated Google Drive player: Direct Player includes -10s/+10s seek, volume slider, screen fit, speed & fullscreen on all devices. Switch to Drive Adaptive (${qualityTiers[0]}–360p) anytime.`
                : playback.kind === 'terabox'
                ? 'Hosted on TeraBox. Use "Open & Play in TeraBox" for reliable playback, or try the embedded player option above.'
                : `Hosted via ${playback.label}. If embedded playback is blocked by the host, use "Open Link" above to watch directly.`}
            </p>
          </div>
        </div>

        {/* Right Rail: Up Next (YouTube style) */}
        <aside className="lg:col-span-4 space-y-3">
          <h2 className="font-display text-sm font-semibold text-[#f4f5f7]">Up Next</h2>
          {upNextMovies.length === 0 ? (
            <p className="text-xs text-[#6c727f]">No other published movies yet.</p>
          ) : (
            <div className="space-y-3">
              {upNextMovies.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectMovie(item)}
                  className="w-full flex gap-3 text-left group rounded-lg hover:bg-white/[0.04] p-1.5 -mx-1.5 transition-colors cursor-pointer"
                >
                  <div className="relative w-40 aspect-video rounded-lg overflow-hidden bg-[#14161b] shrink-0">
                    <DriveImage
                      driveFileId={item.posterDriveFileId || item.driveFileId}
                      posterUrl={item.posterUrl}
                      isPosterFile={Boolean(item.posterDriveFileId)}
                      alt={item.title}
                      seed={item.driveFileId || item.title}
                      token={token}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                      <Play className="w-5 h-5 text-white fill-current opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    {item.durationSeconds > 0 && (
                      <span className="absolute bottom-1 right-1 bg-black/82 text-white text-[10px] font-mono tabular-nums px-1 py-0.5 rounded">
                        {formatDuration(item.durationSeconds)}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 py-0.5">
                    <p className="font-display text-sm font-semibold text-[#f4f5f7] line-clamp-2 leading-snug group-hover:text-white">
                      {item.title}
                    </p>
                    <p className="text-xs text-[#9ea3ae] mt-1 truncate">
                      {item.genre} · {item.releaseYear}
                    </p>
                    <p className="text-xs text-[#6c727f] tabular-nums mt-0.5">
                      {item.viewCount} views
                      {item.maxQuality ? ` · ${item.maxQuality}` : ''}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
