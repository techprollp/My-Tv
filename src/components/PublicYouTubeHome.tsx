import { useMemo, useState } from 'react';
import { Film, Play, Shield } from 'lucide-react';
import { MOVIE_GENRES, type MovieRecord } from '../types';
import { CINEMA_ASSETS } from '../assets';
import { formatDuration, formatRelativeDate } from '../lib/format';
import { DriveImage } from './DriveImage';

interface PublicYouTubeHomeProps {
  movies: MovieRecord[];
  loading: boolean;
  searchQuery: string;
  token: string | null;
  onSelectMovie: (movie: MovieRecord) => void;
  onOpenAdmin: () => void;
}

export function PublicYouTubeHome({
  movies,
  loading,
  searchQuery,
  token,
  onSelectMovie,
  onOpenAdmin,
}: PublicYouTubeHomeProps) {
  const [selectedGenre, setSelectedGenre] = useState<string>('All');

  // Strict client-side safety net: never show non-published movies on public page
  const publishedOnly = useMemo(
    () => movies.filter((m) => m.visibility === 'published'),
    [movies]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return publishedOnly.filter((m) => {
      if (selectedGenre !== 'All' && m.genre !== selectedGenre) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.genre.toLowerCase().includes(q) ||
        m.synopsis.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [publishedOnly, selectedGenre, searchQuery]);

  if (loading) {
    return (
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex gap-2 overflow-x-hidden">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-9 w-24 rounded-lg bg-[#14161b] animate-pulse shrink-0" />
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-8">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-video w-full rounded-xl bg-[#14161b] animate-pulse" />
              <div className="flex gap-3">
                <div className="w-9 h-9 rounded-full bg-[#14161b] animate-pulse shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-5/6 rounded bg-[#14161b] animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-[#14161b] animate-pulse" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Empty state when zero published movies exist (never show unpublished drafts or fake movies)
  if (publishedOnly.length === 0) {
    return (
      <div className="max-w-[1160px] mx-auto px-4 sm:px-6 py-10">
        <div className="relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#14161b]">
          <img
            src={CINEMA_ASSETS.emptyLibrary}
            alt="Cinema film canisters and prime lens"
            referrerPolicy="no-referrer"
            className="w-full h-[420px] object-cover object-center opacity-45"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/70 to-transparent" />
          <div className="absolute inset-0 flex items-end p-8 md:p-12">
            <div className="max-w-lg space-y-4">
              <h1 className="font-display text-3xl md:text-4xl font-bold text-[#f4f5f7] tracking-tight text-balance">
                No published movies yet.
              </h1>
              <p className="text-sm md:text-base text-[#c7cbd3] leading-relaxed">
                Movies uploaded and published in the Admin Console appear here immediately for
                public watching. Draft and private videos stay hidden.
              </p>
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Shield className="w-4 h-4" />
                Open Admin
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const genresWithMovies = ['All', ...MOVIE_GENRES.filter((g) => publishedOnly.some((m) => m.genre === g))];

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-5 space-y-6">
      {/* YouTube-style Category Filter Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {genresWithMovies.map((g) => {
          const active = selectedGenre === g;
          return (
            <button
              key={g}
              type="button"
              onClick={() => setSelectedGenre(g)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#f4f5f7] text-[#0c0d10]'
                  : 'bg-[#1b1e25] text-[#f4f5f7] hover:bg-[#272b35]'
              }`}
            >
              {g}
            </button>
          );
        })}
      </div>

      {/* Responsive 16:9 YouTube Video Grid */}
      {filtered.length === 0 ? (
        <div className="py-20 text-center space-y-2">
          <Film className="w-9 h-9 text-[#6c727f] mx-auto" />
          <p className="font-display text-lg font-semibold text-[#f4f5f7]">No matching movies</p>
          <p className="text-sm text-[#9ea3ae]">Try clearing your search or choosing another category.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-8">
          {filtered.map((movie) => {
            const uploadedDate = movie.createdAt?.toDate() ?? null;
            return (
              <article key={movie.id} className="group flex flex-col">
                <button
                  type="button"
                  onClick={() => onSelectMovie(movie)}
                  className="relative aspect-video w-full rounded-xl overflow-hidden bg-[#14161b] mb-3 block text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e5484d]"
                  aria-label={`Watch ${movie.title}`}
                >
                  <DriveImage
                    driveFileId={movie.posterDriveFileId || movie.driveFileId}
                    posterUrl={movie.posterUrl}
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

                  {/* Subtle bottom-right duration stamp */}
                  {movie.durationSeconds > 0 && (
                    <span className="absolute bottom-2 right-2 bg-black/82 text-[#f4f5f7] text-[11px] font-medium font-mono tabular-nums px-1.5 py-0.5 rounded">
                      {formatDuration(movie.durationSeconds)}
                    </span>
                  )}
                </button>

                {/* YouTube-style card footer: icon avatar + title + unboxed metadata */}
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#1b1e25] text-[#f4f5f7] font-display text-xs font-bold flex items-center justify-center shrink-0 select-none">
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
                      {movie.viewCount} views · {formatRelativeDate(uploadedDate)}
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
