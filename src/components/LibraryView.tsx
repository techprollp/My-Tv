import { useMemo, useState } from 'react';
import { Bookmark, FolderOpen, Play, Search, Upload } from 'lucide-react';
import {
  MOVIE_GENRES,
  type MovieRecord,
  type WatchProgressRecord,
} from '../types';
import { CINEMA_ASSETS } from '../assets';
import { formatDuration } from '../lib/format';
import { DriveImage } from './DriveImage';
import { MovieCard } from './MovieCard';

interface LibraryViewProps {
  movies: MovieRecord[];
  loading: boolean;
  token: string;
  watchlistIds: Set<string>;
  progressMap: Record<string, WatchProgressRecord>;
  onWatch: (movie: MovieRecord) => void;
  onToggleWatchlist: (movie: MovieRecord) => void;
  onGoUpload: () => void;
  onGoFolders: () => void;
}

type ShelfFilter = 'all' | 'continue' | 'watchlist';

export function LibraryView({
  movies,
  loading,
  token,
  watchlistIds,
  progressMap,
  onWatch,
  onToggleWatchlist,
  onGoUpload,
  onGoFolders,
}: LibraryViewProps) {
  const [shelf, setShelf] = useState<ShelfFilter>('all');
  const [genre, setGenre] = useState<string>('All');
  const [search, setSearch] = useState('');

  const publishedOrOwned = useMemo(() => movies, [movies]);

  const featuredMovie = useMemo(() => {
    return (
      publishedOrOwned.find((m) => m.featured && m.visibility === 'published') ||
      publishedOrOwned.find((m) => m.visibility === 'published') ||
      publishedOrOwned[0] ||
      null
    );
  }, [publishedOrOwned]);

  const continueWatching = useMemo(() => {
    return publishedOrOwned
      .filter((m) => {
        const p = progressMap[m.id];
        return p && !p.completed && p.positionSeconds > 5;
      })
      .sort(
        (a, b) =>
          (progressMap[b.id]?.updatedAt?.toMillis() ?? 0) -
          (progressMap[a.id]?.updatedAt?.toMillis() ?? 0)
      );
  }, [publishedOrOwned, progressMap]);

  const filteredMovies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return publishedOrOwned.filter((m) => {
      if (shelf === 'watchlist' && !watchlistIds.has(m.id)) return false;
      if (shelf === 'continue') {
        const p = progressMap[m.id];
        if (!p || p.completed || p.positionSeconds <= 5) return false;
      }
      if (genre !== 'All' && m.genre !== genre) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.genre.toLowerCase().includes(q) ||
        m.synopsis.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [publishedOrOwned, shelf, genre, search, watchlistIds, progressMap]);

  const showHero = featuredMovie && shelf === 'all' && genre === 'All' && !search.trim();

  if (loading) {
    return (
      <div className="max-w-[1400px] mx-auto px-6 md:px-10 py-8 space-y-10">
        <div className="w-full h-[380px] rounded-xl bg-[#14161b] animate-pulse" />
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-[2/3] rounded-lg bg-[#14161b] animate-pulse" />
              <div className="h-4 w-3/4 rounded bg-[#14161b] animate-pulse" />
              <div className="h-3 w-1/2 rounded bg-[#14161b] animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Real Empty State (zero fake/mock movies!)
  if (publishedOrOwned.length === 0) {
    return (
      <div className="max-w-[1200px] mx-auto px-6 md:px-10 py-10">
        <div className="relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#14161b]">
          <img
            src={CINEMA_ASSETS.emptyLibrary}
            alt="Cinema film canisters and prime lens"
            referrerPolicy="no-referrer"
            className="w-full h-[460px] object-cover object-center opacity-50"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/70 to-transparent" />
          <div className="absolute inset-0 flex items-end p-8 md:p-12">
            <div className="max-w-xl space-y-5">
              <div className="space-y-2">
                <h1 className="font-display text-3xl md:text-4xl font-bold text-[#f4f5f7] tracking-tight text-balance">
                  Your theater is ready for its first film.
                </h1>
                <p className="text-sm md:text-base text-[#c7cbd3] leading-relaxed">
                  Upload a movie file straight to any Google Drive folder, or scan an existing
                  Drive folder to import videos already stored in your account.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onGoUpload}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Upload Movie
                </button>
                <button
                  type="button"
                  onClick={onGoFolders}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-white/[0.1] hover:bg-white/[0.16] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4" />
                  Scan Drive Folder
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1400px] mx-auto px-6 md:px-10 py-6 space-y-10">
      {/* Featured Hero Banner */}
      {showHero && featuredMovie && (
        <section className="relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#14161b] min-h-[380px] md:min-h-[440px] flex items-end">
          <div className="absolute inset-0">
            <DriveImage
              driveFileId={featuredMovie.posterDriveFileId}
              posterUrl={featuredMovie.posterUrl}
              isPosterFile={Boolean(featuredMovie.posterDriveFileId)}
              alt={featuredMovie.title}
              seed={featuredMovie.driveFileId || featuredMovie.title}
              token={token}
              className="w-full h-full object-cover object-center opacity-70"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/60 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0c0d10]/92 via-[#0c0d10]/50 to-transparent" />
          </div>

          <div className="relative z-10 p-7 md:p-12 max-w-2xl space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#c7cbd3] tabular-nums">
              <span>{featuredMovie.featured ? 'Featured' : 'Latest'}</span>
              <span aria-hidden="true">·</span>
              <span>{featuredMovie.releaseYear}</span>
              <span aria-hidden="true">·</span>
              <span>{featuredMovie.genre}</span>
              <span aria-hidden="true">·</span>
              <span>{featuredMovie.rating}</span>
              {featuredMovie.durationSeconds > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatDuration(featuredMovie.durationSeconds)}</span>
                </>
              )}
            </div>

            <h1 className="font-display text-3xl md:text-5xl font-bold text-[#f4f5f7] leading-[1.08] tracking-tight text-balance">
              {featuredMovie.title}
            </h1>

            {featuredMovie.synopsis && (
              <p className="text-sm md:text-base text-[#c7cbd3] leading-relaxed line-clamp-3 max-w-xl">
                {featuredMovie.synopsis}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onWatch(featuredMovie)}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Watch Now
              </button>
              <button
                type="button"
                onClick={() => onToggleWatchlist(featuredMovie)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-white/[0.1] hover:bg-white/[0.16] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Bookmark
                  className={`w-4 h-4 ${
                    watchlistIds.has(featuredMovie.id) ? 'fill-current' : ''
                  }`}
                />
                {watchlistIds.has(featuredMovie.id) ? 'In Watchlist' : 'Watchlist'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Continue Watching horizontal shelf */}
      {showHero && continueWatching.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-semibold text-[#f4f5f7]">Continue Watching</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
            {continueWatching.slice(0, 5).map((movie) => (
              <MovieCard
                key={movie.id}
                movie={movie}
                token={token}
                progress={progressMap[movie.id]}
                inWatchlist={watchlistIds.has(movie.id)}
                onWatch={onWatch}
                onToggleWatchlist={onToggleWatchlist}
              />
            ))}
          </div>
        </section>
      )}

      {/* Filter & Search Toolbar */}
      <section className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-[#14161b] border border-white/[0.08] rounded-lg w-fit overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All Titles' },
                { id: 'continue', label: 'Continue Watching' },
                { id: 'watchlist', label: 'Watchlist' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setShelf(item.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  shelf === item.id
                    ? 'bg-[#252933] text-[#f4f5f7]'
                    : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <select
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              aria-label="Filter by genre"
              className="bg-[#14161b] border border-white/[0.08] rounded-lg px-3.5 py-2 text-sm text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
            >
              <option value="All">All Genres</option>
              {MOVIE_GENRES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-4 h-4 text-[#6c727f] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search library…"
                className="w-full sm:w-64 bg-[#14161b] border border-white/[0.08] rounded-lg pl-9 pr-3 py-2 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
              />
            </div>
          </div>
        </div>

        {/* Movies grid */}
        {filteredMovies.length === 0 ? (
          <div className="bg-[#14161b] border border-white/[0.08] rounded-xl py-16 px-6 text-center space-y-2">
            <p className="font-display text-lg font-semibold text-[#f4f5f7]">No movies found</p>
            <p className="text-sm text-[#9ea3ae]">
              {shelf === 'watchlist'
                ? 'Bookmark movies to save them to your watchlist.'
                : shelf === 'continue'
                ? 'Movies you pause partway through will appear here.'
                : 'Try adjusting your search or genre filter.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
            {filteredMovies.map((movie) => (
              <MovieCard
                key={movie.id}
                movie={movie}
                token={token}
                progress={progressMap[movie.id]}
                inWatchlist={watchlistIds.has(movie.id)}
                onWatch={onWatch}
                onToggleWatchlist={onToggleWatchlist}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
