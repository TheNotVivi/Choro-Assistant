const CACHE_PREFIX = 'choro-assistant-';
const CACHE = `${CACHE_PREFIX}1.0.1+1`;

async function putNormalized(cache, req, res) {
  if (!res || !res.ok) return;
  const url = new URL(req.url);
  url.search = ''; // normalize query-busted requests if desired
  await cache.put(url.toString(), res.clone());
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const urls = new Set(['./', 'index.html', 'manifest.json', 'flutter_bootstrap.js']);

    try {
      const r = await fetch(`precache.json?_=${Date.now()}`, { cache: 'no-store' });
      if (r.ok) {
        const data = await r.json();
        const list = Array.isArray(data) ? data : (data.files || []);
        for (const u of list) urls.add(u);
      }
    } catch (_) {}

    await Promise.allSettled(
      [...urls].map(async (u) => {
        const res = await fetch(new Request(u, { cache: 'reload' }));
        await putNormalized(cache, new Request(u), res);
      })
    );
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return;

  const url = new URL(req.url);
  const isManifestOrSw = url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/precache.json');

  if (isManifestOrSw) {
    e.respondWith(
      fetch(new Request(req.url, { cache: 'no-store' })).catch(() => caches.match(req, { ignoreSearch: true }))
    );
    return;
  }

  // Stale-while-revalidate: instant offline boot, updates cache whenever online
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req) || await caches.match(url.origin + url.pathname);

    const networkUpdate = fetch(req).then(async (res) => {
      if (res.ok) {
        await cache.put(req, res.clone());
        await putNormalized(cache, req, res);
      }
      return res;
    });

    if (cached) {
      e.waitUntil(networkUpdate.catch(() => {}));
      return cached;
    }

    try {
      return await networkUpdate;
    } catch (_) {
      if (req.mode === 'navigate') {
        const fallback = await cache.match('index.html');
        if (fallback) return fallback;
      }
      return new Response('Offline', { status: 503 });
    }
  })());
});