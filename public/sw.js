const SHELL_CACHE = 'android-mesh-browser-runixlabs-shell-v2';
const API_CACHE = 'android-mesh-browser-runixlabs-api-v2';

const APP_SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
];

const CACHEABLE_API_PREFIXES = [
  '/api/georelays',
  '/api/scion/paths',
  '/api/system/status',
  '/api/cloudflare/telemetry',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== API_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Skip SSE streams, WebSockets, and Vite dev internals
  if (
    url.pathname === '/api/events' ||
    url.pathname.startsWith('/ws/') ||
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/@react-refresh')
  ) {
    return;
  }

  // Network-first with offline cache fallback for read-only telemetry endpoints
  if (CACHEABLE_API_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(API_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || new Response('{"offline":true}', { status: 503, headers: { 'Content-Type': 'application/json' } })))
    );
    return;
  }

  // Skip non-cacheable API routes
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests: network-first, fallback to cached shell
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // Static assets & fonts: stale-while-revalidate
  if (
    url.origin === self.location.origin ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com'
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const networkFetch = fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(SHELL_CACHE).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});

// Background Sync listener notifies active tabs to flush the IndexedDB offline queue
self.addEventListener('sync', (event) => {
  if (event.tag === 'meshbrowser-sync-queue') {
    event.waitUntil(
      self.clients.matchAll({ includeUncontrolled: true, type: 'window' }).then((clients) => {
        clients.forEach((client) => {
          client.postMessage({ type: 'MESHBROWSER_FLUSH_SYNC_QUEUE' });
        });
      })
    );
  }
});

