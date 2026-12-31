import {
  DEFAULT_LIBRARY_FOLDER_NAME,
  type DriveFolderItem,
  type DriveQuotaInfo,
  type DriveVideoItem,
  type VideoQualityTier,
} from '../types';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

export class DriveAuthError extends Error {
  constructor(message = 'Your Google Drive session has expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

async function driveFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let message = `Google Drive request failed (${res.status})`;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string } };
      if (parsed?.error?.message) {
        message = parsed.error.message;
      }
    } catch {
      if (errText) message = errText.slice(0, 200);
    }
    throw new Error(message);
  }
  return res;
}

function escapeQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function getStorageQuota(token: string): Promise<DriveQuotaInfo> {
  const res = await driveFetch(
    `${DRIVE_API_BASE}/about?fields=storageQuota`,
    token
  );
  const data = (await res.json()) as {
    storageQuota?: {
      limit?: string;
      usage?: string;
      usageInDrive?: string;
      usageInDriveTrash?: string;
    };
  };
  const q = data.storageQuota ?? {};
  return {
    limitBytes: q.limit ? Number(q.limit) : null,
    usageBytes: Number(q.usage ?? 0),
    usageInDriveBytes: Number(q.usageInDrive ?? 0),
    usageInDriveTrashBytes: Number(q.usageInDriveTrash ?? 0),
  };
}

export async function listDriveFolders(
  token: string,
  parentId = 'root',
  searchQuery = ''
): Promise<DriveFolderItem[]> {
  const clauses = [
    "mimeType = 'application/vnd.google-apps.folder'",
    'trashed = false',
  ];
  if (searchQuery.trim()) {
    clauses.push(`name contains '${escapeQueryValue(searchQuery.trim())}'`);
  } else if (parentId) {
    clauses.push(`'${escapeQueryValue(parentId)}' in parents`);
  }
  const q = encodeURIComponent(clauses.join(' and '));
  const fields = encodeURIComponent('files(id,name,parents,modifiedTime,webViewLink)');
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&fields=${fields}&orderBy=name&pageSize=100`,
    token
  );
  const data = (await res.json()) as { files?: DriveFolderItem[] };
  return data.files ?? [];
}

export async function createDriveFolder(
  token: string,
  name: string,
  parentId = 'root'
): Promise<DriveFolderItem> {
  const metadata: { name: string; mimeType: string; parents?: string[] } = {
    name: name.trim(),
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId && parentId !== 'root') {
    metadata.parents = [parentId];
  }
  const res = await driveFetch(`${DRIVE_API_BASE}/files?fields=id,name,parents,modifiedTime,webViewLink`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  });
  return (await res.json()) as DriveFolderItem;
}

const VIDEO_EXTENSION_REGEX = /\.(mp4|mov|webm|mkv|m4v|avi|ogv|ogg|ts|m2ts|flv|wmv)$/i;

export function normalizeVideoMimeType(file: File): string {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.mp4') || lowerName.endsWith('.m4v')) return 'video/mp4';
  if (lowerName.endsWith('.mkv')) return 'video/x-matroska';
  if (lowerName.endsWith('.webm')) return 'video/webm';
  if (lowerName.endsWith('.mov')) return 'video/quicktime';
  if (lowerName.endsWith('.avi')) return 'video/x-msvideo';
  if (lowerName.endsWith('.ogv') || lowerName.endsWith('.ogg')) return 'video/ogg';
  if (lowerName.endsWith('.ts') || lowerName.endsWith('.m2ts')) return 'video/mp2t';
  if (lowerName.endsWith('.flv')) return 'video/x-flv';
  if (lowerName.endsWith('.wmv')) return 'video/x-ms-wmv';
  if (file.type && file.type.startsWith('video/')) return file.type;
  return 'video/mp4';
}

export async function findDriveFoldersByName(
  token: string,
  folderName: string
): Promise<DriveFolderItem[]> {
  const target = folderName.trim();
  if (!target) return [];
  const safeName = escapeQueryValue(target);
  const q = encodeURIComponent(
    `mimeType = 'application/vnd.google-apps.folder' and name contains '${safeName}' and trashed = false`
  );
  const fields = encodeURIComponent('files(id,name,parents,modifiedTime,webViewLink)');
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&fields=${fields}&orderBy=modifiedTime%20desc&pageSize=25`,
    token
  );
  const data = (await res.json()) as { files?: DriveFolderItem[] };
  const list = data.files ?? [];
  const targetLower = target.toLowerCase();
  return list.sort((a, b) => {
    const aExact = a.name.toLowerCase() === targetLower ? 1 : 0;
    const bExact = b.name.toLowerCase() === targetLower ? 1 : 0;
    return bExact - aExact;
  });
}

