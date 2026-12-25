import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'FableForge',
    short_name: 'FableForge',
    description:
      'Discover serialized AI cinema, explore creator channels, build playlists, and inspect Show Bibles.',
    start_url: '/launch',
    scope: '/',
    display: 'standalone',
    background_color: '#F6F4EF',
    theme_color: '#F6F4EF',
    orientation: 'portrait-primary',
    categories: ['entertainment', 'video', 'film'],
    icons: [
      {
        src: '/icons/icon-192.png?v=13.1',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png?v=13.1',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-maskable-512.png?v=13.1',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
