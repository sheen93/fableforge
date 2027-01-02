import type { MetadataRoute } from 'next';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';

export default function robots(): MetadataRoute.Robots {
  const origin = getCanonicalSiteOrigin();

  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/api/badge/'],
      disallow: [
        '/launch',
        '/launch/',
        '/curator',
        '/curator/',
        '/admin',
        '/admin/',
        '/claim',
        '/claim/',
        '/forge',
        '/forge/',
        '/studio',
        '/studio/',
        '/maker',
        '/maker/',
        '/library',
        '/library/',
        '/vault',
        '/vault/',
        '/api/curator/',
        '/api/curator/odin-platform-kb',
        '/api/admin/',
        '/api/studio/',
        '/api/studio-bridge/',
        '/api/odin/',
        '/api/forge/',
        '/api/forge/r2-vault',
        '/api/forge/r2-vault/',
        '/api/forge/nidavellir',
        '/api/forge/nidavellir/',
        '/api/forge/odin/chat',
        '/api/forge/odin/memory',
        '/api/forge/odin/project-docs',
        '/api/maker/',
        '/api/vault/',
        '/api/endorse',
        '/api/cron/',
        '/api/unsubscribe',
        '/api/progression/',
        '/api/claim',
        '/api/webhooks/',
        '/auth/',
      ],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}
