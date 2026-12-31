import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CalendarClock,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  HardDrive,
  LayoutDashboard,
  Library,
  Link2,
  Loader2,
  Pencil,
  Play,
  Rocket,
  Search,
  Settings,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  DEFAULT_ALLOWED_FORMATS,
  USER_ROLES,
  type AdminTab,
  type DriveFolderRecord,
  type DriveQuotaInfo,
  type LibrarySettings,
  type MovieRecord,
  type MovieVisibility,
  type UserProfile,
  type UserRole,
} from '../types';
import {
  deleteMovieRecord,
  fetchAllUsers,
  saveLibrarySettings,
  updateMovieRecord,
  updateUserRole,
} from '../lib/catalogApi';
import {
  deleteDriveFilePermanently,
  DriveAuthError,
  getStorageQuota,
  removeDriveFilePublicAccess,
  setDriveFilePublicReadable,
  trashDriveFile,
} from '../lib/driveApi';
import { formatBytes, formatDuration, formatReleaseDate } from '../lib/format';
import { ConfirmModal } from './ConfirmModal';
import { FolderPickerModal } from './FolderPickerModal';
import { FoldersView } from './FoldersView';
import { AddWatchLinkPanel } from './AddWatchLinkPanel';
import { isExternalLinkMovie } from '../lib/watchLink';

interface AdminDashboardViewProps {
  user: User;
  token: string;
  isAdmin: boolean;
  movies: MovieRecord[];
  folders: DriveFolderRecord[];
  settings: LibrarySettings | null;
  onRefreshAll: () => Promise<void>;
  onWatch: (movie: MovieRecord) => void;
  onEdit: (movie: MovieRecord) => void;
  onGoUpload: () => void;
  onUploadToFolder?: (folder: { id: string; name: string }) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onAuthExpired: () => void;
}

type DeleteMode = 'catalog' | 'trash' | 'permanent';
type SourceFilter = 'all' | 'upcoming' | 'drive' | 'terabox' | 'link';
type MovieSourceKind = 'drive' | 'drive-link' | 'terabox' | 'upcoming-card' | 'link';

function getMovieSourceKind(movie: MovieRecord): MovieSourceKind {
  if (movie.mimeType === 'video/upcoming' || movie.driveFolderName === 'Upcoming') {
    return 'upcoming-card';
  }
  if (!isExternalLinkMovie(movie)) return 'drive';
  if (movie.mimeType === 'video/terabox' || movie.driveFolderName === 'TeraBox Link') {
    return 'terabox';
  }
  if (movie.mimeType === 'video/google-drive' || movie.driveFolderName === 'Google Drive Link') {
    return 'drive-link';
  }
  return 'link';
}

function getMovieSourceLabel(kind: MovieSourceKind): string {
  switch (kind) {
    case 'drive':
      return 'Direct Drive';
    case 'drive-link':
      return 'Drive Link';
    case 'terabox':
      return 'TeraBox';
    case 'upcoming-card':
      return 'Upcoming Poster';
    case 'link':
    default:
      return 'Web Link';
  }
}