export async function listVideoFilesInFolder(
  token: string,
  folderId: string
): Promise<DriveVideoItem[]> {
  const extClauses = ['.mp4', '.mkv', '.mov', '.webm', '.m4v', '.avi', '.ogv', '.ts']
    .map((ext) => `name contains '${ext}'`)
    .join(' or ');
  const clauses = [`(mimeType contains 'video/' or ${extClauses})`, 'trashed = false'];
  if (folderId && folderId !== 'all') {
    clauses.push(`'${escapeQueryValue(folderId)}' in parents`);
  }
  const q = encodeURIComponent(clauses.join(' and '));
  const fields = encodeURIComponent(
    'files(id,name,mimeType,size,createdTime,modifiedTime,webViewLink,thumbnailLink,parents,videoMediaMetadata)'
  );
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&fields=${fields}&orderBy=modifiedTime%20desc&pageSize=200`,
    token
  );
  const data = (await res.json()) as {
    files?: Array<Omit<DriveVideoItem, 'size'> & { size?: string }>;
  };
  return (data.files ?? [])
    .filter(
      (f) =>
        f.mimeType?.startsWith('video/') ||
        (f.name && VIDEO_EXTENSION_REGEX.test(f.name))
    )
    .map((f) => ({
      ...f,
      mimeType:
        f.mimeType && f.mimeType.startsWith('video/')
          ? f.mimeType
          : normalizeVideoMimeType({ name: f.name, type: f.mimeType } as File),
      size: Number(f.size ?? 0),
    }));
}

export async function getDriveFileMetadata(
  token: string,
  fileId: string
): Promise<DriveVideoItem> {
  const fields = encodeURIComponent(
    'id,name,mimeType,size,createdTime,modifiedTime,webViewLink,thumbnailLink,parents,videoMediaMetadata'
  );
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=${fields}`,
    token
  );
  const raw = (await res.json()) as Omit<DriveVideoItem, 'size'> & { size?: string };
  return { ...raw, size: Number(raw.size ?? 0) };
}

export interface UploadProgressInfo {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec: number;
  etaSeconds: number;
  chunkIndex?: number;
  totalChunks?: number;
  retryingAttempt?: number;
  maxRetries?: number;
  statusMessage?: string;
}

export interface UploadedDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  webViewLink?: string;
  thumbnailLink?: string;
}

export class ResumableUploadError extends Error {
  sessionUrl: string | null;
  uploadedBytes: number;
  constructor(message: string, sessionUrl: string | null, uploadedBytes: number) {
    super(message);
    this.name = 'ResumableUploadError';
    this.sessionUrl = sessionUrl;
    this.uploadedBytes = uploadedBytes;
  }
}

export class UploadPausedError extends Error {
  sessionUrl: string;
  uploadedBytes: number;
  constructor(sessionUrl: string, uploadedBytes: number) {
    super('Upload paused');
    this.name = 'UploadPausedError';
    this.sessionUrl = sessionUrl;
    this.uploadedBytes = uploadedBytes;
  }
}

const DRIVE_CHUNK_ALIGNMENT = 256 * 1024; // 256 KiB required by Google Drive API
const MAX_CHUNK_RETRIES = 6;

function chooseChunkSize(fileSize: number): number {
  if (fileSize <= 25 * 1024 * 1024) return 4 * 1024 * 1024; // 4 MiB
  if (fileSize <= 500 * 1024 * 1024) return 8 * 1024 * 1024; // 8 MiB
  return 16 * 1024 * 1024; // 16 MiB for large movies (500 MB – multi-GB)
}

