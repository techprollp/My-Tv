import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  details,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  children,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full max-w-md max-h-[92dvh] flex flex-col bg-[#14161b] border border-white/10 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-4 sm:px-6 pt-4 sm:pt-6 pb-3.5 sm:pb-4 border-b border-white/[0.06]">
          <h2 id="confirm-modal-title" className="font-display text-base sm:text-lg font-semibold text-[#f4f5f7]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="text-[#9ea3ae] hover:text-[#f4f5f7] transition-colors p-1 -mr-1 cursor-pointer disabled:opacity-50"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 sm:px-6 py-4 sm:py-5 space-y-4 overflow-y-auto">
          <p className="text-sm text-[#9ea3ae] leading-relaxed">{description}</p>
          {details && details.length > 0 && (
            <ul className="max-h-40 overflow-y-auto space-y-1.5 bg-[#0c0d10] border border-white/[0.06] rounded-lg p-3 text-xs text-[#f4f5f7]">
              {details.map((item, idx) => (
                <li key={`${item}-${idx}`} className="truncate">
                  {item}
                </li>
              ))}
            </ul>
          )}
          {children}
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 sm:gap-3 px-4 sm:px-6 py-3.5 sm:py-4 bg-[#101216] border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-4 py-2 text-sm font-medium text-[#f4f5f7] bg-white/[0.06] hover:bg-white/[0.11] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`w-full sm:w-auto min-h-[42px] sm:min-h-0 px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
              destructive
                ? 'bg-[#e5484d] hover:bg-[#f2555a]'
                : 'bg-[#e5484d] hover:bg-[#f2555a]'
            }`}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
