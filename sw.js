// Offline layer (KOLCSON-DEC-005): the fresh file when there is a network, the cached one without.
const PREFIX = 'kolcsonadtam-';
const CACHE = `${PREFIX}v2`;
const FILES = [
  './', 'index.html', 'style.css', 'app.js', 'logic.js', 'storage.js',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // The origin is shared with the owner's other pages: only our own old caches go.
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names
      .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
      .map((name) => caches.delete(name))))
    .then(() => self.clients.claim()));
});

// An error page, or a sign-in page of a public network, is not our file.
function isUsable(response, cached) {
  const type = (r) => (r.headers.get('content-type') ?? '').split(';')[0];
  return response.ok && !response.redirected && type(response) === type(cached);
}

async function answer(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  try {
    // no-cache: ask the server, not the browser's own HTTP cache.
    const response = await fetch(request.url, { cache: 'no-cache' });
    if (cached && !isUsable(response, cached)) return cached;
    if (response.ok && !response.redirected) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'GET' && new URL(request.url).origin === self.location.origin) {
    event.respondWith(answer(request));
  }
});