function parseCommittedOffsetFromRange(rangeHeader: string | null): number | null {
  if (!rangeHeader) return null;
  const match = /bytes=\d+-(\d+)/i.exec(rangeHeader);
  if (!match) return null;
  const endByte = Number(match[1]);
  return Number.isFinite(endByte) && endByte >= 0 ? endByte + 1 : null;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseUploadedJson(
  responseText: string,
  fallbackName: string,
  fallbackMime: string,
  fallbackSize: number
): UploadedDriveFile {
  const parsed = JSON.parse(responseText) as {
    id: string;
    name?: string;
    mimeType?: string;
    size?: string;
    webViewLink?: string;
    thumbnailLink?: string;
  };
  return {
    id: parsed.id,
    name: parsed.name || fallbackName,
    mimeType: parsed.mimeType || fallbackMime,
    size: Number(parsed.size ?? fallbackSize),
    webViewLink: parsed.webViewLink,
    thumbnailLink: parsed.thumbnailLink,
  };
}

interface ChunkResponse {
  done: boolean;
  file?: UploadedDriveFile;
  nextOffset?: number;
  status: number;
  retryable: boolean;
  sessionExpired?: boolean;
  errorMessage?: string;
}

function queryResumableOffset(
  uploadUrl: string,
  totalSize: number,
  fileName: string,
  mimeType: string,
  signal?: AbortSignal
): Promise<{ done: boolean; file?: UploadedDriveFile; offset: number | null; sessionExpired?: boolean }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Range', `bytes */${totalSize}`);

    const onAbort = () => {
      xhr.abort();
      resolve({ done: false, offset: null });
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      if (xhr.status === 200 || xhr.status === 201) {
        try {
          resolve({
            done: true,
            file: parseUploadedJson(xhr.responseText, fileName, mimeType, totalSize),
            offset: totalSize,
          });
          return;
        } catch {
          resolve({ done: false, offset: null });
          return;
        }
      }
      if (xhr.status === 308) {
        const committed = parseCommittedOffsetFromRange(xhr.getResponseHeader('Range'));
        resolve({ done: false, offset: committed ?? 0 });
        return;
      }
      if (xhr.status === 404 || xhr.status === 410) {
        resolve({ done: false, offset: null, sessionExpired: true });
        return;
      }
      resolve({ done: false, offset: null });
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve({ done: false, offset: null });
    };
    xhr.onabort = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve({ done: false, offset: null });
    };
    xhr.send();
  });
}

function sendChunkPut(
  uploadUrl: string,
  chunk: Blob,
  start: number,
  end: number,
  totalSize: number,
  mimeType: string,
  fileName: string,
  signal: AbortSignal | undefined,
  onChunkProgress: (loadedInChunk: number) => void
): Promise<ChunkResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.setRequestHeader('Content-Range', `bytes ${start}-${end - 1}/${totalSize}`);

    const handleAbort = () => {
      xhr.abort();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };
    if (signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'));
      return;
    }
    signal?.addEventListener('abort', handleAbort, { once: true });

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onChunkProgress(event.loaded);
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', handleAbort);
      if (xhr.status === 200 || xhr.status === 201) {
        try {
          resolve({
            done: true,
            file: parseUploadedJson(xhr.responseText, fileName, mimeType, totalSize),
            status: xhr.status,
            retryable: false,
          });
        } catch {
          resolve({
            done: false,
            status: xhr.status,
            retryable: false,
            errorMessage: 'Upload succeeded, but Google Drive returned an unexpected response.',
          });
        }
        return;
      }

      if (xhr.status === 308) {
        const committed = parseCommittedOffsetFromRange(xhr.getResponseHeader('Range'));
        resolve({
          done: false,
          nextOffset: committed ?? end,
          status: 308,
          retryable: false,
        });
        return;
      }

      if (xhr.status === 401) {
        reject(new DriveAuthError());
        return;
      }

      if (xhr.status === 404 || xhr.status === 410) {
        resolve({
          done: false,
          status: xhr.status,
          retryable: false,
          sessionExpired: true,
          errorMessage: 'Upload session expired on Google Drive. Please restart this upload.',
        });
        return;
      }

      const retryable = xhr.status === 429 || xhr.status >= 500 || xhr.status === 0;
      let errMsg = `Drive upload failed with status ${xhr.status}`;
      try {
        const parsed = JSON.parse(xhr.responseText) as { error?: { message?: string } };
        if (parsed?.error?.message) errMsg = parsed.error.message;
      } catch {
        // ignore parse error
      }
      resolve({
        done: false,
        status: xhr.status,
        retryable,
        errorMessage: errMsg,
      });
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', handleAbort);
      resolve({
        done: false,
        status: 0,
        retryable: true,
        errorMessage: 'Network error during Google Drive upload.',
      });
    };

    xhr.onabort = () => {
      signal?.removeEventListener('abort', handleAbort);
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };

    xhr.send(chunk);
  });
}

