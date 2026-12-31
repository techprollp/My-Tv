import type { MovieLinkItem, MovieRecord } from '../types';

export type WatchLinkKind =
  | 'drive'
  | 'youtube'
  | 'vimeo'
  | 'terabox'
  | 'direct'
  | 'embed'
  | 'redirect';
export type PlayModeOverride = 'auto' | 'direct' | 'embed' | 'redirect';

export const DIRECT_MIME_OPTIONS = [
  { value: 'video/mp4', label: 'MP4 (video/mp4)' },
  { value: 'video/webm', label: 'WebM (video/webm)' },
  { value: 'video/x-matroska', label: 'MKV (video/x-matroska)' },
  { value: 'video/quicktime', label: 'MOV (video/quicktime)' },
  { value: 'video/ogg', label: 'OGG (video/ogg)' },
] as const;

export interface ParsedWatchLink {
  valid: boolean;
  error?: string;
  kind?: WatchLinkKind;
  label?: string;
  originalUrl?: string;
  embedUrl?: string;
  driveFileId?: string;
  posterUrl?: string;
  mimeType?: string;
  hasMissingMimeParamHint?: boolean;
}

const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|m4v|mkv|mov|ogg|ogv|m3u8)(\?|#|$)/i;
const SAFE_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,128}$/;
const IFRAME_SRC_RE = /<iframe[^>]*\ssrc\s*=\s*["']([^"']+)["']/i;

export function isExternalLinkId(driveFileId?: string | null): boolean {
  return Boolean(driveFileId && driveFileId.startsWith('ext_'));
}

export function isExternalLinkMovie(
  movie: Pick<MovieRecord, 'driveFileId' | 'mimeType' | 'driveFolderName'>
): boolean {
  return (
    isExternalLinkId(movie.driveFileId) ||
    movie.mimeType === 'video/external-link' ||
    movie.mimeType === 'video/redirect' ||
    movie.mimeType === 'video/youtube' ||
    movie.mimeType === 'video/vimeo' ||
    movie.mimeType === 'video/terabox' ||
    movie.mimeType === 'video/google-drive' ||
    movie.mimeType === 'video/upcoming' ||
    movie.driveFolderName === 'Online Link' ||
    movie.driveFolderName === 'TeraBox Link' ||
    movie.driveFolderName === 'Google Drive Link' ||
    movie.driveFolderName === 'Upcoming'
  );
}

export function generateExternalMovieFileId(): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `ext_${random}`;
}

export function sanitizeRawWatchInput(rawInput: string): string {
  const collapsed = rawInput.replace(/[\r\n]+/g, '').trim();
  const iframeMatch = collapsed.match(IFRAME_SRC_RE);
  if (iframeMatch && iframeMatch[1]) {
    return iframeMatch[1].replace(/&amp;/g, '&').trim();
  }
  return collapsed;
}

export function inferMimeFromUrl(url: URL): string | null {
  const mParam =
    url.searchParams.get('m') ||
    url.searchParams.get('mime') ||
    url.searchParams.get('mimeType') ||
    url.searchParams.get('type');
  if (mParam && mParam.toLowerCase().startsWith('video/')) {
    return mParam.toLowerCase();
  }

  const extMatch = url.pathname.match(DIRECT_VIDEO_EXT_RE);
  const ext = extMatch ? extMatch[1].toLowerCase() : null;
  if (!ext) return null;

  switch (ext) {
    case 'webm':
      return 'video/webm';
    case 'mkv':
      return 'video/x-matroska';
    case 'mov':
      return 'video/quicktime';
    case 'ogg':
    case 'ogv':
      return 'video/ogg';
    case 'm3u8':
      return 'application/x-mpegURL';
    case 'm4v':
    case 'mp4':
    default:
      return 'video/mp4';
  }
}

