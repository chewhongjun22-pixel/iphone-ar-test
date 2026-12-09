// Offline cache: app shell + map data + three.js from the CDN.
const CACHE = 'bay-ar-v3';
const SHELL = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'data/marina.json',
  'js/main.js', 'js/city.js', 'js/landmarks.js', 'js/drone.js', 'js/scenarios.js', 'js/ar.js', 'js/files.js', 'js/sfx.js', 'vendor/dl01-model.js', 'assets/dl01.svg',
  'icons/icon.svg', 'icons/icon-180.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// network first for our own files (so updates land), cache first for the versioned CDN
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request)));
});