export async function uploadFileResumable(
  token: string,
  file: File,
  options: {
    name?: string;
    folderId?: string;
    description?: string;
    resumeSessionUrl?: string | null;
    isPaused?: () => boolean;
    signal?: AbortSignal;
    onSessionCreated?: (sessionUrl: string) => void;
    onProgress?: (progress: UploadProgressInfo) => void;
  }
): Promise<UploadedDriveFile> {
  if (!file || file.size <= 0) {
    throw new Error('Selected video file is empty or unreadable.');
  }

  const fileName = (options.name || file.name).trim();
  const mimeType = normalizeVideoMimeType(file);
  const rawChunkSize = chooseChunkSize(file.size);
  const chunkSize = Math.max(
    DRIVE_CHUNK_ALIGNMENT,
    Math.floor(rawChunkSize / DRIVE_CHUNK_ALIGNMENT) * DRIVE_CHUNK_ALIGNMENT
  );
  const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));

  let uploadUrl = options.resumeSessionUrl || null;
  let offset = 0;

  // If resuming an existing session URI, query Google Drive for the exact committed offset first
  if (uploadUrl) {
    options.onProgress?.({
      loadedBytes: 0,
      totalBytes: file.size,
      percent: 0,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      chunkIndex: 1,
      totalChunks,
      statusMessage: 'Checking previous upload progress…',
    });
    const probe = await queryResumableOffset(uploadUrl, file.size, fileName, mimeType, options.signal);
    if (probe.done && probe.file) {
      options.onProgress?.({
        loadedBytes: file.size,
        totalBytes: file.size,
        percent: 100,
        speedBytesPerSec: 0,
        etaSeconds: 0,
        chunkIndex: totalChunks,
        totalChunks,
      });
      return probe.file;
    }
    if (probe.sessionExpired || probe.offset === null) {
      uploadUrl = null;
      offset = 0;
    } else {
      offset = Math.min(Math.max(0, probe.offset), file.size);
    }
  }

  // Step 1: Initiate a fresh resumable upload session when needed
  if (!uploadUrl) {
    const metadata: {
      name: string;
      mimeType: string;
      description?: string;
      parents?: string[];
    } = {
      name: fileName,
      mimeType,
    };
    if (options.description) {
      metadata.description = options.description.slice(0, 1000);
    }
    if (options.folderId && options.folderId !== 'root') {
      metadata.parents = [options.folderId];
    }

    let initRes: Response;
    try {
      initRes = await fetch(
        `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink,thumbnailLink`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': mimeType,
            'X-Upload-Content-Length': String(file.size),
          },
          body: JSON.stringify(metadata),
          signal: options.signal,
        }
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      throw new Error(
        'Could not connect to Google Drive to start the upload. Check your internet connection, VPN, or ad-blocker and try again.'
      );
    }

    if (initRes.status === 401) {
      throw new DriveAuthError();
    }
    if (!initRes.ok) {
      const errText = await initRes.text().catch(() => '');
      let message = `Failed to start Drive upload (${initRes.status})`;
      try {
        const parsed = JSON.parse(errText) as { error?: { message?: string } };
        if (parsed?.error?.message) message = parsed.error.message;
      } catch {
        if (errText) message = errText.slice(0, 220);
      }
      throw new Error(message);
    }

    uploadUrl = initRes.headers.get('Location');
    if (!uploadUrl) {
      throw new Error('Google Drive did not return a resumable upload session URL.');
    }
    options.onSessionCreated?.(uploadUrl);
  }

  // Step 2: Stream file in aligned resumable chunks with EMA speed smoothing, pause, & auto-retry
  let emaSpeed = 0;
  let lastSampleTime = Date.now();
  let lastSampleBytes = offset;

  const emitProgress = (loadedBytes: number, extra?: Partial<UploadProgressInfo>) => {
    if (!options.onProgress) return;
    const now = Date.now();
    const dt = (now - lastSampleTime) / 1000;
    if (dt >= 0.35 || loadedBytes >= file.size) {
      const instSpeed = dt > 0 ? Math.max(0, (loadedBytes - lastSampleBytes) / dt) : 0;
      if (instSpeed > 0) {
        emaSpeed = emaSpeed === 0 ? instSpeed : emaSpeed * 0.7 + instSpeed * 0.3;
      }
      lastSampleTime = now;
      lastSampleBytes = loadedBytes;
    }
    const clampedLoaded = Math.min(file.size, Math.max(0, loadedBytes));
    const remaining = Math.max(0, file.size - clampedLoaded);
    const chunkIndex = Math.min(totalChunks, Math.floor(clampedLoaded / chunkSize) + 1);
    options.onProgress({
      loadedBytes: clampedLoaded,
      totalBytes: file.size,
      percent: Math.min(100, Math.round((clampedLoaded / file.size) * 100)),
      speedBytesPerSec: emaSpeed,
      etaSeconds: emaSpeed > 0 ? remaining / emaSpeed : 0,
      chunkIndex,
      totalChunks,
      ...extra,
    });
  };

  emitProgress(offset, {
    statusMessage: offset > 0 ? `Resuming at ${Math.round((offset / file.size) * 100)}%…` : undefined,
  });

  while (offset < file.size) {
    if (options.signal?.aborted) {
      throw new DOMException('Upload cancelled', 'AbortError');
    }
    if (options.isPaused?.()) {
      throw new UploadPausedError(uploadUrl, offset);
    }

    const end = Math.min(file.size, offset + chunkSize);
    const chunk = file.slice(offset, end);
    let retries = 0;
    let chunkSucceeded = false;

    while (!chunkSucceeded) {
      if (options.signal?.aborted) {
        throw new DOMException('Upload cancelled', 'AbortError');
      }
      if (options.isPaused?.()) {
        throw new UploadPausedError(uploadUrl, offset);
      }

      const result = await sendChunkPut(
        uploadUrl,
        chunk,
        offset,
        end,
        file.size,
        mimeType,
        fileName,
        options.signal,
        (loadedInChunk) => {
          emitProgress(offset + loadedInChunk);
        }
      );

      if (result.done && result.file) {
        emitProgress(file.size, { statusMessage: undefined });
        return result.file;
      }

      if (result.status === 308 && result.nextOffset !== undefined) {
        offset = result.nextOffset;
        emitProgress(offset, { retryingAttempt: undefined, statusMessage: undefined });
        chunkSucceeded = true;
        break;
      }

      if (result.sessionExpired) {
        throw new ResumableUploadError(
          result.errorMessage || 'Upload session expired. Please retry.',
          null,
          0
        );
      }

      if (!result.retryable || retries >= MAX_CHUNK_RETRIES) {
        const hint =
          result.status === 0
            ? 'Network connection interrupted while uploading to Google Drive. Click Resume to continue from where it stopped.'
            : result.errorMessage || `Drive upload failed with status ${result.status}.`;
        throw new ResumableUploadError(hint, uploadUrl, offset);
      }

      retries += 1;
      const delayMs = Math.min(20000, 1000 * Math.pow(2, retries - 1));
      emitProgress(offset, {
        retryingAttempt: retries,
        maxRetries: MAX_CHUNK_RETRIES,
        statusMessage: `Connection unstable — retrying (${retries}/${MAX_CHUNK_RETRIES})…`,
      });

      await sleepWithAbort(delayMs, options.signal);

      // Probe Drive's exact committed byte offset before re-sending
      const probe = await queryResumableOffset(uploadUrl, file.size, fileName, mimeType, options.signal);
      if (probe.done && probe.file) {
        emitProgress(file.size, { statusMessage: undefined });
        return probe.file;
      }
      if (probe.sessionExpired) {
        throw new ResumableUploadError(
          'Upload session expired on Google Drive. Please restart this upload.',
          null,
          0
        );
      }
      if (probe.offset !== null && probe.offset > offset) {
        offset = probe.offset;
        emitProgress(offset, { retryingAttempt: undefined, statusMessage: undefined });
        chunkSucceeded = true;
        break;
      }
    }
  }

  throw new ResumableUploadError('Upload ended unexpectedly before finishing.', uploadUrl, offset);
}

