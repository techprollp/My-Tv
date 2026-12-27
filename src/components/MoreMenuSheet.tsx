import { useEffect } from 'react';
import {
  ChevronRight,
  FolderOpen,
  Share2,
  Shield,
  Star,
  Upload,
  X,
} from 'lucide-react';
import { CINEMA_ASSETS } from '../assets';

interface MoreMenuSheetProps {
  open: boolean;
  libraryName: string;
  isAdminSignedIn: boolean;
  adminEmail: string | null;
  starredCount: number;
  onClose: () => void;
  onOpenAdmin: () => void;
  onOpenUpload: () => void;
  onOpenFolders: () => void;
  onOpenStarred: () => void;
  onShareApp: () => void;
}

export function MoreMenuSheet({
  open,
  libraryName,
  isAdminSignedIn,
  adminEmail,
  starredCount,
  onClose,
  onOpenAdmin,
  onOpenUpload,
  onOpenFolders,
  onOpenStarred,
  onShareApp,
}: MoreMenuSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="More options"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-[#14161b] border-t sm:border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* App Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={CINEMA_ASSETS.appIcon}
              alt={libraryName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover shrink-0 border border-white/10"
            />
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-[#f4f5f7] truncate">
                {libraryName}
              </h2>
              <p className="text-xs text-[#9ea3ae] truncate">
                Movies &amp; videos in adaptive quality
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#9ea3ae] hover:text-[#f4f5f7] p-1.5 rounded-lg hover:bg-white/[0.06] cursor-pointer"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Viewer actions */}
        <div className="p-2.5 border-b border-white/[0.06] space-y-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenStarred();
            }}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl hover:bg-white/[0.06] transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Star className="w-4 h-4 text-[#e5484d]" />
              <span className="text-sm font-medium text-[#f4f5f7]">Starred Movies</span>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#9ea3ae]">{starredCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onShareApp();
              onClose();
            }}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl hover:bg-white/[0.06] transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Share2 className="w-4 h-4 text-[#9ea3ae]" />
              <span className="text-sm font-medium text-[#f4f5f7]">Share {libraryName}</span>
            </div>
            <ChevronRight className="w-4 h-4 text-[#6c727f]" />
          </button>
        </div>

        {/* Admin Control Section */}
        <div className="p-2.5 space-y-1">
          <p className="px-3.5 pt-2 pb-1 text-xs font-medium text-[#9ea3ae]">Admin Control</p>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAdmin();
            }}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl hover:bg-white/[0.06] transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Shield className="w-4 h-4 text-[#e5484d] shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#f4f5f7]">
                  {isAdminSignedIn ? 'Open Admin Console' : 'Admin Sign-In & Console'}
                </p>
                {adminEmail && (
                  <p className="text-xs text-[#6c727f] truncate">{adminEmail}</p>
                )}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#6c727f] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenUpload();
            }}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl hover:bg-white/[0.06] transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Upload className="w-4 h-4 text-[#9ea3ae]" />
              <span className="text-sm font-medium text-[#f4f5f7]">Upload Movie to Drive</span>
            </div>
            <ChevronRight className="w-4 h-4 text-[#6c727f]" />
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFolders();
            }}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl hover:bg-white/[0.06] transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <FolderOpen className="w-4 h-4 text-[#9ea3ae]" />
              <span className="text-sm font-medium text-[#f4f5f7]">Manage Drive Folders</span>
            </div>
            <ChevronRight className="w-4 h-4 text-[#6c727f]" />
          </button>
        </div>

        <div className="px-5 py-3 bg-[#101216] border-t border-white/[0.06] flex items-center justify-between text-[11px] text-[#6c727f]">
          <span>{libraryName}</span>
          <span>Google Drive streaming</span>
        </div>
      </div>
    </div>
  );
}
