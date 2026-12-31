import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow,
  CalendarClock,
  CheckCircle2,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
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
  ensureDedicatedLibraryFolder,
  extractLocalVideoMetadata,
  inferQualityTierFromDimensions,
  ResumableUploadError,
  setDriveFilePublicReadable,
  uploadFileResumable,
  uploadPosterToDrive,
  UploadPausedError,
  type UploadProgressInfo,
} from '../lib/driveApi';
import { createMovieRecord, upsertLinkedFolder } from '../lib/catalogApi';
import { formatBytes, formatDuration, formatEta, titleFromFileName } from '../lib/format';
import { generateExternalMovieFileId, isValidSafePosterUrl } from '../lib/watchLink';
import { FolderPickerModal } from './FolderPickerModal';
import { UploadProgressGraphic } from './UploadProgressGraphic';
import {
  MultiLinksEditor,
  validateAndBuildExtraLinks,
  type DraftExtraLink,
} from './MultiLinksEditor';

type QueueItemStatus = 'pending' | 'uploading' | 'paused' | 'poster' | 'publishing' | 'done' | 'error';

interface UploadQueueItem {
  id: string;
  file: File;
  title: string;
  durationSeconds: number;
  width: number;
  height: number;
  maxQuality: VideoQualityTier;
  posterBlob: Blob | null;
  posterPreviewUrl: string | null;
  probing: boolean;
  status: QueueItemStatus;
  progress: UploadProgressInfo | null;
  sessionUrl: string | null;
  uploadedBytes: number;
  error: string | null;
  movieId: string | null;
}

interface UploadStudioViewProps {
  user: User;
  token: string;
  settings: LibrarySettings | null;
  initialFolder?: { id: string; name: string } | null;
  onUploadComplete: (movieId: string) => void;
  onWatchMovieId: (movieId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onAuthExpired: () => void;
}

const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|m4v|avi|ogv|ogg|ts|m2ts)$/i;