export async function uploadPosterToDrive(
  token: string,
  blob: Blob,
  fileName: string,
  folderId?: string
): Promise<{ id: string; thumbnailLink?: string }> {
  const metadata: { name: string; mimeType: string; parents?: string[] } = {
    name: fileName,
    mimeType: blob.type || 'image/jpeg',
  };
  if (folderId && folderId !== 'root') {
    metadata.parents = [folderId];
  }

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, fileName);

  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,thumbnailLink`,
    token,
    {
      method: 'POST',
      body: form,
    }
  );
  return (await res.json()) as { id: string; thumbnailLink?: string };
}

export async function fetchDriveMediaBlobUrl(
  token: string,
  fileId: string,
  options?: {
    signal?: AbortSignal;
    onProgress?: (loadedBytes: number, totalBytes: number) => void;
  }
): Promise<string> {
  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: options?.signal,
    }
  );
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    throw new Error(`Unable to stream video from Google Drive (${res.status})`);
  }

  const contentLength = Number(res.headers.get('Content-Length') ?? 0);
  const contentType = res.headers.get('Content-Type') || 'video/mp4';

  if (!res.body || !options?.onProgress) {
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      options.onProgress(loaded, contentLength);
    }
  }

  const blob = new Blob(chunks as BlobPart[], { type: contentType });
  return URL.createObjectURL(blob);
}

const posterBlobCache = new Map<string, string>();
const nonImageFileIds = new Set<string>();

export function evictPosterBlobCache(fileId: string): void {
  const existing = posterBlobCache.get(fileId);
  if (existing) {
    URL.revokeObjectURL(existing);
    posterBlobCache.delete(fileId);
  }
  nonImageFileIds.delete(fileId);
}

export async function fetchDriveImageBlobUrl(
  token: string,
  fileId: string
): Promise<string> {
  const cached = posterBlobCache.get(fileId);
  if (cached) return cached;

  // Never download video files via ?alt=media just to show a thumbnail
  if (nonImageFileIds.has(fileId)) {
    throw new Error('File is not an image');
  }

  const controller = new AbortController();
  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }
  );
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    throw new Error(`Google Drive image fetch failed (${res.status})`);
  }

  const contentType = (res.headers.get('Content-Type') || '').toLowerCase();
  if (contentType && !contentType.startsWith('image/')) {
    controller.abort();
    nonImageFileIds.add(fileId);
    throw new Error('Drive file is not an image thumbnail');
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  posterBlobCache.set(fileId, url);
  return url;
}

export async function fetchDriveVideoThumbnailUrl(
  token: string,
  fileId: string
): Promise<string | null> {
  const cached = posterBlobCache.get(`thumb:${fileId}`);
  if (cached) return cached;
  try {
    const res = await driveFetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=thumbnailLink`,
      token
    );
    const data = (await res.json()) as { thumbnailLink?: string };
    if (data.thumbnailLink) {
      posterBlobCache.set(`thumb:${fileId}`, data.thumbnailLink);
      return data.thumbnailLink;
    }
    return null;
  } catch {
    return null;
  }
}

