import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardPaste,
  Link2,
  Plus,
  Trash2,
} from 'lucide-react';
import { MAX_EXTRA_LINKS, type MovieLinkItem } from '../types';
import {
  DIRECT_MIME_OPTIONS,
  getModeFromMime,
  isDirectVideoMime,
  parseWatchUrl,
  resolveMimeForMode,
  sanitizeRawWatchInput,
  type PlayModeOverride,
} from '../lib/watchLink';

export interface DraftExtraLink {
  id: string;
  label: string;
  url: string;
  mode: PlayModeOverride;
  directMime: string;
}

function makeDraftId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyDraftLink(nextServerNumber: number): DraftExtraLink {
  return {
    id: makeDraftId(),
    label: `Server ${nextServerNumber}`,
    url: '',
    mode: 'auto',
    directMime: 'video/mp4',
  };
}

export function extraLinksToDraft(links?: MovieLinkItem[]): DraftExtraLink[] {
  if (!Array.isArray(links) || links.length === 0) return [];
  return links.slice(0, MAX_EXTRA_LINKS).map((item, idx) => ({
    id: `${makeDraftId()}-${idx}`,
    label: item.label || `Server ${idx + 2}`,
    url: item.url || '',
    mode: getModeFromMime(item.mimeType),
    directMime: isDirectVideoMime(item.mimeType) ? item.mimeType : 'video/mp4',
  }));
}

export function validateAndBuildExtraLinks(
  drafts: DraftExtraLink[]
): { ok: true; links: MovieLinkItem[] } | { ok: false; error: string } {
  const result: MovieLinkItem[] = [];
  for (let i = 0; i < drafts.length; i += 1) {
    const draft = drafts[i];
    const trimmedUrl = draft.url.trim();
    if (!trimmedUrl) continue; // skip empty rows silently
    const parsed = parseWatchUrl(trimmedUrl);
    if (!parsed.valid || !parsed.originalUrl) {
      return {
        ok: false,
        error: `Extra link #${i + 1} (${draft.label || `Server ${i + 2}`}): ${
          parsed.error || 'Enter a valid http:// or https:// URL.'
        }`,
      };
    }
    const label = draft.label.trim().slice(0, 80) || `Server ${result.length + 2}`;
    const mimeType = resolveMimeForMode(parsed, draft.mode, draft.directMime || 'video/mp4');
    result.push({ label, url: parsed.originalUrl, mimeType });
    if (result.length >= MAX_EXTRA_LINKS) break;
  }
  return { ok: true, links: result };
}

