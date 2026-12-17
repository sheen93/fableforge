import type { MetadataRoute } from 'next';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';

export default function robots(): MetadataRoute.Robots {
  const origin = getCanonicalSiteOrigin();

  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/api/badge/'],
      disallow: [
        '/admin',
        '/admin/',
        '/claim',
        '/claim/',
        '/studio',
        '/studio/',
        '/library',
        '/library/',
        '/vault',
        '/vault/',
        '/api/admin/',
        '/api/studio/',
        '/api/claim',
        '/auth/',
      ],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}
