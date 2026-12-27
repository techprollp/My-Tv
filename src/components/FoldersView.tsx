import { useState } from 'react';
import {
  Download,
  ExternalLink,
  Folder,
  FolderPlus,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { DriveFolderRecord, DriveVideoItem, MovieRecord } from '../types';
import {
  DriveAuthError,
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
}: FoldersViewProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [scanningFolderId, setScanningFolderId] = useState<string | null>(null);
  const [scannedResult, setScannedResult] = useState<{
    folderId: string;
    folderName: string;
    allVideos: DriveVideoItem[];
    newVideos: DriveVideoItem[];
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [unlinkTarget, setUnlinkTarget] = useState<DriveFolderRecord | null>(null);
  const [unlinking, setUnlinking] = useState(false);

  const existingDriveIds = new Set(movies.map((m) => m.driveFileId));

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
      const newVideos = files.filter((f) => !existingDriveIds.has(f.id));
      setScannedResult({
        folderId,
        folderName,
        allVideos: files,
        newVideos,
      });
      if (newVideos.length === 0) {
        onNotify(
          'info',
          `Scanned "${folderName}": ${files.length} video(s) found, all already in catalog.`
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
      onNotify('success', `Imported ${count} movie(s) from "${scannedResult.folderName}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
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

  const Wrapper = embedded ? 'div' : 'div';
  const wrapperClass = embedded
    ? 'space-y-6'
    : 'max-w-[1280px] mx-auto px-6 md:px-10 py-8 space-y-8';

  return (
    <Wrapper className={wrapperClass}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className={`font-display font-bold text-[#f4f5f7] ${embedded ? 'text-xl' : 'text-2xl md:text-3xl'}`}>
            Google Drive Folders
          </h1>
          <p className="text-sm text-[#9ea3ae]">
            Link Drive folders, scan for existing video files, and import them into your catalog.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleScanFolder('root', 'My Drive')}
            disabled={scanningFolderId !== null}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-white/[0.06] hover:bg-white/[0.12] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {scanningFolderId === 'root' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            Scan My Drive
          </button>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <FolderPlus className="w-4 h-4" />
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
              Select an existing Google Drive folder containing movies or create a new folder for
              future uploads.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors cursor-pointer"
          >
            <FolderPlus className="w-4 h-4" />
            Browse Google Drive
          </button>
        </div>
      ) : (
        <div className="bg-[#14161b] border border-white/[0.08] rounded-xl overflow-hidden">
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
      )}

      {/* Scanned unindexed videos ready to import */}
      {scannedResult && scannedResult.newVideos.length > 0 && (
        <div className="bg-[#14161b] border border-white/10 rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
            <div>
              <h2 className="font-display text-base font-semibold text-[#f4f5f7]">
                Unindexed Videos Found in {scannedResult.folderName}
              </h2>
              <p className="text-xs text-[#9ea3ae] mt-0.5 tabular-nums">
                {scannedResult.newVideos.length} video file(s) ready to add to your catalog
              </p>
            </div>
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImportVideos(scannedResult.newVideos)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {importing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Import All ({scannedResult.newVideos.length})
            </button>
          </div>
          <ul className="divide-y divide-white/[0.06]">
            {scannedResult.newVideos.map((vid) => {
              const dur = Math.round(Number(vid.videoMediaMetadata?.durationMillis ?? 0) / 1000);
              return (
                <li
                  key={vid.id}
                  className="flex items-center justify-between gap-4 px-6 py-3 hover:bg-white/[0.03]"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-[#f4f5f7] truncate">{vid.name}</p>
                    <p className="text-xs text-[#9ea3ae] font-mono tabular-nums mt-0.5">
                      {formatBytes(vid.size)}
                      {dur > 0 && ` · ${formatDuration(dur)}`}
                      {` · ${vid.mimeType}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => void handleImportVideos([vid])}
                    className="px-3 py-1.5 text-xs font-medium text-[#f4f5f7] bg-white/[0.08] hover:bg-white/[0.14] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    Import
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
    </Wrapper>
  );
}
