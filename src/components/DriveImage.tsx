import { useEffect, useState } from 'react';
import { getFallbackPoster } from '../assets';
import { fetchDriveImageBlobUrl, getPublicDriveThumbnailUrl } from '../lib/driveApi';
import { isExternalLinkId } from '../lib/watchLink';

interface DriveImageProps {
  driveFileId?: string;
  posterUrl?: string;
  alt: string;
  seed: string;
  token: string | null;
  className?: string;
}

export function DriveImage({
  driveFileId,
  posterUrl,
  alt,
  seed,
  token,
  className = 'w-full h-full object-cover',
}: DriveImageProps) {
  const fallback = getFallbackPoster(seed);
  const realDriveId = driveFileId && !isExternalLinkId(driveFileId) ? driveFileId : undefined;
  const publicThumb = realDriveId ? getPublicDriveThumbnailUrl(realDriveId, 960) : null;
  const [src, setSrc] = useState<string>(posterUrl || publicThumb || fallback);
  const [stage, setStage] = useState<'primary' | 'publicThumb' | 'fallback'>('primary');

  useEffect(() => {
    let active = true;
    setStage('primary');

    if (realDriveId && token) {
      fetchDriveImageBlobUrl(token, realDriveId)
        .then((blobUrl) => {
          if (active) setSrc(blobUrl);
        })
        .catch(() => {
          if (active) setSrc(posterUrl || publicThumb || fallback);
        });
      return () => {
        active = false;
      };
    }

    setSrc(posterUrl || publicThumb || fallback);
    return () => {
      active = false;
    };
  }, [realDriveId, posterUrl, publicThumb, token, fallback]);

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
