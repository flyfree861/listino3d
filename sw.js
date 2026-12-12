// Service worker: rende l'app installabile e utilizzabile anche senza internet.
const CACHE = 'listino3d-v23';   // stesso valore di APP_VERSION in app.js e di version.json
const SHELL = [
  './', './index.html', './app.js', './calc.js', './viewer.js', './cliente.html', './cliente.js', './firebase-config.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];
const CDN_HOSTS = ['cdnjs.cloudflare.com', 'www.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !CDN_HOSTS.includes(url.hostname)) return; // Firestore/Auth passano diretti

  if (sameOrigin) {
    // File dell'app: prima la rete (così gli aggiornamenti arrivano), se offline la copia salvata
    e.respondWith(
      // no-cache: chiede sempre al server se il file è cambiato (niente versioni vecchie dalla cache del browser)
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
        if (url.pathname.endsWith('/version.json')) return res;
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
    );
  } else {
    // Librerie da CDN (versioni fisse): prima la copia salvata
    e.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((res) => {
        if (res.ok || res.type === 'opaque') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }))
    );
  }
});
