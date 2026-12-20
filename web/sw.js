// The build fingerprints the complete local shell. Never cache other projects
// on the portfolio origin, private event URLs or error responses.
importScripts('./skyport/precache.js');
const { name: CACHE, paths } = self.skyportCache;
const scope = self.registration.scope;
const local = new Set(paths.map(path => new URL(path, scope).href));
// Track the release of each navigation, including cached documents. An
// unknown tab stays network-first. A confirmed newer page cannot fall back
// to older scripts if the phone goes offline partway through its load.
const matching = new Map();
function remember(id, same) {
  if (!id || same === undefined) return;
  if (matching.size >= 64) matching.delete(matching.keys().next().value);
  matching.set(id, same);
}
let opened;
async function cached(key) {
  try {
    opened ??= caches.open(CACHE);
    return await (await opened).match(key);
  } catch { opened = undefined; }
}

// Start with the open game. Fetch the rest in small groups so a first
// visit cannot queue the entire offline library ahead of player actions.
// Which tab was most recently focused is only a scheduling hint. Every
// successful install still contains all three games and both maps.
async function orderedDownloads(pending) {
  let page;
  try {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = windows.find(client => client.url.startsWith(scope));
    if (tab) page = new URL(tab.url);
  } catch { /* A background update may have no accessible windows. */ }
  if (!page) return [...pending];
  const baylight = page.pathname.endsWith('/baylight.html');
  const reach = page.searchParams.get('map') === 'reach' ||
    (!page.searchParams.has('map') && page.searchParams.has('room'));
  const first = [], later = [];
  for (const url of pending) {
    const path = url.slice(scope.length);
    const shared = path.startsWith('vendor/') || path === 'js/session.js';
    let priority = shared || path.startsWith('baylight') === baylight;
    if (baylight && path.startsWith('baylight/')) {
      if (path.startsWith('baylight/marina-')) priority = !reach;
      if (/^baylight\/(reach[-.]|relief\.png|(?:canopy|floor|tufts)\.webp)/.test(path)) priority = reach;
    }
    (priority ? first : later).push(url);
  }
  return first.concat(later);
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
  const queue = await orderedDownloads(pending);
  const batch = 12;
  for (let i = 0; i < queue.length; i += batch) {
    await cache.addAll(queue.slice(i, i + batch));
  }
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
  const plain = !url.search && !request.headers?.has('Range');
  url.search = '';
  const key = url.href === scope ? new URL('index.html', scope).href : url.href;
  if (!local.has(key)) return;
  const page = key.endsWith('.html');
  event.respondWith((async () => {
    const same = matching.get(event.clientId);
    let response = plain && !page && same ? await cached(key) : undefined;
    if (!response) {
      try { response = await fetch(request); }
      catch {
        if (!page && same === false) return Response.error();
        // Offline mission bookmarks share the cached page and keep their query.
        response = await cached(key);
        if (!response) return Response.error();
      }
    }
    if (page && request.mode === 'navigate' && response.ok) {
      const release = response.headers.get('X-Skyport-Shell');
      if (release) remember(event.resultingClientId, release === CACHE);
    } else if (request.destination === 'worker') {
      remember(event.resultingClientId, same);
    }
    return response;
  })());
});
