const CACHE_PREFIX = 'choro-assistant-';
const CACHE_NAME = `${CACHE_PREFIX}1.0.1+2`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const response = await fetch('precache.json', { cache: 'no-store' });
      const files = await response.json();

      // Cache './' and 'index.html' plus every file in precache.json individually
      const urlsToCache = ['./', 'index.html', ...files];

      await Promise.all(
        urlsToCache.map(async (url) => {
          try {
            const res = await fetch(url, { cache: 'no-store' });
            if (res.ok) {
              await cache.put(url, res);
            } else {
              console.warn(`[SW] Failed to cache (${res.status}): ${url}`);
            }
          } catch (err) {
            console.warn(`[SW] Network error caching: ${url}`, err);
          }
        })
      );
    })()
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // Handle page navigations offline (e.g. opening /Choro-Assistant/ or refreshing)
  if (event.request.mode === 'navigate') {
    event.respondWith(
      caches.match('index.html', { ignoreSearch: true }).then((cachedPage) => {
        return cachedPage || fetch(event.request);
      })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cachedResponse) => {
      if (cachedResponse) return cachedResponse;

      return fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return networkResponse;
      });
    })
  );
});