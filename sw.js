const CACHE_PREFIX = 'choro-assistant-';
const CACHE_NAME = `${CACHE_PREFIX}2.0.2+2`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      if (!navigator.onLine) {
        console.warn('[SW] Skipping precache: browser is offline.');
        return;
      }

      try {
        const cache = await caches.open(CACHE_NAME);
        const response = await fetch('precache.json', { cache: 'no-store' });
        if (!response.ok) throw new Error(`precache.json HTTP ${response.status}`);

        const files = await response.json();
        const urlsToCache = ['./', 'index.html', ...files];

        // Fetch sequentially in small batches (5 at a time) so GitHub Pages doesn't throttle/drop connections
        const BATCH_SIZE = 5;
        for (let i = 0; i < urlsToCache.length; i += BATCH_SIZE) {
          const batch = urlsToCache.slice(i, i + BATCH_SIZE);
          await Promise.all(
            batch.map(async (url) => {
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
        }
        console.log(`[SW] Precached ${urlsToCache.length} files into ${CACHE_NAME}`);
      } catch (err) {
        console.error('[SW] Install failed:', err);
        throw err; // Tells browser install failed so it doesn't activate an empty cache
      }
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

  // Prefer the deployed version, but keep the cached value available offline.
  if (new URL(event.request.url).pathname.endsWith('/version.json')) {
    event.respondWith(
      (async () => {
        let response;
        try {
          response = await fetch(event.request, { cache: 'no-store' });
        } catch (error) {
          const cachedResponse = await caches.match(event.request, {
            ignoreSearch: true,
          });
          if (cachedResponse) return cachedResponse;
          throw error;
        }

        if (response.ok) {
          try {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(event.request, response.clone());
          } catch (error) {
            console.warn('[SW] Failed to cache version.json:', error);
          }
        }
        return response;
      })()
    );
    return;
  }

  // 1. Handle HTML5 <audio>/<video> Range requests from Cache Storage
  if (event.request.headers.has('range')) {
    event.respondWith(handleRangeRequest(event.request));
    return;
  }

  // 2. Handle page navigations offline
  if (event.request.mode === 'navigate') {
    const requestUrl = new URL(event.request.url);
    const scopeUrl = new URL(self.registration.scope);

    // Get the path relative to the PWA installation directory.
    const relativePath = requestUrl.pathname.startsWith(scopeUrl.pathname)
      ? requestUrl.pathname.slice(scopeUrl.pathname.length)
      : '';

    // Actual HTML documents inside assets must NOT receive index.html.
    if (relativePath.startsWith('assets/')) {
      event.respondWith(
        caches.match(event.request, { ignoreSearch: true })
          .then((cachedFile) => cachedFile || fetch(event.request))
      );
      return;
    }

    // Flutter application routes receive the application shell.
    event.respondWith(
      caches.match(
        new URL('index.html', self.registration.scope).href,
        { ignoreSearch: true }
      ).then((cachedPage) => cachedPage || fetch(event.request))
    );
    return;
  }

  // 3. Standard asset lookup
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

async function handleRangeRequest(request) {
  // Strip the Range header when looking up the full file in Cache Storage
  const cachedResponse = await caches.match(request.url, { ignoreSearch: true });
  if (!cachedResponse) {
    return fetch(request);
  }

  const arrayBuffer = await cachedResponse.arrayBuffer();
  const rangeHeader = request.headers.get('range');
  const bytesMatch = /^bytes=(\d+)-(\d+)?$/g.exec(rangeHeader);

  if (!bytesMatch) {
    return new Response(arrayBuffer, {
      status: 200,
      headers: cachedResponse.headers,
    });
  }

  const start = Number(bytesMatch[1]);
  const end = bytesMatch[2] ? Number(bytesMatch[2]) : arrayBuffer.byteLength - 1;
  const slicedBuffer = arrayBuffer.slice(start, end + 1);

  const headers = new Headers(cachedResponse.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${arrayBuffer.byteLength}`);
  headers.set('Content-Length', String(slicedBuffer.byteLength));

  return new Response(slicedBuffer, {
    status: 206,
    statusText: 'Partial Content',
    headers,
  });
}