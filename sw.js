const CACHE_NAME = 'pr-tet-studio-v6';
const RUNTIME_CACHE = 'pr-tet-runtime-v6';
const MAX_RUNTIME_ITEMS = 60; // ব্রাউজারের স্টোরেজ ফুল হওয়া আটকাতে সর্বোচ্চ ৬০টি এক্সট্রা ফাইল ক্যাশ হবে

const CORE_ASSETS = [
  './',
  './index.html',
  './app.js?v=6',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

// ক্যাশ লিমিট ঠিক রাখার ফাংশন (পুরোনো ফাইল অটোমেটিক ডিলিট হবে)
async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxItems) {
    await cache.delete(keys[0]);
    return trimCache(cacheName, maxItems);
  }
}

// ইনস্টল ইভেন্ট: কোর ফাইলগুলো ক্যাশ করা
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

// অ্যাক্টিভেট ইভেন্ট: পুরোনো ভার্সনের সব ক্যাশ পরিষ্কার করা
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

// টাইমআউটসহ ফেচ ফাংশন
function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req).then(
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

// ফেচ ইভেন্ট: রিকোয়েস্ট অনুযায়ী স্মার্ট ক্যাশিং
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  const isSameOrigin = url.origin === self.location.origin;

  // ১. ডাইনামিক API বা লাইভ ডেটা রিকোয়েস্ট ক্যাশ না করে সরাসরি নেটওয়ার্ক থেকে নেওয়া
  if (
    url.pathname.includes('/api/') ||
    url.hostname.includes('firebase') ||
    url.hostname.includes('supabase') ||
    (url.hostname.includes('googleapis.com') && !url.hostname.includes('fonts'))
  ) {
    return;
  }

  // ২. বড় app.js ফাইল (8.8MB): Cache-First (প্রথমবার লোডের জন্য ২৫ সেকেন্ড টাইমআউট + অফলাইন সুরক্ষা)
  if (isSameOrigin && url.pathname.endsWith('app.js') && url.search.includes('v=')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetchWithTimeout(event.request, 25000)
          .then((res) => {
            if (res && res.status === 200) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
            }
            return res;
          })
          .catch(() => new Response('App script offline. Please check internet connection.', { status: 503 }));
      })
    );
    return;
  }

  // ৩. HTML ও পেজ নেভিগেশন: Network-First (৩ সেকেন্ড) + অফলাইন ফলব্যাক (index.html)
  if (
    event.request.mode === 'navigate' ||
    (isSameOrigin && (url.pathname.endsWith('/') || url.pathname.endsWith('.html') || url.pathname.endsWith('manifest.json')))
  ) {
    event.respondWith(
      fetchWithTimeout(event.request, 3000)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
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

  // ৪. আইকন, ফন্ট, ছবি ও Tailwind CDN: Stale-While-Revalidate + অটো ক্যাশ ক্লিনিং
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const bgFetch = fetchWithTimeout(event.request, 5000)
        .then((res) => {
          if (res && (res.status === 200 || res.type === 'opaque')) {
            const clone = res.clone();
            caches.open(RUNTIME_CACHE).then((cache) => {
              cache.put(event.request, clone);
              trimCache(RUNTIME_CACHE, MAX_RUNTIME_ITEMS);
            });
          }
          return res;
        })
        .catch(() => cached || new Response('', { status: 408 }));

      return cached || bgFetch;
    })
  );
});
