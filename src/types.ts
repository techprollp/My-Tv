import type { Timestamp } from 'firebase/firestore';

export const BOOTSTRAP_ADMIN_EMAIL = 'craftsnap2026@gmail.com';

export const MOVIE_GENRES = [
  'Action',
  'Drama',
  'Sci-Fi',
  'Documentary',
  'Thriller',
  'Comedy',
  'Animation',
  'Horror',
  'Short Film',
  'Other',
] as const;

export type MovieGenre = (typeof MOVIE_GENRES)[number];

export const MOVIE_RATINGS = ['G', 'PG', 'PG-13', 'R', 'NC-17', 'Unrated'] as const;
export type MovieRating = (typeof MOVIE_RATINGS)[number];

export const MOVIE_VISIBILITIES = ['published', 'draft', 'archived'] as const;
export type MovieVisibility = (typeof MOVIE_VISIBILITIES)[number];

export const USER_ROLES = ['admin', 'editor', 'viewer'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const VIDEO_QUALITY_TIERS = ['4K', '2K', '1080p', '720p', '480p', '360p', 'Original'] as const;
export type VideoQualityTier = (typeof VIDEO_QUALITY_TIERS)[number];

export const DEFAULT_LIBRARY_FOLDER_NAME = 'My TV Drive Movies';
export const DEFAULT_ALLOWED_FORMATS = ['mp4', 'mov', 'webm', 'mkv', 'm4v'];

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface LibrarySettings {
  libraryName: string;
  defaultFolderId: string;
  defaultFolderName: string;
  autoPublish: boolean;
  allowedFormats: string[];
  updatedBy: string;
  updatedAt?: Timestamp;
}

export interface DriveFolderRecord {
  id: string;
  driveFolderId: string;
  name: string;
  description: string;
  isDefault: boolean;
  ownerId: string;
  videoCount: number;
  totalBytes: number;
  lastSyncedAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MovieLinkItem {
  label: string;
  url: string;
  mimeType: string;
}

export const MAX_EXTRA_LINKS = 10;

export interface MovieRecord {
  id: string;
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
  viewCount: number;
  uploadedByUid: string;
  uploadedByEmail?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WatchProgressRecord {
  movieId: string;
  positionSeconds: number;
  durationSeconds: number;
  completed: boolean;
  updatedAt?: Timestamp;
}

export interface WatchlistRecord {
  movieId: string;
  addedAt?: Timestamp;
}

export interface DriveFolderItem {
  id: string;
  name: string;
  parents?: string[];
  modifiedTime?: string;
  webViewLink?: string;
}

export interface DriveVideoItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  createdTime?: string;
  modifiedTime?: string;
  webViewLink?: string;
  thumbnailLink?: string;
  parents?: string[];
  videoMediaMetadata?: {
    width?: number;
    height?: number;
    durationMillis?: string;
  };
}

export interface DriveQuotaInfo {
  limitBytes: number | null;
  usageBytes: number;
  usageInDriveBytes: number;
  usageInDriveTrashBytes: number;
}

export type AppView = 'library' | 'watchlist' | 'folders' | 'upload' | 'admin' | 'watch';
export type AdminTab = 'overview' | 'catalog' | 'add-link' | 'folders' | 'team' | 'settings';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}
