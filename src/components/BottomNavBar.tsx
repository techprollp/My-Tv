import { Home, MoreHorizontal, Search, Star } from 'lucide-react';

export type BottomNavItem = 'home' | 'search' | 'starred' | 'more';

interface BottomNavBarProps {
  activeTab: BottomNavItem;
  starredCount: number;
  onSelect: (tab: BottomNavItem) => void;
}

export function BottomNavBar({ activeTab, starredCount, onSelect }: BottomNavBarProps) {
  const items: { id: BottomNavItem; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'starred', label: 'Starred', icon: Star },
    { id: 'more', label: 'More', icon: MoreHorizontal },
  ];

  return (
    <nav
      aria-label="Bottom navigation"
      className="fixed bottom-0 inset-x-0 z-40 h-16 bg-[#0c0d10]/94 backdrop-blur-xl border-t border-white/[0.08]"
    >
      <div className="max-w-lg mx-auto h-full grid grid-cols-4 px-2">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors cursor-pointer select-none ${
                isActive ? 'text-[#f4f5f7]' : 'text-[#9ea3ae] hover:text-[#f4f5f7]'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              {isActive && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2px] rounded-full bg-[#e5484d]" />
              )}
              <span className="relative">
                <Icon
                  className={`w-5 h-5 ${
                    isActive && item.id === 'starred'
                      ? 'fill-[#e5484d] text-[#e5484d]'
                      : isActive
                      ? 'text-[#e5484d]'
                      : ''
                  }`}
                />
                {item.id === 'starred' && starredCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 text-[10px] font-mono tabular-nums leading-none bg-[#e5484d] text-white px-1 py-0.5 rounded-full">
                    {starredCount > 99 ? '99+' : starredCount}
                  </span>
                )}
              </span>
              <span className="text-[11px] font-medium leading-none">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
