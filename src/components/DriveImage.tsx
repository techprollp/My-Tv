import { useEffect, useState } from 'react';
import { getFallbackPoster } from '../assets';
import {
  fetchDriveImageBlobUrl,
  fetchDriveVideoThumbnailUrl,
  getPublicDriveThumbnailUrl,
} from '../lib/driveApi';
import { isExternalLinkId } from '../lib/watchLink';

interface DriveImageProps {
  driveFileId?: string;
  posterUrl?: string;
  isPosterFile?: boolean;
  alt: string;
  seed: string;
  token: string | null;
  className?: string;
}

export function DriveImage({
  driveFileId,
  posterUrl,
  isPosterFile,
  alt,
  seed,
  token,
  className = 'w-full h-full object-cover',
}: DriveImageProps) {
  const fallback = getFallbackPoster(seed);
  const realDriveId = driveFileId && !isExternalLinkId(driveFileId) ? driveFileId : undefined;
  const publicThumb = realDriveId ? getPublicDriveThumbnailUrl(realDriveId, 960) : null;
  const cleanPosterUrl = posterUrl?.trim() || '';
  const isCustomExternalPoster =
    Boolean(cleanPosterUrl) && !cleanPosterUrl.includes('drive.google.com/thumbnail');

  const [src, setSrc] = useState<string>(cleanPosterUrl || publicThumb || fallback);
  const [stage, setStage] = useState<'primary' | 'publicThumb' | 'fallback'>('primary');

  useEffect(() => {
    let active = true;
    setStage('primary');

    // 1. Always honor an explicit custom poster URL first (never overwrite with Drive fetch)
    if (isCustomExternalPoster) {
      setSrc(cleanPosterUrl);
      return () => {
        active = false;
      };
    }

    // 2. If this ID is explicitly a poster image file in Drive and we have an auth token, load its blob
    if (realDriveId && isPosterFile && token) {
      setSrc(cleanPosterUrl || publicThumb || fallback);
      fetchDriveImageBlobUrl(token, realDriveId)
        .then((blobUrl) => {
          if (active) setSrc(blobUrl);
        })
        .catch(() => {
          if (active) setSrc(cleanPosterUrl || publicThumb || fallback);
        });
      return () => {
        active = false;
      };
    }

    // 3. If this ID is a Drive video file (not an image), fetch ONLY thumbnailLink metadata (never ?alt=media!)
    if (realDriveId && token && isPosterFile === false) {
      setSrc(cleanPosterUrl || publicThumb || fallback);
      fetchDriveVideoThumbnailUrl(token, realDriveId)
        .then((thumbUrl) => {
          if (active && thumbUrl) setSrc(thumbUrl);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }

    // 4. Otherwise show posterUrl / public Drive thumbnail / fallback immediately
    setSrc(cleanPosterUrl || publicThumb || fallback);
    return () => {
      active = false;
    };
  }, [realDriveId, cleanPosterUrl, isCustomExternalPoster, isPosterFile, publicThumb, token, fallback]);

  const handleError = () => {
    if (stage === 'primary' && publicThumb && src !== publicThumb) {
      setStage('publicThumb');
      setSrc(publicThumb);
    } else if (stage !== 'fallback') {
      setStage('fallback');
      setSrc(fallback);
    }
  };

  return (
    <img
      src={stage === 'fallback' ? fallback : src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={handleError}
      className={className}
    />
  );
}
