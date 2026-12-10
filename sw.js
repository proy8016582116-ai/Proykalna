const CACHE_NAME = 'pr-tet-studio-v9';
const RUNTIME_CACHE = 'pr-tet-runtime-v9';
const MAX_RUNTIME_ITEMS = 60;

// Keep install fast: only tiny shell assets (never double-fetch 8.8MB app.js during install!)
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    let excess = keys.length - maxItems;
    let i = 0;
    while (excess > 0 && i < keys.length) {
      await cache.delete(keys[i]);
      i++;
      excess--;
    }
  } catch (e) {}
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(SHELL_ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== RUNTIME_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => {
      if (ctrl) try { ctrl.abort(); } catch (e) {}
      reject(new Error('timeout'));
    }, ms);
    const opts = ctrl ? { signal: ctrl.signal } : undefined;
    fetch(req, opts).then(
      (res) => { clearTimeout(timer); resolve(res); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  let url;
  try { url = new URL(event.request.url); } catch (e) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;

  // 1. Bypass dynamic APIs
  if (
    url.pathname.includes('/api/') ||
    url.hostname.includes('firebase') ||
    url.hostname.includes('supabase') ||
    url.hostname.includes('duckduckgo.com') ||
    (url.hostname.includes('googleapis.com') && !url.hostname.includes('fonts'))
  ) {
    return;
  }

  // 2. Large app.js (8.8MB): Cache-First, native fetch with NO artificial abort timeout
  if (isSameOrigin && url.pathname.endsWith('app.js')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request)
          .then((res) => {
            if (res && res.status === 200) {
              const clone = res.clone();
              event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)));
            }
            return res;
          })
          .catch(() =>
            caches.match(event.request, { ignoreSearch: true }).then((older) => {
              if (older) return older;
              return new Response('/* App script offline */', {
                status: 503,
                headers: { 'Content-Type': 'application/javascript; charset=utf-8' }
              });
            })
          );
      })
    );
    return;
  }

  // 3. manifest.json: Network-First, JSON-only fallback
  if (isSameOrigin && url.pathname.endsWith('manifest.json')) {
    event.respondWith(
      fetchWithTimeout(event.request, 4000)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)));
          }
          return res;
        })
        .catch(() =>
          caches.match(event.request, { ignoreSearch: true }).then((cached) => {
            return cached || new Response('{}', {
              status: 503,
              headers: { 'Content-Type': 'application/manifest+json; charset=utf-8' }
            });
          })
        )
    );
    return;
  }

  // 4. HTML & Page Navigation: Network-First (4s) + index.html offline fallback
  if (
    event.request.mode === 'navigate' ||
    (isSameOrigin && (url.pathname.endsWith('/') || url.pathname.endsWith('.html')))
  ) {
    event.respondWith(
      fetchWithTimeout(event.request, 4000)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)));
          }
          return res;
        })
        .catch(() =>
          caches.match(event.request, { ignoreSearch: true }).then((cached) => {
            return cached || caches.match('./index.html');
          })
        )
    );
    return;
  }

  // 5. Icons, Fonts, Tailwind CDN: Stale-While-Revalidate
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const bgFetch = fetchWithTimeout(event.request, 8000)
        .then((res) => {
          if (res && (res.status === 200 || res.type === 'opaque')) {
            const clone = res.clone();
            caches.open(RUNTIME_CACHE).then(async (cache) => {
              await cache.put(event.request, clone);
              await trimCache(RUNTIME_CACHE, MAX_RUNTIME_ITEMS);
            });
          }
          return res;
        })
        .catch(() => cached || new Response('', { status: 408 }));

      if (cached) {
        event.waitUntil(bgFetch);
        return cached;
      }
      return bgFetch;
    })
  );
});
