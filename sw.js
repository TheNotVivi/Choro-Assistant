const CACHE = 'choro-assistant-v1';
const BASE = new URL('./', self.registration.scope).pathname; // e.g. '/Choro-Assistant/'
const INDEX_URL = `${BASE}index.html`;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const urls = new Set([BASE, INDEX_URL, 'manifest.json', 'flutter_bootstrap.js']);

    try {
      const r = await fetch('precache.json', { cache: 'no-cache' });
      if (r.ok) {
        const extra = await r.json();
        if (Array.isArray(extra)) extra.forEach((u) => urls.add(u));
      }
    } catch (_) {}

    const results = await Promise.allSettled(
      [...urls].map((u) => cache.add(new Request(u, { cache: 'reload' })))
    );
    const failed = results.filter((x) => x.status === 'rejected').length;
    if (failed) console.warn(`[SW] ${failed} precache entries failed`);
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return;

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cachedIndex = await cache.match(INDEX_URL) || await caches.match('index.html');
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(INDEX_URL, res.clone());
        return res;
      } catch (_) {
        return cachedIndex || new Response('Offline', { status: 503 });
      }
    })());
    return;
  }

  // Cache-first for app shell/assets, with background refresh
  e.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    const networkFetch = fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    });

    if (cached) {
      networkFetch.catch(() => {});
      return cached;
    }

    try {
      return await networkFetch;
    } catch (_) {
      return new Response('Offline', { status: 503 });
    }
  })());
});