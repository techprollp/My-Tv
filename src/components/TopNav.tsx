import { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, Menu, User as UserIcon, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppView } from '../types';
import { CINEMA_ASSETS } from '../assets';

interface TopNavProps {
  libraryName: string;
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  user: User;
  isAdmin: boolean;
  onSignOut: () => void;
}

const NAV_ITEMS: { id: Exclude<AppView, 'watch' | 'watchlist'>; label: string }[] = [
  { id: 'library', label: 'Public Page' },
  { id: 'folders', label: 'Folders' },
  { id: 'upload', label: 'Upload' },
  { id: 'admin', label: 'Admin' },
];

export function TopNav({
  libraryName,
  activeView,
  onNavigate,
  user,
  isAdmin,
  onSignOut,
}: TopNavProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const currentNav = activeView === 'watch' || activeView === 'watchlist' ? 'library' : activeView;

  return (
    <header className="sticky top-0 z-40 h-16 bg-[#0c0d10]/92 backdrop-blur-md border-b border-white/[0.08]">
      <div className="max-w-[1400px] h-full mx-auto px-6 md:px-10 flex items-center justify-between gap-8">
        {/* Zone 1: Brand icon + wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('library')}
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#f4f5f7] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <img
            src={CINEMA_ASSETS.appIcon}
            alt={libraryName || 'My TV Drive'}
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-lg object-cover border border-white/10 shrink-0"
          />
          <span>{libraryName || 'My TV Drive'}</span>
        </button>

        {/* Zone 2: 4 clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-8" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = currentNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive ? 'text-[#f4f5f7]' : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#e5484d]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary account action */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="flex items-center gap-2.5 pl-1.5 pr-3 py-1.5 rounded-lg bg-[#14161b] hover:bg-[#1b1e25] border border-white/[0.08] text-sm text-[#f4f5f7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-expanded={menuOpen}
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Account'}
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 rounded-full object-cover"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-[#242833] flex items-center justify-center">
                  <UserIcon className="w-3.5 h-3.5 text-[#9ea3ae]" />
                </span>
              )}
              <span className="hidden sm:inline max-w-[120px] truncate text-xs font-medium">
                {user.displayName || user.email?.split('@')[0] || 'Account'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-[#9ea3ae]" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-64 bg-[#14161b] border border-white/10 rounded-xl shadow-2xl overflow-hidden py-1">
                <div className="px-4 py-3 border-b border-white/[0.06]">
                  <p className="text-sm font-semibold text-[#f4f5f7] truncate">
                    {user.displayName || 'Signed-in User'}
                  </p>
                  <p className="text-xs text-[#9ea3ae] truncate mt-0.5">{user.email}</p>
                  <p className="text-xs text-[#6c727f] mt-1">
                    {isAdmin ? 'Administrator' : 'Member'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignOut();
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-[#f4f5f7] hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4 text-[#9ea3ae]" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden p-2 rounded-lg text-[#9ea3ae] hover:text-[#f4f5f7] hover:bg-white/[0.06] cursor-pointer"
            aria-label="Toggle menu"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <div className="md:hidden bg-[#14161b] border-b border-white/[0.08] px-6 py-3 flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const isActive = currentNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setMobileOpen(false);
                }}
                className={`text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-white/[0.08] text-[#f4f5f7]'
                    : 'text-[#9ea3ae] hover:text-[#f4f5f7] hover:bg-white/[0.04]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
}
