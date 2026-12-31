import { Bookmark, Play } from 'lucide-react';
import type { MovieRecord, WatchProgressRecord } from '../types';
import { formatDuration } from '../lib/format';
import { DriveImage } from './DriveImage';

interface MovieCardProps {
  movie: MovieRecord;
  token: string | null;
  progress?: WatchProgressRecord;
  inWatchlist: boolean;
  onWatch: (movie: MovieRecord) => void;
  onToggleWatchlist: (movie: MovieRecord) => void;
}

export function MovieCard({
  movie,
  token,
  progress,
  inWatchlist,
  onWatch,
  onToggleWatchlist,
}: MovieCardProps) {
  const progressPct =
    progress && progress.durationSeconds > 0
      ? Math.min(100, Math.round((progress.positionSeconds / progress.durationSeconds) * 100))
      : 0;

  return (
    <article className="group flex flex-col">
      <div className="relative aspect-[2/3] w-full rounded-lg overflow-hidden bg-[#14161b] border border-white/[0.06] mb-3">
        <button
          type="button"
          onClick={() => onWatch(movie)}
          className="w-full h-full block text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e5484d]"
          aria-label={`Play ${movie.title}`}
        >
          <DriveImage
            driveFileId={movie.posterDriveFileId}
            posterUrl={movie.posterUrl}
            isPosterFile={Boolean(movie.posterDriveFileId)}
            alt={movie.title}
            seed={movie.driveFileId || movie.title}
            token={token}
            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/15 opacity-80 group-hover:opacity-100 transition-opacity duration-200" />
          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
            <span className="w-12 h-12 rounded-full bg-[#e5484d] text-white flex items-center justify-center shadow-xl">
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </span>
          </div>
        </button>

        {/* Bookmark action */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWatchlist(movie);
          }}
          className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer backdrop-blur-sm ${
            inWatchlist
              ? 'bg-[#e5484d] text-white'
              : 'bg-black/55 text-white/85 hover:bg-black/80 opacity-0 group-hover:opacity-100'
          }`}
          aria-label={inWatchlist ? 'Remove from watchlist' : 'Add to watchlist'}
        >
          <Bookmark className={`w-4 h-4 ${inWatchlist ? 'fill-current' : ''}`} />
        </button>

        {/* Thin bottom watch progress hairline */}
        {progressPct > 2 && !progress?.completed && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
            <div
              className="h-full bg-[#e5484d]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* Zero-pill clean unboxed typography */}
      <button
        type="button"
        onClick={() => onWatch(movie)}
        className="text-left font-display text-[15px] font-semibold text-[#f4f5f7] group-hover:text-white truncate cursor-pointer"
      >
        {movie.title}
      </button>
      <div className="flex items-center gap-1.5 text-xs text-[#9ea3ae] mt-1 tabular-nums truncate">
        <span>{movie.releaseYear}</span>
        <span aria-hidden="true">·</span>
        <span className="truncate">{movie.genre}</span>
        {movie.durationSeconds > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span>{formatDuration(movie.durationSeconds)}</span>
          </>
        )}
        {movie.visibility !== 'published' && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-[#e6a23c] capitalize">{movie.visibility}</span>
          </>
        )}
      </div>
    </article>
  );
}
