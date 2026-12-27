import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  DEFAULT_LIBRARY_FOLDER_NAME,
  MOVIE_GENRES,
  MOVIE_RATINGS,
  MOVIE_VISIBILITIES,
  VIDEO_QUALITY_TIERS,
  type LibrarySettings,
  type MovieGenre,
  type MovieRating,
  type MovieVisibility,
  type VideoQualityTier,
} from '../types';
import { CINEMA_ASSETS } from '../assets';
import {
  DriveAuthError,
  extractLocalVideoMetadata,
  inferQualityTierFromDimensions,
  setDriveFilePublicReadable,
  uploadFileResumable,
  uploadPosterToDrive,
  type UploadProgressInfo,
} from '../lib/driveApi';
import { createMovieRecord, upsertLinkedFolder } from '../lib/catalogApi';
import { formatBytes, formatDuration, formatEta, titleFromFileName } from '../lib/format';
import { FolderPickerModal } from './FolderPickerModal';

interface UploadStudioViewProps {
  user: User;
  token: string;
  settings: LibrarySettings | null;
  onUploadComplete: (movieId: string) => void;
  onWatchMovieId: (movieId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onAuthExpired: () => void;
}

export function UploadStudioView({
  user,
  token,
  settings,
  onUploadComplete,
  onWatchMovieId,
  onNotify,
  onAuthExpired,
}: UploadStudioViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const posterInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [posterBlob, setPosterBlob] = useState<Blob | null>(null);
  const [posterPreviewUrl, setPosterPreviewUrl] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);

  const [targetFolder, setTargetFolder] = useState<{ id: string; name: string }>({
    id: settings?.defaultFolderId || 'root',
    name: settings?.defaultFolderName || DEFAULT_LIBRARY_FOLDER_NAME,
  });
  const [pickerOpen, setPickerOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [genre, setGenre] = useState<MovieGenre>('Drama');
  const [releaseYear, setReleaseYear] = useState(new Date().getFullYear());
  const [rating, setRating] = useState<MovieRating>('Unrated');
  const [visibility, setVisibility] = useState<MovieVisibility>(
    settings?.autoPublish === false ? 'draft' : 'published'
  );
  const [maxQuality, setMaxQuality] = useState<VideoQualityTier>('2K');
  const [sharePublicly, setSharePublicly] = useState(true);
  const [featured, setFeatured] = useState(false);
  const [tagsInput, setTagsInput] = useState('');

  const [uploading, setUploading] = useState(false);
  const [uploadStage, setUploadStage] = useState<'video' | 'poster' | 'catalog' | 'done'>('video');
  const [progress, setProgress] = useState<UploadProgressInfo | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [completedMovieId, setCompletedMovieId] = useState<string | null>(null);

  useEffect(() => {
    if (settings?.defaultFolderId && !selectedFile) {
      setTargetFolder({
        id: settings.defaultFolderId,
        name: settings.defaultFolderName || 'Drive Folder',
      });
    }
  }, [settings, selectedFile]);

  const handleVideoChosen = async (file: File) => {
    if (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|mkv|m4v|avi)$/i.test(file.name)) {
      setUploadError('Please select a valid video file (MP4, MOV, WebM, MKV, or M4V).');
      return;
    }
    setUploadError(null);
    setCompletedMovieId(null);
    setSelectedFile(file);
    setTitle((prev) => prev || titleFromFileName(file.name) || file.name);
    setProbing(true);

    const meta = await extractLocalVideoMetadata(file);
    setDurationSeconds(meta.durationSeconds);
    if (meta.width > 0) {
      setDimensions({ width: meta.width, height: meta.height });
      setMaxQuality(inferQualityTierFromDimensions(meta.width, meta.height));
    } else {
      setDimensions(null);
    }
    if (meta.posterBlob) {
      setPosterBlob(meta.posterBlob);
      setPosterPreviewUrl(meta.posterPreviewUrl);
    }
    setProbing(false);
  };

