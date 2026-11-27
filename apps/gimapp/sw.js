const CACHE_NAME = 'gimapp-runtime-v1';
const APP_SCOPE = new URL(self.registration.scope);

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(
      cacheNames
        .filter(name => name.startsWith('gimapp-runtime-') && name !== CACHE_NAME)
        .map(name => caches.delete(name))
    );
    await self.clients.claim();
  })());
});

function shouldHandle(request) {
  if (request.method !== 'GET') return false;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  if (!url.pathname.startsWith(APP_SCOPE.pathname)) return false;

  const staticExtension = /\.(?:html?|js|mjs|css|json|png|jpe?g|webp|svg|ico|woff2?|ttf)$/i;
  return (
    request.destination === 'document' ||
    request.destination === 'script' ||
    request.destination === 'style' ||
    request.destination === 'image' ||
    request.destination === 'font' ||
    request.destination === 'manifest' ||
    staticExtension.test(url.pathname)
  );
}

function cacheKeyFor(request) {
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    url.search = '';
    url.hash = '';
    return new Request(url.href, { method: 'GET' });
  }
  return request;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (!shouldHandle(request)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cacheKey = cacheKeyFor(request);

    try {
      // Bypass the browser HTTP cache so a page reload checks the published files.
      const response = await fetch(request, { cache: 'no-store' });

      if (response.ok && response.type === 'basic') {
        await cache.put(cacheKey, response.clone());
      }

      if (response.status >= 500) {
        return (await cache.match(cacheKey)) || response;
      }

      return response;
    } catch (error) {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;

      if (request.mode === 'navigate') {
        const appEntry = new URL('index.html', APP_SCOPE);
        const fallback = await cache.match(appEntry.href);
        if (fallback) return fallback;
      }

      return Response.error();
    }
  })());
});