export async function moveDriveFile(
  token: string,
  fileId: string,
  newParentId: string,
  oldParentId?: string
): Promise<void> {
  const params = new URLSearchParams();
  params.set('addParents', newParentId);
  if (oldParentId && oldParentId !== newParentId && oldParentId !== 'root') {
    params.set('removeParents', oldParentId);
  }
  await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?${params.toString()}`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }
  );
}

export async function renameDriveFile(
  token: string,
  fileId: string,
  newName: string
): Promise<void> {
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName.trim() }),
  });
}

export async function trashDriveFile(token: string, fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
}

export async function deleteDriveFilePermanently(token: string, fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, token, {
    method: 'DELETE',
  });
}

export interface LocalVideoMetadata {
  durationSeconds: number;
  width: number;
  height: number;
  posterBlob: Blob | null;
  posterPreviewUrl: string | null;
}

export function extractLocalVideoMetadata(file: File): Promise<LocalVideoMetadata> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let finished = false;
    const cleanup = (result: LocalVideoMetadata) => {
      if (finished) return;
      finished = true;
      URL.revokeObjectURL(objectUrl);
      video.src = '';
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      cleanup({ durationSeconds: 0, width: 0, height: 0, posterBlob: null, posterPreviewUrl: null });
    }, 6000);

    video.onloadedmetadata = () => {
      const durationSeconds = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;

      if (durationSeconds > 1) {
        video.currentTime = Math.min(durationSeconds * 0.15, 12);
      } else {
        window.clearTimeout(timer);
        cleanup({ durationSeconds, width, height, posterBlob: null, posterPreviewUrl: null });
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timer);
      const durationSeconds = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      try {
        const canvas = document.createElement('canvas');
        const targetW = Math.min(width || 640, 720);
        const ratio = width > 0 ? height / width : 9 / 16;
        canvas.width = targetW;
        canvas.height = Math.max(1, Math.round(targetW * ratio));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup({ durationSeconds, width, height, posterBlob: null, posterPreviewUrl: null });
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            cleanup({
              durationSeconds,
              width,
              height,
              posterBlob: blob,
              posterPreviewUrl: blob ? URL.createObjectURL(blob) : null,
            });
          },
          'image/jpeg',
          0.84
        );
      } catch {
        cleanup({ durationSeconds, width, height, posterBlob: null, posterPreviewUrl: null });
      }
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup({ durationSeconds: 0, width: 0, height: 0, posterBlob: null, posterPreviewUrl: null });
    };

    video.src = objectUrl;
  });
}

export async function ensureDedicatedLibraryFolder(
  token: string,
  folderName: string = DEFAULT_LIBRARY_FOLDER_NAME
): Promise<DriveFolderItem> {
  const target = folderName.trim();
  const matches = await findDriveFoldersByName(token, target);
  const exact = matches.find((f) => f.name.toLowerCase() === target.toLowerCase());
  if (exact) {
    return exact;
  }
  return createDriveFolder(token, target, 'root');
}

export async function setDriveFilePublicReadable(
  token: string,
  fileId: string
): Promise<void> {
  await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/permissions`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    }
  );
}

export async function removeDriveFilePublicAccess(
  token: string,
  fileId: string
): Promise<void> {
  try {
    await driveFetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/permissions/anyoneWithLink`,
      token,
      { method: 'DELETE' }
    );
  } catch {
    // Permission may not exist
  }
}

export function getPublicDriveThumbnailUrl(fileId: string, width = 800): string {
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w${width}`;
}

export function inferQualityTierFromDimensions(
  width?: number,
  height?: number
): VideoQualityTier {
  const h = height || 0;
  const w = width || 0;
  const maxDim = Math.max(w, h);
  if (h >= 2000 || w >= 3600) return '4K';
  if (h >= 1300 || w >= 2400) return '2K';
  if (h >= 960 || w >= 1800) return '1080p';
  if (h >= 640 || w >= 1200) return '720p';
  if (h >= 420 || maxDim >= 800) return '480p';
  if (h > 0) return '360p';
  return 'Original';
}

