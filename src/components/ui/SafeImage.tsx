'use client';

import { useState, type ReactNode } from 'react';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

interface SafeImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fallback: ReactNode;
  loading?: 'lazy' | 'eager';
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallback,
  loading = 'lazy',
}: SafeImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const validSrc = isSafeExternalHttpUrl(src) ? src!.trim() : null;

  if (!validSrc || failedSrc === validSrc) {
    return <>{fallback}</>;
  }

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={validSrc}
      alt={alt}
      loading={loading}
      onError={() => setFailedSrc(validSrc)}
      className={className}
    />
  );
}
