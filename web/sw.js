// The build fingerprints the complete local shell. Never cache other projects
// on the portfolio origin, private event URLs or error responses.
importScripts('./skyport/precache.js');
const { name: CACHE, paths } = self.skyportCache;
const scope = self.registration.scope;
const local = new Set(paths.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...local])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k.startsWith('bay-ar-') && k !== CACHE).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Classic AR loads pinned Ionic web components on demand.
  if (url.origin === 'https://cdn.jsdelivr.net' && url.pathname.startsWith('/npm/@ionic/core@8.4.1/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const saved = await cache.match(request);
      if (saved) return saved;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    })());
    return;
  }
  url.search = '';
  const key = url.href === scope ? new URL('index.html', scope).href : url.href;
  if (!local.has(key)) return;
  // Serve new deployments immediately online. Mission bookmarks share the
  // cached HTML when offline and the page still reads the original query.
  event.respondWith(fetch(request).catch(async () => {
    const fallback = await (await caches.open(CACHE)).match(key);
    return fallback || Response.error();
  }));
});
