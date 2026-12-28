import { useMemo, useState } from 'react';
import {
  ArrowDownWideNarrow,
  Download,
  ExternalLink,
  Folder,
  FolderPlus,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { DriveFolderRecord, DriveVideoItem, MovieRecord } from '../types';
import {
  DriveAuthError,
  ensureDedicatedLibraryFolder,
  inferQualityTierFromDimensions,
  listVideoFilesInFolder,
  setDriveFilePublicReadable,
} from '../lib/driveApi';
import {
  createMovieRecord,
  deleteLinkedFolder,
  upsertLinkedFolder,
} from '../lib/catalogApi';
import { formatBytes, formatDuration, titleFromFileName } from '../lib/format';
import { FolderPickerModal } from './FolderPickerModal';
import { ConfirmModal } from './ConfirmModal';

type ScanSortMode = 'largest' | 'smallest' | 'newest' | 'name';

interface FoldersViewProps {
  user: User;
  token: string;
  folders: DriveFolderRecord[];
  movies: MovieRecord[];
  defaultFolderId?: string;
  onChanged: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onAuthExpired: () => void;
  embedded?: boolean;
  onSetDefaultFolder?: (folder: { id: string; name: string }) => Promise<void>;
  onUploadToFolder?: (folder: { id: string; name: string }) => void;
}

export function FoldersView({
  user,
  token,
  folders,
  movies,
  defaultFolderId,
  onChanged,
  onNotify,
  onAuthExpired,
  embedded = false,
  onSetDefaultFolder,
  onUploadToFolder,
}: FoldersViewProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [findingKinoVault, setFindingKinoVault] = useState(false);
  const [scanningFolderId, setScanningFolderId] = useState<string | null>(null);
  const [scannedResult, setScannedResult] = useState<{
    folderId: string;
    folderName: string;
    allVideos: DriveVideoItem[];
    newVideos: DriveVideoItem[];
  } | null>(null);
  const [sortMode, setSortMode] = useState<ScanSortMode>('largest');
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [unlinkTarget, setUnlinkTarget] = useState<DriveFolderRecord | null>(null);
  const [unlinking, setUnlinking] = useState(false);

  const existingDriveIds = useMemo(
    () => new Set(movies.map((m) => m.driveFileId)),
    [movies]
  );

  const sortedNewVideos = useMemo(() => {
    if (!scannedResult) return [];
    const copy = [...scannedResult.newVideos];
    if (sortMode === 'largest') {
      copy.sort((a, b) => (b.size || 0) - (a.size || 0));
    } else if (sortMode === 'smallest') {
      copy.sort((a, b) => (a.size || 0) - (b.size || 0));
    } else if (sortMode === 'newest') {
      copy.sort(
        (a, b) =>
          new Date(b.modifiedTime || b.createdTime || 0).getTime() -
          new Date(a.modifiedTime || a.createdTime || 0).getTime()
      );
    } else {
      copy.sort((a, b) => a.name.localeCompare(b.name));
    }
    return copy;
  }, [scannedResult, sortMode]);

  const handleLinkFolder = async (folder: { id: string; name: string }) => {
    setPickerOpen(false);
    try {
      await upsertLinkedFolder(user.uid, {
        driveFolderId: folder.id,
        name: folder.name,
        isDefault: folder.id === defaultFolderId || folders.length === 0,
      });
      await onChanged();
      onNotify('success', `Linked "${folder.name}" to your library.`);
      await handleScanFolder(folder.id, folder.name);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to link folder.');
    }
  };

  const handleFindKinoVault = async () => {
    setFindingKinoVault(true);
    try {
      const kino = await ensureDedicatedLibraryFolder(token, 'KinoVault');
      await upsertLinkedFolder(user.uid, {
        driveFolderId: kino.id,
        name: kino.name,
        description: 'KinoVault movie upload & publish folder in Google Drive.',
        isDefault: kino.id === defaultFolderId || folders.length === 0,
      });
      await onChanged();
      onNotify('success', `Connected "${kino.name}" folder. Scanning for videos…`);
      await handleScanFolder(kino.id, kino.name);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      onNotify('error', err instanceof Error ? err.message : 'Unable to find KinoVault folder.');
    } finally {
      setFindingKinoVault(false);
    }
  };

  const handleScanFolder = async (folderId: string, folderName: string) => {
    setScanningFolderId(folderId);
    setScannedResult(null);
    try {
      const files = await listVideoFilesInFolder(token, folderId);
      const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
      if (folderId !== 'root') {
        await upsertLinkedFolder(user.uid, {
          driveFolderId: folderId,
          name: folderName,
          videoCount: files.length,
          totalBytes,
          markSynced: true,
        });
        await onChanged();
      }
      const newVideos = files
        .filter((f) => !existingDriveIds.has(f.id))
        .sort((a, b) => (b.size || 0) - (a.size || 0));
      setScannedResult({
        folderId,
        folderName,
        allVideos: files,
        newVideos,
      });
      setSortMode('largest');
      if (newVideos.length === 0) {
        onNotify(
          'info',
          `Scanned "${folderName}": ${files.length} video(s) found, all already published.`
        );
      } else {
        onNotify(
          'success',
          `Found ${newVideos.length} unpublished video(s) in "${folderName}" — sorted largest first.`
        );
      }
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      onNotify('error', err instanceof Error ? err.message : 'Failed to scan Drive folder.');
    } finally {
      setScanningFolderId(null);
    }
  };

  const handleImportVideos = async (videos: DriveVideoItem[]) => {
    if (!scannedResult || videos.length === 0) return;
    setImporting(true);
    setImportProgress({ done: 0, total: videos.length });
    let count = 0;
    try {
      for (const vid of videos) {
        const durMs = Number(vid.videoMediaMetadata?.durationMillis ?? 0);
        const durationSeconds = durMs > 0 ? Math.round(durMs / 1000) : 0;
        const width = vid.videoMediaMetadata?.width ?? 0;
        const height = vid.videoMediaMetadata?.height ?? 0;
        const maxQuality = inferQualityTierFromDimensions(width, height);
        await setDriveFilePublicReadable(token, vid.id).catch(() => {});
        await createMovieRecord({
          title: titleFromFileName(vid.name) || vid.name,
          synopsis: '',
          genre: 'Other',
          releaseYear: new Date(vid.createdTime || Date.now()).getFullYear(),
          durationSeconds,
          rating: 'Unrated',
          visibility: 'published',
          featured: false,
          driveFileId: vid.id,
          driveFolderId: scannedResult.folderId,
          driveFolderName: scannedResult.folderName,
          driveWebViewLink: vid.webViewLink,
          posterUrl: vid.thumbnailLink,
          fileName: vid.name,
          mimeType: vid.mimeType,
          fileSizeBytes: vid.size,
          sourceWidth: width,
          sourceHeight: height,
          maxQuality,
          isPublicShared: true,
          tags: [],
          uploadedByUid: user.uid,
          uploadedByEmail: user.email || undefined,
        });
        count += 1;
        setImportProgress({ done: count, total: videos.length });
      }
      await onChanged();
      setScannedResult((prev) =>
        prev
          ? {
              ...prev,
              newVideos: prev.newVideos.filter((v) => !videos.some((imp) => imp.id === v.id)),
            }
          : null
      );
      onNotify(
        'success',
        `Published ${count} movie(s) from "${scannedResult.folderName}" to My TV Drive.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Publish failed.');
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleConfirmUnlink = async () => {
    if (!unlinkTarget) return;
    setUnlinking(true);
    try {
      await deleteLinkedFolder(unlinkTarget.id);
      await onChanged();
      onNotify('info', `Unlinked "${unlinkTarget.name}" (Drive files untouched).`);
      setUnlinkTarget(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to unlink folder.');
    } finally {
      setUnlinking(false);
    }
  };

  const wrapperClass = embedded
    ? 'space-y-5'
    : 'max-w-[1280px] mx-auto px-3.5 sm:px-6 md:px-10 py-6 sm:py-8 pb-24 lg:pb-10 space-y-6 sm:space-y-8';

  return (
    <div className={wrapperClass}>
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1
            className={`font-display font-bold text-[#f4f5f7] ${
              embedded ? 'text-xl' : 'text-2xl md:text-3xl'
            }`}
          >
            Google Drive Folders
          </h1>
          <p className="text-xs sm:text-sm text-[#9ea3ae]">
            Upload directly to <span className="text-[#f4f5f7]">KinoVault</span> or scan any folder
            to publish videos largest-first straight to your app.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleFindKinoVault()}
            disabled={findingKinoVault || scanningFolderId !== null}
            className="inline-flex items-center justify-center gap-1.5 sm:gap-2 min-h-[42px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium bg-[#1b1e25] hover:bg-[#252933] border border-white/10 text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {findingKinoVault ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#e5484d] shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 text-[#e5484d] shrink-0" />
            )}
            Find KinoVault
          </button>
          <button
            type="button"
            onClick={() => handleScanFolder('root', 'My Drive')}
            disabled={scanningFolderId !== null}
            className="inline-flex items-center justify-center gap-1.5 sm:gap-2 min-h-[42px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium bg-white/[0.06] hover:bg-white/[0.12] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {scanningFolderId === 'root' ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <RefreshCw className="w-4 h-4 shrink-0" />
            )}
            Scan My Drive
          </button>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-xs sm:text-sm font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <FolderPlus className="w-4 h-4 shrink-0" />
            Link Folder
          </button>
        </div>
      </div>

      {/* Linked folders table / list */}
      {folders.length === 0 ? (
        <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-10 text-center space-y-4">
          <Folder className="w-10 h-10 text-[#6c727f] mx-auto" />
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-[#f4f5f7]">
              No Drive folders linked yet
            </h2>
            <p className="text-sm text-[#9ea3ae] max-w-md mx-auto">
              Connect your <strong className="text-[#f4f5f7]">KinoVault</strong> folder or browse
              Google Drive to upload and publish movies straight to your app.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void handleFindKinoVault()}
              disabled={findingKinoVault}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#1b1e25] hover:bg-[#252933] border border-white/10 text-[#f4f5f7] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              {findingKinoVault ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#e5484d]" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#e5484d]" />
              )}
              Connect KinoVault Folder
            </button>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              Browse Google Drive
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Full-Fit Folder Cards */}
          <div className="md:hidden space-y-2.5">
            {folders.map((folder) => {
              const isDefault = folder.driveFolderId === defaultFolderId || folder.isDefault;
              const isScanning = scanningFolderId === folder.driveFolderId;
              return (
                <div
                  key={folder.id}
                  className="bg-[#14161b] border border-white/[0.08] rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Folder className="w-4 h-4 text-[#e5484d] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#f4f5f7] truncate">
                          {folder.name}
                          {isDefault && (
                            <span className="ml-1.5 text-xs font-normal text-[#9ea3ae]">
                              · Default
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-[#9ea3ae] mt-0.5">
                          {folder.videoCount} videos · {formatBytes(folder.totalBytes)}
                          {folder.lastSyncedAt
                            ? ` · ${folder.lastSyncedAt.toDate().toLocaleDateString()}`
                            : ''}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/[0.06]">
                    {onUploadToFolder && (
                      <button
                        type="button"
                        onClick={() =>
                          onUploadToFolder({
                            id: folder.driveFolderId,
                            name: folder.name,
                          })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-white bg-[#e5484d] hover:bg-[#f2555a] rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Upload
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleScanFolder(folder.driveFolderId, folder.name)}
                      disabled={scanningFolderId !== null}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#f4f5f7] bg-white/[0.07] hover:bg-white/[0.12] rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {isScanning ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      Scan
                    </button>
                    <a
                      href={`https://drive.google.com/drive/folders/${encodeURIComponent(
                        folder.driveFolderId
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] text-[#c7cbd3] bg-white/[0.05] hover:bg-white/[0.1] rounded-lg"
                      aria-label="Open folder in Google Drive"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setUnlinkTarget(folder)}
                      className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] text-[#ff9da0] bg-[#e5484d]/10 hover:bg-[#e5484d]/20 rounded-lg cursor-pointer"
                      aria-label="Unlink folder"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {onSetDefaultFolder && !isDefault && (
                    <button
                      type="button"
                      onClick={() =>
                        void onSetDefaultFolder({
                          id: folder.driveFolderId,
                          name: folder.name,
                        })
                      }
                      className="w-full min-h-[34px] text-xs font-medium text-[#9ea3ae] hover:text-[#f4f5f7] bg-white/[0.03] hover:bg-white/[0.07] rounded-lg transition-colors cursor-pointer"
                    >
                      Set as Default Upload Folder
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Linked Folders Table */}
          <div className="hidden md:block bg-[#14161b] border border-white/[0.08] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.08] text-xs font-medium text-[#9ea3ae]">
                    <th className="py-3.5 px-5">Folder</th>
                    <th className="py-3.5 px-4 text-right">Videos</th>
                    <th className="py-3.5 px-4 text-right">Total Size</th>
                    <th className="py-3.5 px-4">Last Synced</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-sm">
                  {folders.map((folder) => {
                    const isDefault = folder.driveFolderId === defaultFolderId || folder.isDefault;
                    const isScanning = scanningFolderId === folder.driveFolderId;
                    return (
                      <tr key={folder.id} className="hover:bg-white/[0.03] transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <Folder className="w-4 h-4 text-[#e5484d] shrink-0" />
                            <div className="min-w-0">
                              <div className="font-medium text-[#f4f5f7] truncate">
                                {folder.name}
                                {isDefault && (
                                  <span className="ml-2 text-xs font-normal text-[#9ea3ae]">
                                    · Default
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-mono text-[#6c727f] truncate">
                                {folder.driveFolderId}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#f4f5f7]">
                          {folder.videoCount}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#9ea3ae]">
                          {formatBytes(folder.totalBytes)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#9ea3ae] tabular-nums">
                          {folder.lastSyncedAt
                            ? folder.lastSyncedAt.toDate().toLocaleDateString()
                            : 'Never'}
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center justify-end gap-2">
                            {onUploadToFolder && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUploadToFolder({
                                    id: folder.driveFolderId,
                                    name: folder.name,
                                  })
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#e5484d] hover:bg-[#f2555a] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <Upload className="w-3.5 h-3.5" />
                                Upload Here
                              </button>
                            )}
                            {onSetDefaultFolder && !isDefault && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onSetDefaultFolder({
                                    id: folder.driveFolderId,
                                    name: folder.name,
                                  })
                                }
                                className="px-2.5 py-1.5 text-xs font-medium text-[#9ea3ae] hover:text-[#f4f5f7] hover:bg-white/[0.06] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                              >
                                Set Default
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleScanFolder(folder.driveFolderId, folder.name)}
                              disabled={scanningFolderId !== null}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#f4f5f7] bg-white/[0.06] hover:bg-white/[0.12] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              {isScanning ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                              )}
                              Scan
                            </button>
                            <a
                              href={`https://drive.google.com/drive/folders/${encodeURIComponent(
                                folder.driveFolderId
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 text-[#9ea3ae] hover:text-[#f4f5f7] hover:bg-white/[0.06] rounded-md transition-colors"
                              aria-label="Open folder in Google Drive"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                            <button
                              type="button"
                              onClick={() => setUnlinkTarget(folder)}
                              className="p-1.5 text-[#9ea3ae] hover:text-[#e5484d] hover:bg-white/[0.06] rounded-md transition-colors cursor-pointer"
                              aria-label="Unlink folder"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Scanned unindexed videos ready to publish (sorted Largest First by default) */}
      {scannedResult && scannedResult.newVideos.length > 0 && (
        <div className="bg-[#14161b] border border-white/10 rounded-xl overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-white/[0.08]">
            <div>
              <h2 className="font-display text-base font-semibold text-[#f4f5f7]">
                Videos Ready to Publish from {scannedResult.folderName}
              </h2>
              <p className="text-xs text-[#9ea3ae] mt-0.5 tabular-nums">
                {sortedNewVideos.length} video file(s) found ·{' '}
                {importProgress
                  ? `Publishing ${importProgress.done} of ${importProgress.total}…`
                  : 'sorted largest first for fast review'}
              </p>
            </div>
            <div className="grid grid-cols-2 sm:flex items-center gap-2">
              <div className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-0 bg-[#0c0d10] border border-white/10 rounded-lg px-2.5 py-1.5">
                <ArrowDownWideNarrow className="w-3.5 h-3.5 text-[#e5484d] shrink-0" />
                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as ScanSortMode)}
                  disabled={importing}
                  aria-label="Sort scanned videos"
                  className="bg-transparent text-xs text-[#f4f5f7] focus:outline-none cursor-pointer w-full sm:w-auto"
                >
                  <option value="largest" className="bg-[#14161b]">
                    Largest First
                  </option>
                  <option value="smallest" className="bg-[#14161b]">
                    Smallest First
                  </option>
                  <option value="newest" className="bg-[#14161b]">
                    Newest First
                  </option>
                  <option value="name" className="bg-[#14161b]">
                    Name A–Z
                  </option>
                </select>
              </div>
              <button
                type="button"
                disabled={importing}
                onClick={() => void handleImportVideos(sortedNewVideos)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-0 px-3 sm:px-4 py-2 text-xs font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {importing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {importing && importProgress
                  ? `${importProgress.done}/${importProgress.total}…`
                  : `Publish All (${sortedNewVideos.length})`}
              </button>
            </div>
          </div>
          <ul className="divide-y divide-white/[0.06]">
            {sortedNewVideos.map((vid, idx) => {
              const dur = Math.round(Number(vid.videoMediaMetadata?.durationMillis ?? 0) / 1000);
              const isLargest = sortMode === 'largest' && idx === 0 && sortedNewVideos.length > 1;
              return (
                <li
                  key={vid.id}
                  className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 hover:bg-white/[0.03]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#f4f5f7] truncate">{vid.name}</p>
                    <p className="text-[11px] sm:text-xs text-[#9ea3ae] font-mono tabular-nums mt-0.5 truncate">
                      {formatBytes(vid.size)}
                      {isLargest && ' · Largest'}
                      {dur > 0 && ` · ${formatDuration(dur)}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => void handleImportVideos([vid])}
                    className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium text-white bg-[#e5484d] hover:bg-[#f2555a] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    Publish
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <FolderPickerModal
        open={pickerOpen}
        token={token}
        title="Link a Google Drive Folder"
        onSelect={(folder) => void handleLinkFolder(folder)}
        onClose={() => setPickerOpen(false)}
        onAuthExpired={onAuthExpired}
      />

      <ConfirmModal
        open={Boolean(unlinkTarget)}
        title="Unlink Drive folder?"
        description={`Remove "${unlinkTarget?.name ?? ''}" from your linked folders list? Your folder and video files inside Google Drive will NOT be deleted.`}
        confirmLabel="Unlink Folder"
        busy={unlinking}
        onConfirm={() => void handleConfirmUnlink()}
        onCancel={() => setUnlinkTarget(null)}
      />
    </div>
  );
}
