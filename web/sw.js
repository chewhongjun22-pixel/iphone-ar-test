// The build fingerprints the complete local shell. Never cache other projects
// on the portfolio origin, private event URLs or error responses.
importScripts('./skyport/precache.js');
const { name: CACHE, paths } = self.skyportCache;
const scope = self.registration.scope;
const local = new Set(paths.map(path => new URL(path, scope).href));
// Only navigations confirmed by the server can opt a tab into local assets.
// A new release, a restarted service worker or a different mount without
// this header all use the ordinary network-first path.
const current = new Set();
function remember(id) {
  if (!id) return;
  if (current.size >= 64) current.delete(current.values().next().value);
  current.add(id);
}
async function cached(key) {
  try { return await (await caches.open(CACHE)).match(key); }
  catch { return undefined; }
}

async function installShell() {
  const cache = await caches.open(CACHE);
  const { fingerprints } = self.skyportCache;
  const pending = new Set(local);
  // A previous installation may be from before Cloudflare packaging.
  // Only copy a complete, byte-identical response. Pages always refetch
  // so an old document policy or release token can never be carried over.
  if (fingerprints && self.crypto?.subtle) {
    const previous = (await caches.keys()).reverse().find(k => k !== CACHE &&
      /^bay-ar-[0-9a-f]{16}(-[0-9a-f]{12})?$/.test(k));
    if (previous) {
      const old = await caches.open(previous);
      for (const [path, hash] of Object.entries(fingerprints)) {
        const key = new URL(path, scope).href;
        if (!pending.has(key) || key.endsWith('.html')) continue;
        try {
          const copy = await old.match(key);
          if (copy?.status !== 200 || copy.redirected) continue;
          const digest = await self.crypto.subtle.digest('SHA-256', await copy.clone().arrayBuffer());
          if (btoa(String.fromCharCode(...new Uint8Array(digest))) !== hash) continue;
          await cache.put(key, copy);
          pending.delete(key);
        } catch { /* Eviction or unreadable entry. Fetch this file normally. */ }
      }
    }
  }
  await cache.addAll([...pending]);
  await self.skipWaiting();
}

self.addEventListener('install', event => {
  event.waitUntil(installShell());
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
  const plain = !url.search && !request.headers?.has('Range');
  url.search = '';
  const key = url.href === scope ? new URL('index.html', scope).href : url.href;
  if (!local.has(key)) return;
  const page = key.endsWith('.html');
  event.respondWith((async () => {
    if (plain && !page && current.has(event.clientId)) {
      const localCopy = await cached(key);
      if (localCopy) {
        if (request.destination === 'worker') remember(event.resultingClientId);
        return localCopy;
      }
    }
    try {
      const response = await fetch(request);
      if (page && request.mode === 'navigate' && response.ok &&
          response.headers.get('X-Skyport-Shell') === CACHE) remember(event.resultingClientId);
      return response;
    } catch {
      // Offline mission bookmarks share the cached page and keep their query.
      return (await cached(key)) || Response.error();
    }
  })());
});