export function AdminDashboardView({
  user,
  token,
  isAdmin,
  movies,
  folders,
  settings,
  onRefreshAll,
  onWatch,
  onEdit,
  onGoUpload,
  onUploadToFolder,
  onNotify,
  onAuthExpired,
}: AdminDashboardViewProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [quota, setQuota] = useState<DriveQuotaInfo | null>(null);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Catalog filters & bulk selection
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | MovieVisibility>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Destructive delete modal state
  const [deleteTargets, setDeleteTargets] = useState<MovieRecord[]>([]);
  const [deleteMode, setDeleteMode] = useState<DeleteMode>('catalog');
  const [deleting, setDeleting] = useState(false);

  // Settings form state
  const [libName, setLibName] = useState(
    !settings?.libraryName || settings.libraryName === 'KinoVault'
      ? 'My TV Drive'
      : settings.libraryName
  );
  const [defFolderId, setDefFolderId] = useState(settings?.defaultFolderId || 'root');
  const [defFolderName, setDefFolderName] = useState(settings?.defaultFolderName || 'My Drive');
  const [autoPublish, setAutoPublish] = useState(settings?.autoPublish ?? true);
  const [formatsInput, setFormatsInput] = useState(
    (settings?.allowedFormats || DEFAULT_ALLOWED_FORMATS).join(', ')
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsPickerOpen, setSettingsPickerOpen] = useState(false);

  useEffect(() => {
    setLibName(
      !settings?.libraryName || settings.libraryName === 'KinoVault'
        ? 'My TV Drive'
        : settings.libraryName
    );
    setDefFolderId(settings?.defaultFolderId || 'root');
    setDefFolderName(settings?.defaultFolderName || 'My Drive');
    setAutoPublish(settings?.autoPublish ?? true);
    setFormatsInput((settings?.allowedFormats || DEFAULT_ALLOWED_FORMATS).join(', '));
  }, [settings]);

  useEffect(() => {
    getStorageQuota(token)
      .then((q) => setQuota(q))
      .catch((err) => {
        if (err instanceof DriveAuthError) onAuthExpired();
      });
  }, [token, onAuthExpired]);

  useEffect(() => {
    if (tab === 'team' && isAdmin) {
      setLoadingUsers(true);
      fetchAllUsers()
        .then((u) => setUsersList(u))
        .catch(() => onNotify('error', 'Unable to load member directory.'))
        .finally(() => setLoadingUsers(false));
    }
  }, [tab, isAdmin, onNotify]);

  // Real aggregated metrics from live Firestore data
  const stats = useMemo(() => {
    const totalMovies = movies.length;
    const published = movies.filter((m) => m.visibility === 'published').length;
    const drafts = movies.filter((m) => m.visibility === 'draft').length;
    const totalBytes = movies.reduce((acc, m) => acc + (m.fileSizeBytes || 0), 0);
    const totalViews = movies.reduce((acc, m) => acc + (m.viewCount || 0), 0);
    const totalDurationHours =
      movies.reduce((acc, m) => acc + (m.durationSeconds || 0), 0) / 3600;

    const genreMap = new Map<string, { genre: string; count: number; sizeGB: number }>();
    for (const m of movies) {
      const entry = genreMap.get(m.genre) || { genre: m.genre, count: 0, sizeGB: 0 };
      entry.count += 1;
      entry.sizeGB += (m.fileSizeBytes || 0) / (1024 * 1024 * 1024);
      genreMap.set(m.genre, entry);
    }
    const byGenre = Array.from(genreMap.values())
      .map((g) => ({ ...g, sizeGB: Number(g.sizeGB.toFixed(2)) }))
      .sort((a, b) => b.count - a.count);

    return { totalMovies, published, drafts, totalBytes, totalViews, totalDurationHours, byGenre };
  }, [movies]);

  const manageableMovies = useMemo(() => {
    return movies.filter((m) => isAdmin || m.uploadedByUid === user.uid);
  }, [movies, isAdmin, user.uid]);

  const sourceCounts = useMemo(() => {
    let drive = 0;
    let terabox = 0;
    let link = 0;
    let upcoming = 0;
    let published = 0;
    let drafts = 0;
    for (const m of manageableMovies) {
      if (m.visibility === 'published') published += 1;
      else if (m.visibility === 'draft') drafts += 1;
      if (m.isUpcoming) upcoming += 1;
      const src = getMovieSourceKind(m);
      if (src === 'drive') drive += 1;
      else if (src === 'terabox') terabox += 1;
      else if (src !== 'upcoming-card') link += 1;
    }
    return { drive, terabox, link, upcoming, published, drafts };
  }, [manageableMovies]);

  const filteredMovies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return manageableMovies.filter((m) => {
      if (statusFilter !== 'all' && m.visibility !== statusFilter) return false;
      if (sourceFilter !== 'all') {
        const src = getMovieSourceKind(m);
        if (sourceFilter === 'upcoming' && !m.isUpcoming) return false;
        if (sourceFilter === 'drive' && src !== 'drive') return false;
        if (sourceFilter === 'terabox' && src !== 'terabox') return false;
        if (sourceFilter === 'link' && src !== 'link' && src !== 'drive-link') return false;
      }
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.genre.toLowerCase().includes(q) ||
        m.driveFolderName.toLowerCase().includes(q) ||
        m.fileName.toLowerCase().includes(q)
      );
    });
  }, [manageableMovies, search, statusFilter, sourceFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredMovies.length && filteredMovies.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredMovies.map((m) => m.id)));
    }
  };

  const handleBulkVisibility = async (visibility: MovieVisibility) => {
    const targets = filteredMovies.filter((m) => selectedIds.has(m.id));
    if (targets.length === 0) return;
    try {
      await Promise.all(
        targets.map(async (m) => {
          if (!isExternalLinkMovie(m)) {
            if (visibility === 'published') {
              await setDriveFilePublicReadable(token, m.driveFileId).catch(() => {});
              if (m.posterDriveFileId) {
                await setDriveFilePublicReadable(token, m.posterDriveFileId).catch(() => {});
              }
            } else {
              await removeDriveFilePublicAccess(token, m.driveFileId).catch(() => {});
            }
          }
          await updateMovieRecord(m.id, {
            visibility,
            isPublicShared: visibility === 'published',
          });
        })
      );
      await onRefreshAll();
      setSelectedIds(new Set());
      onNotify(
        'success',
        `Updated ${targets.length} movie(s) to ${visibility}${
          visibility === 'published' ? ' (visible on public page).' : ' (hidden from public page).'
        }`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Bulk update failed.');
    }
  };

  const handleTogglePublish = async (movie: MovieRecord) => {
    const nextVisibility: MovieVisibility =
      movie.visibility === 'published' ? 'draft' : 'published';
    setTogglingId(movie.id);
    try {
      if (!isExternalLinkMovie(movie)) {
        if (nextVisibility === 'published') {
          await setDriveFilePublicReadable(token, movie.driveFileId).catch(() => {});
          if (movie.posterDriveFileId) {
            await setDriveFilePublicReadable(token, movie.posterDriveFileId).catch(() => {});
          }
        } else {
          await removeDriveFilePublicAccess(token, movie.driveFileId).catch(() => {});
        }
      }
      await updateMovieRecord(movie.id, {
        visibility: nextVisibility,
        isPublicShared: nextVisibility === 'published',
      });
      await onRefreshAll();
      onNotify(
        'success',
        nextVisibility === 'published'
          ? `"${movie.title}" is now published and live.`
          : `"${movie.title}" unpublished (moved to Draft${
              !isExternalLinkMovie(movie) ? ' & Drive link access removed' : ''
            }).`
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      onNotify('error', err instanceof Error ? err.message : 'Unable to change visibility.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleReleaseNow = async (movie: MovieRecord) => {
    setTogglingId(movie.id);
    try {
      if (!isExternalLinkMovie(movie)) {
        await setDriveFilePublicReadable(token, movie.driveFileId).catch(() => {});
        if (movie.posterDriveFileId) {
          await setDriveFilePublicReadable(token, movie.posterDriveFileId).catch(() => {});
        }
      }
      await updateMovieRecord(movie.id, {
        isUpcoming: false,
        expectedReleaseDate: '',
        visibility: 'published',
        isPublicShared: true,
      });
      await onRefreshAll();
      onNotify('success', `"${movie.title}" released to Now Streaming.`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      onNotify('error', err instanceof Error ? err.message : 'Unable to release movie.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleToggleFeatured = async (movie: MovieRecord) => {
    try {
      await updateMovieRecord(movie.id, { featured: !movie.featured });
      await onRefreshAll();
      onNotify(
        'info',
        movie.featured
          ? `Removed "${movie.title}" from hero banner.`
          : `Featured "${movie.title}" on hero banner.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleExecuteDelete = async () => {
    if (deleteTargets.length === 0) return;
    setDeleting(true);
    try {
      for (const movie of deleteTargets) {
        if (!isExternalLinkMovie(movie)) {
          if (deleteMode === 'trash') {
            await trashDriveFile(token, movie.driveFileId);
          } else if (deleteMode === 'permanent') {
            await deleteDriveFilePermanently(token, movie.driveFileId);
          }
        }
        await deleteMovieRecord(movie.id);
      }
      await onRefreshAll();
      setSelectedIds(new Set());
      onNotify(
        'success',
        `Removed ${deleteTargets.length} movie(s)${
          deleteMode === 'trash'
            ? ' and moved files to Drive Trash.'
            : deleteMode === 'permanent'
            ? ' and deleted Drive files.'
            : ' from catalog.'
        }`
      );
      setDeleteTargets([]);
      setDeleteMode('catalog');
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      onNotify('error', err instanceof Error ? err.message : 'Delete operation failed.');
    } finally {
      setDeleting(false);
    }
  };

  const handleRoleChange = async (member: UserProfile, role: UserRole) => {
    try {
      await updateUserRole(member, role, user.uid);
      setUsersList((prev) => prev.map((u) => (u.uid === member.uid ? { ...u, role } : u)));
      onNotify('success', `Updated ${member.displayName} role to ${role}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingSettings(true);
    try {
      const allowedFormats = formatsInput
        .split(',')
        .map((f) => f.trim().toLowerCase().replace(/^\./, ''))
        .filter(Boolean);
      await saveLibrarySettings(user.uid, {
        libraryName: libName.trim() || 'My TV Drive',
        defaultFolderId: defFolderId,
        defaultFolderName: defFolderName,
        autoPublish,
        allowedFormats,
      });
      await onRefreshAll();
      onNotify('success', 'Library settings saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const sidebarItems: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'catalog', label: 'Catalog', icon: Library },
    { id: 'add-link', label: 'Add Watch Link', icon: Link2 },
    { id: 'folders', label: 'Drive Folders', icon: HardDrive },
    ...(isAdmin
      ? [
          { id: 'team' as AdminTab, label: 'Team & Access', icon: Users },
          { id: 'settings' as AdminTab, label: 'Settings', icon: Settings },
        ]
      : []),
  ];

  const hasDriveFileTarget = deleteTargets.some((m) => !isExternalLinkMovie(m));

  const quotaPercent =
    quota && quota.limitBytes && quota.limitBytes > 0
      ? Math.min(100, Math.round((quota.usageBytes / quota.limitBytes) * 100))
      : null;

  return (
    <div className="max-w-[1400px] mx-auto px-3.5 sm:px-6 md:px-10 py-5 sm:py-8 pb-24 lg:pb-10 flex flex-col lg:flex-row gap-5 lg:gap-8 overflow-x-clip">
      {/* Sidebar rail (full-fit grid on mobile, sticky rail on desktop) */}
      <aside className="lg:w-60 shrink-0">
        <div className="lg:sticky lg:top-24 space-y-3.5 lg:space-y-6">
          <div>
            <h1 className="font-display text-xl font-bold text-[#f4f5f7]">Admin Console</h1>
            <p className="text-xs text-[#9ea3ae] mt-0.5">
              {isAdmin ? 'Full library administration' : 'Manage your uploaded movies'}
            </p>
          </div>
          <nav
            aria-label="Admin sections"
            className="grid grid-cols-3 sm:grid-cols-6 lg:flex lg:flex-col gap-1.5 lg:gap-1"
          >
            {sidebarItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-2.5 min-h-[54px] lg:min-h-[42px] px-2 lg:px-3.5 py-2 lg:py-2.5 rounded-lg text-[11px] sm:text-xs lg:text-sm font-medium transition-colors text-center lg:text-left leading-tight cursor-pointer border lg:border-transparent ${
                    active
                      ? 'bg-[#1b1e25] border-[#e5484d]/45 text-[#f4f5f7]'
                      : 'bg-[#14161b] lg:bg-transparent border-white/[0.06] text-[#9ea3ae] hover:text-[#f4f5f7] hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'text-[#e5484d]' : 'text-[#6c727f]'}`}
                  />
                  <span className="line-clamp-1">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 space-y-5 sm:space-y-6">
        {tab === 'overview' && (
          <div className="space-y-5 sm:space-y-6">
            {/* Real KPI strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-3.5 sm:p-5">
                <p className="text-[11px] sm:text-xs text-[#9ea3ae]">Total Movies</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-[#f4f5f7] tabular-nums mt-1.5 sm:mt-2">
                  {stats.totalMovies}
                </p>
                <p className="text-[11px] sm:text-xs text-[#6c727f] tabular-nums mt-1">
                  {stats.published} published · {stats.drafts} draft
                </p>
              </div>
              <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-3.5 sm:p-5">
                <p className="text-[11px] sm:text-xs text-[#9ea3ae]">Catalog Size</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-[#f4f5f7] tabular-nums mt-1.5 sm:mt-2">
                  {formatBytes(stats.totalBytes)}
                </p>
                <p className="text-[11px] sm:text-xs text-[#6c727f] tabular-nums mt-1">
                  {stats.totalDurationHours.toFixed(1)} hrs total runtime
                </p>
              </div>
              <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-3.5 sm:p-5">
                <p className="text-[11px] sm:text-xs text-[#9ea3ae]">Total Views</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-[#f4f5f7] tabular-nums mt-1.5 sm:mt-2">
                  {stats.totalViews}
                </p>
                <p className="text-[11px] sm:text-xs text-[#6c727f] mt-1">Recorded playbacks</p>
              </div>
              <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-3.5 sm:p-5">
                <p className="text-[11px] sm:text-xs text-[#9ea3ae]">Drive Storage</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-[#f4f5f7] tabular-nums mt-1.5 sm:mt-2">
                  {quota ? formatBytes(quota.usageBytes) : '—'}
                </p>
                <p className="text-[11px] sm:text-xs text-[#6c727f] tabular-nums mt-1">
                  {quota?.limitBytes
                    ? `of ${formatBytes(quota.limitBytes)} (${quotaPercent}%)`
                    : 'Live Google Drive quota'}
                </p>
              </div>
            </div>

            {/* Drive Storage bar */}
            {quota && quota.limitBytes && (
              <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-6 space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-[#f4f5f7]">Google Drive Capacity</span>
                  <span className="font-mono text-xs tabular-nums text-[#9ea3ae]">
                    {formatBytes(quota.usageBytes)} / {formatBytes(quota.limitBytes)}
                  </span>
                </div>
                <div className="h-2.5 bg-white/[0.08] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#e5484d] rounded-full transition-all duration-300"
                    style={{ width: `${quotaPercent ?? 0}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-[#9ea3ae] tabular-nums">
                  <span>Drive files: {formatBytes(quota.usageInDriveBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Trash: {formatBytes(quota.usageInDriveTrashBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Available: {formatBytes(Math.max(0, quota.limitBytes - quota.usageBytes))}
                  </span>
                </div>
              </div>
            )}

            {/* Genre Distribution Chart */}
            <div className="bg-[#14161b] border border-white/[0.08] rounded-xl p-4 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <h2 className="font-display text-base font-semibold text-[#f4f5f7]">
                  Catalog by Genre
                </h2>
                <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                  <button
                    type="button"
                    onClick={() => setTab('add-link')}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f4f5f7] hover:text-white cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5 text-[#e5484d]" />
                    Paste watch link
                  </button>
                  <button
                    type="button"
                    onClick={onGoUpload}
                    className="text-xs font-medium text-[#e5484d] hover:text-[#f2555a] cursor-pointer"
                  >
                    Upload movie
                  </button>
                </div>
              </div>
              {stats.byGenre.length === 0 ? (
                <div className="py-12 text-center text-sm text-[#9ea3ae]">
                  No movies in your catalog yet. Upload or import videos from Google Drive to see
                  library distribution.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={stats.byGenre}
                      margin={{ top: 8, right: 16, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis
                        dataKey="genre"
                        tick={{ fill: '#9ea3ae', fontSize: 12 }}
                        axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: '#9ea3ae', fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                        contentStyle={{
                          backgroundColor: '#1b1e25',
                          border: '1px solid rgba(255,255,255,0.12)',
                          borderRadius: 8,
                          color: '#f4f5f7',
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="count" name="Movies" fill="#e5484d" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'catalog' && (
          <div className="space-y-4">
            {/* Toolbar */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                <div className="relative flex-1 sm:max-w-sm">
                  <Search className="w-4 h-4 text-[#6c727f] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search title, genre, folder…"
                    className="w-full min-h-[42px] bg-[#14161b] border border-white/[0.08] rounded-lg pl-9 pr-3 py-2 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
                  />
                </div>

                <div className="grid grid-cols-2 sm:flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onGoUpload}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 text-xs font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <HardDrive className="w-3.5 h-3.5 text-[#e5484d] shrink-0" />
                    Upload Video
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('add-link')}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 text-xs font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    Add Link / TeraBox
                  </button>
                </div>
              </div>

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full md:w-auto">
                  <div className="grid grid-cols-4 sm:flex items-center gap-1 p-1 bg-[#14161b] border border-white/[0.08] rounded-lg w-full sm:w-auto">
                    {(['all', 'published', 'draft', 'archived'] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setStatusFilter(status)}
                        className={`px-2 sm:px-3 py-2 sm:py-1.5 text-[11px] sm:text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap text-center cursor-pointer ${
                          statusFilter === status
                            ? 'bg-[#252933] text-[#f4f5f7]'
                            : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
                        }`}
                      >
                        {status}
                      </button>
                    ))}
                  </div>

                  <select
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
                    aria-label="Filter by source"
                    className="w-full sm:w-auto min-h-[40px] sm:min-h-[36px] bg-[#14161b] border border-white/[0.08] rounded-lg px-3 py-2 text-xs font-medium text-[#f4f5f7] focus:outline-none focus:border-[#e5484d] cursor-pointer"
                  >
                    <option value="all">All Sources ({manageableMovies.length})</option>
                    <option value="upcoming">Upcoming Movies ({sourceCounts.upcoming})</option>
                    <option value="drive">Direct Drive ({sourceCounts.drive})</option>
                    <option value="terabox">TeraBox ({sourceCounts.terabox})</option>
                    <option value="link">Web / Drive Links ({sourceCounts.link})</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] sm:text-xs text-[#9ea3ae] tabular-nums">
                    {sourceCounts.published} published · {sourceCounts.upcoming} upcoming ·{' '}
                    {sourceCounts.drafts} draft · {sourceCounts.drive} Drive
                  </p>
                  {filteredMovies.length > 0 && (
                    <label className="md:hidden inline-flex items-center gap-1.5 text-xs text-[#c7cbd3] shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          filteredMovies.length > 0 &&
                          selectedIds.size === filteredMovies.length
                        }
                        onChange={toggleSelectAll}
                        className="w-4 h-4 accent-[#e5484d]"
                      />
                      All
                    </label>
                  )}
                </div>
              </div>
            </div>

            {/* Bulk Action Bar */}
            {selectedIds.size > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 bg-[#1b1e25] border border-white/10 rounded-lg text-xs">
                <span className="text-[#f4f5f7] font-medium tabular-nums">
                  {selectedIds.size} selected
                </span>
                <div className="grid grid-cols-2 sm:flex items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => void handleBulkVisibility('published')}
                    className="min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-md bg-white/[0.08] hover:bg-white/[0.14] text-[#f4f5f7] cursor-pointer"
                  >
                    Publish
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBulkVisibility('draft')}
                    className="min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-md bg-white/[0.08] hover:bg-white/[0.14] text-[#f4f5f7] cursor-pointer"
                  >
                    Set Draft
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBulkVisibility('archived')}
                    className="min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-md bg-white/[0.08] hover:bg-white/[0.14] text-[#f4f5f7] cursor-pointer"
                  >
                    Archive
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targets = filteredMovies.filter((m) => selectedIds.has(m.id));
                      setDeleteTargets(targets);
                      setDeleteMode('catalog');
                    }}
                    className="min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-md bg-[#e5484d] hover:bg-[#f2555a] text-white cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}

            {/* Mobile Full-Fit Catalog Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredMovies.length === 0 ? (
                <div className="bg-[#14161b] border border-white/[0.08] rounded-xl py-10 px-4 text-center text-sm text-[#9ea3ae]">
                  {manageableMovies.length === 0
                    ? 'No movies yet. Upload a movie file, scan a Drive folder, or paste a watch / TeraBox link.'
                    : 'No movies match your current filters.'}
                </div>
              ) : (
                filteredMovies.map((movie) => {
                  const sourceKind = getMovieSourceKind(movie);
                  const isPublished = movie.visibility === 'published';
                  const isBusy = togglingId === movie.id;
                  return (
                    <div
                      key={movie.id}
                      className={`bg-[#14161b] border rounded-xl p-3.5 space-y-3 transition-colors ${
                        selectedIds.has(movie.id)
                          ? 'border-[#e5484d]/55 bg-[#18151a]'
                          : 'border-white/[0.08]'
                      }`}
                    >
                      {/* Header row: checkbox + title + publish toggle */}
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(movie.id)}
                          onChange={() => toggleSelect(movie.id)}
                          className="w-4 h-4 mt-1 accent-[#e5484d] shrink-0"
                          aria-label={`Select ${movie.title}`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-[#f4f5f7] leading-snug line-clamp-2">
                            {movie.title}
                          </p>
                          <p className="text-[11px] text-[#9ea3ae] mt-0.5 truncate">
                            {movie.releaseYear} · {movie.genre} ·{' '}
                            <span
                              className={
                                sourceKind === 'upcoming-card'
                                  ? 'text-[#f3bd63]'
                                  : sourceKind === 'drive'
                                  ? 'text-[#d6d9e0]'
                                  : sourceKind === 'terabox'
                                  ? 'text-[#7db4ff]'
                                  : 'text-[#c7cbd3]'
                              }
                            >
                              {getMovieSourceLabel(sourceKind)}
                            </span>
                            {movie.extraLinks && movie.extraLinks.length > 0 && (
                              <span className="text-[#e5484d] font-medium">
                                {' '}
                                · +{movie.extraLinks.length}{' '}
                                {movie.extraLinks.length === 1 ? 'link' : 'links'}
                              </span>
                            )}
                          </p>
                          {movie.isUpcoming && (
                            <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#f3bd63] mt-1">
                              <CalendarClock className="w-3 h-3" />
                              Upcoming
                              {movie.expectedReleaseDate
                                ? ` · ${formatReleaseDate(movie.expectedReleaseDate)}`
                                : ''}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleTogglePublish(movie)}
                          className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                            isPublished
                              ? 'bg-[#46a758]/15 border-[#46a758]/35 text-[#7bd389]'
                              : 'bg-white/[0.06] border-white/[0.12] text-[#d6d9e0]'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : isPublished ? (
                            <Eye className="w-3 h-3" />
                          ) : (
                            <EyeOff className="w-3 h-3" />
                          )}
                          {isPublished
                            ? 'Live'
                            : movie.visibility === 'archived'
                            ? 'Archived'
                            : 'Draft'}
                        </button>
                      </div>

                      {/* Metadata row */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-[#6c727f] pl-6">
                        <span className="truncate max-w-[140px] font-sans text-[#9ea3ae]">
                          {movie.driveFolderName || 'My Drive'}
                        </span>
                        {movie.fileSizeBytes > 0 && <span>{formatBytes(movie.fileSizeBytes)}</span>}
                        {movie.durationSeconds > 0 && (
                          <span>{formatDuration(movie.durationSeconds)}</span>
                        )}
                        <span>{movie.viewCount} views</span>
                      </div>

                      {movie.isUpcoming && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReleaseNow(movie)}
                          className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-lg bg-[#e6a23c]/15 hover:bg-[#e6a23c]/25 border border-[#e6a23c]/35 text-[#f3bd63] text-xs font-medium cursor-pointer disabled:opacity-50"
                        >
                          <Rocket className="w-3.5 h-3.5" />
                          Release to Now Streaming
                        </button>
                      )}

                      {/* Full-fit touch action bar */}
                      <div className="grid grid-cols-5 gap-1.5 pt-2 border-t border-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => onWatch(movie)}
                          className="flex flex-col items-center justify-center gap-0.5 min-h-[42px] rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#f4f5f7] text-[10px] font-medium cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 text-[#e5484d]" />
                          Play
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleFeatured(movie)}
                          className={`flex flex-col items-center justify-center gap-0.5 min-h-[42px] rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[10px] font-medium cursor-pointer ${
                            movie.featured ? 'text-[#e6a23c]' : 'text-[#9ea3ae]'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${movie.featured ? 'fill-current' : ''}`} />
                          {movie.featured ? 'Hero' : 'Star'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit(movie)}
                          className="flex flex-col items-center justify-center gap-0.5 min-h-[42px] rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#c7cbd3] text-[10px] font-medium cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <a
                          href={
                            movie.driveWebViewLink ||
                            `https://drive.google.com/file/d/${encodeURIComponent(
                              movie.driveFileId
                            )}/view`
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="flex flex-col items-center justify-center gap-0.5 min-h-[42px] rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#c7cbd3] text-[10px] font-medium"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteTargets([movie]);
                            setDeleteMode('catalog');
                          }}
                          className="flex flex-col items-center justify-center gap-0.5 min-h-[42px] rounded-lg bg-[#e5484d]/10 hover:bg-[#e5484d]/20 text-[#ff9da0] text-[10px] font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop High-density Catalog Table */}
            <div className="hidden md:block bg-[#14161b] border border-white/[0.08] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-xs font-medium text-[#9ea3ae]">
                      <th className="py-3 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          checked={
                            filteredMovies.length > 0 &&
                            selectedIds.size === filteredMovies.length
                          }
                          onChange={toggleSelectAll}
                          className="accent-[#e5484d]"
                          aria-label="Select all movies"
                        />
                      </th>
                      <th className="py-3 px-3">Title</th>
                      <th className="py-3 px-3">Source</th>
                      <th className="py-3 px-3">Publishing</th>
                      <th className="py-3 px-3 text-right">Size</th>
                      <th className="py-3 px-3 text-right">Duration</th>
                      <th className="py-3 px-3 text-right">Views</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-sm">
                    {filteredMovies.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-12 text-center text-sm text-[#9ea3ae]">
                          {manageableMovies.length === 0
                            ? 'No movies yet. Upload a movie file, scan a Drive folder, or paste a watch / TeraBox link.'
                            : 'No movies match your current filters.'}
                        </td>
                      </tr>
                    ) : (
                      filteredMovies.map((movie) => {
                        const sourceKind = getMovieSourceKind(movie);
                        const isPublished = movie.visibility === 'published';
                        const isBusy = togglingId === movie.id;
                        return (
                          <tr
                            key={movie.id}
                            className="hover:bg-white/[0.03] transition-colors h-12"
                          >
                            <td className="py-2.5 pl-4 pr-2">
                              <input
                                type="checkbox"
                                checked={selectedIds.has(movie.id)}
                                onChange={() => toggleSelect(movie.id)}
                                className="accent-[#e5484d]"
                                aria-label={`Select ${movie.title}`}
                              />
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="min-w-0 max-w-[260px]">
                                <div className="font-medium text-[#f4f5f7] truncate">
                                  {movie.title}
                                </div>
                                <div className="text-xs text-[#6c727f] truncate tabular-nums">
                                  {movie.releaseYear} · {movie.genre} ·{' '}
                                  {movie.driveFolderName || 'My Drive'}
                                </div>
                                {movie.isUpcoming && (
                                  <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[#f3bd63] mt-0.5">
                                    <CalendarClock className="w-3 h-3" />
                                    Upcoming
                                    {movie.expectedReleaseDate
                                      ? ` · ${formatReleaseDate(movie.expectedReleaseDate)}`
                                      : ''}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                              <span
                                className={
                                  sourceKind === 'upcoming-card'
                                    ? 'text-[#f3bd63]'
                                    : sourceKind === 'drive'
                                    ? 'text-[#c7cbd3]'
                                    : sourceKind === 'terabox'
                                    ? 'text-[#7db4ff]'
                                    : 'text-[#9ea3ae]'
                                }
                              >
                                {getMovieSourceLabel(sourceKind)}
                              </span>
                              {movie.extraLinks && movie.extraLinks.length > 0 && (
                                <span className="block text-[11px] text-[#e5484d] font-medium mt-0.5">
                                  +{movie.extraLinks.length}{' '}
                                  {movie.extraLinks.length === 1 ? 'extra link' : 'extra links'}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleTogglePublish(movie)}
                                title={
                                  isPublished
                                    ? sourceKind === 'drive'
                                      ? 'Unpublish (hide from app & remove public Drive access)'
                                      : 'Unpublish (hide from public page)'
                                    : sourceKind === 'drive'
                                    ? 'Publish (share on Drive & show in app)'
                                    : 'Publish to public page'
                                }
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                                  isPublished
                                    ? 'bg-[#46a758]/15 border-[#46a758]/35 text-[#7bd389] hover:bg-[#46a758]/25'
                                    : 'bg-white/[0.05] border-white/[0.1] text-[#d6d9e0] hover:bg-white/[0.1]'
                                }`}
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : isPublished ? (
                                  <Eye className="w-3 h-3" />
                                ) : (
                                  <EyeOff className="w-3 h-3" />
                                )}
                                {isPublished ? 'Published' : movie.visibility === 'archived' ? 'Archived' : 'Draft'}
                              </button>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-[#9ea3ae] whitespace-nowrap">
                              {movie.fileSizeBytes > 0 ? formatBytes(movie.fileSizeBytes) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-[#9ea3ae] whitespace-nowrap">
                              {movie.durationSeconds > 0
                                ? formatDuration(movie.durationSeconds)
                                : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-[#f4f5f7]">
                              {movie.viewCount}
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="flex items-center justify-end gap-1">
                                {movie.isUpcoming && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleReleaseNow(movie)}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#e6a23c]/15 hover:bg-[#e6a23c]/25 border border-[#e6a23c]/35 text-[#f3bd63] rounded cursor-pointer whitespace-nowrap disabled:opacity-50"
                                    title="Release Now (move from Upcoming to Now Streaming)"
                                  >
                                    <Rocket className="w-3 h-3" />
                                    Release
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onWatch(movie)}
                                  className="p-1.5 text-[#9ea3ae] hover:text-[#f4f5f7] hover:bg-white/[0.06] rounded cursor-pointer"
                                  title="Play"
                                >
                                  <Play className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleFeatured(movie)}
                                  className={`p-1.5 rounded hover:bg-white/[0.06] cursor-pointer ${
                                    movie.featured
                                      ? 'text-[#e6a23c]'
                                      : 'text-[#6c727f] hover:text-[#f4f5f7]'
                                  }`}
                                  title={movie.featured ? 'Unfeature' : 'Feature on Home'}
                                >
                                  <Star
                                    className={`w-4 h-4 ${movie.featured ? 'fill-current' : ''}`}
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onEdit(movie)}
                                  className="p-1.5 text-[#9ea3ae] hover:text-[#f4f5f7] hover:bg-white/[0.06] rounded cursor-pointer"
                                  title="Edit metadata"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <a
                                  href={
                                    movie.driveWebViewLink ||
                                    `https://drive.google.com/file/d/${encodeURIComponent(
                                      movie.driveFileId
                                    )}/view`
                                  }
                                  target="_blank"
                                  rel="noreferrer"
                                  className="p-1.5 text-[#9ea3ae] hover:text-[#f4f5f7] hover:bg-white/[0.06] rounded"
                                  title={
                                    isExternalLinkMovie(movie)
                                      ? 'Open watch link'
                                      : 'Open in Drive'
                                  }
                                >
                                  <ExternalLink className="w-4 h-4" />
                                </a>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteTargets([movie]);
                                    setDeleteMode('catalog');
                                  }}
                                  className="p-1.5 text-[#9ea3ae] hover:text-[#e5484d] hover:bg-white/[0.06] rounded cursor-pointer"
                                  title={
                                    sourceKind === 'drive'
                                      ? 'Unpublish / Delete from App or Drive'
                                      : 'Delete published link'
                                  }
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'add-link' && (
          <AddWatchLinkPanel
            user={user}
            defaultAutoPublish={settings?.autoPublish ?? true}
            onCreated={onRefreshAll}
            onNotify={onNotify}
            onViewCatalog={() => setTab('catalog')}
          />
        )}

        {tab === 'folders' && (
          <FoldersView
            embedded
            user={user}
            token={token}
            folders={folders}
            movies={movies}
            defaultFolderId={settings?.defaultFolderId}
            onChanged={onRefreshAll}
            onNotify={onNotify}
            onAuthExpired={onAuthExpired}
            onUploadToFolder={onUploadToFolder}
            onSetDefaultFolder={
              isAdmin
                ? async (folder) => {
                    await saveLibrarySettings(user.uid, {
                      libraryName:
                        !settings?.libraryName || settings.libraryName === 'KinoVault'
                          ? 'My TV Drive'
                          : settings.libraryName,
                      defaultFolderId: folder.id,
                      defaultFolderName: folder.name,
                      autoPublish: settings?.autoPublish ?? true,
                      allowedFormats: settings?.allowedFormats || DEFAULT_ALLOWED_FORMATS,
                    });
                    await onRefreshAll();
                    onNotify('success', `Default upload folder set to "${folder.name}".`);
                  }
                : undefined
            }
          />
        )}

        {tab === 'team' && isAdmin && (
          <div className="bg-[#14161b] border border-white/[0.08] rounded-xl overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-white/[0.08]">
              <h2 className="font-display text-base font-semibold text-[#f4f5f7]">
                Team &amp; Access Roles
              </h2>
              <p className="text-xs text-[#9ea3ae] mt-0.5">
                Assign administrator, editor, or viewer roles to registered accounts.
              </p>
            </div>
            {loadingUsers ? (
              <div className="py-12 text-center text-sm text-[#9ea3ae]">Loading members…</div>
            ) : usersList.length === 0 ? (
              <div className="py-12 text-center text-sm text-[#9ea3ae]">
                No registered members found.
              </div>
            ) : (
              <>
                {/* Mobile member cards */}
                <div className="md:hidden divide-y divide-white/[0.06]">
                  {usersList.map((member) => (
                    <div key={member.uid} className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#f4f5f7] truncate">
                          {member.displayName}
                          {member.uid === user.uid && (
                            <span className="ml-1.5 text-xs font-normal text-[#9ea3ae]">· You</span>
                          )}
                        </p>
                        <p className="text-xs text-[#9ea3ae] truncate mt-0.5">{member.email}</p>
                      </div>
                      <select
                        value={member.role}
                        disabled={member.uid === user.uid}
                        onChange={(e) =>
                          void handleRoleChange(member, e.target.value as UserRole)
                        }
                        className="min-h-[38px] bg-[#0c0d10] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-[#f4f5f7] capitalize focus:outline-none focus:border-[#e5484d] disabled:opacity-50 shrink-0"
                      >
                        {USER_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r.charAt(0).toUpperCase() + r.slice(1)}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                {/* Desktop table */}
                <table className="hidden md:table w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-xs font-medium text-[#9ea3ae]">
                      <th className="py-3 px-6">Member</th>
                      <th className="py-3 px-4">Email</th>
                      <th className="py-3 px-6 text-right">Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-sm">
                    {usersList.map((member) => (
                      <tr key={member.uid} className="hover:bg-white/[0.03]">
                        <td className="py-3 px-6 font-medium text-[#f4f5f7]">
                          {member.displayName}
                          {member.uid === user.uid && (
                            <span className="ml-2 text-xs font-normal text-[#9ea3ae]">· You</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#9ea3ae]">{member.email}</td>
                        <td className="py-3 px-6 text-right">
                          <select
                            value={member.role}
                            disabled={member.uid === user.uid}
                            onChange={(e) =>
                              void handleRoleChange(member, e.target.value as UserRole)
                            }
                            className="bg-[#0c0d10] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-[#f4f5f7] capitalize focus:outline-none focus:border-[#e5484d] disabled:opacity-50"
                          >
                            {USER_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r.charAt(0).toUpperCase() + r.slice(1)}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        )}

        {tab === 'settings' && isAdmin && (
          <form
            onSubmit={handleSaveSettings}
            className="bg-[#14161b] border border-white/[0.08] rounded-xl p-4 sm:p-6 md:p-7 space-y-5 sm:space-y-6 max-w-2xl"
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-[#f4f5f7]">
                Library Settings
              </h2>
              <p className="text-xs text-[#9ea3ae] mt-0.5">
                Configure defaults for streaming display and direct Google Drive uploads.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                Library Name
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={libName}
                onChange={(e) => setLibName(e.target.value)}
                className="w-full min-h-[42px] bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                Default Upload Drive Folder
              </label>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5">
                <span className="text-sm text-[#f4f5f7] truncate">{defFolderName}</span>
                <button
                  type="button"
                  onClick={() => setSettingsPickerOpen(true)}
                  className="inline-flex items-center justify-center sm:justify-start gap-1.5 text-xs font-medium text-[#e5484d] hover:text-[#f2555a] whitespace-nowrap cursor-pointer min-h-[36px] sm:min-h-0"
                >
                  <FolderOpen className="w-4 h-4" />
                  Choose Folder
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9ea3ae] mb-1.5">
                Preferred Video Extensions (comma separated)
              </label>
              <input
                type="text"
                value={formatsInput}
                onChange={(e) => setFormatsInput(e.target.value)}
                className="w-full min-h-[42px] bg-[#0c0d10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm font-mono text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
              />
            </div>

            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoPublish}
                onChange={(e) => setAutoPublish(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#e5484d] rounded shrink-0"
              />
              <span className="text-sm text-[#f4f5f7]">
                Automatically publish newly uploaded movies
              </span>
            </label>

            <div className="pt-3 border-t border-white/[0.06] flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-sm font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {savingSettings ? 'Saving…' : 'Save Settings'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Explicit destructive delete confirmation modal */}
      <ConfirmModal
        open={deleteTargets.length > 0}
        title={
          deleteTargets.length === 1
            ? `Delete "${deleteTargets[0].title}"?`
            : `Delete ${deleteTargets.length} movies?`
        }
        description="Choose how to remove the selected movie(s). Google Drive files are only modified if you explicitly choose Trash or Permanent Delete."
        details={deleteTargets.map((m) => `${m.title} (${formatBytes(m.fileSizeBytes)})`)}
        confirmLabel={
          deleteMode === 'permanent'
            ? 'Delete Permanently'
            : deleteMode === 'trash'
            ? 'Remove & Trash in Drive'
            : hasDriveFileTarget
            ? 'Remove from Catalog'
            : 'Delete Published Link'
        }
        destructive
        busy={deleting}
        onConfirm={() => void handleExecuteDelete()}
        onCancel={() => {
          setDeleteTargets([]);
          setDeleteMode('catalog');
        }}
      >
        <div className="space-y-2 pt-1">
          <label className="flex items-start gap-2.5 text-xs text-[#f4f5f7] cursor-pointer">
            <input
              type="radio"
              name="deleteMode"
              checked={deleteMode === 'catalog'}
              onChange={() => setDeleteMode('catalog')}
              className="mt-0.5 accent-[#e5484d]"
            />
            <span>
              <strong>
                {hasDriveFileTarget ? 'Remove from catalog only' : 'Delete published link'}
              </strong>{' '}
              —{' '}
              {hasDriveFileTarget
                ? 'keep video file safe in Google Drive'
                : 'removes this link from My TV Drive immediately'}
            </span>
          </label>
          {hasDriveFileTarget && (
            <>
              <label className="flex items-start gap-2.5 text-xs text-[#f4f5f7] cursor-pointer">
                <input
                  type="radio"
                  name="deleteMode"
                  checked={deleteMode === 'trash'}
                  onChange={() => setDeleteMode('trash')}
                  className="mt-0.5 accent-[#e5484d]"
                />
                <span>
                  <strong>Move to Google Drive Trash</strong> — recoverable for 30 days
                </span>
              </label>
              <label className="flex items-start gap-2.5 text-xs text-[#ffd5d6] cursor-pointer">
                <input
                  type="radio"
                  name="deleteMode"
                  checked={deleteMode === 'permanent'}
                  onChange={() => setDeleteMode('permanent')}
                  className="mt-0.5 accent-[#e5484d]"
                />
                <span>
                  <strong>Permanently delete from Drive</strong> — cannot be undone
                </span>
              </label>
            </>
          )}
        </div>
      </ConfirmModal>

      <FolderPickerModal
        open={settingsPickerOpen}
        token={token}
        title="Choose Default Upload Folder"
        onSelect={(folder) => {
          setDefFolderId(folder.id);
          setDefFolderName(folder.name);
          setSettingsPickerOpen(false);
        }}
        onClose={() => setSettingsPickerOpen(false)}
        onAuthExpired={onAuthExpired}
      />
    </div>
  );
}