export function appendMimeParamToUrl(rawInput: string, mimeType: string): string {
  const cleaned = sanitizeRawWatchInput(rawInput);
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return cleaned;
    // Split hash fragment so we insert/replace m= cleanly inside the query string
    const hashIndex = cleaned.indexOf('#');
    const baseWithoutHash = hashIndex >= 0 ? cleaned.slice(0, hashIndex) : cleaned;
    const hashPart = hashIndex >= 0 ? cleaned.slice(hashIndex) : '';
    const mRegex = /([?&])m=[^&]*/i;
    if (mRegex.test(baseWithoutHash)) {
      return `${baseWithoutHash.replace(mRegex, `$1m=${mimeType}`)}${hashPart}`;
    }
    const separator = baseWithoutHash.includes('?') ? '&' : '?';
    return `${baseWithoutHash}${separator}m=${mimeType}${hashPart}`;
  } catch {
    return cleaned;
  }
}

export function extractDriveFileIdFromUrl(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (
    !host.includes('drive.google.com') &&
    !host.includes('docs.google.com') &&
    !host.includes('drive.usercontent.google.com')
  ) {
    return null;
  }

  const fileMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch && SAFE_DRIVE_ID_RE.test(fileMatch[1])) {
    return fileMatch[1];
  }

  const idParam = url.searchParams.get('id');
  if (idParam && SAFE_DRIVE_ID_RE.test(idParam)) {
    return idParam;
  }

  return null;
}

export function extractYouTubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  let id: string | null = null;

  if (host === 'youtu.be') {
    id = url.pathname.split('/').filter(Boolean)[0] || null;
  } else if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    if (url.pathname === '/watch') {
      id = url.searchParams.get('v');
    } else {
      const embedMatch = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{6,20})/);
      id = embedMatch ? embedMatch[1] : null;
    }
  }

  return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
}

export function extractVimeoId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'vimeo.com') {
    const match = url.pathname.match(/^\/(\d{6,15})/);
    return match ? match[1] : null;
  }
  if (host === 'player.vimeo.com') {
    const match = url.pathname.match(/^\/video\/(\d{6,15})/);
    return match ? match[1] : null;
  }
  return null;
}

const TERABOX_DOMAINS = [
  'terabox.com',
  '1024terabox.com',
  '1024tera.com',
  'teraboxapp.com',
  'teraboxlink.com',
  'teraboxurl.com',
  'terasharelink.com',
  'terafileshare.com',
  'freeterabox.com',
  '4funbox.com',
  'mirrobox.com',
  'nephobox.com',
  'momerybox.com',
  'tibibox.com',
];

export function isTeraBoxHost(host: string): boolean {
  const clean = host.toLowerCase().replace(/^www\./, '');
  return TERABOX_DOMAINS.some((domain) => clean === domain || clean.endsWith(`.${domain}`));
}

export function extractTeraBoxSurl(url: URL): string | null {
  if (!isTeraBoxHost(url.hostname)) return null;
  const surlParam = url.searchParams.get('surl');
  if (surlParam && /^[a-zA-Z0-9_-]{4,64}$/.test(surlParam)) {
    return surlParam;
  }
  const pathMatch = url.pathname.match(/\/s\/([a-zA-Z0-9_-]{4,64})/);
  if (pathMatch && pathMatch[1]) {
    return pathMatch[1];
  }
  const shareMatch = url.pathname.match(/\/sharing\/(?:link|embed)\/([a-zA-Z0-9_-]{4,64})/);
  if (shareMatch && shareMatch[1]) {
    return shareMatch[1];
  }
  return null;
}

export function buildTeraBoxEmbedUrl(surl: string): string {
  // TeraBox embed player strips a leading '1' from /s/1XXXX codes when passing ?surl=
  const normalized = surl.startsWith('1') && surl.length > 6 ? surl.slice(1) : surl;
  return `https://www.terabox.com/sharing/embed?surl=${encodeURIComponent(
    normalized
  )}&resolution=1080&autoplay=false&mute=false`;
}

