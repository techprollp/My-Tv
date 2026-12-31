import { useMemo, useState } from 'react';
import { CalendarClock, Film, Play, RefreshCw, Search, Star, X } from 'lucide-react';
import { MOVIE_GENRES, type MovieRecord } from '../types';
import { CINEMA_ASSETS } from '../assets';
import { formatDuration, formatRelativeDate, formatReleaseDate } from '../lib/format';
import { DriveImage } from './DriveImage';

export type PublicPageMode = 'home' | 'search' | 'starred';

interface PublicYouTubeHomeProps {
  mode: PublicPageMode;
  libraryName: string;
  movies: MovieRecord[];
  loading: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  starredIds: Set<string>;
  onToggleStar: (movie: MovieRecord) => void;
  token: string | null;
  onSelectMovie: (movie: MovieRecord) => void;
  onRefresh: () => void;
}

export function PublicYouTubeHome({
  mode,
  libraryName,
  movies,
  loading,
  searchQuery,
  onSearchChange,
  starredIds,
  onToggleStar,
  token,
  onSelectMovie,
  onRefresh,
}: PublicYouTubeHomeProps) {
  const [selectedGenre, setSelectedGenre] = useState<string>('All');

  // Strict safety net: only published movies ever appear on the public page
  const publishedOnly = useMemo(
    () => movies.filter((m) => m.visibility === 'published'),
    [movies]
  );

  const upcomingMovies = useMemo(
    () => publishedOnly.filter((m) => Boolean(m.isUpcoming)),
    [publishedOnly]
  );

  const streamingMovies = useMemo(
    () => publishedOnly.filter((m) => !m.isUpcoming),
    [publishedOnly]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base =
      mode === 'starred'
        ? publishedOnly
        : selectedGenre === 'Upcoming'
        ? upcomingMovies
        : mode === 'search' || q
        ? publishedOnly
        : streamingMovies;

    return base.filter((m) => {
      if (mode === 'starred' && !starredIds.has(m.id)) return false;
      if (
        mode !== 'starred' &&
        selectedGenre !== 'All' &&
        selectedGenre !== 'Upcoming' &&
        m.genre !== selectedGenre
      ) {
        return false;
      }
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.genre.toLowerCase().includes(q) ||
        m.synopsis.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [publishedOnly, upcomingMovies, streamingMovies, mode, starredIds, selectedGenre, searchQuery]);

  // Polished Shimmer Skeleton Loading State
  if (loading) {
    return (
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
        <div className="flex gap-2.5 overflow-x-hidden">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-9 w-24 rounded-lg skeleton-shimmer shrink-0" />
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-8">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-video w-full rounded-xl skeleton-shimmer" />
              <div className="flex gap-3">
                <div className="w-9 h-9 rounded-full skeleton-shimmer shrink-0" />
                <div className="flex-1 space-y-2 py-0.5">
                  <div className="h-4 w-5/6 rounded skeleton-shimmer" />
                  <div className="h-3 w-3/5 rounded skeleton-shimmer" />
                  <div className="h-3 w-2/5 rounded skeleton-shimmer" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Dedicated Search input bar when Search tab is active
  const searchHeader = mode === 'search' && (
    <div className="max-w-2xl space-y-2">
      <h1 className="font-display text-2xl font-bold text-[#f4f5f7]">Search Movies</h1>
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-[#6c727f] absolute left-4 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          autoFocus
          placeholder="Search by title, genre, or keyword…"
          aria-label="Search movies"
          className="w-full h-12 bg-[#14161b]/95 border border-white/[0.12] rounded-xl pl-11 pr-11 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d] transition-colors"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="absolute right-3 text-[#6c727f] hover:text-[#f4f5f7] p-1 cursor-pointer"
            aria-label="Clear search"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  // Audience-friendly empty state when NO published movies exist
  if (publishedOnly.length === 0) {
    return (
      <div className="max-w-[1000px] mx-auto px-4 sm:px-6 py-10 pb-28">
        <div className="relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#14161b]/70 backdrop-blur-md">
          <img
            src={CINEMA_ASSETS.emptyLibrary}
            alt="Cinema film canisters and prime lens"
            referrerPolicy="no-referrer"
            className="w-full h-[400px] sm:h-[440px] object-cover object-center opacity-50"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/65 to-transparent" />
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-8 space-y-5">
            <img
              src={CINEMA_ASSETS.appIcon}
              alt={libraryName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border border-white/15 shadow-2xl"
            />
            <div className="space-y-2 max-w-md">
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#f4f5f7] tracking-tight text-balance">
                Coming soon to {libraryName}
              </h1>
              <p className="text-sm sm:text-base text-[#c7cbd3] leading-relaxed">
                Our screen is warming up. New movies and videos will appear right here as soon as
                they are released — thank you for visiting, please check back soon.
              </p>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-white/[0.1] hover:bg-white/[0.16] border border-white/10 text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Check Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  const genresWithMovies = [
    'All',
    ...(upcomingMovies.length > 0 ? ['Upcoming'] : []),
    ...MOVIE_GENRES.filter((g) => publishedOnly.some((m) => m.genre === g)),
  ];

  const showUpcomingShelf =
    mode === 'home' &&
    !searchQuery.trim() &&
    selectedGenre === 'All' &&
    upcomingMovies.length > 0;

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-5 pb-24 space-y-7">
      {searchHeader}

      {mode === 'starred' && (
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-[#f4f5f7]">Starred Movies</h1>
          <p className="text-sm text-[#9ea3ae]">
            Your saved favorites on this device for quick watching anytime.
          </p>
        </div>
      )}

      {/* YouTube-style Category Filter Bar */}
      {mode !== 'starred' && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {genresWithMovies.map((g) => {
            const active = selectedGenre === g;
            return (
              <button
                key={g}
                type="button"
                onClick={() => setSelectedGenre(g)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#f4f5f7] text-[#0c0d10]'
                    : g === 'Upcoming'
                    ? 'bg-[#e6a23c]/15 text-[#f3bd63] border border-[#e6a23c]/30 hover:bg-[#e6a23c]/25'
                    : 'bg-[#1b1e25]/90 text-[#f4f5f7] hover:bg-[#272b35]'
                }`}
              >
                {g === 'Upcoming' && <CalendarClock className="w-3.5 h-3.5" />}
                {g}
              </button>
            );
          })}
        </div>
      )}

      {/* Upcoming Movies Showcase Shelf */}
      {showUpcomingShelf && (
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#f4f5f7] inline-flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-[#e6a23c]" />
              Upcoming Movies
            </h2>
            <button
              type="button"
              onClick={() => setSelectedGenre('Upcoming')}
              className="text-xs font-medium text-[#9ea3ae] hover:text-[#f4f5f7] cursor-pointer"
            >
              View all ({upcomingMovies.length})
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-6">
            {upcomingMovies.map((movie) => {
              const releaseLabel = formatReleaseDate(movie.expectedReleaseDate);
              const isAnnouncementOnly = movie.mimeType === 'video/upcoming';
              const isStarred = starredIds.has(movie.id);
              return (
                <article key={movie.id} className="group flex flex-col">
                  <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-[#14161b] border border-[#e6a23c]/25 mb-2.5">
                    <button
                      type="button"
                      onClick={() => onSelectMovie(movie)}
                      className="w-full h-full block text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e6a23c]"
                      aria-label={`Preview upcoming movie ${movie.title}`}
                    >
                      <DriveImage
                        driveFileId={movie.posterDriveFileId || movie.driveFileId}
                        posterUrl={movie.posterUrl}
                        isPosterFile={Boolean(movie.posterDriveFileId)}
                        alt={movie.title}
                        seed={movie.driveFileId || movie.title}
                        token={token}
                        className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20" />
                      {!isAnnouncementOnly && (
                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <span className="w-11 h-11 rounded-full bg-[#e6a23c] text-[#0c0d10] flex items-center justify-center shadow-xl">
                            <Play className="w-5 h-5 fill-current ml-0.5" />
                          </span>
                        </div>
                      )}
                    </button>

                    <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/80 border border-[#e6a23c]/40 text-[#f3bd63] text-[10px] font-semibold uppercase tracking-wide">
                      <CalendarClock className="w-3 h-3" />
                      Coming Soon
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleStar(movie);
                      }}
                      className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-sm transition-all cursor-pointer ${
                        isStarred
                          ? 'bg-[#e5484d] text-white opacity-100'
                          : 'bg-black/55 text-white/90 hover:bg-black/80 opacity-0 group-hover:opacity-100'
                      }`}
                      aria-label={
                        isStarred ? `Remove ${movie.title} from starred` : `Star ${movie.title}`
                      }
                    >
                      <Star className={`w-4 h-4 ${isStarred ? 'fill-current' : ''}`} />
                    </button>

                    {releaseLabel && (
                      <span className="absolute bottom-2 right-2 bg-black/85 text-[#f4f5f7] text-[11px] font-medium px-2 py-0.5 rounded">
                        {releaseLabel}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectMovie(movie)}
                    className="text-left font-display text-[15px] font-semibold text-[#f4f5f7] group-hover:text-white leading-snug line-clamp-2 cursor-pointer"
                  >
                    {movie.title}
                  </button>
                  <p className="text-xs text-[#9ea3ae] mt-0.5 truncate">
                    {movie.genre} · {releaseLabel ? `Expected ${releaseLabel}` : movie.releaseYear}
                    {!isAnnouncementOnly ? ' · Teaser available' : ''}
                  </p>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Now Streaming Heading (when Upcoming shelf is also shown above) */}
      {showUpcomingShelf && streamingMovies.length > 0 && (
        <h2 className="font-display text-lg sm:text-xl font-bold text-[#f4f5f7]">
          Now Streaming
        </h2>
      )}

      {/* Responsive 16:9 YouTube Video Grid */}
      {filtered.length === 0 ? (
        showUpcomingShelf ? null : (
          <div className="py-20 text-center space-y-2">
            {mode === 'starred' ? (
              <>
                <Star className="w-9 h-9 text-[#6c727f] mx-auto" />
                <p className="font-display text-lg font-semibold text-[#f4f5f7]">
                  No starred movies yet
                </p>
                <p className="text-sm text-[#9ea3ae]">
                  Tap the star icon on any movie to save it here for later.
                </p>
              </>
            ) : (
              <>
                <Film className="w-9 h-9 text-[#6c727f] mx-auto" />
                <p className="font-display text-lg font-semibold text-[#f4f5f7]">
                  No matching movies
                </p>
                <p className="text-sm text-[#9ea3ae]">
                  Try a different search keyword or genre filter.
                </p>
              </>
            )}
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-8">
          {filtered.map((movie) => {
            const uploadedDate = movie.createdAt?.toDate() ?? null;
            const isStarred = starredIds.has(movie.id);
            const releaseLabel = movie.isUpcoming
              ? formatReleaseDate(movie.expectedReleaseDate)
              : '';
            return (
              <article key={movie.id} className="group flex flex-col">
                <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-[#14161b] border border-white/[0.06] mb-3">
                  <button
                    type="button"
                    onClick={() => onSelectMovie(movie)}
                    className="w-full h-full block text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e5484d]"
                    aria-label={`Watch ${movie.title}`}
                  >
                    <DriveImage
                      driveFileId={movie.posterDriveFileId || movie.driveFileId}
                      posterUrl={movie.posterUrl}
                      isPosterFile={Boolean(movie.posterDriveFileId)}
                      alt={movie.title}
                      seed={movie.driveFileId || movie.title}
                      token={token}
                      className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                      <span className="w-12 h-12 rounded-full bg-[#e5484d] text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-xl">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </span>
                    </div>
                  </button>

                  {movie.isUpcoming && (
                    <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/80 border border-[#e6a23c]/40 text-[#f3bd63] text-[10px] font-semibold uppercase tracking-wide">
                      <CalendarClock className="w-3 h-3" />
                      Upcoming
                    </span>
                  )}

                  {/* Star / Favorite button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleStar(movie);
                    }}
                    className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-sm transition-all cursor-pointer ${
                      isStarred
                        ? 'bg-[#e5484d] text-white opacity-100'
                        : 'bg-black/55 text-white/90 hover:bg-black/80 opacity-0 group-hover:opacity-100'
                    }`}
                    aria-label={isStarred ? `Remove ${movie.title} from starred` : `Star ${movie.title}`}
                  >
                    <Star className={`w-4 h-4 ${isStarred ? 'fill-current' : ''}`} />
                  </button>

                  {/* Subtle bottom-right duration or release date stamp */}
                  {movie.durationSeconds > 0 ? (
                    <span className="absolute bottom-2 right-2 bg-black/82 text-[#f4f5f7] text-[11px] font-medium font-mono tabular-nums px-1.5 py-0.5 rounded">
                      {formatDuration(movie.durationSeconds)}
                    </span>
                  ) : releaseLabel ? (
                    <span className="absolute bottom-2 right-2 bg-black/82 text-[#f3bd63] text-[11px] font-medium px-1.5 py-0.5 rounded">
                      {releaseLabel}
                    </span>
                  ) : null}
                </div>

                {/* YouTube-style card footer */}
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#1b1e25] text-[#f4f5f7] font-display text-xs font-bold flex items-center justify-center shrink-0 select-none border border-white/[0.06]">
                    {movie.title.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onSelectMovie(movie)}
                      className="text-left font-display text-[15px] font-semibold text-[#f4f5f7] group-hover:text-white leading-snug line-clamp-2 cursor-pointer"
                    >
                      {movie.title}
                    </button>
                    <p className="text-xs text-[#9ea3ae] mt-1 truncate">
                      {movie.genre} · {movie.releaseYear}
                      {movie.maxQuality ? ` · ${movie.maxQuality}–360p` : ''}
                    </p>
                    <p className="text-xs text-[#9ea3ae] tabular-nums mt-0.5">
                      {movie.isUpcoming
                        ? releaseLabel
                          ? `Expected ${releaseLabel}`
                          : 'Coming soon'
                        : `${movie.viewCount} views · ${formatRelativeDate(uploadedDate)}`}
                    </p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
