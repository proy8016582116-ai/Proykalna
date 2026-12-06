const CACHE_NAME = 'pr-tet-studio-v8';
const RUNTIME_CACHE = 'pr-tet-runtime-v8';
const MAX_RUNTIME_ITEMS = 60;

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  'https://cdn.tailwindcss.com/3.4.17'
];

const APP_BUNDLE_URL = './app.js?v=8';

// Safe iterative cache trimming (no recursion race)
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

// Install: pre-cache lightweight shell first, then cache large app.js safely
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        await Promise.allSettled(SHELL_ASSETS.map((url) => cache.add(url)));
        try {
          const res = await fetchWithTimeout(APP_BUNDLE_URL, 30000);
          if (res && res.ok) await cache.put(APP_BUNDLE_URL, res.clone());
        } catch (e) {}
      })
      .then(() => self.skipWaiting())
  );
});

// Activate: clean old cache versions & take control immediately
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

// Support manual skipWaiting message from client
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Fetch with timeout using AbortController when available
function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => {
      if (ctrl) try { ctrl.abort(); } catch (e) {}
      reject(new Error('timeout'));
    }, ms);
    const opts = ctrl ? { signal: ctrl.signal } : undefined;
    fetch(req, opts).then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// Fetch: route-aware caching with offline resilience
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  let url;
  try {
    url = new URL(event.request.url);
  } catch (e) {
    return;
  }

  // Ignore non-HTTP(S) schemes (chrome-extension://, data:, blob:, etc.)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;

  // 1. Bypass dynamic APIs & live data endpoints
  if (
    url.pathname.includes('/api/') ||
    url.hostname.includes('firebase') ||
    url.hostname.includes('supabase') ||
    url.hostname.includes('duckduckgo.com') ||
    (url.hostname.includes('googleapis.com') && !url.hostname.includes('fonts'))
  ) {
    return;
  }

  // 2. Large app.js (8.8MB): Cache-First + ignoreSearch offline fallback
  if (isSameOrigin && url.pathname.endsWith('app.js')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetchWithTimeout(event.request, 30000)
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

  // 3. manifest.json: Network-First, JSON-only cache fallback (never return HTML!)
  if (isSameOrigin && url.pathname.endsWith('manifest.json')) {
    event.respondWith(
      fetchWithTimeout(event.request, 3000)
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

  // 4. HTML & Page Navigation: Network-First (3s) + index.html offline fallback
  if (
    event.request.mode === 'navigate' ||
    (isSameOrigin && (url.pathname.endsWith('/') || url.pathname.endsWith('.html')))
  ) {
    event.respondWith(
      fetchWithTimeout(event.request, 3000)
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

  // 5. Icons, Fonts, Tailwind CDN & Static Assets: Stale-While-Revalidate
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const bgFetch = fetchWithTimeout(event.request, 6000)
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