export function parseWatchUrl(rawInput: string): ParsedWatchLink {
  const cleaned = sanitizeRawWatchInput(rawInput);
  if (!cleaned) {
    return { valid: false, error: 'Paste an online video or movie watching link.' };
  }

  if (cleaned.length > 50000) {
    return { valid: false, error: 'URL exceeds the maximum safe storage length (50,000 characters).' };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return {
      valid: false,
      error: 'Enter a valid full URL starting with https:// (or paste an <iframe> embed code).',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Only http:// and https:// links are allowed.' };
  }

  // Keep exact user-pasted URL so signed tokens / query parameters (like ?m=...) are never altered
  const originalUrl = cleaned;

  // 1. Google Drive file share / preview / uc / usercontent link
  const driveId = extractDriveFileIdFromUrl(parsed);
  if (driveId) {
    return {
      valid: true,
      kind: 'drive',
      label: 'Google Drive',
      originalUrl,
      embedUrl: `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/preview`,
      driveFileId: driveId,
      posterUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w960`,
      mimeType: 'video/google-drive',
    };
  }

  // 2. YouTube watch / share / shorts / embed link
  const ytId = extractYouTubeId(parsed);
  if (ytId) {
    return {
      valid: true,
      kind: 'youtube',
      label: 'YouTube',
      originalUrl,
      embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?rel=0`,
      posterUrl: `https://i.ytimg.com/vi/${encodeURIComponent(ytId)}/hqdefault.jpg`,
      mimeType: 'video/youtube',
    };
  }

  // 3. Vimeo link
  const vimeoId = extractVimeoId(parsed);
  if (vimeoId) {
    return {
      valid: true,
      kind: 'vimeo',
      label: 'Vimeo',
      originalUrl,
      embedUrl: `https://player.vimeo.com/video/${encodeURIComponent(vimeoId)}`,
      mimeType: 'video/vimeo',
    };
  }

  // 3.5. TeraBox share / embed link
  if (isTeraBoxHost(parsed.hostname)) {
    const surl = extractTeraBoxSurl(parsed);
    return {
      valid: true,
      kind: 'terabox',
      label: 'TeraBox',
      originalUrl,
      embedUrl: surl ? buildTeraBoxEmbedUrl(surl) : originalUrl,
      mimeType: 'video/terabox',
    };
  }

  // 4. Direct video file URL ONLY when the pathname itself ends in a video extension
  //    (Avoids misclassifying web player pages like /player?url=...&m=video/mp4 as raw <video> tags)
  const inferredMime = inferMimeFromUrl(parsed);
  const pathHasVideoExt = DIRECT_VIDEO_EXT_RE.test(parsed.pathname);
  if (pathHasVideoExt && inferredMime) {
    return {
      valid: true,
      kind: 'direct',
      label: inferredMime === 'video/x-matroska' ? 'Direct MKV Video' : 'Direct Video',
      originalUrl,
      embedUrl: originalUrl,
      mimeType: inferredMime,
    };
  }

  // 5. Generic HTTPS embed / streaming page link
  const hasMissingMimeParamHint =
    !parsed.searchParams.has('m') &&
    (parsed.pathname.toLowerCase().includes('player') ||
      parsed.pathname.toLowerCase().includes('watch') ||
      parsed.pathname.toLowerCase().includes('stream') ||
      parsed.pathname.toLowerCase().includes('video'));

  return {
    valid: true,
    kind: 'embed',
    label: 'Online Embed',
    originalUrl,
    embedUrl: originalUrl,
    mimeType: 'video/external-link',
    hasMissingMimeParamHint,
  };
}

export function isValidSafePosterUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.replace(/[\r\n]+/g, '').trim();
  if (!trimmed) return true;
  if (trimmed.length > 10000) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface ResolvedPlayback {
  kind: WatchLinkKind;
  playerUrl: string;
  originalUrl: string;
  label: string;
  mimeType: string;
  driveFileId?: string;
}

export function isDirectVideoMime(mime?: string | null): boolean {
  if (!mime) return false;
  const lower = mime.toLowerCase();
  return (
    lower.startsWith('video/') &&
    lower !== 'video/external-link' &&
    lower !== 'video/redirect' &&
    lower !== 'video/google-drive' &&
    lower !== 'video/terabox' &&
    lower !== 'video/youtube' &&
    lower !== 'video/vimeo' &&
    lower !== 'video/upcoming'
  );
}

export function resolveMimeForMode(
  parsed: ParsedWatchLink,
  mode: PlayModeOverride,
  fallbackDirectMime = 'video/mp4'
): string {
  if (mode === 'redirect') return 'video/redirect';
  if (mode === 'embed') {
    if (
      parsed.kind === 'drive' ||
      parsed.kind === 'youtube' ||
      parsed.kind === 'vimeo' ||
      parsed.kind === 'terabox'
    ) {
      return parsed.mimeType || 'video/external-link';
    }
    return 'video/external-link';
  }
  if (mode === 'direct') {
    return isDirectVideoMime(parsed.mimeType) ? parsed.mimeType! : fallbackDirectMime;
  }
  return parsed.mimeType || 'video/external-link';
}

export function getModeFromMime(mime?: string | null): PlayModeOverride {
  const lower = (mime || '').toLowerCase();
  if (lower === 'video/redirect') return 'redirect';
  if (lower === 'video/external-link') return 'embed';
  if (isDirectVideoMime(lower)) return 'direct';
  return 'auto';
}

export function resolveLinkEntry(item: MovieLinkItem): ResolvedPlayback | null {
  const parsed = parseWatchUrl(item.url);
  if (!parsed.valid || !parsed.kind || !parsed.embedUrl || !parsed.originalUrl || !parsed.label) {
    return null;
  }
  const savedMime = (item.mimeType || '').toLowerCase();

  if (savedMime === 'video/redirect') {
    return {
      kind: 'redirect',
      playerUrl: parsed.embedUrl,
      originalUrl: parsed.originalUrl,
      label: parsed.label,
      mimeType: savedMime,
      driveFileId: parsed.driveFileId,
    };
  }

  if (
    isDirectVideoMime(savedMime) &&
    parsed.kind !== 'drive' &&
    parsed.kind !== 'youtube' &&
    parsed.kind !== 'vimeo'
  ) {
    return {
      kind: 'direct',
      playerUrl: parsed.originalUrl,
      originalUrl: parsed.originalUrl,
      label: parsed.kind === 'terabox' ? 'TeraBox Direct' : 'Direct Video',
      mimeType: savedMime,
      driveFileId: parsed.driveFileId,
    };
  }

  if (savedMime === 'video/external-link' && parsed.kind === 'direct') {
    return {
      kind: 'embed',
      playerUrl: parsed.originalUrl,
      originalUrl: parsed.originalUrl,
      label: 'Online Embed',
      mimeType: savedMime,
    };
  }

  return {
    kind: parsed.kind,
    playerUrl: parsed.embedUrl,
    originalUrl: parsed.originalUrl,
    label: parsed.label,
    mimeType: parsed.mimeType || savedMime || 'video/mp4',
    driveFileId: parsed.driveFileId,
  };
}

export function resolveMoviePlayback(movie: MovieRecord): ResolvedPlayback {
  if (movie.driveWebViewLink && isExternalLinkMovie(movie)) {
    const resolved = resolveLinkEntry({
      label: movie.title,
      url: movie.driveWebViewLink,
      mimeType: movie.mimeType,
    });
    if (resolved) return resolved;
  }

  const safeDriveId = encodeURIComponent(movie.driveFileId);
  return {
    kind: 'drive',
    playerUrl: `https://drive.google.com/file/d/${safeDriveId}/preview`,
    originalUrl:
      movie.driveWebViewLink || `https://drive.google.com/file/d/${safeDriveId}/view`,
    label: 'Google Drive',
    mimeType: 'video/google-drive',
    driveFileId: movie.driveFileId,
  };
}
