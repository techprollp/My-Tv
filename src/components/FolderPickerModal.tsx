import React, { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Folder, FolderPlus, Loader2, Search, X } from 'lucide-react';
import type { DriveFolderItem } from '../types';
import { createDriveFolder, DriveAuthError, listDriveFolders } from '../lib/driveApi';

interface BreadcrumbEntry {
  id: string;
  name: string;
}

interface FolderPickerModalProps {
  open: boolean;
  token: string;
  initialFolderId?: string;
  title?: string;
  onSelect: (folder: { id: string; name: string }) => void;
  onClose: () => void;
  onAuthExpired: () => void;
}

export function FolderPickerModal({
  open,
  token,
  title = 'Select Google Drive Folder',
  onSelect,
  onClose,
  onAuthExpired,
}: FolderPickerModalProps) {
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbEntry[]>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [folders, setFolders] = useState<DriveFolderItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);

  const currentFolder = breadcrumbs[breadcrumbs.length - 1];

  const loadFolders = useCallback(
    async (parentId: string, query: string) => {
      setLoading(true);
      setError(null);
      try {
        const list = await listDriveFolders(token, parentId, query);
        setFolders(list);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          onAuthExpired();
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load Drive folders.');
      } finally {
        setLoading(false);
      }
    },
    [token, onAuthExpired]
  );

  useEffect(() => {
    if (!open) return;
    void loadFolders(currentFolder.id, searchQuery);
  }, [open, currentFolder.id, searchQuery, loadFolders]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleOpenFolder = (folder: DriveFolderItem) => {
    setSearchQuery('');
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const handleCrumbClick = (index: number) => {
    setSearchQuery('');
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setCreating(true);
    setError(null);
    try {
      const created = await createDriveFolder(token, trimmed, currentFolder.id);
      setNewFolderName('');
      setShowCreateForm(false);
      await loadFolders(currentFolder.id, '');
      setBreadcrumbs((prev) => [...prev, { id: created.id, name: created.name }]);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        onAuthExpired();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to create Drive folder.');
    } finally {
      setCreating(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl bg-[#14161b] border border-white/10 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/[0.08]">
          <h2 className="font-display text-base sm:text-lg font-semibold text-[#f4f5f7] truncate pr-2">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[#9ea3ae] hover:text-[#f4f5f7] p-1 cursor-pointer shrink-0"
            aria-label="Close folder picker"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-4 sm:px-6 py-3 border-b border-white/[0.06] space-y-3 bg-[#101216]">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#6c727f] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Drive folders…"
                className="w-full bg-[#0c0d10] border border-white/[0.08] rounded-lg pl-9 pr-3 py-2 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#f4f5f7] bg-white/[0.07] hover:bg-white/[0.12] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              New Folder
            </button>
          </div>

          {showCreateForm && (
            <form onSubmit={handleCreateFolder} className="flex items-center gap-2">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name (e.g. 4K Movies)"
                autoFocus
                className="flex-1 bg-[#0c0d10] border border-white/15 rounded-lg px-3 py-2 text-sm text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
              />
              <button
                type="submit"
                disabled={creating || !newFolderName.trim()}
                className="px-4 py-2 text-xs font-medium bg-[#e5484d] hover:bg-[#f2555a] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {creating ? 'Creating…' : 'Create'}
              </button>
            </form>
          )}

          {/* Breadcrumbs */}
          {!searchQuery && (
            <nav className="flex items-center gap-1 text-xs text-[#9ea3ae] overflow-x-auto pb-0.5">
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.id}>
                  {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-[#6c727f] shrink-0" />}
                  <button
                    type="button"
                    onClick={() => handleCrumbClick(idx)}
                    className={`whitespace-nowrap shrink-0 cursor-pointer hover:text-[#f4f5f7] ${
                      idx === breadcrumbs.length - 1 ? 'text-[#f4f5f7] font-medium' : ''
                    }`}
                  >
                    {crumb.name}
                  </button>
                </React.Fragment>
              ))}
            </nav>
          )}
        </div>

        {/* Folder list */}
        <div className="flex-1 overflow-y-auto px-4 py-3 min-h-[240px]">
          {error && (
            <div className="mx-2 mb-3 px-3 py-2.5 rounded-lg bg-[#1c1416] border border-[#e5484d]/40 text-xs text-[#ffd5d6]">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center py-12 text-[#9ea3ae] gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading folders…
            </div>
          ) : folders.length === 0 ? (
            <div className="text-center py-12 px-4">
              <Folder className="w-8 h-8 text-[#6c727f] mx-auto mb-2" />
              <p className="text-sm text-[#9ea3ae]">
                {searchQuery
                  ? 'No matching folders found.'
                  : 'No subfolders here. You can select this folder or create a new one.'}
              </p>
            </div>
          ) : (
            <ul className="space-y-1">
              {folders.map((folder) => (
                <li key={folder.id}>
                  <button
                    type="button"
                    onClick={() => handleOpenFolder(folder)}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg hover:bg-white/[0.06] transition-colors text-left cursor-pointer group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Folder className="w-4 h-4 text-[#e5484d] shrink-0" />
                      <span className="text-sm text-[#f4f5f7] truncate">{folder.name}</span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#6c727f] group-hover:text-[#f4f5f7] shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-white/[0.08] bg-[#101216]">
          <div className="text-xs text-[#9ea3ae] truncate">
            Current: <span className="text-[#f4f5f7] font-medium">{currentFolder.name}</span>
          </div>
          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] sm:min-h-0 px-4 py-2 text-sm font-medium text-[#f4f5f7] bg-white/[0.06] hover:bg-white/[0.11] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onSelect({ id: currentFolder.id, name: currentFolder.name })}
              className="min-h-[42px] sm:min-h-0 px-4 py-2 text-sm font-medium text-white bg-[#e5484d] hover:bg-[#f2555a] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Select Folder
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
