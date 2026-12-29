// Service worker : garde l'appli sur le téléphone pour qu'elle marche hors ligne.
// Incrémente VERSION à chaque modification des fichiers pour forcer la mise à jour.
const VERSION = 'cartes-v1';
const LOGOS = 'cartes-logos'; // conservé d'une version à l'autre
const FILES = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './barcode.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== VERSION && k !== LOGOS).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // On ne touche qu'aux fichiers de l'appli. Les appels Apps Script passent directement.
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(event.request).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          const cache = url.pathname.includes('/logos/') ? LOGOS : VERSION;
          caches.open(cache).then((c) => c.put(event.request, copy));
        }
        return res;
      }).catch(() => cached);
      // Cache d'abord (instantané, hors ligne), mise à jour en arrière-plan
      return cached || network;
    })
  );
});