interface MultiLinksEditorProps {
  links: DraftExtraLink[];
  onChange: (next: DraftExtraLink[]) => void;
  startServerNumber?: number;
  disabled?: boolean;
  onNotify?: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function MultiLinksEditor({
  links,
  onChange,
  startServerNumber = 2,
  disabled = false,
  onNotify,
}: MultiLinksEditorProps) {
  const handleAdd = () => {
    if (links.length >= MAX_EXTRA_LINKS) return;
    onChange([...links, createEmptyDraftLink(startServerNumber + links.length)]);
  };

  const handleUpdate = (id: string, patch: Partial<DraftExtraLink>) => {
    onChange(links.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const handleRemove = (id: string) => {
    onChange(links.filter((item) => item.id !== id));
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= links.length) return;
    const copy = [...links];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChange(copy);
  };

  const handlePaste = async (id: string) => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        onNotify?.('info', 'Clipboard is empty.');
        return;
      }
      const cleaned = sanitizeRawWatchInput(text);
      const parsed = parseWatchUrl(cleaned);
      handleUpdate(id, {
        url: cleaned,
        ...(parsed.valid && isDirectVideoMime(parsed.mimeType)
          ? { directMime: parsed.mimeType! }
          : {}),
      });
      onNotify?.('info', 'Extra link pasted from clipboard.');
    } catch {
      onNotify?.('info', 'Press Ctrl+V / Cmd+V inside the link box to paste.');
    }
  };

  return (
    <div className="space-y-3 bg-[#0c0d10]/65 border border-white/[0.08] rounded-xl p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#f4f5f7] flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5 text-[#e5484d] shrink-0" />
            Multiple Watch Links / Servers (Optional)
          </p>
          <p className="text-[11px] text-[#9ea3ae] mt-0.5">
            Add backup servers, mirrors, TeraBox links, or alternate qualities (1080p / 720p) to
            this single movie.
          </p>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-[#6c727f] shrink-0">
          {links.length} / {MAX_EXTRA_LINKS}
        </span>
      </div>

      {links.length > 0 && (
        <div className="space-y-3">
          {links.map((item, idx) => {
            const parsed = item.url.trim() ? parseWatchUrl(item.url) : null;
            const showDirectMime =
              parsed?.valid &&
              (item.mode === 'direct' || (item.mode === 'auto' && parsed.kind === 'direct'));

            return (
              <div
                key={item.id}
                className="bg-[#14161b] border border-white/[0.08] rounded-lg p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-white/[0.06] text-[11px] font-mono font-semibold text-[#d6d9e0] shrink-0">
                      {startServerNumber + idx}
                    </span>
                    <input
                      type="text"
                      maxLength={80}
                      disabled={disabled}
                      value={item.label}
                      onChange={(e) => handleUpdate(item.id, { label: e.target.value })}
                      placeholder={`Label (e.g. Server ${startServerNumber + idx}, 720p, TeraBox)`}
                      aria-label={`Extra link ${idx + 1} label`}
                      className="flex-1 min-w-0 bg-[#0c0d10] border border-white/10 rounded-md px-2.5 py-1.5 text-xs font-medium text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
                    />
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {links.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={disabled || idx === 0}
                          onClick={() => handleMove(idx, -1)}
                          aria-label="Move link up"
                          className="p-1.5 rounded-md text-[#9ea3ae] hover:text-white hover:bg-white/[0.06] cursor-pointer disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={disabled || idx === links.length - 1}
                          onClick={() => handleMove(idx, 1)}
                          aria-label="Move link down"
                          className="p-1.5 rounded-md text-[#9ea3ae] hover:text-white hover:bg-white/[0.06] cursor-pointer disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleRemove(item.id)}
                      aria-label={`Remove ${item.label || `link ${idx + 1}`}`}
                      className="p-1.5 rounded-md text-[#9ea3ae] hover:text-[#e5484d] hover:bg-[#e5484d]/10 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    inputMode="url"
                    disabled={disabled}
                    value={item.url}
                    onChange={(e) => {
                      const cleaned = sanitizeRawWatchInput(e.target.value);
                      const nextParsed = parseWatchUrl(cleaned);
                      handleUpdate(item.id, {
                        url: cleaned,
                        ...(nextParsed.valid && isDirectVideoMime(nextParsed.mimeType)
                          ? { directMime: nextParsed.mimeType! }
                          : {}),
                      });
                    }}
                    placeholder="Paste URL or <iframe> code (Drive, TeraBox, YouTube, MP4, WebM…)"
                    aria-label={`Extra link ${idx + 1} URL`}
                    className="flex-1 min-w-0 bg-[#0c0d10] border border-white/10 rounded-md px-3 py-2 text-xs text-[#f4f5f7] placeholder:text-[#6c727f] focus:outline-none focus:border-[#e5484d]"
                  />
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => void handlePaste(item.id)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-[34px] px-3 py-1.5 text-[11px] font-medium bg-[#1b1e25] hover:bg-[#272b35] border border-white/[0.08] text-[#f4f5f7] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-[#e5484d]" />
                    Paste
                  </button>
                </div>

                <div
                  className={`grid grid-cols-1 ${
                    showDirectMime ? 'sm:grid-cols-2' : ''
                  } gap-2 items-center`}
                >
                  <select
                    disabled={disabled}
                    value={item.mode}
                    onChange={(e) =>
                      handleUpdate(item.id, { mode: e.target.value as PlayModeOverride })
                    }
                    aria-label={`Extra link ${idx + 1} player mode`}
                    className="w-full bg-[#0c0d10] border border-white/10 rounded-md px-2.5 py-1.5 text-[11px] text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
                  >
                    <option value="auto">
                      Auto{parsed?.valid && parsed.label ? ` (${parsed.label})` : ''}
                    </option>
                    <option value="direct">Direct Video Player (Chrome-style)</option>
                    <option value="embed">Embed Web Player (iframe)</option>
                    <option value="redirect">Redirect to Original Page &amp; Player</option>
                  </select>

                  {showDirectMime && (
                    <select
                      disabled={disabled}
                      value={item.directMime}
                      onChange={(e) => handleUpdate(item.id, { directMime: e.target.value })}
                      aria-label={`Extra link ${idx + 1} format`}
                      className="w-full bg-[#0c0d10] border border-white/10 rounded-md px-2.5 py-1.5 text-[11px] text-[#f4f5f7] focus:outline-none focus:border-[#e5484d]"
                    >
                      {DIRECT_MIME_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {parsed && (
                  <p className="text-[11px] leading-snug">
                    {parsed.valid ? (
                      <span className="inline-flex items-center gap-1 text-[#46a758]">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        Detected: <strong className="font-semibold">{parsed.label}</strong>
                      </span>
                    ) : (
                      <span className="text-[#ffd5d6]">{parsed.error}</span>
                    )}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {links.length < MAX_EXTRA_LINKS ? (
        <button
          type="button"
          disabled={disabled}
          onClick={handleAdd}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-dashed border-white/20 text-xs font-medium text-[#f4f5f7] transition-colors cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4 text-[#e5484d]" />
          {links.length === 0 ? 'Add Second Link / Server' : 'Add Another Link'}
        </button>
      ) : (
        <p className="text-[11px] text-[#9ea3ae]">
          Maximum of {MAX_EXTRA_LINKS} additional links reached for this movie.
        </p>
      )}
    </div>
  );
}
