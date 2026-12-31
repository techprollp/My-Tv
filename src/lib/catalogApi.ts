import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  DEFAULT_ALLOWED_FORMATS,
  MAX_EXTRA_LINKS,
  MOVIE_GENRES,
  MOVIE_RATINGS,
  MOVIE_VISIBILITIES,
  type DriveFolderRecord,
  type LibrarySettings,
  type MovieGenre,
  type MovieLinkItem,
  type MovieRating,
  type MovieRecord,
  type MovieVisibility,
  type UserProfile,
  type UserRole,
  type VideoQualityTier,
  type WatchlistRecord,
  type WatchProgressRecord,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import { safeClamp, sanitizeIdSegment } from './format';

function isBootstrapEmail(email?: string | null, emailVerified?: boolean): boolean {
  return Boolean(emailVerified && email && email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL);
}

export async function checkIsAdmin(user: User): Promise<boolean> {
  if (isBootstrapEmail(user.email, user.emailVerified)) {
    return true;
  }
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Member').slice(0, 120);
  const email = (user.email || '').slice(0, 200);
  const photoURL = user.photoURL ? user.photoURL.slice(0, 1000) : '';

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      return existing;
    }
    const role: UserRole = isBootstrapEmail(user.email, user.emailVerified) ? 'admin' : 'viewer';
    const payload: Record<string, unknown> = {
      uid: user.uid,
      email,
      displayName,
      role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (photoURL) {
      payload.photoURL = photoURL;
    }
    await setDoc(ref, payload);
    return { uid: user.uid, email, displayName, photoURL: photoURL || undefined, role };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchLibrarySettings(): Promise<LibrarySettings | null> {
  const path = 'settings/library';
  try {
    const snap = await getDoc(doc(db, 'settings', 'library'));
    if (!snap.exists()) return null;
    return snap.data() as LibrarySettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveLibrarySettings(
  uid: string,
  settings: Omit<LibrarySettings, 'updatedBy' | 'updatedAt'>
): Promise<void> {
  const path = 'settings/library';
  const ref = doc(db, 'settings', 'library');
  const payload = {
    libraryName: settings.libraryName.trim().slice(0, 80) || 'My TV Drive',
    defaultFolderId: settings.defaultFolderId.trim().slice(0, 128),
    defaultFolderName: settings.defaultFolderName.trim().slice(0, 160),
    autoPublish: Boolean(settings.autoPublish),
    allowedFormats:
      settings.allowedFormats.length > 0
        ? settings.allowedFormats.slice(0, 12).map((f) => f.toLowerCase().trim())
        : DEFAULT_ALLOWED_FORMATS,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchLinkedFolders(
  uid: string,
  isAdmin: boolean
): Promise<DriveFolderRecord[]> {
  const path = 'folders';
  try {
    const colRef = collection(db, path);
    const q = isAdmin
      ? query(colRef, limit(50))
      : query(colRef, where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<DriveFolderRecord, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertLinkedFolder(
  uid: string,
  data: {
    driveFolderId: string;
    name: string;
    description?: string;
    isDefault?: boolean;
    videoCount?: number;
    totalBytes?: number;
    markSynced?: boolean;
  }
): Promise<DriveFolderRecord> {
  const id = sanitizeIdSegment(data.driveFolderId);
  const path = `folders/${id}`;
  const ref = doc(db, 'folders', id);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const updatePayload: Record<string, unknown> = {
        name: data.name.trim().slice(0, 160),
        description: (data.description ?? snap.data().description ?? '').slice(0, 400),
        isDefault: data.isDefault ?? Boolean(snap.data().isDefault),
        videoCount: Math.max(0, Math.round(data.videoCount ?? Number(snap.data().videoCount ?? 0))),
        totalBytes: Math.max(0, Math.round(data.totalBytes ?? Number(snap.data().totalBytes ?? 0))),
        updatedAt: serverTimestamp(),
      };
      if (data.markSynced) {
        updatePayload.lastSyncedAt = serverTimestamp();
      }
      await updateDoc(ref, updatePayload);
      return {
        id,
        driveFolderId: id,
        name: updatePayload.name as string,
        description: updatePayload.description as string,
        isDefault: updatePayload.isDefault as boolean,
        ownerId: String(snap.data().ownerId),
        videoCount: updatePayload.videoCount as number,
        totalBytes: updatePayload.totalBytes as number,
      };
    }

    const createPayload: Record<string, unknown> = {
      driveFolderId: id,
      name: data.name.trim().slice(0, 160),
      description: (data.description ?? '').slice(0, 400),
      isDefault: Boolean(data.isDefault),
      ownerId: uid,
      videoCount: Math.max(0, Math.round(data.videoCount ?? 0)),
      totalBytes: Math.max(0, Math.round(data.totalBytes ?? 0)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (data.markSynced) {
      createPayload.lastSyncedAt = serverTimestamp();
    }
    await setDoc(ref, createPayload);
    return {
      id,
      driveFolderId: id,
      name: createPayload.name as string,
      description: createPayload.description as string,
      isDefault: createPayload.isDefault as boolean,
      ownerId: uid,
      videoCount: createPayload.videoCount as number,
      totalBytes: createPayload.totalBytes as number,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteLinkedFolder(folderDocId: string): Promise<void> {
  const path = `folders/${folderDocId}`;
  try {
    await deleteDoc(doc(db, 'folders', folderDocId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function normalizeGenre(val: string): MovieGenre {
  return (MOVIE_GENRES as readonly string[]).includes(val) ? (val as MovieGenre) : 'Other';
}

function normalizeRating(val: string): MovieRating {
  return (MOVIE_RATINGS as readonly string[]).includes(val) ? (val as MovieRating) : 'Unrated';
}

function normalizeVisibility(val: string): MovieVisibility {
  return (MOVIE_VISIBILITIES as readonly string[]).includes(val)
    ? (val as MovieVisibility)
    : 'published';
}

export async function fetchPublicPublishedMovies(): Promise<MovieRecord[]> {
  const path = 'movies';
  try {
    const colRef = collection(db, path);
    const snap = await getDocs(
      query(colRef, where('visibility', '==', 'published'), limit(100))
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MovieRecord, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMovies(uid: string, isAdmin: boolean): Promise<MovieRecord[]> {
  const path = 'movies';
  try {
    const colRef = collection(db, path);
    if (isAdmin) {
      const snap = await getDocs(query(colRef, limit(100)));
      return snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<MovieRecord, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
    }

    // Query published movies and user's own uploads separately to satisfy strict list rules
    const [pubSnap, mineSnap] = await Promise.all([
      getDocs(query(colRef, where('visibility', '==', 'published'), limit(100))),
      getDocs(query(colRef, where('uploadedByUid', '==', uid), limit(100))),
    ]);

    const merged = new Map<string, MovieRecord>();
    for (const d of [...pubSnap.docs, ...mineSnap.docs]) {
      merged.set(d.id, { id: d.id, ...(d.data() as Omit<MovieRecord, 'id'>) });
    }
    return Array.from(merged.values()).sort(
      (a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function sanitizeExtraLinks(links?: MovieLinkItem[]): MovieLinkItem[] {
  if (!Array.isArray(links) || links.length === 0) return [];
  const cleaned: MovieLinkItem[] = [];
  for (let i = 0; i < links.length && cleaned.length < MAX_EXTRA_LINKS; i += 1) {
    const item = links[i];
    if (!item || typeof item.url !== 'string') continue;
    const rawUrl = item.url.replace(/[\r\n]+/g, '').trim().slice(0, 50000);
    if (!rawUrl) continue;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
    } catch {
      continue;
    }
    const label = (typeof item.label === 'string' ? item.label.trim() : '')
      .slice(0, 80) || `Server ${cleaned.length + 2}`;
    const mimeType = (typeof item.mimeType === 'string' ? item.mimeType.trim() : '')
      .slice(0, 120) || 'video/external-link';
    cleaned.push({ label, url: rawUrl, mimeType });
  }
  return cleaned;
}

export interface CreateMovieInput {
  title: string;
  synopsis: string;
  genre: MovieGenre;
  releaseYear: number;
  durationSeconds: number;
  rating: MovieRating;
  visibility: MovieVisibility;
  featured: boolean;
  driveFileId: string;
  driveFolderId: string;
  driveFolderName: string;
  driveWebViewLink?: string;
  extraLinks?: MovieLinkItem[];
  posterDriveFileId?: string;
  posterUrl?: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sourceWidth?: number;
  sourceHeight?: number;
  maxQuality?: VideoQualityTier;
  isPublicShared?: boolean;
  isUpcoming?: boolean;
  expectedReleaseDate?: string;
  tags: string[];
  uploadedByUid: string;
  uploadedByEmail?: string;
}

export async function createMovieRecord(input: CreateMovieInput): Promise<string> {
  const path = 'movies';
  const payload: Record<string, unknown> = {
    title: input.title.trim().slice(0, 180) || 'Untitled Film',
    synopsis: input.synopsis.trim().slice(0, 2000),
    genre: normalizeGenre(input.genre),
    releaseYear: Math.round(safeClamp(input.releaseYear, 1888, 2100)),
    durationSeconds: Math.round(safeClamp(input.durationSeconds, 0, 86400)),
    rating: normalizeRating(input.rating),
    visibility: normalizeVisibility(input.visibility),
    featured: Boolean(input.featured),
    driveFileId: sanitizeIdSegment(input.driveFileId),
    driveFolderId: input.driveFolderId.trim().slice(0, 128),
    driveFolderName: input.driveFolderName.trim().slice(0, 160),
    fileName: input.fileName.trim().slice(0, 260) || 'video.mp4',
    mimeType: input.mimeType.trim().slice(0, 120) || 'video/mp4',
    fileSizeBytes: Math.max(0, Math.round(input.fileSizeBytes)),
    tags: input.tags
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8),
    viewCount: 0,
    uploadedByUid: input.uploadedByUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.driveWebViewLink) {
    payload.driveWebViewLink = input.driveWebViewLink.slice(0, 50000);
  }
  const safeExtras = sanitizeExtraLinks(input.extraLinks);
  if (safeExtras.length > 0) {
    payload.extraLinks = safeExtras;
  }
  if (input.posterDriveFileId) {
    payload.posterDriveFileId = input.posterDriveFileId.slice(0, 128);
  }
  if (input.posterUrl) {
    payload.posterUrl = input.posterUrl.slice(0, 10000);
  }
  if (input.uploadedByEmail) {
    payload.uploadedByEmail = input.uploadedByEmail.slice(0, 200);
  }
  if (input.sourceWidth !== undefined && input.sourceWidth >= 0) {
    payload.sourceWidth = Math.round(safeClamp(input.sourceWidth, 0, 16384));
  }
  if (input.sourceHeight !== undefined && input.sourceHeight >= 0) {
    payload.sourceHeight = Math.round(safeClamp(input.sourceHeight, 0, 16384));
  }
  if (input.maxQuality) {
    payload.maxQuality = input.maxQuality;
  }
  if (input.isPublicShared !== undefined) {
    payload.isPublicShared = Boolean(input.isPublicShared);
  }
  if (input.isUpcoming !== undefined) {
    payload.isUpcoming = Boolean(input.isUpcoming);
  }
  if (input.expectedReleaseDate !== undefined) {
    const cleanDate = input.expectedReleaseDate.trim();
    if (cleanDate === '' || /^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      payload.expectedReleaseDate = cleanDate;
    }
  }

  try {
    const ref = await addDoc(collection(db, path), payload);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMovieRecord(
  movieId: string,
  updates: Partial<{
    title: string;
    synopsis: string;
    genre: MovieGenre;
    releaseYear: number;
    durationSeconds: number;
    rating: MovieRating;
    visibility: MovieVisibility;
    featured: boolean;
    driveFolderId: string;
    driveFolderName: string;
    driveWebViewLink: string;
    extraLinks: MovieLinkItem[];
    posterDriveFileId: string;
    posterUrl: string;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    sourceWidth: number;
    sourceHeight: number;
    maxQuality: VideoQualityTier;
    isPublicShared: boolean;
    isUpcoming: boolean;
    expectedReleaseDate: string;
    tags: string[];
  }>
): Promise<void> {
  const path = `movies/${movieId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.title !== undefined) payload.title = updates.title.trim().slice(0, 180) || 'Untitled Film';
  if (updates.synopsis !== undefined) payload.synopsis = updates.synopsis.trim().slice(0, 2000);
  if (updates.genre !== undefined) payload.genre = normalizeGenre(updates.genre);
  if (updates.releaseYear !== undefined) {
    payload.releaseYear = Math.round(safeClamp(updates.releaseYear, 1888, 2100));
  }
  if (updates.durationSeconds !== undefined) {
    payload.durationSeconds = Math.round(safeClamp(updates.durationSeconds, 0, 86400));
  }
  if (updates.rating !== undefined) payload.rating = normalizeRating(updates.rating);
  if (updates.visibility !== undefined) payload.visibility = normalizeVisibility(updates.visibility);
  if (updates.featured !== undefined) payload.featured = Boolean(updates.featured);
  if (updates.driveFolderId !== undefined) payload.driveFolderId = updates.driveFolderId.slice(0, 128);
  if (updates.driveFolderName !== undefined) payload.driveFolderName = updates.driveFolderName.slice(0, 160);
  if (updates.driveWebViewLink !== undefined) payload.driveWebViewLink = updates.driveWebViewLink.slice(0, 50000);
  if (updates.extraLinks !== undefined) {
    payload.extraLinks = sanitizeExtraLinks(updates.extraLinks);
  }
  if (updates.posterDriveFileId !== undefined) payload.posterDriveFileId = updates.posterDriveFileId.slice(0, 128);
  if (updates.posterUrl !== undefined) payload.posterUrl = updates.posterUrl.slice(0, 10000);
  if (updates.fileName !== undefined) payload.fileName = updates.fileName.trim().slice(0, 260);
  if (updates.mimeType !== undefined) payload.mimeType = updates.mimeType.trim().slice(0, 120) || 'video/external-link';
  if (updates.fileSizeBytes !== undefined) payload.fileSizeBytes = Math.max(0, Math.round(updates.fileSizeBytes));
  if (updates.sourceWidth !== undefined) payload.sourceWidth = Math.round(safeClamp(updates.sourceWidth, 0, 16384));
  if (updates.sourceHeight !== undefined) payload.sourceHeight = Math.round(safeClamp(updates.sourceHeight, 0, 16384));
  if (updates.maxQuality !== undefined) payload.maxQuality = updates.maxQuality;
  if (updates.isPublicShared !== undefined) payload.isPublicShared = Boolean(updates.isPublicShared);
  if (updates.isUpcoming !== undefined) payload.isUpcoming = Boolean(updates.isUpcoming);
  if (updates.expectedReleaseDate !== undefined) {
    const cleanDate = updates.expectedReleaseDate.trim();
    if (cleanDate === '' || /^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      payload.expectedReleaseDate = cleanDate;
    }
  }
  if (updates.tags !== undefined) {
    payload.tags = updates.tags
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);
  }

  try {
    await updateDoc(doc(db, 'movies', movieId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function incrementMovieView(movie: MovieRecord): Promise<void> {
  if (movie.visibility !== 'published') return;
  const path = `movies/${movie.id}`;
  try {
    await updateDoc(doc(db, 'movies', movie.id), {
      viewCount: movie.viewCount + 1,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal metric update
  }
}

export async function deleteMovieRecord(movieId: string): Promise<void> {
  const path = `movies/${movieId}`;
  try {
    await deleteDoc(doc(db, 'movies', movieId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchWatchProgress(uid: string): Promise<Record<string, WatchProgressRecord>> {
  const path = `users/${uid}/watchProgress`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    const map: Record<string, WatchProgressRecord> = {};
    for (const d of snap.docs) {
      map[d.id] = d.data() as WatchProgressRecord;
    }
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveWatchProgress(
  uid: string,
  movieId: string,
  positionSeconds: number,
  durationSeconds: number
): Promise<void> {
  const safeMovieId = sanitizeIdSegment(movieId);
  const path = `users/${uid}/watchProgress/${safeMovieId}`;
  const ref = doc(db, 'users', uid, 'watchProgress', safeMovieId);
  const pos = Math.max(0, Math.round(positionSeconds * 10) / 10);
  const dur = Math.max(0, Math.round(durationSeconds * 10) / 10);
  const completed = dur > 0 && pos / dur >= 0.92;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        positionSeconds: pos,
        durationSeconds: dur,
        completed,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        movieId: safeMovieId,
        positionSeconds: pos,
        durationSeconds: dur,
        completed,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchWatchlist(uid: string): Promise<Set<string>> {
  const path = `users/${uid}/watchlist`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return new Set(snap.docs.map((d) => (d.data() as WatchlistRecord).movieId));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function toggleWatchlistItem(
  uid: string,
  movieId: string,
  currentlySaved: boolean
): Promise<boolean> {
  const safeMovieId = sanitizeIdSegment(movieId);
  const path = `users/${uid}/watchlist/${safeMovieId}`;
  const ref = doc(db, 'users', uid, 'watchlist', safeMovieId);
  try {
    if (currentlySaved) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      movieId: safeMovieId,
      addedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateUserRole(
  targetUser: UserProfile,
  newRole: UserRole,
  grantedByUid: string
): Promise<void> {
  const userPath = `users/${targetUser.uid}`;
  try {
    await updateDoc(doc(db, 'users', targetUser.uid), {
      role: newRole,
      updatedAt: serverTimestamp(),
    });

    const adminRef = doc(db, 'admins', targetUser.uid);
    const adminSnap = await getDoc(adminRef);
    if (newRole === 'admin' && !adminSnap.exists()) {
      await setDoc(adminRef, {
        uid: targetUser.uid,
        email: targetUser.email,
        grantedBy: grantedByUid,
        createdAt: serverTimestamp(),
      });
    } else if (newRole !== 'admin' && adminSnap.exists() && targetUser.uid !== grantedByUid) {
      await deleteDoc(adminRef);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}
