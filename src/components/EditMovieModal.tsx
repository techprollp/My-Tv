import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, Image as ImageIcon, Link2, Loader2, Trash2, Upload, X } from 'lucide-react';
import {
  MOVIE_GENRES,
  MOVIE_RATINGS,
  MOVIE_VISIBILITIES,
  type MovieGenre,
  type MovieLinkItem,
  type MovieRating,
  type MovieRecord,
  type MovieVisibility,
} from '../types';
import { FolderPickerModal } from './FolderPickerModal';
import { DriveImage } from './DriveImage';
import {
  MultiLinksEditor,
  extraLinksToDraft,
  validateAndBuildExtraLinks,
  type DraftExtraLink,
} from './MultiLinksEditor';
import {
  DriveAuthError,
  evictPosterBlobCache,
  getPublicDriveThumbnailUrl,
  setDriveFilePublicReadable,
  uploadPosterToDrive,
} from '../lib/driveApi';
import {
  isExternalLinkMovie,
  isValidSafePosterUrl,
  parseWatchUrl,
  sanitizeRawWatchInput,
  type PlayModeOverride,
} from '../lib/watchLink';

interface EditMovieModalProps {
  movie: MovieRecord | null;
  token: string;
  saving?: boolean;
  onSave: (
    movie: MovieRecord,
    updates: {
      title: string;
      synopsis: string;
      genre: MovieGenre;
      releaseYear: number;
      durationSeconds: number;
      rating: MovieRating;
      visibility: MovieVisibility;
      featured: boolean;
      isUpcoming: boolean;
      expectedReleaseDate: string;
      tags: string[];
      driveFolderId: string;
      driveFolderName: string;
      driveWebViewLink?: string;
      extraLinks?: MovieLinkItem[];
      posterDriveFileId?: string;
      posterUrl?: string;
      mimeType?: string;
    }
  ) => void;
  onClose: () => void;
  onAuthExpired: () => void;
}