export function UploadStudioView({
  user,
  token,
  settings,
  initialFolder,
  onUploadComplete,
  onWatchMovieId,
  onNotify,
  onAuthExpired,
}: UploadStudioViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const posterInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pauseRequestedRef = useRef(false);
  const queueRef = useRef<UploadQueueItem[]>([]);

  const [dragActive, setDragActive] = useState(false);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [largestFirst, setLargestFirst] = useState(true);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);

  const [targetFolder, setTargetFolder] = useState<{ id: string; name: string }>(
    initialFolder || {
      id: settings?.defaultFolderId || 'root',
      name: settings?.defaultFolderName || DEFAULT_LIBRARY_FOLDER_NAME,
    }
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectingKinoVault, setSelectingKinoVault] = useState(false);

  const [singleTitle, setSingleTitle] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [genre, setGenre] = useState<MovieGenre>('Drama');
  const [releaseYear, setReleaseYear] = useState(new Date().getFullYear());
  const [rating, setRating] = useState<MovieRating>('Unrated');
  const [visibility, setVisibility] = useState<MovieVisibility>(
    settings?.autoPublish === false ? 'draft' : 'published'
  );
  const [singleMaxQuality, setSingleMaxQuality] = useState<VideoQualityTier>('2K');
  const [singleDurationH, setSingleDurationH] = useState('');
  const [singleDurationM, setSingleDurationM] = useState('');
  const [singleDurationS, setSingleDurationS] = useState('');
  const [sharePublicly, setSharePublicly] = useState(true);
  const [featured, setFeatured] = useState(false);
  const [tagsInput, setTagsInput] = useState('');
  const [isUpcoming, setIsUpcoming] = useState(false);
  const [expectedReleaseDate, setExpectedReleaseDate] = useState('');
  const [upcomingPosterBlob, setUpcomingPosterBlob] = useState<Blob | null>(null);
  const [upcomingPosterPreviewUrl, setUpcomingPosterPreviewUrl] = useState<string | null>(null);
  const [upcomingPosterUrl, setUpcomingPosterUrl] = useState('');
  const [extraLinks, setExtraLinks] = useState<DraftExtraLink[]>([]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [lastCompletedMovieId, setLastCompletedMovieId] = useState<string | null>(null);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    if (initialFolder) {
      setTargetFolder(initialFolder);
    }
  }, [initialFolder]);

  useEffect(() => {
    if (!initialFolder && settings?.defaultFolderId && queue.length === 0) {
      setTargetFolder({
        id: settings.defaultFolderId,
        name: settings.defaultFolderName || DEFAULT_LIBRARY_FOLDER_NAME,
      });
    }
  }, [settings, initialFolder, queue.length]);

  const orderedQueue = useMemo(() => {
    if (!largestFirst) return queue;
    return [...queue].sort((a, b) => b.file.size - a.file.size);
  }, [queue, largestFirst]);

  const isSingleMode = queue.length <= 1;
  const singleItem = queue.length === 1 ? queue[0] : null;
  const hasPendingOrResumable = queue.some(
    (item) => item.status === 'pending' || item.status === 'paused' || item.status === 'error'
  );
  const completedCount = queue.filter((item) => item.status === 'done').length;

  const updateItem = (id: string, patch: Partial<UploadQueueItem>) => {
    setQueue((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const probeItemMetadata = async (id: string, file: File, isOnlyFile: boolean) => {
    const meta = await extractLocalVideoMetadata(file);
    const inferredQuality =
      meta.width > 0 ? inferQualityTierFromDimensions(meta.width, meta.height) : 'Original';
    if (isOnlyFile && meta.width > 0) {
      setSingleMaxQuality(inferredQuality);
    }
    if (isOnlyFile && meta.durationSeconds > 0) {
      const total = Math.max(0, Math.round(meta.durationSeconds));
      setSingleDurationH(String(Math.floor(total / 3600)));
      setSingleDurationM(String(Math.floor((total % 3600) / 60)));
      setSingleDurationS(String(total % 60));
    }
    updateItem(id, {
      durationSeconds: meta.durationSeconds,
      width: meta.width,
      height: meta.height,
      maxQuality: inferredQuality,
      posterBlob: meta.posterBlob,
      posterPreviewUrl: meta.posterPreviewUrl,
      probing: false,
    });
  };

  const handleFilesAdded = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const validFiles = incoming.filter(
      (f) => f.type.startsWith('video/') || VIDEO_EXT_RE.test(f.name)
    );
    if (validFiles.length === 0) {
      setGlobalError('Please select valid video files (MP4, MOV, WebM, MKV, M4V, or AVI).');
      return;
    }

    setGlobalError(null);
    setLastCompletedMovieId(null);

    const isFirstSingle = queue.length === 0 && validFiles.length === 1;
    const newItems: UploadQueueItem[] = validFiles.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      file,
      title: titleFromFileName(file.name) || file.name,
      durationSeconds: 0,
      width: 0,
      height: 0,
      maxQuality: '2K',
      posterBlob: null,
      posterPreviewUrl: null,
      probing: true,
      status: 'pending',
      progress: null,
      sessionUrl: null,
      uploadedBytes: 0,
      error: null,
      movieId: null,
    }));

    setQueue((prev) => {
      const merged = [...prev, ...newItems];
      return largestFirst ? [...merged].sort((a, b) => b.file.size - a.file.size) : merged;
    });

    if (isFirstSingle) {
      setSingleTitle(newItems[0].title);
    }

    for (const item of newItems) {
      void probeItemMetadata(item.id, item.file, isFirstSingle);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePosterChosen = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setGlobalError('Poster must be an image file (JPG, PNG, or WebP).');
      return;
    }
    if (!singleItem) {
      if (upcomingPosterPreviewUrl) URL.revokeObjectURL(upcomingPosterPreviewUrl);
      setUpcomingPosterBlob(file);
      setUpcomingPosterPreviewUrl(URL.createObjectURL(file));
      return;
    }
    if (singleItem.posterPreviewUrl) URL.revokeObjectURL(singleItem.posterPreviewUrl);
    updateItem(singleItem.id, {
      posterBlob: file,
      posterPreviewUrl: URL.createObjectURL(file),
    });
  };

  const handleRemoveItem = (id: string) => {
    const target = queue.find((it) => it.id === id);
    if (target?.posterPreviewUrl) URL.revokeObjectURL(target.posterPreviewUrl);
    setQueue((prev) => prev.filter((it) => it.id !== id));
    if (queue.length === 1) {
      setSingleTitle('');
      setSingleDurationH('');
      setSingleDurationM('');
      setSingleDurationS('');
    }
  };

  const handleReset = () => {
    for (const item of queue) {
      if (item.posterPreviewUrl) URL.revokeObjectURL(item.posterPreviewUrl);
    }
    if (upcomingPosterPreviewUrl) URL.revokeObjectURL(upcomingPosterPreviewUrl);
    setUpcomingPosterBlob(null);
    setUpcomingPosterPreviewUrl(null);
    setUpcomingPosterUrl('');
    setExtraLinks([]);
    setExpectedReleaseDate('');
    setQueue([]);
    setSingleTitle('');
    setSingleDurationH('');
    setSingleDurationM('');
    setSingleDurationS('');
    setSynopsis('');
    setTagsInput('');
    setFeatured(false);
    setGlobalError(null);
    setLastCompletedMovieId(null);
    setActiveItemId(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUseKinoVaultFolder = async () => {
    setSelectingKinoVault(true);
    setGlobalError(null);
    try {
      const kino = await ensureDedicatedLibraryFolder(token, 'KinoVault');
      setTargetFolder({ id: kino.id, name: kino.name });
      void upsertLinkedFolder(user.uid, {
        driveFolderId: kino.id,
        name: kino.name,
        description: 'KinoVault movie upload folder in Google Drive.',
        isDefault: kino.id === settings?.defaultFolderId,
      }).catch(() => {});
      onNotify('success', `Upload destination set to Google Drive folder "${kino.name}".`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      setGlobalError(err instanceof Error ? err.message : 'Unable to locate KinoVault folder.');
    } finally {
      setSelectingKinoVault(false);
    }
  };

  const handlePauseActive = () => {
    pauseRequestedRef.current = true;
    abortRef.current?.abort();
  };

  const handleCancelActive = () => {
    pauseRequestedRef.current = false;
    abortRef.current?.abort();
  };

  const uploadSingleQueueItem = async (item: UploadQueueItem): Promise<'done' | 'paused' | 'aborted' | 'error'> => {
    const effectiveTitle = (queueRef.current.length === 1 ? singleTitle : item.title).trim() || item.file.name;
    const effectiveQuality = queueRef.current.length === 1 ? singleMaxQuality : item.maxQuality;

    setActiveItemId(item.id);
    pauseRequestedRef.current = false;
    updateItem(item.id, {
      status: 'uploading',
      error: null,
      progress: item.progress || {
        loadedBytes: item.uploadedBytes,
        totalBytes: item.file.size,
        percent: item.file.size > 0 ? Math.round((item.uploadedBytes / item.file.size) * 100) : 0,
        speedBytesPerSec: 0,
        etaSeconds: 0,
      },
    });

    const controller = new AbortController();
    abortRef.current = controller;

    let currentSessionUrl = item.sessionUrl;
    let lastUploadedBytes = item.uploadedBytes;

    try {
      // 1. Chunked resumable upload directly to chosen Google Drive folder
      const uploadedVideo = await uploadFileResumable(token, item.file, {
        name: item.file.name,
        folderId: targetFolder.id,
        description: synopsis.trim() || `${effectiveTitle} — uploaded via My TV Drive`,
        resumeSessionUrl: currentSessionUrl,
        isPaused: () => pauseRequestedRef.current,
        signal: controller.signal,
        onSessionCreated: (url) => {
          currentSessionUrl = url;
          updateItem(item.id, { sessionUrl: url });
        },
        onProgress: (info) => {
          lastUploadedBytes = info.loadedBytes;
          updateItem(item.id, { progress: info, uploadedBytes: info.loadedBytes });
        },
      });

      // 2. Upload poster artwork (auto-captured frame or custom image) to Drive
      let posterDriveFileId: string | undefined;
      let posterUrl: string | undefined = uploadedVideo.thumbnailLink;
      if (item.posterBlob) {
        updateItem(item.id, { status: 'poster' });
        try {
          const safeBase = effectiveTitle.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || 'movie';
          const posterRes = await uploadPosterToDrive(
            token,
            item.posterBlob,
            `${safeBase}_poster.jpg`,
            targetFolder.id
          );
          posterDriveFileId = posterRes.id;
          if (posterRes.thumbnailLink) posterUrl = posterRes.thumbnailLink;
        } catch {
          // Non-fatal: continue publishing even if poster upload fails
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
            `"${effectiveTitle}" uploaded, but automatic public sharing could not be enabled. Check sharing in Google Drive.`
          );
        }
      }

      // 3. Persist movie record in Firestore (immediately publishes when visibility === 'published')
      updateItem(item.id, { status: 'publishing' });
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8);

      const parsedSingleDuration =
        Math.max(0, parseInt(singleDurationH || '0', 10) || 0) * 3600 +
        Math.max(0, parseInt(singleDurationM || '0', 10) || 0) * 60 +
        Math.max(0, parseInt(singleDurationS || '0', 10) || 0);
      const effectiveDurationSeconds =
        queueRef.current.length === 1 && parsedSingleDuration > 0
          ? Math.min(86400, parsedSingleDuration)
          : item.durationSeconds;

      const builtExtras =
        queueRef.current.length === 1 ? validateAndBuildExtraLinks(extraLinks) : { ok: true as const, links: [] };

      const newMovieId = await createMovieRecord({
        title: effectiveTitle,
        synopsis: queueRef.current.length === 1 ? synopsis.trim() : synopsis.trim(),
        genre,
        releaseYear: Number(releaseYear) || new Date().getFullYear(),
        durationSeconds: effectiveDurationSeconds,
        rating,
        visibility,
        featured,
        driveFileId: uploadedVideo.id,
        driveFolderId: targetFolder.id,
        driveFolderName: targetFolder.name,
        driveWebViewLink: uploadedVideo.webViewLink,
        ...(builtExtras.ok && builtExtras.links.length > 0
          ? { extraLinks: builtExtras.links }
          : {}),
        posterDriveFileId,
        posterUrl,
        fileName: uploadedVideo.name,
        mimeType: uploadedVideo.mimeType,
        fileSizeBytes: uploadedVideo.size,
        sourceWidth: item.width,
        sourceHeight: item.height,
        maxQuality: effectiveQuality,
        isPublicShared: shouldSharePublicly,
        isUpcoming,
        ...(isUpcoming && expectedReleaseDate ? { expectedReleaseDate } : {}),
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

      updateItem(item.id, {
        status: 'done',
        movieId: newMovieId,
        sessionUrl: null,
        uploadedBytes: item.file.size,
        progress: {
          loadedBytes: item.file.size,
          totalBytes: item.file.size,
          percent: 100,
          speedBytesPerSec: 0,
          etaSeconds: 0,
        },
        error: null,
      });
      setLastCompletedMovieId(newMovieId);
      onUploadComplete(newMovieId);
      onNotify(
        'success',
        `"${effectiveTitle}" uploaded to ${targetFolder.name}${
          visibility === 'published' ? ' and published.' : ' as draft.'
        }`
      );
      return 'done';
    } catch (err) {
      if (err instanceof UploadPausedError) {
        updateItem(item.id, {
          status: 'paused',
          sessionUrl: err.sessionUrl,
          uploadedBytes: err.uploadedBytes,
          error: null,
        });
        return 'paused';
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (pauseRequestedRef.current) {
          updateItem(item.id, {
            status: 'paused',
            sessionUrl: currentSessionUrl,
            uploadedBytes: lastUploadedBytes,
            error: null,
          });
          return 'paused';
        }
        updateItem(item.id, {
          status: 'paused',
          sessionUrl: currentSessionUrl,
          uploadedBytes: lastUploadedBytes,
          error: 'Upload paused — click Resume anytime to continue.',
        });
        return 'aborted';
      }
      if (err instanceof DriveAuthError) {
        updateItem(item.id, {
          status: 'paused',
          sessionUrl: currentSessionUrl,
          uploadedBytes: lastUploadedBytes,
          error: 'Session expired. Sign in again and click Resume.',
        });
        onAuthExpired();
        return 'error';
      }
      if (err instanceof ResumableUploadError) {
        updateItem(item.id, {
          status: 'error',
          sessionUrl: err.sessionUrl,
          uploadedBytes: err.uploadedBytes,
          error: err.message,
        });
        return 'error';
      }
      updateItem(item.id, {
        status: 'error',
        sessionUrl: currentSessionUrl,
        uploadedBytes: lastUploadedBytes,
        error: err instanceof Error ? err.message : 'Upload failed.',
      });
      return 'error';
    } finally {
      abortRef.current = null;
      setActiveItemId(null);
    }
  };

  const runQueue = async (onlyItemId?: string) => {
    if (isProcessing) return;
    if (queue.length === 0) {
      setGlobalError('Select at least one video file first.');
      return;
    }
    if (queue.length === 1 && !singleTitle.trim()) {
      setGlobalError('Enter a movie title before uploading.');
      return;
    }
    if (queue.length === 1) {
      const checkExtras = validateAndBuildExtraLinks(extraLinks);
      if (!checkExtras.ok) {
        setGlobalError(checkExtras.error);
        return;
      }
    }

    setGlobalError(null);
    setIsProcessing(true);

    try {
      const candidates = onlyItemId
        ? orderedQueue.filter((it) => it.id === onlyItemId)
        : orderedQueue.filter(
            (it) => it.status === 'pending' || it.status === 'paused' || it.status === 'error'
          );

      for (const item of candidates) {
        const outcome = await uploadSingleQueueItem(item);
        if (outcome === 'paused' || outcome === 'aborted') {
          break;
        }
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const publishUpcomingPosterOnly = async () => {
    const cleanTitle = singleTitle.trim();
    if (!cleanTitle) {
      setGlobalError('Enter a movie title before publishing.');
      return;
    }
    if (upcomingPosterUrl.trim() && !isValidSafePosterUrl(upcomingPosterUrl)) {
      setGlobalError('Poster URL must start with https:// or http://.');
      return;
    }
    const builtExtras = validateAndBuildExtraLinks(extraLinks);
    if (!builtExtras.ok) {
      setGlobalError(builtExtras.error);
      return;
    }

    setGlobalError(null);
    setIsProcessing(true);
    try {
      let posterDriveFileId: string | undefined;
      let posterUrl = upcomingPosterUrl.trim() || undefined;

      if (upcomingPosterBlob) {
        const safeBase = cleanTitle.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || 'upcoming';
        try {
          const posterRes = await uploadPosterToDrive(
            token,
            upcomingPosterBlob,
            `${safeBase}_poster.jpg`,
            targetFolder.id
          );
          posterDriveFileId = posterRes.id;
          if (visibility === 'published') {
            await setDriveFilePublicReadable(token, posterRes.id).catch(() => {});
          }
          if (!posterUrl && posterRes.thumbnailLink) {
            posterUrl = posterRes.thumbnailLink;
          }
        } catch (err) {
          if (err instanceof DriveAuthError) {
            onAuthExpired();
            return;
          }
          onNotify(
            'info',
            'Poster image could not upload to Drive. Publishing upcoming entry without Drive poster.'
          );
        }
      }

      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 8);

      const newMovieId = await createMovieRecord({
        title: cleanTitle,
        synopsis: synopsis.trim(),
        genre,
        releaseYear: Number(releaseYear) || new Date().getFullYear(),
        durationSeconds: 0,
        rating,
        visibility,
        featured,
        driveFileId: generateExternalMovieFileId(),
        driveFolderId: 'upcoming',
        driveFolderName: 'Upcoming',
        ...(builtExtras.links.length > 0 ? { extraLinks: builtExtras.links } : {}),
        posterDriveFileId,
        posterUrl,
        fileName: 'upcoming-announcement',
        mimeType: 'video/upcoming',
        fileSizeBytes: 0,
        isPublicShared: visibility === 'published',
        isUpcoming: true,
        ...(expectedReleaseDate ? { expectedReleaseDate } : {}),
        tags,
        uploadedByUid: user.uid,
        uploadedByEmail: user.email || undefined,
      });

      setLastCompletedMovieId(newMovieId);
      onUploadComplete(newMovieId);
      onNotify(
        'success',
        `"${cleanTitle}" added to Upcoming Movies${visibility === 'published' ? ' (visible on public page).' : ' as draft.'}`
      );
      setSingleTitle('');
      setSynopsis('');
      setTagsInput('');
      setFeatured(false);
      setExpectedReleaseDate('');
      setUpcomingPosterUrl('');
      setExtraLinks([]);
      if (upcomingPosterPreviewUrl) URL.revokeObjectURL(upcomingPosterPreviewUrl);
      setUpcomingPosterBlob(null);
      setUpcomingPosterPreviewUrl(null);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to save upcoming movie.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isUpcoming && queue.length === 0) {
      void publishUpcomingPosterOnly();
      return;
    }
    void runQueue();
  };

  const totalQueueBytes = queue.reduce((sum, it) => sum + it.file.size, 0);

  return (
    <div className="max-w-[1200px] mx-auto px-3.5 sm:px-6 md:px-10 py-5 sm:py-8 pb-24 lg:pb-10 space-y-6 sm:space-y-8 overflow-x-clip">
      {/* Banner header */}
      <div className="relative rounded-xl overflow-hidden border border-white/[0.08] bg-[#14161b]">
        <img
          src={CINEMA_ASSETS.uploadBanner}
          alt="Film archive drives"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0c0d10]/95 via-[#0c0d10]/82 to-[#0c0d10]/45" />
        <div className="relative px-4 sm:px-7 py-5 sm:py-7 md:py-9 flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-5">
          <div className="space-y-1.5 sm:space-y-2 max-w-xl">
            <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-bold text-[#f4f5f7] tracking-tight">
              Upload Directly to Google Drive
            </h1>
            <p className="text-xs sm:text-sm text-[#c7cbd3] leading-relaxed">
              Chunked resumable uploads with automatic retry, pause &amp; resume, and Largest First
              ordering — straight into your <span className="text-[#f4f5f7] font-medium">KinoVault</span>{' '}
              or chosen folder and published live to My TV Drive.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleUseKinoVaultFolder()}
              disabled={isProcessing || selectingKinoVault}
              className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg border text-sm font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                targetFolder.name.toLowerCase() === 'kinovault'
                  ? 'bg-[#e5484d]/20 border-[#e5484d]/60 text-white'
                  : 'bg-[#1b1e25] hover:bg-[#252933] border-white/10 text-[#f4f5f7]'
              }`}
            >
              {selectingKinoVault ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#e5484d]" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#e5484d]" />
              )}
              Use KinoVault Folder
            </button>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              disabled={isProcessing}
              className="inline-flex items-center justify-center gap-2.5 min-h-[44px] px-4 py-2.5 rounded-lg bg-[#1b1e25] hover:bg-[#252933] border border-white/10 text-sm text-[#f4f5f7] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <FolderOpen className="w-4 h-4 text-[#e5484d] shrink-0" />
              <span className="max-w-[200px] truncate">{targetFolder.name}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Completion state */}
      {lastCompletedMovieId && !isProcessing && completedCount > 0 && completedCount === queue.length && (
        <div className="bg-[#14161b] border border-[#1f5e3b] rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-[#46a758] shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#f4f5f7]">
                {completedCount === 1
                  ? 'Upload Complete & Published'
                  : `${completedCount} Videos Uploaded & Published`}
              </h2>
              <p className="text-sm text-[#9ea3ae] mt-0.5">
                Stored in <span className="text-[#f4f5f7]">{targetFolder.name}</span> and added to
                your My TV Drive catalog.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 text-sm font-medium bg-white/[0.06] hover:bg-white/[0.12] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Upload More
            </button>
            <button
              type="button"
              onClick={() => onWatchMovieId(lastCompletedMovieId)}
              className="px-4 py-2 text-sm font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Watch Now
            </button>
          </div>
        </div>
      )}

      {globalError && (
        <div
          role="alert"
          className="bg-[#1c1416] border border-[#e5484d]/40 text-[#ffd5d6] text-sm px-4 py-3 rounded-lg flex items-center justify-between gap-3"
        >
          <span>{globalError}</span>
          <button
            type="button"
            onClick={() => setGlobalError(null)}
            className="text-[#ffd5d6] hover:text-white cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Animated Video Upload Graphics */}
      {(() => {
        const graphicItem =
          queue.find((it) => it.id === activeItemId) ||
          queue.find((it) => it.status === 'paused' || it.status === 'error');
        if (!graphicItem || graphicItem.status === 'pending') return null;
        return (
          <UploadProgressGraphic
            fileName={graphicItem.file.name}
            folderName={targetFolder.name}
            status={graphicItem.status}
            progress={graphicItem.progress}
            uploadedBytes={graphicItem.uploadedBytes}
            totalBytes={graphicItem.file.size}
          />
        );
      })()}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        {/* Left: Video dropzone + queue + poster */}
        <div className="lg:col-span-2 space-y-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files?.length) {
                handleFilesAdded(e.dataTransfer.files);
              }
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
              multiple
              accept="video/*,.mkv,.m4v,.mov,.mp4,.webm,.avi,.ts"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) handleFilesAdded(e.target.files);
              }}
            />

            <div className="py-4 space-y-3">
              <Upload className="w-9 h-9 text-[#e5484d] mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#f4f5f7]">
                  {queue.length === 0 ? 'Drop movie file(s) here' : 'Add more video files to queue'}
                </p>
                <p className="text-xs text-[#9ea3ae]">
                  MP4, MKV, MOV, WebM, M4V, AVI · Resumable 4–16 MB chunks
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-1 px-4 py-2 text-xs font-medium text-[#f4f5f7] bg-white/[0.08] hover:bg-white/[0.14] rounded-lg transition-colors cursor-pointer"
              >
                {queue.length === 0 ? 'Browse Video Files' : 'Add More Files'}
              </button>
            </div>
          </div>

          {/* Upload Queue */}
          {orderedQueue.length > 0 && (
            <div className="bg-[#14161b] border border-white/[0.08] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#f4f5f7] tabular-nums">
                    Queue ({orderedQueue.length}) · {formatBytes(totalQueueBytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLargestFirst((v) => !v)}
                  disabled={isProcessing}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    largestFirst
                      ? 'bg-[#e5484d]/20 text-[#ffd5d6] border border-[#e5484d]/40'
                      : 'bg-white/[0.06] text-[#9ea3ae] border border-white/[0.06]'
                  }`}
                  title="Toggle uploading the largest video file first"
                >
                  <ArrowDownWideNarrow className="w-3.5 h-3.5" />
                  {largestFirst ? 'Largest First' : 'Added Order'}
                </button>
              </div>

              <ul className="divide-y divide-white/[0.06] max-h-[380px] overflow-y-auto">
                {orderedQueue.map((item, idx) => {
                  const isActive = activeItemId === item.id;
                  const pct = item.progress?.percent ?? (item.status === 'done' ? 100 : 0);
                  const isLargest = largestFirst && idx === 0 && orderedQueue.length > 1;
                  return (
                    <li key={item.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Film className="w-4 h-4 text-[#e5484d] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#f4f5f7] break-all">
                              {item.file.name}
                            </p>
                            <p className="text-[11px] text-[#9ea3ae] font-mono tabular-nums mt-0.5">
                              {formatBytes(item.file.size)}
                              {item.durationSeconds > 0 && ` · ${formatDuration(item.durationSeconds)}`}
                              {item.width > 0 && ` · ${item.width}×${item.height}`}
                              {isLargest && ' · Largest'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {item.status === 'done' && item.movieId && (
                            <button
                              type="button"
                              onClick={() => onWatchMovieId(item.movieId!)}
                              className="px-2 py-1 text-[11px] font-medium bg-[#1f5e3b]/40 text-[#b7f0c7] rounded hover:bg-[#1f5e3b]/60 cursor-pointer"
                            >
                              Watch
                            </button>
                          )}
                          {(item.status === 'paused' || item.status === 'error') && !isProcessing && (
                            <button
                              type="button"
                              onClick={() => void runQueue(item.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded cursor-pointer"
                              title={item.sessionUrl ? 'Resume upload from where it stopped' : 'Retry upload'}
                            >
                              {item.sessionUrl ? (
                                <Play className="w-3 h-3" />
                              ) : (
                                <RotateCcw className="w-3 h-3" />
                              )}
                              {item.sessionUrl ? 'Resume' : 'Retry'}
                            </button>
                          )}
                          {!isActive && item.status !== 'done' && (
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(item.id)}
                              disabled={isProcessing}
                              className="p-1 text-[#6c727f] hover:text-[#e5484d] cursor-pointer disabled:opacity-40"
                              aria-label="Remove from queue"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {item.probing && (
                        <p className="text-[11px] text-[#9ea3ae] inline-flex items-center gap-1.5">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Reading video metadata…
                        </p>
                      )}

                      {(item.status === 'uploading' ||
                        item.status === 'poster' ||
                        item.status === 'publishing' ||
                        item.status === 'paused' ||
                        item.status === 'done' ||
                        (item.status === 'error' && item.uploadedBytes > 0)) && (
                        <div className="space-y-1.5">
                          <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all duration-150 ${
                                item.status === 'done'
                                  ? 'bg-[#46a758]'
                                  : item.status === 'paused'
                                  ? 'bg-[#e6a23c]'
                                  : item.status === 'error'
                                  ? 'bg-[#e5484d]/70'
                                  : 'bg-[#e5484d]'
                              }`}
                              style={{
                                width: `${
                                  item.status === 'poster' || item.status === 'publishing' || item.status === 'done'
                                    ? 100
                                    : pct
                                }%`,
                              }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#9ea3ae]">
                            <span>
                              {item.status === 'uploading' &&
                                (item.progress?.statusMessage ||
                                  `Uploading ${pct}% (${formatBytes(item.uploadedBytes)} / ${formatBytes(
                                    item.file.size
                                  )})`)}
                              {item.status === 'poster' && 'Uploading poster thumbnail…'}
                              {item.status === 'publishing' && 'Publishing to My TV Drive…'}
                              {item.status === 'done' &&
                                (visibility === 'published' ? 'Published to My TV Drive' : 'Saved as Draft')}
                              {item.status === 'paused' &&
                                `Paused at ${pct}% (${formatBytes(item.uploadedBytes)})`}
                              {item.status === 'error' && `Stopped at ${pct}%`}
                            </span>
                            {item.status === 'uploading' && item.progress && (
                              <span>
                                {item.progress.chunkIndex && item.progress.totalChunks
                                  ? `Chunk ${item.progress.chunkIndex}/${item.progress.totalChunks}`
                                  : ''}
                                {item.progress.speedBytesPerSec > 0
                                  ? ` · ${formatBytes(item.progress.speedBytesPerSec)}/s · ${formatEta(
                                      item.progress.etaSeconds
                                    )}`
                                  : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {isActive && item.status === 'uploading' && (
                        <div className="flex items-center gap-3 pt-0.5">
                          <button
                            type="button"
                            onClick={handlePauseActive}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#e6a23c] hover:text-[#f3bd63] cursor-pointer"
                          >
                            <Pause className="w-3.5 h-3.5" />
                            Pause
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelActive}
                            className="text-xs text-[#e5484d] hover:text-[#f2555a] cursor-pointer"
                          >
                            Stop transfer
                          </button>
                        </div>
                      )}

                      {item.error && (
                        <p className="text-[11px] text-[#ffd5d6] bg-[#1c1416] border border-[#e5484d]/35 rounded-md px-2.5 py-2">
                          {item.error}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Poster preview / upload (shown for single file mode or upcoming poster-only) */}
          {isSingleMode && (
            <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#9ea3ae]">
                  {isUpcoming && !singleItem ? 'Upcoming Poster Image' : 'Poster Frame'}
                </span>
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
                  disabled={isProcessing || (!singleItem && !isUpcoming)}
                  onClick={() => posterInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#e5484d] hover:text-[#f2555a] cursor-pointer disabled:opacity-50"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  {singleItem?.posterPreviewUrl || upcomingPosterPreviewUrl
                    ? 'Change Poster'
                    : 'Upload Poster'}
                </button>
              </div>
              <div className="aspect-video w-full rounded-lg overflow-hidden bg-[#0c0d10] border border-white/[0.06] flex items-center justify-center">
                {singleItem?.posterPreviewUrl || upcomingPosterPreviewUrl || (isUpcoming && upcomingPosterUrl.trim() && isValidSafePosterUrl(upcomingPosterUrl)) ? (
                  <img
                    src={singleItem?.posterPreviewUrl || upcomingPosterPreviewUrl || upcomingPosterUrl.trim()}
                    alt="Poster preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <p className="text-xs text-[#6c727f] px-4 text-center">
                    {isUpcoming
                      ? 'Upload a poster image (or paste a Poster URL on the right) to announce an upcoming movie without a video file yet.'
                      : 'A frame will be captured automatically when your browser can preview the video.'}
                  </p>
                )}
              </div>
              {isUpcoming && !singleItem && (
                <input
                  type="url"
                  disabled={isProcessing}
                  value={upcomingPosterUrl}
                  onChange={(e) => setUpcomingPosterUrl(e.target.value)}
                  placeholder="Or paste Poster URL (https://…)"
                  className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2 text-xs text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
                />
              )}
            </div>
          )}
        </div>

        {/* Right: Movie Metadata Form */}
        <div className="lg:col-span-3 bg-[#14161b] border border-white/[0.08] rounded-xl p-4 sm:p-6 md:p-7 space-y-5 h-fit">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold text-[#f4f5f7]">
              {isUpcoming
                ? 'Upcoming Movie Details'
                : isSingleMode
                ? 'Movie Details'
                : 'Shared Details for Batch'}
            </h2>
            {!isSingleMode && (
              <span className="text-xs text-[#9ea3ae]">Each video uses its own file name</span>
            )}
          </div>

          {/* Release Type Selector: Now Streaming vs Upcoming Movie */}
          <div className="space-y-3 bg-[#0c0d10]/70 border border-white/[0.08] rounded-xl p-3.5">
            <div className="grid grid-cols-2 gap-1.5 bg-[#14161b] p-1 rounded-lg border border-white/[0.06]">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setIsUpcoming(false)}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  !isUpcoming
                    ? 'bg-[#e5484d] text-white'
                    : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                Now Streaming
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setIsUpcoming(true)}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  isUpcoming
                    ? 'bg-[#e5484d] text-white'
                    : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
                }`}
              >
                <CalendarClock className="w-3.5 h-3.5" />
                Upcoming Movie
              </button>
            </div>
            {isUpcoming && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-[#9ea3ae] mb-1">
                    Expected Release Date (optional)
                  </label>
                  <input
                    type="date"
                    disabled={isProcessing}
                    value={expectedReleaseDate}
                    onChange={(e) => setExpectedReleaseDate(e.target.value)}
                    className="w-full bg-[#14161b] border border-white/10 rounded-lg px-3 py-2 text-xs text-[#f4f5f7] focus:outline-none focus:border-[#e5484d] [color-scheme:dark]"
                  />
                </div>
                <p className="text-[11px] text-[#9ea3ae] leading-relaxed self-end">
                  Upload a trailer/video file <strong>or</strong> leave the queue empty and add just a
                  poster to list this movie in <strong>Upcoming Movies</strong>.
                </p>
              </div>
            )}
          </div>

          {isSingleMode && (
            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Title</label>
              <input
                type="text"
                required
                disabled={isProcessing}
                value={singleTitle}
                onChange={(e) => setSingleTitle(e.target.value)}
                maxLength={180}
                placeholder="Enter film title"
                className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d] disabled:opacity-60"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Synopsis</label>
            <textarea
              rows={3}
              disabled={isProcessing}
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
                disabled={isProcessing}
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
                disabled={isProcessing}
                value={releaseYear}
                onChange={(e) => setReleaseYear(Number(e.target.value))}
                className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-[#f4f5f7] tabular-nums focus:outline-none focus:border-[#e5484d]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">Rating</label>
              <select
                disabled={isProcessing}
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
                disabled={isProcessing}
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
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <FolderOpen className="w-4 h-4 text-[#e5484d] shrink-0" />
                <span className="text-sm text-[#f4f5f7] truncate">{targetFolder.name}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {targetFolder.name.toLowerCase() !== 'kinovault' && (
                  <button
                    type="button"
                    disabled={isProcessing || selectingKinoVault}
                    onClick={() => void handleUseKinoVaultFolder()}
                    className="min-h-[34px] sm:min-h-0 text-xs font-medium text-[#f4f5f7] hover:text-white whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    Use KinoVault
                  </button>
                )}
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => setPickerOpen(true)}
                  className="min-h-[34px] sm:min-h-0 text-xs font-medium text-[#e5484d] hover:text-[#f2555a] whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  Change Folder
                </button>
              </div>
            </div>
          </div>

          {isSingleMode && (
            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                Video Length (Auto-detected or set manually for Drive uploads)
              </label>
              <div className="grid grid-cols-3 gap-3">
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={24}
                    disabled={isProcessing}
                    value={singleDurationH}
                    onChange={(e) => setSingleDurationH(e.target.value)}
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
                    disabled={isProcessing}
                    value={singleDurationM}
                    onChange={(e) => setSingleDurationM(e.target.value)}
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
                    disabled={isProcessing}
                    value={singleDurationS}
                    onChange={(e) => setSingleDurationS(e.target.value)}
                    placeholder="0"
                    className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3 py-2.5 pr-10 text-sm text-[#f4f5f7] tabular-nums focus:outline-none focus:border-[#e5484d]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-[#6c727f]">
                    sec
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {isSingleMode && (
              <div>
                <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                  Source Quality (Uploaded Full Original)
                </label>
                <select
                  disabled={isProcessing}
                  value={singleMaxQuality}
                  onChange={(e) => setSingleMaxQuality(e.target.value as VideoQualityTier)}
                  className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
                >
                  {VIDEO_QUALITY_TIERS.map((q) => (
                    <option key={q} value={q}>
                      {q === 'Original' ? 'Original (Auto-detected)' : `${q} (adaptive down to 360p)`}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className={isSingleMode ? '' : 'sm:col-span-2'}>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                Tags (comma separated, up to 8)
              </label>
              <input
                type="text"
                disabled={isProcessing}
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="2k, drama, full-movie"
                className="w-full bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
              />
            </div>
          </div>

          {isSingleMode && (
            <MultiLinksEditor
              links={extraLinks}
              onChange={setExtraLinks}
              startServerNumber={isUpcoming && queue.length === 0 ? 1 : 2}
              disabled={isProcessing}
              onNotify={onNotify}
            />
          )}

          <div className="space-y-3 pt-1">
            {visibility === 'published' && (
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={isProcessing}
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
                disabled={isProcessing}
                checked={featured}
                onChange={(e) => setFeatured(e.target.checked)}
                className="w-4 h-4 accent-[#e5484d] rounded"
              />
              <span className="text-sm text-[#f4f5f7]">Feature on library highlights</span>
            </label>
          </div>

          <div className="pt-3 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 sm:gap-3 border-t border-white/[0.06]">
            {queue.length > 0 && !isProcessing && (
              <button
                type="button"
                onClick={handleReset}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 text-sm font-medium text-[#9ea3ae] hover:text-[#f4f5f7] transition-colors cursor-pointer"
              >
                Clear Queue
              </button>
            )}
            <button
              type="submit"
              disabled={
                isProcessing ||
                (!isUpcoming && !hasPendingOrResumable) ||
                (isUpcoming && queue.length > 0 && !hasPendingOrResumable) ||
                (isSingleMode && !singleTitle.trim())
              }
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 text-sm font-medium text-white bg-[#e5484d] hover:bg-[#f2555a] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {isUpcoming && queue.length === 0 ? 'Publishing Upcoming…' : 'Uploading & Publishing…'}
                </>
              ) : (
                <>
                  {isUpcoming ? (
                    <CalendarClock className="w-4 h-4" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  {isUpcoming
                    ? queue.length > 0
                      ? 'Upload & Publish Upcoming'
                      : visibility === 'published'
                      ? 'Publish Upcoming Movie'
                      : 'Save Upcoming Draft'
                    : queue.length > 1
                    ? `Upload & Publish All (${queue.filter((it) => it.status !== 'done').length})`
                    : visibility === 'published'
                    ? 'Upload & Publish to App'
                    : 'Upload to Drive'}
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
