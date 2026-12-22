// Service worker : réseau d'abord quand il y en a (mises à jour immédiates),
// cache sinon (hors ligne). Changer VERSION à chaque mise à jour.
const VERSION = 'to2go-v0.12.12';
const TILES = 'to2go-tiles'; // carte hors ligne : gardée d'une version à l'autre
const SHELL = [
  './', 'index.html', 'styles.css', 'app.js', 'db.js', 'briefing.js', 'aviobook.js', 'prep.js', 'render.js', 'airports.js', 'manifest.webmanifest',
  'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs',
  'inflight.js', 'sun.js', 'rwy.js', 'drive.js', 'sync.js', 'viewer.js', 'thumbs.js', 'opslib.js', 'tools.js', 'vendor/leaflet/leaflet-src.esm.js', 'vendor/leaflet/leaflet.css', 'data/fir.json', 'data/ap.json', 'data/borders.json',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'mrc/index.html',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' évite de remettre en cache une ancienne version gardée par le navigateur.
  e.waitUntil(caches.open(VERSION)
    .then((c) => Promise.all(SHELL.map((u) => fetch(new Request(u, { cache: 'reload' })).then((r) => { if (r.ok) return c.put(u, r); }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== TILES).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (/\/tiles\/\d+\/\d+\/\d+\.jpg$/.test(new URL(req.url).pathname)) {
    // Tuiles de carte : cache d'abord (elles ne changent pas).
    e.respondWith(caches.open(TILES).then(async (c) => (await c.match(req, { ignoreSearch: true })) || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(req, { cache: 'no-cache', signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      return (await cache.match(req, { ignoreSearch: true })) || (await caches.match(req, { ignoreSearch: true })) || Response.error();
    }
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'version') e.source.postMessage({ version: VERSION });
});
