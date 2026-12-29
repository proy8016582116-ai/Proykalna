const APP_VERSION = 'v41';
const CACHE_NAME = 'pr-tet-studio-' + APP_VERSION;
const RUNTIME_CACHE = 'pr-tet-runtime-' + APP_VERSION;
const MAX_RUNTIME_ITEMS = 80;

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './tailwind.min.css?v=41',
  './enterprise/bento_neomorph.css?v=41',
  './enterprise/content_shield.css?v=41',
  './enterprise/content_shield.js?v=41',
  './enterprise/security.js?v=41',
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

function safeCachePut(cacheName, req, res) {
  try {
    if (!res || (!res.ok && res.type !== 'opaque')) return;
    const clone = res.clone();
    caches.open(cacheName).then((cache) => cache.put(req, clone)).catch(() => {});
  } catch (e) {}
}

// Cache app.js and CDN/font assets right after first page load using browser HTTP cache (zero double download)
async function warmOfflineAssets(urls) {
  if (!Array.isArray(urls) || !urls.length) return;
  for (const rawUrl of urls) {
    try {
      const u = new URL(rawUrl, self.location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      const isAppJs = u.origin === self.location.origin && ((u.pathname.endsWith('app.js') || u.pathname.endsWith('tailwind.min.css')) || (u.pathname.endsWith('.json') && !u.pathname.endsWith('manifest.json')));
      const targetCache = isAppJs ? CACHE_NAME : RUNTIME_CACHE;
      const cache = await caches.open(targetCache);
      const existing = await cache.match(u.href);
      if (existing) continue;
      const isSameOrigin = u.origin === self.location.origin;
      const res = await fetch(u.href, isSameOrigin ? { cache: 'force-cache' } : { mode: 'no-cors', cache: 'force-cache' });
      if (res && (res.ok || res.type === 'opaque')) {
        await cache.put(u.href, res.clone());
      }
    } catch (e) {}
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          SHELL_ASSETS.map((url) =>
            fetch(url, { cache: 'reload' }).then((res) => {
              if (res && res.ok) return cache.put(url, res);
            })
          )
        )
      )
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
      .then(() =>
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
          clients.forEach((client) => {
            try {
              client.postMessage({ type: 'PR_SW_UPDATED', version: APP_VERSION });
            } catch (e) {}
          });
        })
      )
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data.type === 'CACHE_APP_ASSETS' && Array.isArray(event.data.urls)) {
    event.waitUntil(warmOfflineAssets(event.data.urls));
  }
});

function fetchWithTimeout(req, ms, init) {
  return new Promise((resolve, reject) => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => {
      if (ctrl) try { ctrl.abort(); } catch (e) {}
      reject(new Error('timeout'));
    }, ms);
    const opts = Object.assign({}, init || {}, ctrl ? { signal: ctrl.signal } : {});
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

  // 2. Always fetch sw.js & version.json fresh from network (never cached!)
  if (isSameOrigin && (url.pathname.endsWith('sw.js') || url.pathname.endsWith('version.json'))) {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' }).catch(() => new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json' } }))
    );
    return;
  }

  // 3. Versioned app.js: Cache-First for exact URL (?v=14), native fetch with NO artificial abort timeout
  if (isSameOrigin && ((url.pathname.endsWith('app.js') || url.pathname.endsWith('tailwind.min.css')) || (url.pathname.endsWith('.json') && !url.pathname.endsWith('manifest.json')))) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request, { cache: 'no-cache' })
          .then((res) => {
            if (res && res.status === 200) safeCachePut(CACHE_NAME, event.request, res);
            return res;
          })
          .catch(() =>
            caches.match(event.request, { ignoreSearch: true }).then((older) => {
              return older || new Response('/* App script offline */', {
                status: 503,
                headers: { 'Content-Type': 'application/javascript; charset=utf-8' }
              });
            })
          );
      })
    );
    return;
  }

  // 4. manifest.json: Network-First (no-store) with JSON fallback
  if (isSameOrigin && url.pathname.endsWith('manifest.json')) {
    event.respondWith(
      fetchWithTimeout(event.request, 4000, { cache: 'no-store' })
        .then((res) => {
          if (res && res.status === 200) safeCachePut(CACHE_NAME, event.request, res);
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

  // 5. HTML & Page Navigation: Network-First (no-store) so GitHub uploads refresh immediately
  if (
    event.request.mode === 'navigate' ||
    (isSameOrigin && (url.pathname.endsWith('/') || url.pathname.endsWith('.html')))
  ) {
    event.respondWith(
      fetchWithTimeout(event.request, 1800, { cache: 'no-store' })
        .then((res) => {
          if (res && res.status === 200) safeCachePut(CACHE_NAME, event.request, res);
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

  // 6. Icons, Fonts, Tailwind CDN: Stale-While-Revalidate
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const bgFetch = fetchWithTimeout(event.request, 8000)
        .then((res) => {
          if (res && (res.status === 200 || res.type === 'opaque')) {
            safeCachePut(RUNTIME_CACHE, event.request, res);
            trimCache(RUNTIME_CACHE, MAX_RUNTIME_ITEMS);
          }
          return res;
        })
        .catch(() => cached || new Response('', { status: 408 }));

      return cached || bgFetch;
    })
  );
});
