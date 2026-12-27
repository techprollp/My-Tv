import type { MovieRecord } from '../types';

export type WatchLinkKind = 'drive' | 'youtube' | 'vimeo' | 'direct' | 'embed';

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
}

const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|m4v|ogg|ogv)(\?|#|$)/i;
const SAFE_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,128}$/;

export function isExternalLinkId(driveFileId?: string | null): boolean {
  return Boolean(driveFileId && driveFileId.startsWith('ext_'));
}

export function isExternalLinkMovie(movie: Pick<MovieRecord, 'driveFileId' | 'mimeType' | 'driveFolderName'>): boolean {
  return (
    isExternalLinkId(movie.driveFileId) ||
    movie.mimeType === 'video/external-link' ||
    movie.mimeType === 'video/youtube' ||
    movie.mimeType === 'video/vimeo' ||
    movie.mimeType === 'video/google-drive' ||
    movie.driveFolderName === 'Online Link' ||
    movie.driveFolderName === 'Google Drive Link'
  );
}

export function generateExternalMovieFileId(): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `ext_${random}`;
}

export function extractDriveFileIdFromUrl(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (!host.includes('drive.google.com') && !host.includes('docs.google.com')) {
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
  } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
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

export function parseWatchUrl(rawInput: string): ParsedWatchLink {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'Paste an online video or movie watching link.' };
  }

  if (trimmed.length > 600) {
    return { valid: false, error: 'URL must be 600 characters or fewer.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Enter a valid full URL starting with https://' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Only http:// and https:// links are allowed.' };
  }

  const originalUrl = parsed.toString();

  // 1. Google Drive file share / preview link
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

  // 4. Direct video file URL (.mp4, .webm, .m4v, .ogg)
  if (DIRECT_VIDEO_EXT_RE.test(parsed.pathname)) {
    const ext = parsed.pathname.split('.').pop()?.toLowerCase() || 'mp4';
    const mimeType =
      ext === 'webm' ? 'video/webm' : ext === 'ogg' || ext === 'ogv' ? 'video/ogg' : 'video/mp4';
    return {
      valid: true,
      kind: 'direct',
      label: 'Direct Video',
      originalUrl,
      embedUrl: originalUrl,
      mimeType,
    };
  }

  // 5. Generic HTTPS embed / streaming page link
  return {
    valid: true,
    kind: 'embed',
    label: 'Online Embed',
    originalUrl,
    embedUrl: originalUrl,
    mimeType: 'video/external-link',
  };
}

export function isValidSafePosterUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.length > 1200) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function resolveMoviePlayback(movie: MovieRecord): {
  kind: WatchLinkKind;
  playerUrl: string;
  originalUrl: string;
  label: string;
} {
  if (movie.driveWebViewLink && isExternalLinkMovie(movie)) {
    const parsed = parseWatchUrl(movie.driveWebViewLink);
    if (parsed.valid && parsed.kind && parsed.embedUrl && parsed.originalUrl && parsed.label) {
      return {
        kind: parsed.kind,
        playerUrl: parsed.embedUrl,
        originalUrl: parsed.originalUrl,
        label: parsed.label,
      };
    }
  }

  const safeDriveId = encodeURIComponent(movie.driveFileId);
  return {
    kind: 'drive',
    playerUrl: `https://drive.google.com/file/d/${safeDriveId}/preview`,
    originalUrl:
      movie.driveWebViewLink || `https://drive.google.com/file/d/${safeDriveId}/view`,
    label: 'Google Drive',
  };
}
