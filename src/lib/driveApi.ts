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

export async function listVideoFilesInFolder(
  token: string,
  folderId: string
): Promise<DriveVideoItem[]> {
  const clauses = ["mimeType contains 'video/'", 'trashed = false'];
  if (folderId && folderId !== 'all') {
    clauses.push(`'${escapeQueryValue(folderId)}' in parents`);
  }
  const q = encodeURIComponent(clauses.join(' and '));
  const fields = encodeURIComponent(
    'files(id,name,mimeType,size,createdTime,modifiedTime,webViewLink,thumbnailLink,parents,videoMediaMetadata)'
  );
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&fields=${fields}&orderBy=modifiedTime%20desc&pageSize=100`,
    token
  );
  const data = (await res.json()) as {
    files?: Array<Omit<DriveVideoItem, 'size'> & { size?: string }>;
  };
  return (data.files ?? []).map((f) => ({
    ...f,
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
}

export interface UploadedDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  webViewLink?: string;
  thumbnailLink?: string;
}

export async function uploadFileResumable(
  token: string,
  file: File,
  options: {
    name?: string;
    folderId?: string;
    description?: string;
    signal?: AbortSignal;
    onProgress?: (progress: UploadProgressInfo) => void;
  }
): Promise<UploadedDriveFile> {
  const fileName = (options.name || file.name).trim();
  const mimeType = file.type || 'video/mp4';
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

  // Step 1: Initiate resumable upload session
  const initRes = await fetch(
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

  if (initRes.status === 401) {
    throw new DriveAuthError();
  }
  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    throw new Error(errText || `Failed to start Drive upload (${initRes.status})`);
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive did not return an upload session URL.');
  }

  // Step 2: Stream file body with progress telemetry via XMLHttpRequest
  const startTime = Date.now();
  return new Promise<UploadedDriveFile>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);

    const handleAbort = () => {
      xhr.abort();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };
    options.signal?.addEventListener('abort', handleAbort, { once: true });

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || !options.onProgress) return;
      const elapsedSec = Math.max((Date.now() - startTime) / 1000, 0.1);
      const speed = event.loaded / elapsedSec;
      const remaining = Math.max(event.total - event.loaded, 0);
      options.onProgress({
        loadedBytes: event.loaded,
        totalBytes: event.total,
        percent: Math.min(100, Math.round((event.loaded / event.total) * 100)),
        speedBytesPerSec: speed,
        etaSeconds: speed > 0 ? remaining / speed : 0,
      });
    };

    xhr.onload = () => {
      options.signal?.removeEventListener('abort', handleAbort);
      if (xhr.status === 401) {
        reject(new DriveAuthError());
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as {
            id: string;
            name: string;
            mimeType: string;
            size?: string;
            webViewLink?: string;
            thumbnailLink?: string;
          };
          resolve({
            id: parsed.id,
            name: parsed.name || fileName,
            mimeType: parsed.mimeType || mimeType,
            size: Number(parsed.size ?? file.size),
            webViewLink: parsed.webViewLink,
            thumbnailLink: parsed.thumbnailLink,
          });
        } catch {
          reject(new Error('Upload succeeded but Drive returned an unexpected response.'));
        }
      } else {
        reject(new Error(`Drive upload failed with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => {
      options.signal?.removeEventListener('abort', handleAbort);
      reject(new Error('Network error during Google Drive upload.'));
    };

    xhr.onabort = () => {
      options.signal?.removeEventListener('abort', handleAbort);
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };

    xhr.send(file);
  });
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

export async function fetchDriveImageBlobUrl(
  token: string,
  fileId: string
): Promise<string> {
  const cached = posterBlobCache.get(fileId);
  if (cached) return cached;

  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    token
  );
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  posterBlobCache.set(fileId, url);
  return url;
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
  const safeName = escapeQueryValue(folderName.trim());
  const q = encodeURIComponent(
    `mimeType = 'application/vnd.google-apps.folder' and name = '${safeName}' and 'root' in parents and trashed = false`
  );
  const fields = encodeURIComponent('files(id,name,parents,modifiedTime,webViewLink)');
  const res = await driveFetch(`${DRIVE_API_BASE}/files?q=${q}&fields=${fields}&pageSize=5`, token);
  const data = (await res.json()) as { files?: DriveFolderItem[] };
  if (data.files && data.files.length > 0) {
    return data.files[0];
  }
  return createDriveFolder(token, folderName.trim(), 'root');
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