export function EditMovieModal({
  movie,
  token,
  saving = false,
  onSave,
  onClose,
  onAuthExpired,
}: EditMovieModalProps) {
  const posterInputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [genre, setGenre] = useState<MovieGenre>('Drama');
  const [releaseYear, setReleaseYear] = useState(new Date().getFullYear());
  const [durationH, setDurationH] = useState('0');
  const [durationM, setDurationM] = useState('0');
  const [durationS, setDurationS] = useState('0');
  const [rating, setRating] = useState<MovieRating>('Unrated');
  const [visibility, setVisibility] = useState<MovieVisibility>('published');
  const [featured, setFeatured] = useState(false);
  const [isUpcoming, setIsUpcoming] = useState(false);
  const [expectedReleaseDate, setExpectedReleaseDate] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [folderId, setFolderId] = useState('root');
  const [folderName, setFolderName] = useState('My Drive');
  const [watchUrl, setWatchUrl] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [posterBlob, setPosterBlob] = useState<File | null>(null);
  const [posterPreviewUrl, setPosterPreviewUrl] = useState<string | null>(null);
  const [posterRemoved, setPosterRemoved] = useState(false);
  const [uploadingPoster, setUploadingPoster] = useState(false);
  const [playerMode, setPlayerMode] = useState<PlayModeOverride>('auto');
  const [extraLinks, setExtraLinks] = useState<DraftExtraLink[]>([]);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const isOnlineLink = movie ? isExternalLinkMovie(movie) : false;
  const isBusy = saving || uploadingPoster;

  useEffect(() => {
    if (!movie) return;
    setTitle(movie.title);
    setSynopsis(movie.synopsis);
    setGenre(movie.genre);
    setReleaseYear(movie.releaseYear);
    const totalDur = Math.max(0, Math.round(movie.durationSeconds || 0));
    setDurationH(String(Math.floor(totalDur / 3600)));
    setDurationM(String(Math.floor((totalDur % 3600) / 60)));
    setDurationS(String(totalDur % 60));
    setRating(movie.rating);
    setVisibility(movie.visibility);
    setFeatured(movie.featured);
    setIsUpcoming(Boolean(movie.isUpcoming));
    setExpectedReleaseDate(movie.expectedReleaseDate || '');
    setTagsInput(movie.tags.join(', '));
    setFolderId(movie.driveFolderId || 'root');
    setFolderName(movie.driveFolderName || 'My Drive');
    setWatchUrl(movie.driveWebViewLink || '');
    setPosterUrl(movie.posterUrl || '');
    setPosterBlob(null);
    setPosterPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPosterRemoved(false);
    setUploadingPoster(false);
    setExtraLinks(extraLinksToDraft(movie.extraLinks));
    if (movie.mimeType === 'video/redirect') {
      setPlayerMode('redirect');
    } else if (movie.mimeType === 'video/external-link') {
      setPlayerMode('embed');
    } else if (
      movie.mimeType?.startsWith('video/') &&
      movie.mimeType !== 'video/google-drive' &&
      movie.mimeType !== 'video/terabox' &&
      movie.mimeType !== 'video/youtube' &&
      movie.mimeType !== 'video/vimeo'
    ) {
      setPlayerMode('direct');
    } else {
      setPlayerMode('auto');
    }
    setUrlError(null);
  }, [movie]);

  useEffect(() => {
    return () => {
      if (posterPreviewUrl) URL.revokeObjectURL(posterPreviewUrl);
    };
  }, [posterPreviewUrl]);

  if (!movie) return null;

  const handlePosterFilePicked = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setUrlError('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setUrlError('Thumbnail image must be smaller than 12 MB.');
      return;
    }
    setUrlError(null);
    setPosterRemoved(false);
    if (posterPreviewUrl) URL.revokeObjectURL(posterPreviewUrl);
    setPosterBlob(file);
    setPosterPreviewUrl(URL.createObjectURL(file));
  };

  const handleClearPoster = () => {
    if (posterPreviewUrl) URL.revokeObjectURL(posterPreviewUrl);
    setPosterBlob(null);
    setPosterPreviewUrl(null);
    setPosterUrl('');
    setPosterRemoved(true);
    setUrlError(null);
    if (posterInputRef.current) posterInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);

    let validatedWatchLink: string | undefined;
    let nextMimeType: string | undefined;
    if (isOnlineLink && watchUrl.trim()) {
      const check = parseWatchUrl(watchUrl);
      if (!check.valid || !check.originalUrl) {
        setUrlError(check.error || 'Enter a valid http:// or https:// watching link.');
        return;
      }
      validatedWatchLink = check.originalUrl;
      if (playerMode === 'redirect') nextMimeType = 'video/redirect';
      else if (playerMode === 'embed') nextMimeType = 'video/external-link';
      else if (playerMode === 'direct') {
        nextMimeType =
          check.mimeType &&
          check.mimeType.startsWith('video/') &&
          check.mimeType !== 'video/external-link' &&
          check.mimeType !== 'video/google-drive' &&
          check.mimeType !== 'video/terabox' &&
          check.mimeType !== 'video/youtube' &&
          check.mimeType !== 'video/vimeo'
            ? check.mimeType
            : 'video/mp4';
      } else {
        nextMimeType = check.mimeType || 'video/external-link';
      }
    }

    if (!posterBlob && posterUrl.trim() && !isValidSafePosterUrl(posterUrl)) {
      setUrlError('Poster URL must start with https:// or http://.');
      return;
    }

    const builtExtras = validateAndBuildExtraLinks(extraLinks);
    if (!builtExtras.ok) {
      setUrlError(builtExtras.error);
      return;
    }

    let nextPosterDriveFileId: string | undefined;
    let nextPosterUrl: string | undefined;

    if (posterBlob) {
      setUploadingPoster(true);
      try {
        const safeBase =
          (title.trim() || movie.title).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || 'movie';
        const destFolder =
          folderId && folderId !== 'online-link' && folderId !== 'terabox-link' && folderId !== 'drive-link' && folderId !== 'upcoming'
            ? folderId
            : 'root';
        const uploaded = await uploadPosterToDrive(
          token,
          posterBlob,
          `${safeBase}_thumbnail.${(posterBlob.name.split('.').pop() || 'jpg').toLowerCase()}`,
          destFolder
        );
        nextPosterDriveFileId = uploaded.id;
        evictPosterBlobCache(uploaded.id);
        if (visibility === 'published') {
          await setDriveFilePublicReadable(token, uploaded.id).catch(() => {});
        }
        nextPosterUrl = getPublicDriveThumbnailUrl(uploaded.id, 1280);
      } catch (err) {
        setUploadingPoster(false);
        if (err instanceof DriveAuthError) {
          onAuthExpired();
          return;
        }
        setUrlError(
          err instanceof Error
            ? `Thumbnail upload failed: ${err.message}`
            : 'Unable to upload thumbnail photo to Google Drive.'
        );
        return;
      } finally {
        setUploadingPoster(false);
      }
    } else if (posterRemoved) {
      nextPosterDriveFileId = '';
      nextPosterUrl = '';
    } else {
      const trimmedPoster = posterUrl.trim();
      if (trimmedPoster !== (movie.posterUrl || '').trim()) {
        nextPosterUrl = trimmedPoster;
        // Clear old posterDriveFileId if user replaced it with a custom external image URL
        if (trimmedPoster && !trimmedPoster.includes('drive.google.com/thumbnail')) {
          nextPosterDriveFileId = '';
        }
      }
    }

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);
    const durationSeconds = Math.min(
      86400,
      Math.max(0, parseInt(durationH || '0', 10) || 0) * 3600 +
        Math.max(0, parseInt(durationM || '0', 10) || 0) * 60 +
        Math.max(0, parseInt(durationS || '0', 10) || 0)
    );
    onSave(movie, {
      title: title.trim() || movie.title,
      synopsis: synopsis.trim(),
      genre,
      releaseYear: Number(releaseYear) || new Date().getFullYear(),
      durationSeconds,
      rating,
      visibility,
      featured,
      isUpcoming,
      expectedReleaseDate: isUpcoming ? expectedReleaseDate : '',
      tags,
      driveFolderId: folderId,
      driveFolderName: folderName,
      extraLinks: builtExtras.links,
      ...(validatedWatchLink !== undefined ? { driveWebViewLink: validatedWatchLink } : {}),
      ...(nextPosterDriveFileId !== undefined ? { posterDriveFileId: nextPosterDriveFileId } : {}),
      ...(nextPosterUrl !== undefined ? { posterUrl: nextPosterUrl } : {}),
      ...(nextMimeType !== undefined ? { mimeType: nextMimeType } : {}),
    });
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-xs"
        role="dialog"
        aria-modal="true"
      >
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-2xl bg-[#14161b] border border-white/10 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
        >
          <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/[0.08]">
            <h2 className="font-display text-base sm:text-lg font-semibold text-[#f4f5f7]">
              Edit Movie Details
            </h2>
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="text-[#9ea3ae] hover:text-[#f4f5f7] p-1 cursor-pointer disabled:opacity-40"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-4 sm:space-y-5">
            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={180}
                className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Synopsis</label>
              <textarea
                rows={4}
                value={synopsis}
                onChange={(e) => setSynopsis(e.target.value)}
                maxLength={2000}
                className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d] resize-none"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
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
                Video Length (Hours / Minutes / Seconds)
              </label>
              <div className="grid grid-cols-3 gap-3">
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={24}
                    value={durationH}
                    onChange={(e) => setDurationH(e.target.value)}
                    placeholder="0"
                    className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 pr-9 text-sm text-[#f4f5f7] tabular-nums focus:outline-none focus:border-[#e5484d]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-[#6c727f]">
                    hr
                  </span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={durationM}
                    onChange={(e) => setDurationM(e.target.value)}
                    placeholder="0"
                    className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 pr-11 text-sm text-[#f4f5f7] tabular-nums focus:outline-none focus:border-[#e5484d]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-[#6c727f]">
                    min
                  </span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={durationS}
                    onChange={(e) => setDurationS(e.target.value)}
                    placeholder="0"
                    className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 pr-10 text-sm text-[#f4f5f7] tabular-nums focus:outline-none focus:border-[#e5484d]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-[#6c727f]">
                    sec
                  </span>
                </div>
              </div>
            </div>

            {isOnlineLink ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                    Online Watching Link
                  </label>
                  <div className="relative">
                    <Link2 className="w-4 h-4 text-[#6c727f] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="url"
                      value={watchUrl}
                      onChange={(e) => {
                        setWatchUrl(sanitizeRawWatchInput(e.target.value));
                        setUrlError(null);
                      }}
                      placeholder="https://... or <iframe> embed code"
                      className="w-full bg-[#0c0d10] border border-white/10 rounded-lg pl-10 pr-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                    Player Mode
                  </label>
                  <select
                    value={playerMode}
                    onChange={(e) => setPlayerMode(e.target.value as PlayModeOverride)}
                    className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
                  >
                    <option value="auto">Auto</option>
                    <option value="direct">Direct Video Player (Chrome-style)</option>
                    <option value="embed">Embed Web Player (iframe)</option>
                    <option value="redirect">Redirect to Original Page &amp; Player</option>
                  </select>
                </div>
                {urlError && <p className="text-xs text-[#ffd5d6]">{urlError}</p>}
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                  Drive Folder Location
                </label>
                <div className="flex items-center justify-between gap-3 bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5">
                  <span className="text-sm text-[#f4f5f7] truncate">{folderName}</span>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#e5484d] hover:text-[#f2555a] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <FolderOpen className="w-4 h-4" />
                    Move Folder
                  </button>
                </div>
              </div>
            )}

            {/* Thumbnail / Poster Photo Editor (works for BOTH Direct Drive and Online Link movies) */}
            <div className="space-y-3 bg-[#0c0d10]/70 border border-white/[0.08] rounded-xl p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#f4f5f7] flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#e5484d]" />
                  Thumbnail / Poster Photo
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={posterInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handlePosterFilePicked(file);
                    }}
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => posterInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 text-xs font-medium bg-[#e5484d]/15 hover:bg-[#e5484d]/25 border border-[#e5484d]/40 text-[#ffd5d6] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {posterBlob || movie.posterDriveFileId || posterUrl.trim()
                      ? 'Change Photo'
                      : 'Upload Photo'}
                  </button>
                  {(posterPreviewUrl || posterUrl.trim() || (!posterRemoved && movie.posterDriveFileId)) && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleClearPoster}
                      className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] text-[#9ea3ae] hover:text-[#f4f5f7] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                      title="Remove custom thumbnail"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 items-start">
                <div className="w-full sm:w-44 aspect-video rounded-lg overflow-hidden bg-[#14161b] border border-white/10 shrink-0 flex items-center justify-center">
                  {posterPreviewUrl ? (
                    <img
                      src={posterPreviewUrl}
                      alt="New thumbnail preview"
                      className="w-full h-full object-cover"
                    />
                  ) : posterUrl.trim() && isValidSafePosterUrl(posterUrl) ? (
                    <img
                      src={posterUrl.trim()}
                      alt="Thumbnail preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : !posterRemoved && movie.posterDriveFileId ? (
                    <DriveImage
                      driveFileId={movie.posterDriveFileId}
                      isPosterFile
                      alt={movie.title}
                      seed={movie.driveFileId || movie.title}
                      token={token}
                      className="w-full h-full object-cover"
                    />
                  ) : !posterRemoved && !isOnlineLink ? (
                    <DriveImage
                      driveFileId={movie.driveFileId}
                      isPosterFile={false}
                      alt={movie.title}
                      seed={movie.driveFileId || movie.title}
                      token={token}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-[#6c727f] text-[11px] px-3 text-center">
                      <ImageIcon className="w-5 h-5" />
                      No custom thumbnail
                    </div>
                  )}
                </div>

                <div className="flex-1 w-full space-y-2">
                  <input
                    type="url"
                    disabled={isBusy}
                    value={posterUrl}
                    onChange={(e) => {
                      const next = e.target.value;
                      setPosterUrl(next);
                      if (posterPreviewUrl) URL.revokeObjectURL(posterPreviewUrl);
                      setPosterBlob(null);
                      setPosterPreviewUrl(null);
                      setPosterRemoved(false);
                      setUrlError(null);
                    }}
                    placeholder="Or paste Thumbnail Image URL (https://example.com/poster.jpg)"
                    className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2 text-xs text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d] disabled:opacity-50"
                  />
                  <p className="text-[11px] text-[#9ea3ae] leading-relaxed">
                    {posterBlob
                      ? `Selected "${posterBlob.name}" — it will upload to Google Drive and update this movie's thumbnail when you click Save Changes.`
                      : 'Upload a JPG/PNG/WebP photo directly from your device to Google Drive, or paste an image link above.'}
                  </p>
                </div>
              </div>
            </div>

            <MultiLinksEditor
              links={extraLinks}
              onChange={(next) => {
                setExtraLinks(next);
                setUrlError(null);
              }}
              startServerNumber={movie.mimeType === 'video/upcoming' ? 1 : 2}
              disabled={isBusy}
            />
            {urlError && !isOnlineLink && <p className="text-xs text-[#ffd5d6]">{urlError}</p>}

            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                Tags (comma separated, up to 8)
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="4k, director cut, sci-fi"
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
                <span className="text-sm text-[#f4f5f7]">Mark as Upcoming Movie (Coming Soon)</span>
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
                <span className="text-sm text-[#f4f5f7]">Feature this movie in the library hero banner</span>
              </label>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 sm:gap-3 px-4 sm:px-6 py-3.5 sm:py-4 bg-[#101216] border-t border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-4 py-2 text-sm font-medium text-[#f4f5f7] bg-white/[0.06] hover:bg-white/[0.11] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isBusy}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[42px] sm:min-h-0 px-5 py-2 text-sm font-medium text-white bg-[#e5484d] hover:bg-[#f2555a] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
              {uploadingPoster ? 'Uploading Photo…' : saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>

      <FolderPickerModal
        open={pickerOpen}
        token={token}
        title="Choose Destination Drive Folder"
        onSelect={(folder) => {
          setFolderId(folder.id);
          setFolderName(folder.name);
          setPickerOpen(false);
        }}
        onClose={() => setPickerOpen(false)}
        onAuthExpired={onAuthExpired}
      />
    </>
  );
}
