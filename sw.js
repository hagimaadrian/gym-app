// Service worker: aplicatia merge si fara internet.
// Cu internet: ia mereu versiunea de pe server (max 4 s), altfel foloseste copia salvata pe telefon.
const CACHE = 'gym-v1.10.0';
const FILES = ['./', 'index.html', 'app.js', 'style.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function fromNetwork(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    return await fetch(url, { cache: 'no-store', credentials: 'same-origin', signal: ctrl.signal });
  } finally { clearTimeout(t); }
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // sincronizarea cu Google trece direct
  const key = url.origin + url.pathname; // fara ?parametri
  e.respondWith((async () => {
    try {
      const net = await fromNetwork(key);
      if (net.ok) { const copy = net.clone(); const c = await caches.open(CACHE); await c.put(key, copy); }
      return net;
    } catch (err) {
      const c = await caches.open(CACHE);
      return (await c.match(key)) || (await c.match(e.request, { ignoreSearch: true })) || (await c.match(new URL('./', location).href)) || Response.error();
    }
  })());
});
