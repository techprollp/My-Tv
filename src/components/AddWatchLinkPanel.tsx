import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Loader2,
  Play,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  MOVIE_GENRES,
  MOVIE_RATINGS,
  MOVIE_VISIBILITIES,
  VIDEO_QUALITY_TIERS,
  type MovieGenre,
  type MovieRating,
  type MovieVisibility,
  type VideoQualityTier,
} from '../types';
import { createMovieRecord } from '../lib/catalogApi';
import {
  appendMimeParamToUrl,
  DIRECT_MIME_OPTIONS,
  generateExternalMovieFileId,
  isValidSafePosterUrl,
  parseWatchUrl,
  sanitizeRawWatchInput,
  type PlayModeOverride,
} from '../lib/watchLink';
import { CinemaVideoPlayer } from './CinemaVideoPlayer';
import {
  MultiLinksEditor,
  validateAndBuildExtraLinks,
  type DraftExtraLink,
} from './MultiLinksEditor';

interface AddWatchLinkPanelProps {
  user: User;
  defaultAutoPublish: boolean;
  onCreated: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onViewCatalog: () => void;
}

export function AddWatchLinkPanel({
  user,
  defaultAutoPublish,
  onCreated,
  onNotify,
  onViewCatalog,
}: AddWatchLinkPanelProps) {
  const [watchUrl, setWatchUrl] = useState('');
  const [title, setTitle] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [genre, setGenre] = useState<MovieGenre>('Action');
  const [releaseYear, setReleaseYear] = useState(new Date().getFullYear());
  const [rating, setRating] = useState<MovieRating>('Unrated');
  const [maxQuality, setMaxQuality] = useState<VideoQualityTier>('1080p');
  const [visibility, setVisibility] = useState<MovieVisibility>(
    defaultAutoPublish ? 'published' : 'draft'
  );
  const [featured, setFeatured] = useState(false);
  const [isUpcoming, setIsUpcoming] = useState(false);
  const [expectedReleaseDate, setExpectedReleaseDate] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [playMode, setPlayMode] = useState<PlayModeOverride>('auto');
  const [directMime, setDirectMime] = useState<string>('video/mp4');
  const [teraboxTryEmbed, setTeraboxTryEmbed] = useState(false);
  const [extraLinks, setExtraLinks] = useState<DraftExtraLink[]>([]);

  const parsed = useMemo(() => {
    if (!watchUrl.trim()) return null;
    return parseWatchUrl(watchUrl);
  }, [watchUrl]);

  const effectiveKind = useMemo(() => {
    if (!parsed?.valid || !parsed.kind) return null;
    if (playMode === 'redirect') return 'redirect';
    if (playMode === 'direct') return 'direct';
    if (playMode === 'embed') {
      return parsed.kind === 'drive' ||
        parsed.kind === 'youtube' ||
        parsed.kind === 'vimeo' ||
        parsed.kind === 'terabox'
        ? parsed.kind
        : 'embed';
    }
    return parsed.kind;
  }, [parsed, playMode]);

  const effectiveMime = useMemo(() => {
    if (effectiveKind === 'redirect') return 'video/redirect';
    if (effectiveKind === 'direct') {
      if (parsed?.mimeType && parsed.mimeType.startsWith('video/') && playMode === 'auto') {
        return parsed.mimeType;
      }
      return directMime;
    }
    if (effectiveKind === 'embed') return 'video/external-link';
    return parsed?.mimeType || 'video/external-link';
  }, [effectiveKind, parsed, playMode, directMime]);

  const effectivePreviewUrl = useMemo(() => {
    if (!parsed?.valid) return '';
    if (effectiveKind === 'direct') return parsed.originalUrl || '';
    return parsed.embedUrl || parsed.originalUrl || '';
  }, [parsed, effectiveKind]);

  const effectivePosterUrl = useMemo(() => {
    const custom = posterUrl.trim();
    if (custom && isValidSafePosterUrl(custom)) return custom;
    return parsed?.posterUrl || '';
  }, [posterUrl, parsed]);

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        const cleaned = sanitizeRawWatchInput(text);
        setWatchUrl(cleaned);
        setShowPreview(true);
        onNotify('info', 'Link pasted from clipboard.');
      } else {
        onNotify('info', 'Clipboard is empty.');
      }
    } catch {
      onNotify('info', 'Press Ctrl+V / Cmd+V inside the link box to paste.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = parseWatchUrl(watchUrl);
    if (!check.valid || !check.originalUrl || !check.kind) {
      onNotify('error', check.error || 'Please paste a valid online watching link.');
      return;
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      onNotify('error', 'Enter a movie title before saving.');
      return;
    }

    if (posterUrl.trim() && !isValidSafePosterUrl(posterUrl)) {
      onNotify('error', 'Poster URL must start with https:// or http://.');
      return;
    }

    const builtExtras = validateAndBuildExtraLinks(extraLinks);
    if (!builtExtras.ok) {
      onNotify('error', builtExtras.error);
      return;
    }

    setSaving(true);
    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8);

      let hostLabel = 'online-link';
      try {
        hostLabel = new URL(check.originalUrl).hostname.replace(/^www\./, '');
      } catch {
        // keep default
      }

      const driveFileId =
        check.kind === 'drive' && check.driveFileId
          ? check.driveFileId
          : generateExternalMovieFileId();

      const folderLabel =
        check.kind === 'drive'
          ? 'Google Drive Link'
          : check.kind === 'terabox'
          ? 'TeraBox Link'
          : 'Online Link';
      const folderId =
        check.kind === 'drive'
          ? 'drive-link'
          : check.kind === 'terabox'
          ? 'terabox-link'
          : 'online-link';
      const posterToSave = posterUrl.trim() || check.posterUrl || undefined;

      await createMovieRecord({
        title: trimmedTitle,
        synopsis: synopsis.trim(),
        genre,
        releaseYear: Number(releaseYear) || new Date().getFullYear(),
        durationSeconds: 0,
        rating,
        visibility,
        featured,
        driveFileId,
        driveFolderId: folderId,
        driveFolderName: folderLabel,
        driveWebViewLink: check.originalUrl,
        ...(builtExtras.links.length > 0 ? { extraLinks: builtExtras.links } : {}),
        posterUrl: posterToSave,
        fileName: `${hostLabel.slice(0, 120)}`,
        mimeType: effectiveMime || check.mimeType || 'video/external-link',
        fileSizeBytes: 0,
        maxQuality,
        isPublicShared: visibility === 'published',
        isUpcoming,
        ...(isUpcoming && expectedReleaseDate ? { expectedReleaseDate } : {}),
        tags,
        uploadedByUid: user.uid,
        uploadedByEmail: user.email || undefined,
      });

      await onCreated();
      onNotify(
        'success',
        visibility === 'published'
          ? `"${trimmedTitle}" published to My TV Drive.`
          : `"${trimmedTitle}" saved as ${visibility}.`
      );
      setWatchUrl('');
      setTitle('');
      setSynopsis('');
      setPosterUrl('');
      setTagsInput('');
      setFeatured(false);
      setIsUpcoming(false);
      setExpectedReleaseDate('');
      setExtraLinks([]);
      setShowPreview(false);
      onViewCatalog();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save watch link.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-[#14161b] border border-white/[0.08] rounded-xl p-4 sm:p-6 md:p-7 space-y-5 sm:space-y-6 max-w-3xl"
    >
      <div className="space-y-1">
        <h2 className="font-display text-lg font-semibold text-[#f4f5f7] flex items-center gap-2">
          <Link2 className="w-5 h-5 text-[#e5484d]" />
          Paste Online Watching Link
        </h2>
        <p className="text-xs text-[#9ea3ae] leading-relaxed">
          Add a movie or video using a Google Drive share link, TeraBox link, YouTube, Vimeo,
          direct MP4/WebM URL, or HTTPS embed URL — plus optional backup servers or mirror links
          for the same movie.
        </p>
      </div>

      {/* Paste Link Input */}
      <div className="space-y-2">
        <label htmlFor="online-watch-url" className="block text-xs font-medium text-[#9ea3ae]">
          Online Watching URL *
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-[#6c727f] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="online-watch-url"
              type="text"
              inputMode="url"
              required
              value={watchUrl}
              onChange={(e) => {
                const cleaned = sanitizeRawWatchInput(e.target.value);
                setWatchUrl(cleaned);
                setTeraboxTryEmbed(false);
                const nextParsed = parseWatchUrl(cleaned);
                if (
                  nextParsed.valid &&
                  nextParsed.mimeType &&
                  nextParsed.mimeType.startsWith('video/') &&
                  nextParsed.mimeType !== 'video/external-link' &&
                  nextParsed.mimeType !== 'video/google-drive' &&
                  nextParsed.mimeType !== 'video/terabox' &&
                  nextParsed.mimeType !== 'video/youtube' &&
                  nextParsed.mimeType !== 'video/vimeo'
                ) {
                  setDirectMime(nextParsed.mimeType);
                }
                if (!showPreview && cleaned.startsWith('http')) {
                  setShowPreview(true);
                }
              }}
              placeholder="Paste URL or <iframe> code (Drive, TeraBox, YouTube, Vimeo, MP4, MKV, WebM…)"
              className="w-full bg-[#0c0d10] border border-white/10 rounded-lg pl-10 pr-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
            />
          </div>
          <button
            type="button"
            onClick={() => void handlePasteFromClipboard()}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[42px] px-4 py-2.5 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ClipboardPaste className="w-4 h-4 text-[#e5484d]" />
            Paste
          </button>
        </div>

        {parsed && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-0.5">
            {parsed.valid ? (
              <span className="inline-flex items-center gap-1.5 text-[#46a758]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Detected: <strong className="font-semibold">{parsed.label}</strong>
              </span>
            ) : (
              <span className="text-[#ffd5d6]">{parsed.error}</span>
            )}
            {parsed.valid && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowPreview((p) => !p)}
                  className="inline-flex items-center gap-1 text-[#c7cbd3] hover:text-white cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  {showPreview ? 'Hide preview' : 'Preview player'}
                </button>
                <a
                  href={parsed.originalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#9ea3ae] hover:text-[#f4f5f7]"
                >
                  Test link
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Player Mode & MIME format controls */}
      {parsed?.valid && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#0c0d10]/70 border border-white/[0.08] rounded-xl p-3.5">
          <div>
            <label className="block text-[11px] font-medium text-[#9ea3ae] mb-1">
              Player Mode
            </label>
            <select
              value={playMode}
              onChange={(e) => setPlayMode(e.target.value as PlayModeOverride)}
              className="w-full bg-[#14161b] border border-white/10 rounded-lg px-3 py-2 text-xs text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
            >
              <option value="auto">Auto ({parsed.label})</option>
              <option value="direct">Direct Video Player (Chrome-style)</option>
              <option value="embed">Embed Web Player (iframe)</option>
              <option value="redirect">Redirect to Original Page &amp; Player</option>
            </select>
          </div>
          {effectiveKind === 'direct' && (
            <div>
              <label className="block text-[11px] font-medium text-[#9ea3ae] mb-1">
                Video Format (MIME Type)
              </label>
              <select
                value={directMime}
                onChange={(e) => setDirectMime(e.target.value)}
                className="w-full bg-[#14161b] border border-white/10 rounded-lg px-3 py-2 text-xs text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
              >
                {DIRECT_MIME_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Live Preview Player */}
      {showPreview && parsed?.valid && effectivePreviewUrl && (
        <div className="space-y-2.5">
          <p className="text-xs font-medium text-[#9ea3ae]">
            Player Preview (
            {effectiveKind === 'redirect'
              ? 'Redirect to Original Page & Player'
              : effectiveKind === 'direct'
              ? `Direct Video · ${effectiveMime}`
              : parsed.label}
            )
          </p>
          <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black border border-white/[0.08]">
            {effectiveKind === 'redirect' ? (
              <div className="relative w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0c0d10]">
                {effectivePosterUrl && (
                  <>
                    <img
                      src={effectivePosterUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-cover opacity-35"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/70 to-[#0c0d10]/55" />
                  </>
                )}
                <div className="relative z-10 space-y-3 max-w-md">
                  <p className="font-display text-base font-semibold text-[#f4f5f7]">
                    {title || 'Online Watch Link Ready'}
                  </p>
                  <p className="text-xs text-[#c7cbd3]">
                    Viewers will click to open the original video page &amp; player in a new tab.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <a
                      href={parsed.originalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Open Original Page &amp; Player
                    </a>
                    <button
                      type="button"
                      onClick={() => setPlayMode('auto')}
                      className="px-4 py-2.5 text-xs font-medium bg-white/10 hover:bg-white/15 text-[#f4f5f7] rounded-lg transition-colors cursor-pointer"
                    >
                      Try In-App Player
                    </button>
                  </div>
                </div>
              </div>
            ) : effectiveKind === 'terabox' ? (
              teraboxTryEmbed && parsed.embedUrl ? (
                <div className="relative w-full h-full bg-black">
                  <iframe
                    key={parsed.embedUrl}
                    src={parsed.embedUrl}
                    title="TeraBox preview"
                    allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                    allowFullScreen
                    referrerPolicy="no-referrer"
                    className="w-full h-full border-0"
                  />
                  <div className="absolute top-2 right-2 flex items-center gap-1.5 z-10">
                    <button
                      type="button"
                      onClick={() => setTeraboxTryEmbed(false)}
                      className="px-2.5 py-1 text-[11px] font-medium bg-black/75 hover:bg-black text-white rounded border border-white/15 cursor-pointer"
                    >
                      Watch Card
                    </button>
                    <a
                      href={parsed.originalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open TeraBox
                    </a>
                  </div>
                </div>
              ) : (
                <div className="relative w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0c0d10]">
                  {effectivePosterUrl && (
                    <>
                      <img
                        src={effectivePosterUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover opacity-35"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/70 to-[#0c0d10]/55" />
                    </>
                  )}
                  <div className="relative z-10 space-y-3 max-w-md">
                    <p className="font-display text-base font-semibold text-[#f4f5f7]">
                      {title || 'TeraBox Video Ready'}
                    </p>
                    <p className="text-xs text-[#c7cbd3]">
                      TeraBox often blocks embedded players in browsers. Open directly in TeraBox
                      for guaranteed playback, or try the in-app embed preview.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      <a
                        href={parsed.originalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                        Open &amp; Play in TeraBox
                      </a>
                      {parsed.embedUrl && (
                        <button
                          type="button"
                          onClick={() => setTeraboxTryEmbed(true)}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium bg-white/10 hover:bg-white/15 text-[#f4f5f7] rounded-lg transition-colors cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Try TeraBox Embed
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            ) : effectiveKind === 'direct' ? (
              <CinemaVideoPlayer
                src={effectivePreviewUrl}
                mimeType={effectiveMime}
                poster={effectivePosterUrl || undefined}
                title={title || 'Preview video'}
                originalUrl={parsed.originalUrl}
                onSwitchToEmbed={() => setPlayMode('embed')}
              />
            ) : (
              <iframe
                key={effectivePreviewUrl}
                src={effectivePreviewUrl}
                title="Online watch preview"
                allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                allowFullScreen
                referrerPolicy={
                  effectiveKind === 'youtube' || effectiveKind === 'vimeo'
                    ? 'strict-origin-when-cross-origin'
                    : effectiveKind === 'drive'
                    ? 'no-referrer-when-downgrade'
                    : 'no-referrer'
                }
                className="w-full h-full border-0"
              />
            )}
          </div>

          {parsed.kind !== 'youtube' &&
            parsed.kind !== 'vimeo' &&
            parsed.kind !== 'terabox' && (
            <div className="space-y-2 text-[11px] text-[#9ea3ae] bg-[#0c0d10]/70 border border-white/[0.08] rounded-lg px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[#c7cbd3]">
                  External player showing &quot;Missing MIME type&quot; / &quot;parameter m&quot;?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setWatchUrl(appendMimeParamToUrl(watchUrl, 'video/mp4'));
                    setDirectMime('video/mp4');
                    setPlayMode('embed');
                  }}
                  className="px-2 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] text-[#f4f5f7] cursor-pointer"
                >
                  + m=video/mp4
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWatchUrl(appendMimeParamToUrl(watchUrl, 'video/x-matroska'));
                    setDirectMime('video/x-matroska');
                    setPlayMode('embed');
                  }}
                  className="px-2 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] text-[#f4f5f7] cursor-pointer"
                >
                  + m=video/x-matroska
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWatchUrl(appendMimeParamToUrl(watchUrl, 'mp4'));
                    setDirectMime('video/mp4');
                    setPlayMode('embed');
                  }}
                  className="px-2 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] text-[#f4f5f7] cursor-pointer"
                >
                  + m=mp4
                </button>
                <button
                  type="button"
                  onClick={() => setPlayMode(effectiveKind === 'direct' ? 'embed' : 'direct')}
                  className="px-2 py-1 rounded bg-[#e5484d]/20 hover:bg-[#e5484d]/30 text-[#ffd5d6] cursor-pointer"
                >
                  Switch to {effectiveKind === 'direct' ? 'Embed Player' : 'Direct Video'}
                </button>
              </div>
              <p className="text-[#6c727f] leading-relaxed">
                Click <strong className="text-[#9ea3ae]">Test link</strong> above to check if the
                URL plays in a new tab. If it shows the same error there, the external site is
                missing a valid <code className="font-mono text-[#9ea3ae]">m</code> parameter—upload
                the video to Drive or paste a direct <code className="font-mono text-[#9ea3ae]">.mp4</code> /
                Drive / YouTube link instead.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Additional / Multi-Link Servers */}
      <MultiLinksEditor
        links={extraLinks}
        onChange={setExtraLinks}
        startServerNumber={2}
        disabled={saving}
        onNotify={onNotify}
      />

      {/* Title & Poster URL */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <label htmlFor="watch-link-title" className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
            Movie Title *
          </label>
          <input
            id="watch-link-title"
            type="text"
            required
            maxLength={180}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Enter movie or video title"
            className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="watch-link-poster" className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
            Poster Thumbnail URL (optional)
          </label>
          <div className="flex items-center gap-3">
            <div className="relative flex-1">
              <ImageIcon className="w-4 h-4 text-[#6c727f] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="watch-link-poster"
                type="url"
                value={posterUrl}
                onChange={(e) => setPosterUrl(e.target.value)}
                placeholder={
                  parsed?.posterUrl
                    ? 'Auto-detected from link — paste a custom URL to override'
                    : 'https://example.com/poster.jpg'
                }
                className="w-full bg-[#0c0d10] border border-white/10 rounded-lg pl-10 pr-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
              />
            </div>
            {effectivePosterUrl && (
              <img
                src={effectivePosterUrl}
                alt="Poster preview"
                referrerPolicy="no-referrer"
                className="w-20 h-11 rounded-md object-cover border border-white/10 shrink-0 bg-[#0c0d10]"
              />
            )}
          </div>
        </div>
      </div>

      {/* Synopsis */}
      <div>
        <label htmlFor="watch-link-synopsis" className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
          Description / Synopsis
        </label>
        <textarea
          id="watch-link-synopsis"
          rows={3}
          maxLength={2000}
          value={synopsis}
          onChange={(e) => setSynopsis(e.target.value)}
          placeholder="Short description shown on the public watch page…"
          className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d] resize-none"
        />
      </div>

      {/* Metadata grid */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="col-span-2 sm:col-span-1">
          <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Genre</label>
          <select
            value={genre}
            onChange={(e) => setGenre(e.target.value as MovieGenre)}
            className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
          >
            {MOVIE_GENRES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Year</label>
          <input
            type="number"
            min={1888}
            max={2100}
            value={releaseYear}
            onChange={(e) => setReleaseYear(Number(e.target.value))}
            className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#f4f5f7] tabular-nums focus:outline-none focus:border-[#e5484d]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Rating</label>
          <select
            value={rating}
            onChange={(e) => setRating(e.target.value as MovieRating)}
            className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
          >
            {MOVIE_RATINGS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Quality</label>
          <select
            value={maxQuality}
            onChange={(e) => setMaxQuality(e.target.value as VideoQualityTier)}
            className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
          >
            {VIDEO_QUALITY_TIERS.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Visibility</label>
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as MovieVisibility)}
            className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#f4f5f7] capitalize focus:outline-none focus:border-[#e5484d]"
          >
            {MOVIE_VISIBILITIES.map((v) => (
              <option key={v} value={v}>
                {v.charAt(0).toUpperCase() + v.slice(1)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
          Tags (comma separated, up to 8)
        </label>
        <input
          type="text"
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
          placeholder="hd, trailer, full movie"
          className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
        />
      </div>

      <div className="space-y-3">
        <label className="flex items-center gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={isUpcoming}
            onChange={(e) => setIsUpcoming(e.target.checked)}
            className="w-4 h-4 accent-[#e5484d] rounded"
          />
          <span className="text-sm text-[#f4f5f7]">
            Mark as <strong className="font-semibold">Upcoming Movie</strong> (shows in Upcoming Movies section)
          </span>
        </label>

        {isUpcoming && (
          <div className="pl-7 max-w-xs">
            <label className="block text-[11px] font-medium text-[#9ea3ae] mb-1">
              Expected Release Date (optional)
            </label>
            <input
              type="date"
              value={expectedReleaseDate}
              onChange={(e) => setExpectedReleaseDate(e.target.value)}
              className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2 text-xs text-[#f4f5f7] focus:outline-none focus:border-[#e5484d] [color-scheme:dark]"
            />
          </div>
        )}

        <label className="flex items-center gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={featured}
            onChange={(e) => setFeatured(e.target.checked)}
            className="w-4 h-4 accent-[#e5484d] rounded"
          />
          <span className="text-sm text-[#f4f5f7]">Feature this title on the home feed</span>
        </label>
      </div>

      <div className="pt-3 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-[#6c727f]">
          Only <strong className="text-[#9ea3ae]">Published</strong> titles appear on the public
          page.
        </p>
        <button
          type="submit"
          disabled={saving || !parsed?.valid}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" />}
          {saving
            ? 'Saving…'
            : visibility === 'published'
            ? 'Publish Watch Link'
            : 'Save Watch Link'}
        </button>
      </div>
    </form>
  );
}
