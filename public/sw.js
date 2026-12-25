const CACHE_NAME = 'fableforge-shell-v13.1';

const SHELL_ASSETS = [
  '/launch',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/brand/logo-mark-dark.png',
  '/brand/logo-stacked-dark.png',
];

const OFFLINE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>FableForge — Offline</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #F6F4EF;
      color: #191817;
      font-family: system-ui, -apple-system, sans-serif;
      padding: 24px;
      text-align: center;
    }
    .card {
      max-width: 380px;
      background: #FFFFFF;
      border: 1px solid #E2DFD7;
      border-radius: 16px;
      padding: 28px 24px;
      box-shadow: 0 6px 24px rgba(25, 24, 23, 0.06);
    }
    .dot {
      display: inline-block;
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      background: #C84B31;
      margin-bottom: 10px;
    }
    h1 { margin: 0 0 8px; font-family: Georgia, serif; font-size: 24px; font-weight: 500; color: #191817; }
    p { margin: 0 0 20px; font-size: 14px; color: #6E6A63; line-height: 1.5; }
    button {
      background: #191817;
      color: #FAF9F6;
      border: 0;
      border-radius: 9999px;
      padding: 12px 22px;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <span class="dot" aria-hidden="true"></span>
    <h1>You are offline</h1>
    <p>FableForge requires an active connection to stream cinema feeds and sync your vault.</p>
    <button onclick="window.location.reload()">Try Again</button>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      ),
      self.registration &&
      self.registration.navigationPreload &&
      typeof self.registration.navigationPreload.enable === 'function'
        ? self.registration.navigationPreload
            .enable()
            .catch((err) => console.warn('[SW] navigationPreload skipped:', err))
        : Promise.resolve(),
    ])
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept Next.js RSC payloads, router prefetches, API mutations, auth, or workspace routes
  if (
    url.searchParams.has('_rsc') ||
    request.headers.get('RSC') === '1' ||
    request.headers.get('Next-Router-Prefetch') === '1' ||
    url.pathname.startsWith('/_next/data/') ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.startsWith('/login') ||
    url.pathname.startsWith('/curator') ||
    url.pathname.startsWith('/forge') ||
    url.pathname === '/sitemap.xml' ||
    url.pathname === '/robots.txt' ||
    url.pathname.includes('opengraph-image') ||
    url.pathname.includes('twitter-image')
  ) {
    return;
  }

  // Cache-first with background stale-while-revalidate for /launch app boot shell
  if (request.mode === 'navigate' && url.pathname === '/launch') {
    const offlineFallback = () =>
      new Response(OFFLINE_HTML, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });

    const networkPromise = Promise.resolve(event.preloadResponse)
      .then((preloaded) => preloaded || fetch(request))
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          return caches
            .open(CACHE_NAME)
            .then((cache) => cache.put('/launch', clone))
            .then(() => response)
            .catch((err) => {
              console.warn('[SW] /launch cache update failed:', err);
              return response;
            });
        }
        return response;
      });

    event.waitUntil(
      networkPromise.catch((err) =>
        console.warn('[SW] /launch background refresh failed:', err)
      )
    );

    event.respondWith(
      caches.match('/launch').then((cached) => {
        if (cached) return cached;
        return networkPromise.catch(() => offlineFallback());
      })
    );
    return;
  }

  // Network-first for HTML page navigations (consuming navigation preload when available)
  if (request.mode === 'navigate') {
    event.respondWith(
      Promise.resolve(event.preloadResponse)
        .then((preloaded) => preloaded || fetch(request))
        .catch(() =>
          new Response(OFFLINE_HTML, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          })
        )
    );
    return;
  }

  // Cache-first for static Next bundles, brand assets, and icons
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/brand/')
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        });
      })
    );
  }
});
