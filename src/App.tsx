import { useCallback, useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  clearAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './lib/firebase';
import {
  checkIsAdmin,
  ensureUserProfile,
  fetchLibrarySettings,
  fetchLinkedFolders,
  fetchMovies,
  fetchPublicPublishedMovies,
  incrementMovieView,
  saveLibrarySettings,
  updateMovieRecord,
  upsertLinkedFolder,
} from './lib/catalogApi';
import {
  DriveAuthError,
  ensureDedicatedLibraryFolder,
  moveDriveFile,
  removeDriveFilePublicAccess,
  setDriveFilePublicReadable,
} from './lib/driveApi';
import { isExternalLinkMovie } from './lib/watchLink';
import {
  DEFAULT_ALLOWED_FORMATS,
  DEFAULT_LIBRARY_FOLDER_NAME,
  type AppView,
  type DriveFolderRecord,
  type LibrarySettings,
  type MovieGenre,
  type MovieLinkItem,
  type MovieRating,
  type MovieRecord,
  type MovieVisibility,
  type ToastMessage,
} from './types';
import { CINEMA_ASSETS } from './assets';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicHeader } from './components/PublicHeader';
import { PublicYouTubeHome, type PublicPageMode } from './components/PublicYouTubeHome';
import { PublicWatchView } from './components/PublicWatchView';
import { BottomNavBar, type BottomNavItem } from './components/BottomNavBar';
import { MoreMenuSheet } from './components/MoreMenuSheet';
import { AdminAuthGate } from './components/AdminAuthGate';
import { TopNav } from './components/TopNav';
import { UploadStudioView } from './components/UploadStudioView';
import { FoldersView } from './components/FoldersView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { EditMovieModal } from './components/EditMovieModal';

const DEFAULT_ADMIN_EMAIL_KEY = 'kinovault_default_gmail';
const STARRED_MOVIES_KEY = 'my_tv_drive_starred';

function loadStarredIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STARRED_MOVIES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function CinemaApp() {
  // Public catalog state (always loads without sign-in; published movies ONLY)
  const [publicMovies, setPublicMovies] = useState<MovieRecord[]>([]);
  const [loadingPublic, setLoadingPublic] = useState(true);
  const [publicSearch, setPublicSearch] = useState('');
  const [publicMode, setPublicMode] = useState<PublicPageMode>('home');
  const [moreOpen, setMoreOpen] = useState(false);
  const [starredIds, setStarredIds] = useState<Set<string>>(() => loadStarredIds());

  // Admin Google auth state (only requested when clicking Admin)
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [defaultEmail, setDefaultEmail] = useState<string | null>(() => {
    try {
      return localStorage.getItem(DEFAULT_ADMIN_EMAIL_KEY);
    } catch {
      return null;
    }
  });

  const [isAdmin, setIsAdmin] = useState(false);
  const [settings, setSettings] = useState<LibrarySettings | null>(null);
  const [adminMovies, setAdminMovies] = useState<MovieRecord[]>([]);
  const [folders, setFolders] = useState<DriveFolderRecord[]>([]);
  const [ensuringFolder, setEnsuringFolder] = useState(false);

  // Navigation: 'library' and 'watch' are PUBLIC YouTube-style pages
  const [activeView, setActiveView] = useState<AppView>('library');
  const [activeMovieId, setActiveMovieId] = useState<string | null>(null);
  const [editingMovie, setEditingMovie] = useState<MovieRecord | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [preferredUploadFolder, setPreferredUploadFolder] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const isAdminSignedIn = Boolean(user && token);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadPublicCatalog = useCallback(async () => {
    setLoadingPublic(true);
    try {
      const [loadedSettings, published] = await Promise.all([
        fetchLibrarySettings().catch(() => null),
        fetchPublicPublishedMovies(),
      ]);
      if (loadedSettings) setSettings(loadedSettings);
      setPublicMovies(published);

      // Handle direct share link ?watch=<movieId>
      const watchParam = new URLSearchParams(window.location.search).get('watch');
      if (watchParam && published.some((m) => m.id === watchParam)) {
        setActiveMovieId(watchParam);
        setActiveView('watch');
      }
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Unable to load published movies.'
      );
    } finally {
      setLoadingPublic(false);
    }
  }, [notify]);

  // Load public published catalog immediately on mount (no auth gate!)
  useEffect(() => {
    void loadPublicCatalog();
  }, [loadPublicCatalog]);

  // Listen to existing Firebase Auth session (in-memory Drive token only)
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
      },
      () => {
        setUser(null);
        setToken(null);
      }
    );
    return unsubscribe;
  }, []);

  const handleAuthExpired = useCallback(() => {
    clearAccessToken();
    setToken(null);
    setAuthNotice('Your Google Drive session expired. Please reconnect to manage files.');
  }, []);

  const loadAdminWorkspace = useCallback(
    async (signedInUser: User, accessToken: string) => {
      try {
        await ensureUserProfile(signedInUser);
        const adminFlag = await checkIsAdmin(signedInUser);
        setIsAdmin(adminFlag);

        // Remember connected Gmail ID (display hint ONLY; never stores tokens)
        if (signedInUser.email) {
          try {
            localStorage.setItem(DEFAULT_ADMIN_EMAIL_KEY, signedInUser.email);
            setDefaultEmail(signedInUser.email);
          } catch {
            // ignore storage errors
          }
        }

        let currentSettings = await fetchLibrarySettings().catch(() => null);

        // Automatically create/find separate dedicated Drive folder for all movies
        if (!currentSettings?.defaultFolderId || currentSettings.defaultFolderId === 'root') {
          setEnsuringFolder(true);
          try {
            const dedicated = await ensureDedicatedLibraryFolder(
              accessToken,
              DEFAULT_LIBRARY_FOLDER_NAME
            );
            await upsertLinkedFolder(signedInUser.uid, {
              driveFolderId: dedicated.id,
              name: dedicated.name,
              description: 'Dedicated movie and video archive folder created automatically by My TV Drive.',
              isDefault: true,
            });
            const resolvedLibName =
              !currentSettings?.libraryName || currentSettings.libraryName === 'KinoVault'
                ? 'My TV Drive'
                : currentSettings.libraryName;
            if (adminFlag) {
              await saveLibrarySettings(signedInUser.uid, {
                libraryName: resolvedLibName,
                defaultFolderId: dedicated.id,
                defaultFolderName: dedicated.name,
                autoPublish: currentSettings?.autoPublish ?? true,
                allowedFormats: currentSettings?.allowedFormats || DEFAULT_ALLOWED_FORMATS,
              });
            }
            currentSettings = {
              libraryName: resolvedLibName,
              defaultFolderId: dedicated.id,
              defaultFolderName: dedicated.name,
              autoPublish: currentSettings?.autoPublish ?? true,
              allowedFormats: currentSettings?.allowedFormats || DEFAULT_ALLOWED_FORMATS,
              updatedBy: signedInUser.uid,
            };
          } catch (err) {
            if (err instanceof DriveAuthError) {
              handleAuthExpired();
              return;
            }
          } finally {
            setEnsuringFolder(false);
          }
        }

        const [loadedMovies, loadedFolders, loadedPublic] = await Promise.all([
          fetchMovies(signedInUser.uid, adminFlag),
          fetchLinkedFolders(signedInUser.uid, adminFlag),
          fetchPublicPublishedMovies(),
        ]);

        setSettings(currentSettings);
        setAdminMovies(loadedMovies);
        setFolders(loadedFolders);
        setPublicMovies(loadedPublic);
      } catch (err) {
        notify(
          'error',
          err instanceof Error ? err.message : 'Unable to load Admin Console data.'
        );
      }
    },
    [notify, handleAuthExpired]
  );

  useEffect(() => {
    if (user && token) {
      void loadAdminWorkspace(user, token);
    }
  }, [user, token, loadAdminWorkspace]);

  const handleAdminSignIn = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setToken(result.accessToken);
      if (result.user.email) {
        try {
          localStorage.setItem(DEFAULT_ADMIN_EMAIL_KEY, result.user.email);
          setDefaultEmail(result.user.email);
        } catch {
          // ignore
        }
      }
      notify('success', `Connected Google account: ${result.user.email || 'Admin'}`);
    } catch (err) {
      console.error('Admin sign-in failed:', err);
      setAuthNotice(
        err instanceof Error && err.message
          ? err.message
          : 'Sign-in was cancelled or blocked. Please allow pop-ups and sign in with your Google account.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setToken(null);
    setIsAdmin(false);
    setAdminMovies([]);
    setFolders([]);
    setActiveView('library');
    void loadPublicCatalog();
  };

  const refreshAll = useCallback(async () => {
    const published = await fetchPublicPublishedMovies();
    setPublicMovies(published);
    if (user && token) {
      await loadAdminWorkspace(user, token);
    }
  }, [user, token, loadAdminWorkspace]);

  const handleSelectPublicMovie = useCallback(
    (movie: MovieRecord) => {
      setActiveMovieId(movie.id);
      setActiveView('watch');
      const nextUrl = `${window.location.pathname}?watch=${encodeURIComponent(movie.id)}`;
      window.history.replaceState({}, '', nextUrl);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (user) {
        void incrementMovieView(movie);
        setPublicMovies((prev) =>
          prev.map((m) => (m.id === movie.id ? { ...m, viewCount: m.viewCount + 1 } : m))
        );
      }
    },
    [user]
  );

  const handleGoHome = () => {
    setActiveView('library');
    setPublicMode('home');
    setActiveMovieId(null);
    setMoreOpen(false);
    window.history.replaceState({}, '', window.location.pathname);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleStar = useCallback(
    (movie: MovieRecord) => {
      setStarredIds((prev) => {
        const next = new Set(prev);
        if (next.has(movie.id)) {
          next.delete(movie.id);
          notify('info', `Removed "${movie.title}" from Starred.`);
        } else {
          next.add(movie.id);
          notify('success', `Saved "${movie.title}" to Starred.`);
        }
        try {
          localStorage.setItem(STARRED_MOVIES_KEY, JSON.stringify(Array.from(next)));
        } catch {
          // ignore storage errors
        }
        return next;
      });
    },
    [notify]
  );

  const handleShareApp = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      notify('success', 'My TV Drive link copied to clipboard.');
    } catch {
      notify('info', 'Copy the URL from your browser address bar to share.');
    }
  }, [notify]);

  const handleBottomNavSelect = (tab: BottomNavItem) => {
    if (tab === 'more') {
      setMoreOpen(true);
      return;
    }
    setMoreOpen(false);
    setActiveView('library');
    setActiveMovieId(null);
    setPublicMode(tab);
    window.history.replaceState({}, '', window.location.pathname);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleWatchMovieId = async (movieId: string) => {
    await refreshAll();
    const all = await fetchPublicPublishedMovies();
    const found = all.find((m) => m.id === movieId);
    if (found) {
      handleSelectPublicMovie(found);
    } else {
      setActiveView('admin');
      notify('info', 'Movie is saved as draft/archived and hidden from the public page.');
    }
  };

  const handleSaveMovieEdit = async (
    movie: MovieRecord,
    updates: {
      title: string;
      synopsis: string;
      genre: MovieGenre;
      releaseYear: number;
      durationSeconds?: number;
      rating: MovieRating;
      visibility: MovieVisibility;
      featured: boolean;
      isUpcoming?: boolean;
      expectedReleaseDate?: string;
      tags: string[];
      driveFolderId: string;
      driveFolderName: string;
      driveWebViewLink?: string;
      extraLinks?: MovieLinkItem[];
      posterDriveFileId?: string;
      posterUrl?: string;
      mimeType?: string;
    }
  ) => {
    if (!token) return;
    setSavingEdit(true);
    try {
      const isOnlineLink = isExternalLinkMovie(movie);
      if (!isOnlineLink) {
        if (updates.driveFolderId && updates.driveFolderId !== movie.driveFolderId) {
          await moveDriveFile(
            token,
            movie.driveFileId,
            updates.driveFolderId,
            movie.driveFolderId
          );
        }

        // Sync Drive public sharing permission with visibility status
        if (updates.visibility === 'published' && movie.visibility !== 'published') {
          await setDriveFilePublicReadable(token, movie.driveFileId).catch(() => {});
          if (movie.posterDriveFileId) {
            await setDriveFilePublicReadable(token, movie.posterDriveFileId).catch(() => {});
          }
        } else if (updates.visibility !== 'published' && movie.visibility === 'published') {
          await removeDriveFilePublicAccess(token, movie.driveFileId).catch(() => {});
        }
      }

      await updateMovieRecord(movie.id, {
        ...updates,
        isPublicShared: updates.visibility === 'published',
      });
      await refreshAll();
      setEditingMovie(null);
      notify('success', `Saved changes to "${updates.title}".`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleAuthExpired();
        return;
      }
      notify('error', err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSavingEdit(false);
    }
  };

  const libraryName =
    !settings?.libraryName || settings.libraryName === 'KinoVault'
      ? 'My TV Drive'
      : settings.libraryName;

  // Gate ONLY Admin / Upload / Folders views behind Google Sign-In
  const isProtectedView =
    activeView === 'admin' || activeView === 'upload' || activeView === 'folders';

  if (isProtectedView && !isAdminSignedIn) {
    return (
      <>
        <AdminAuthGate
          defaultEmail={defaultEmail}
          isSigningIn={isLoggingIn}
          notice={authNotice}
          onSignIn={() => void handleAdminSignIn()}
          onBackPublic={handleGoHome}
        />
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  // Authenticated Admin Console / Upload / Folders shell
  if (isProtectedView && user && token) {
    return (
      <div className="min-h-screen bg-[#0c0d10] text-[#f4f5f7] flex flex-col">
        <TopNav
          libraryName={libraryName}
          activeView={activeView}
          onNavigate={(view) => {
            if (view === 'library') {
              handleGoHome();
            } else {
              setActiveView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          user={user}
          isAdmin={isAdmin}
          onSignOut={() => void handleSignOut()}
        />

        {ensuringFolder && (
          <div className="bg-[#14161b] border-b border-white/[0.08] px-6 py-2.5 flex items-center justify-center gap-2 text-xs text-[#c7cbd3]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#e5484d]" />
            Preparing dedicated "{DEFAULT_LIBRARY_FOLDER_NAME}" folder in your Google Drive…
          </div>
        )}

        <main className="flex-1">
          {activeView === 'upload' && (
            <UploadStudioView
              user={user}
              token={token}
              settings={settings}
              initialFolder={preferredUploadFolder}
              onUploadComplete={() => {
                void refreshAll();
              }}
              onWatchMovieId={(id) => void handleWatchMovieId(id)}
              onNotify={notify}
              onAuthExpired={handleAuthExpired}
            />
          )}

          {activeView === 'folders' && (
            <FoldersView
              user={user}
              token={token}
              folders={folders}
              movies={adminMovies}
              defaultFolderId={settings?.defaultFolderId}
              onChanged={refreshAll}
              onNotify={notify}
              onAuthExpired={handleAuthExpired}
              onUploadToFolder={(folder) => {
                setPreferredUploadFolder(folder);
                setActiveView('upload');
              }}
            />
          )}

          {activeView === 'admin' && (
            <AdminDashboardView
              user={user}
              token={token}
              isAdmin={isAdmin}
              movies={adminMovies}
              folders={folders}
              settings={settings}
              onRefreshAll={refreshAll}
              onWatch={(movie) => handleSelectPublicMovie(movie)}
              onEdit={(movie) => setEditingMovie(movie)}
              onGoUpload={() => {
                setPreferredUploadFolder(null);
                setActiveView('upload');
              }}
              onUploadToFolder={(folder) => {
                setPreferredUploadFolder(folder);
                setActiveView('upload');
              }}
              onNotify={notify}
              onAuthExpired={handleAuthExpired}
            />
          )}
        </main>

        <EditMovieModal
          movie={editingMovie}
          token={token}
          saving={savingEdit}
          onSave={(movie, updates) => void handleSaveMovieEdit(movie, updates)}
          onClose={() => setEditingMovie(null)}
          onAuthExpired={handleAuthExpired}
        />

        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </div>
    );
  }

  // PUBLIC YouTube-style Watching Application (no login required, published movies ONLY!)
  const activePublicMovie =
    publicMovies.find((m) => m.id === activeMovieId && m.visibility === 'published') || null;
  const upNextMovies = activePublicMovie
    ? publicMovies.filter((m) => m.id !== activePublicMovie.id && m.visibility === 'published')
    : [];

  const starredCount = publicMovies.filter((m) => starredIds.has(m.id)).length;
  const activeBottomTab: BottomNavItem = moreOpen
    ? 'more'
    : activeView === 'watch'
    ? 'home'
    : publicMode;

  return (
    <div className="relative min-h-screen bg-[#0c0d10] text-[#f4f5f7] flex flex-col">
      {/* Ambient cinema background layer */}
      <div className="fixed inset-0 -z-10 pointer-events-none overflow-hidden" aria-hidden="true">
        <img
          src={CINEMA_ASSETS.homeAmbientBg}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-55 scale-[1.02]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0c0d10]/60 via-[#0c0d10]/82 to-[#0c0d10]/96" />
      </div>

      <PublicHeader
        libraryName={libraryName}
        searchQuery={publicSearch}
        onSearchChange={(q) => {
          setPublicSearch(q);
          if (activeView === 'watch') setActiveView('library');
          if (q.trim() && publicMode === 'starred') setPublicMode('search');
        }}
        onGoHome={handleGoHome}
      />

      <main className="flex-1">
        {activeView === 'watch' && activePublicMovie ? (
          <PublicWatchView
            movie={activePublicMovie}
            upNextMovies={upNextMovies}
            token={token}
            canEdit={
              Boolean(user && (isAdmin || activePublicMovie.uploadedByUid === user.uid))
            }
            isStarred={starredIds.has(activePublicMovie.id)}
            onToggleStar={handleToggleStar}
            onBack={handleGoHome}
            onSelectMovie={handleSelectPublicMovie}
            onEdit={(m) => setEditingMovie(m)}
            onRefreshMovie={refreshAll}
            onAuthExpired={handleAuthExpired}
            onNotify={notify}
          />
        ) : (
          <PublicYouTubeHome
            mode={publicMode}
            libraryName={libraryName}
            movies={publicMovies}
            loading={loadingPublic}
            searchQuery={publicSearch}
            onSearchChange={setPublicSearch}
            starredIds={starredIds}
            onToggleStar={handleToggleStar}
            token={token}
            onSelectMovie={handleSelectPublicMovie}
            onRefresh={() => void loadPublicCatalog()}
          />
        )}
      </main>

      <BottomNavBar
        activeTab={activeBottomTab}
        starredCount={starredCount}
        onSelect={handleBottomNavSelect}
      />

      <MoreMenuSheet
        open={moreOpen}
        libraryName={libraryName}
        isAdminSignedIn={isAdminSignedIn}
        adminEmail={user?.email || defaultEmail}
        starredCount={starredCount}
        onClose={() => setMoreOpen(false)}
        onOpenAdmin={() => {
          setActiveView('admin');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenUpload={() => {
          setActiveView('upload');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenFolders={() => {
          setActiveView('folders');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenStarred={() => {
          setActiveView('library');
          setActiveMovieId(null);
          setPublicMode('starred');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onShareApp={() => void handleShareApp()}
      />

      {token && (
        <EditMovieModal
          movie={editingMovie}
          token={token}
          saving={savingEdit}
          onSave={(movie, updates) => void handleSaveMovieEdit(movie, updates)}
          onClose={() => setEditingMovie(null)}
          onAuthExpired={handleAuthExpired}
        />
      )}

      <ToastStack
        toasts={toasts}
        bottomOffset
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}

function ToastStack({
  toasts,
  bottomOffset = false,
  onDismiss,
}: {
  toasts: ToastMessage[];
  bottomOffset?: boolean;
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      className={`fixed ${
        bottomOffset ? 'bottom-20' : 'bottom-5'
      } right-5 z-50 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0`}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`flex items-start justify-between gap-3 px-4 py-3 rounded-lg border text-sm shadow-xl ${
            toast.type === 'error'
              ? 'bg-[#1c1416] border-[#e5484d]/45 text-[#ffd5d6]'
              : toast.type === 'success'
              ? 'bg-[#141d17] border-[#2d6a45] text-[#d3f2dc]'
              : 'bg-[#1b1e25] border-white/10 text-[#f4f5f7]'
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CinemaApp />
    </ErrorBoundary>
  );
}
