import { Search, Shield, X } from 'lucide-react';

interface PublicHeaderProps {
  libraryName: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onGoHome: () => void;
  onOpenAdmin: () => void;
  isAdminSignedIn: boolean;
}

export function PublicHeader({
  libraryName,
  searchQuery,
  onSearchChange,
  onGoHome,
  onOpenAdmin,
  isAdminSignedIn,
}: PublicHeaderProps) {
  return (
    <header className="sticky top-0 z-40 h-16 bg-[#0c0d10]/95 backdrop-blur-md border-b border-white/[0.08]">
      <div className="max-w-[1600px] h-full mx-auto px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={onGoHome}
          className="font-display text-xl font-bold tracking-tight text-[#f4f5f7] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {libraryName || 'KinoVault'}
        </button>

        {/* Zone 2: YouTube-style Center Search Bar */}
        <div className="flex-1 max-w-xl">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[#6c727f] absolute left-4 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search movies"
              aria-label="Search published movies"
              className="w-full h-10 bg-[#14161b] border border-white/[0.1] rounded-full pl-11 pr-10 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d] transition-colors"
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

        {/* Zone 3: Single Admin Action */}
        <button
          type="button"
          onClick={onOpenAdmin}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#14161b] hover:bg-[#1e2129] border border-white/[0.12] text-[#f4f5f7] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Shield className="w-4 h-4 text-[#e5484d]" />
          <span>{isAdminSignedIn ? 'Admin Console' : 'Admin'}</span>
        </button>
      </div>
    </header>
  );
}
