/* WBSLST Education Pro v25 Enterprise Shielded — Offline-First PWA Service Worker */
const CACHE_NAME = 'wbslst-edu-pro-v25';
const CDN_CACHE = 'wbslst-edu-pro-cdn-v25';
const BASE_PATH = (function () {
  try {
    if (self.registration && self.registration.scope) {
      const p = new URL(self.registration.scope).pathname;
      return p.endsWith('/') ? p : (p + '/');
    }
  } catch (e) {}
  return '/PR-SLST-EDUCATION/';
})();

const ALLOWED_CDN_HOSTS = new Set([
  'cdn.tailwindcss.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdnjs.cloudflare.com'
]);

const APP_SHELL = [
  BASE_PATH,
  `${BASE_PATH}index.html`,
  `${BASE_PATH}v13_upgrade.css?v=25`,
  `${BASE_PATH}v20_ultra_design.css?v=25`,
  `${BASE_PATH}enterprise/ui_perf.css?v=25`,
  `${BASE_PATH}enterprise/bento_neomorph.css?v=25`,
  `${BASE_PATH}enterprise/content_shield.css?v=25`,
  `${BASE_PATH}enterprise/content_shield.js?v=25`,
  `${BASE_PATH}app.js?v=25`,
  `${BASE_PATH}v15_content_pack.js?v=25`,
  `${BASE_PATH}v18_exam_hit_pack.js?v=25`,
  `${BASE_PATH}v19_rank_decider_pack.js?v=25`,
  `${BASE_PATH}v24_question_setter_pack.js?v=25`,
  `${BASE_PATH}v13_upgrade.js?v=25`,
  `${BASE_PATH}v14_genius_trainer.js?v=25`,
  `${BASE_PATH}v20_ultra_design.js?v=25`,
  `${BASE_PATH}enterprise/core.js?v=25`,
  `${BASE_PATH}v22_security_pack.js?v=25`,
  `${BASE_PATH}enterprise/security.js?v=25`,
  `${BASE_PATH}enterprise/ebook_reader.js?v=25`,
  `${BASE_PATH}manifest.json?v=25`,
  `${BASE_PATH}icon-192.png`,
  `${BASE_PATH}icon-512.png`
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Lazy-load 7.5 MB si_schools_textbook.html on demand so initial install is fast on low-end Android
    await Promise.allSettled(APP_SHELL.map(async (url) => {
      const response = await fetch(url);
      if (response.ok && response.type !== 'opaque') await cache.put(url, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('wbslst-edu-pro-') && key !== CACHE_NAME && key !== CDN_CACHE)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Stale-while-revalidate caching for essential UI CDN assets (Tailwind & Google Fonts)
  if (url.origin !== self.location.origin) {
    if (ALLOWED_CDN_HOSTS.has(url.hostname)) {
      event.respondWith((async () => {
        const cache = await caches.open(CDN_CACHE);
        const cached = await cache.match(request);
        const net = fetch(request).then(async (resp) => {
          if (resp && (resp.ok || resp.type === 'opaque')) {
            await cache.put(request, resp.clone());
          }
          return resp;
        });
        if (cached) {
          event.waitUntil(net.catch(() => {}));
          return cached;
        }
        try { return await net; }
        catch (_) { return Response.error(); }
      })());
    }
    return;
  }

  if (!url.pathname.startsWith(BASE_PATH)) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const fresh = await fetch(request);
        if (fresh.ok) await cache.put(request, fresh.clone());
        return fresh;
      } catch (_) {
        return (await cache.match(request)) || (await cache.match(`${BASE_PATH}index.html`)) || Response.error();
      }
    })());
    return;
  }

  // Runtime cache-first with background refresh (also lazily caches si_schools_textbook.html on first open)
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    const refresh = fetch(request).then(async (response) => {
      if (response.ok && response.type !== 'opaque') await cache.put(request, response.clone());
      return response;
    });
    if (cached) {
      event.waitUntil(refresh.catch(() => {}));
      return cached;
    }
    try { return await refresh; }
    catch (_) { return Response.error(); }
  })());
});
