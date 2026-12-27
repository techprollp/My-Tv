import { Search, X } from 'lucide-react';
import { CINEMA_ASSETS } from '../assets';

interface PublicHeaderProps {
  libraryName: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onGoHome: () => void;
}

export function PublicHeader({
  libraryName,
  searchQuery,
  onSearchChange,
  onGoHome,
}: PublicHeaderProps) {
  return (
    <header className="sticky top-0 z-40 h-16 bg-[#0c0d10]/85 backdrop-blur-xl border-b border-white/[0.07]">
      <div className="max-w-[1600px] h-full mx-auto px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
        {/* Brand Icon + Wordmark */}
        <button
          type="button"
          onClick={onGoHome}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer group"
        >
          <img
            src={CINEMA_ASSETS.appIcon}
            alt={libraryName}
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover border border-white/10 group-hover:scale-105 transition-transform"
          />
          <span className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#f4f5f7]">
            {libraryName || 'My TV Drive'}
          </span>
        </button>

        {/* Clean Desktop Search Bar */}
        <div className="hidden sm:block flex-1 max-w-lg">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[#6c727f] absolute left-4 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search movies on My TV Drive"
              aria-label="Search published movies"
              className="w-full h-10 bg-[#14161b]/90 border border-white/[0.1] rounded-full pl-11 pr-10 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d] transition-colors"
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

        {/* Spacer keeping brand left / search centered on wide screens */}
        <div className="hidden sm:block w-24 shrink-0" />
      </div>
    </header>
  );
}