  const handlePosterChosen = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setUploadError('Poster must be an image file (JPG, PNG, or WebP).');
      return;
    }
    if (posterPreviewUrl) URL.revokeObjectURL(posterPreviewUrl);
    setPosterBlob(file);
    setPosterPreviewUrl(URL.createObjectURL(file));
  };

  const handleReset = () => {
    if (posterPreviewUrl) URL.revokeObjectURL(posterPreviewUrl);
    setSelectedFile(null);
    setDurationSeconds(0);
    setDimensions(null);
    setPosterBlob(null);
    setPosterPreviewUrl(null);
    setTitle('');
    setSynopsis('');
    setTagsInput('');
    setFeatured(false);
    setProgress(null);
    setUploadError(null);
    setCompletedMovieId(null);
    setUploadStage('video');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCancelUpload = () => {
    abortRef.current?.abort();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError('Select a movie video file first.');
      return;
    }
    if (!title.trim()) {
      setUploadError('Enter a movie title before uploading.');
      return;
    }

    setUploading(true);
    setUploadError(null);
    setUploadStage('video');
    setProgress({
      loadedBytes: 0,
      totalBytes: selectedFile.size,
      percent: 0,
      speedBytesPerSec: 0,
      etaSeconds: 0,
    });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // 1. Direct resumable upload to chosen Google Drive folder
      const uploadedVideo = await uploadFileResumable(token, selectedFile, {
        name: selectedFile.name,
        folderId: targetFolder.id,
        description: synopsis.trim() || `${title.trim()} — uploaded via My TV Drive`,
        signal: controller.signal,
        onProgress: (info) => setProgress(info),
      });

      // 2. Upload poster artwork (auto-captured frame or custom image) to Drive
      let posterDriveFileId: string | undefined;
      let posterUrl: string | undefined = uploadedVideo.thumbnailLink;
      if (posterBlob) {
        setUploadStage('poster');
        try {
          const safeBase = title.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || 'movie';
          const posterRes = await uploadPosterToDrive(
            token,
            posterBlob,
            `${safeBase}_poster.jpg`,
            targetFolder.id
          );
          posterDriveFileId = posterRes.id;
          if (posterRes.thumbnailLink) posterUrl = posterRes.thumbnailLink;
        } catch {
          // Non-fatal: continue saving catalog entry even if poster upload fails
        }
      }

      // 2.5 Enable public reader permission on Drive when published & allowed
      const shouldSharePublicly = visibility === 'published' && sharePublicly;
      if (shouldSharePublicly) {
        try {
          await setDriveFilePublicReadable(token, uploadedVideo.id);
          if (posterDriveFileId) {
            await setDriveFilePublicReadable(token, posterDriveFileId);
          }
        } catch {
          onNotify(
            'info',
            'Uploaded to Drive, but automatic public sharing could not be enabled. Check sharing in Google Drive.'
          );
        }
      }

      // 3. Persist movie metadata record in Firestore
      setUploadStage('catalog');
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8);

      const newMovieId = await createMovieRecord({
        title: title.trim(),
        synopsis: synopsis.trim(),
        genre,
        releaseYear: Number(releaseYear) || new Date().getFullYear(),
        durationSeconds,
        rating,
        visibility,
        featured,
        driveFileId: uploadedVideo.id,
        driveFolderId: targetFolder.id,
        driveFolderName: targetFolder.name,
        driveWebViewLink: uploadedVideo.webViewLink,
        posterDriveFileId,
        posterUrl,
        fileName: uploadedVideo.name,
        mimeType: uploadedVideo.mimeType,
        fileSizeBytes: uploadedVideo.size,
        sourceWidth: dimensions?.width ?? 0,
        sourceHeight: dimensions?.height ?? 0,
        maxQuality,
        isPublicShared: shouldSharePublicly,
        tags,
        uploadedByUid: user.uid,
        uploadedByEmail: user.email || undefined,
      });

      // 4. Register folder record if not root
      if (targetFolder.id !== 'root') {
        void upsertLinkedFolder(user.uid, {
          driveFolderId: targetFolder.id,
          name: targetFolder.name,
          isDefault: targetFolder.id === settings?.defaultFolderId,
        }).catch(() => {});
      }

      setUploadStage('done');
      setCompletedMovieId(newMovieId);
      onNotify('success', `"${title.trim()}" uploaded directly to ${targetFolder.name}.`);
      onUploadComplete(newMovieId);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setUploadError('Upload cancelled.');
      } else if (err instanceof DriveAuthError) {
        onAuthExpired();
      } else {
        setUploadError(err instanceof Error ? err.message : 'Upload failed.');
      }
    } finally {
      setUploading(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto px-6 md:px-10 py-8 space-y-8">
      {/* Banner header */}
      <div className="relative rounded-xl overflow-hidden border border-white/[0.08] bg-[#14161b]">
        <img
          src={CINEMA_ASSETS.uploadBanner}
          alt="Film archive drives"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0c0d10]/95 via-[#0c0d10]/80 to-[#0c0d10]/45" />
        <div className="relative px-7 py-8 md:py-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h1 className="font-display text-2xl md:text-3xl font-bold text-[#f4f5f7] tracking-tight">
              Upload Directly to Google Drive
            </h1>
            <p className="text-sm text-[#c7cbd3] leading-relaxed">
              Video files stream straight from your browser into your chosen Google Drive folder
              using resumable transfers.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            disabled={uploading}
            className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-[#1b1e25] hover:bg-[#252933] border border-white/10 text-sm text-[#f4f5f7] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <FolderOpen className="w-4 h-4 text-[#e5484d]" />
            <span className="max-w-[180px] truncate">{targetFolder.name}</span>
          </button>
        </div>
      </div>

      {/* Completion state */}
      {completedMovieId && uploadStage === 'done' && (
        <div className="bg-[#14161b] border border-[#1f5e3b] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-[#46a758] shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#f4f5f7]">
                Upload Complete
              </h2>
              <p className="text-sm text-[#9ea3ae] mt-0.5">
                Stored in <span className="text-[#f4f5f7]">{targetFolder.name}</span> and added to
                your catalog.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 text-sm font-medium bg-white/[0.06] hover:bg-white/[0.12] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Upload Another
            </button>
            <button
              type="button"
              onClick={() => onWatchMovieId(completedMovieId)}
              className="px-4 py-2 text-sm font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Watch Now
            </button>
          </div>
        </div>
      )}

      {uploadError && (
        <div
          role="alert"
          className="bg-[#1c1416] border border-[#e5484d]/40 text-[#ffd5d6] text-sm px-4 py-3 rounded-lg flex items-center justify-between gap-3"
        >
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            className="text-[#ffd5d6] hover:text-white cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        {/* Left: Video dropzone + poster */}
        <div className="lg:col-span-2 space-y-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploading) setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (uploading) return;
              const f = e.dataTransfer.files?.[0];
              if (f) void handleVideoChosen(f);
            }}
            className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              dragActive
                ? 'border-[#e5484d] bg-[#e5484d]/10'
                : 'border-white/15 bg-[#14161b] hover:border-white/25'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,.mkv,.m4v,.mov,.mp4,.webm"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleVideoChosen(f);
              }}
            />

            {selectedFile ? (
              <div className="space-y-3">
                <Film className="w-9 h-9 text-[#e5484d] mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#f4f5f7] break-all">
                    {selectedFile.name}
                  </p>
                  <p className="text-xs text-[#9ea3ae] font-mono tabular-nums">
                    {formatBytes(selectedFile.size)}
                    {durationSeconds > 0 && ` · ${formatDuration(durationSeconds)}`}
                    {dimensions && ` · ${dimensions.width}×${dimensions.height}`}
                  </p>
                  {probing && (
                    <p className="text-xs text-[#9ea3ae] inline-flex items-center gap-1.5 mt-1">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Reading video metadata…
                    </p>
                  )}
                </div>
                {!uploading && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs font-medium text-[#e5484d] hover:text-[#f2555a] cursor-pointer"
                  >
                    Replace video file
                  </button>
                )}
              </div>
            ) : (
              <div className="py-6 space-y-3">
                <Upload className="w-9 h-9 text-[#6c727f] mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#f4f5f7]">
                    Drop your movie file here
                  </p>
                  <p className="text-xs text-[#9ea3ae]">
                    MP4, MOV, WebM, MKV, or M4V · Direct to Drive
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-2 px-4 py-2 text-xs font-medium text-[#f4f5f7] bg-white/[0.08] hover:bg-white/[0.14] rounded-lg transition-colors cursor-pointer"
                >
                  Browse Computer
                </button>
              </div>
            )}
          </div>

          {/* Poster preview / upload */}
          <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#9ea3ae]">Poster Frame</span>
              <input
                ref={posterInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handlePosterChosen(f);
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => posterInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#e5484d] hover:text-[#f2555a] cursor-pointer disabled:opacity-50"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                {posterPreviewUrl ? 'Change Poster' : 'Upload Poster'}
              </button>
            </div>
            <div className="aspect-video w-full rounded-lg overflow-hidden bg-[#0c0d10] border border-white/[0.06] flex items-center justify-center">
              {posterPreviewUrl ? (
                <img
                  src={posterPreviewUrl}
                  alt="Poster preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <p className="text-xs text-[#6c727f] px-4 text-center">
                  A frame will be captured automatically when you select a video.
                </p>
              )}
            </div>
          </div>

          {/* Live upload transfer card */}
          {uploading && progress && (
            <div className="bg-[#14161b] border border-white/10 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#f4f5f7]">
                  {uploadStage === 'video'
                    ? 'Uploading video to Google Drive…'
                    : uploadStage === 'poster'
                    ? 'Uploading poster image…'
                    : 'Saving movie to catalog…'}
                </span>
                <span className="font-mono tabular-nums text-[#f4f5f7]">{progress.percent}%</span>
              </div>
              <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#e5484d] transition-all duration-150"
                  style={{ width: `${uploadStage === 'video' ? progress.percent : 100}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#9ea3ae]">
                <span>
                  {formatBytes(progress.loadedBytes)} / {formatBytes(progress.totalBytes)}
                </span>
                {uploadStage === 'video' && progress.speedBytesPerSec > 0 && (
                  <span>
                    {formatBytes(progress.speedBytesPerSec)}/s · {formatEta(progress.etaSeconds)}
                  </span>
                )}
              </div>
              {uploadStage === 'video' && (
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="text-xs text-[#e5484d] hover:text-[#f2555a] cursor-pointer"
                >
                  Cancel transfer
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right: Movie Metadata Form */}
        <div className="lg:col-span-3 bg-[#14161b] border border-white/[0.08] rounded-xl p-6 md:p-7 space-y-5 h-fit">
          <h2 className="font-display text-lg font-semibold text-[#f4f5f7]">Movie Details</h2>

          <div>
            <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Title</label>
            <input
              type="text"
              required
              disabled={uploading}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={180}
              placeholder="Enter film title"
              className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d] disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Synopsis</label>
            <textarea
              rows={4}
              disabled={uploading}
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              maxLength={2000}
              placeholder="Short description of the movie…"
              className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d] resize-none disabled:opacity-60"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Genre</label>
              <select
                disabled={uploading}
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
                disabled={uploading}
                value={releaseYear}
                onChange={(e) => setReleaseYear(Number(e.target.value))}
                className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#f4f5f7] tabular-nums focus:outline-none focus:border-[#e5484d]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Rating</label>
              <select
                disabled={uploading}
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
                disabled={uploading}
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as MovieVisibility)}
                className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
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
              Destination Drive Folder
            </label>
            <div className="flex items-center justify-between gap-3 bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <FolderOpen className="w-4 h-4 text-[#e5484d] shrink-0" />
                <span className="text-sm text-[#f4f5f7] truncate">{targetFolder.name}</span>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => setPickerOpen(true)}
                className="text-xs font-medium text-[#e5484d] hover:text-[#f2555a] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                Change Folder
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                Source Quality (Uploaded Full Original)
              </label>
              <select
                disabled={uploading}
                value={maxQuality}
                onChange={(e) => setMaxQuality(e.target.value as VideoQualityTier)}
                className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
              >
                {VIDEO_QUALITY_TIERS.map((q) => (
                  <option key={q} value={q}>
                    {q === 'Original' ? 'Original (Auto-detected)' : `${q} (adaptive down to 360p)`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                Tags (comma separated, up to 8)
              </label>
              <input
                type="text"
                disabled={uploading}
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="2k, drama, full-movie"
                className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
              />
            </div>
          </div>

          <div className="space-y-3 pt-1">
            {visibility === 'published' && (
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={uploading}
                  checked={sharePublicly}
                  onChange={(e) => setSharePublicly(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#e5484d] rounded"
                />
                <span className="text-sm text-[#f4f5f7]">
                  Allow anyone on the public page to stream this video from Google Drive
                </span>
              </label>
            )}

            <label className="flex items-center gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={uploading}
                checked={featured}
                onChange={(e) => setFeatured(e.target.checked)}
                className="w-4 h-4 accent-[#e5484d] rounded"
              />
              <span className="text-sm text-[#f4f5f7]">Feature on library highlights</span>
            </label>
          </div>

          <div className="pt-3 flex items-center justify-end gap-3 border-t border-white/[0.06]">
            {selectedFile && !uploading && (
              <button
                type="button"
                onClick={handleReset}
                className="px-4 py-2.5 text-sm font-medium text-[#9ea3ae] hover:text-[#f4f5f7] transition-colors cursor-pointer"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              disabled={uploading || !selectedFile || !title.trim()}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-medium text-white bg-[#e5484d] hover:bg-[#f2555a] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Uploading…
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  Upload to Drive
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      <FolderPickerModal
        open={pickerOpen}
        token={token}
        title="Choose Target Google Drive Folder"
        onSelect={(folder) => {
          setTargetFolder(folder);
          setPickerOpen(false);
        }}
        onClose={() => setPickerOpen(false)}
        onAuthExpired={onAuthExpired}
      />
    </div>
  );
}
