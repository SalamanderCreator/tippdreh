// Offline: App-Dateien aus dem Netz, ohne Netz aus dem Cache. Die Tipps selbst liegen im localStorage.
const CACHE = 'tippdreh-v1';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png'];
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.80.0/+esm';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).then(() => c.add(LIB).catch(() => {}))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('tippdreh-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const eigen = url.origin === location.origin && url.pathname.startsWith(new URL(self.registration.scope).pathname);
  const lib = url.hostname === 'cdn.jsdelivr.net';
  if (!eigen && !lib) return;               // Datenbank immer live
  e.respondWith(fetch(eigen ? new Request(e.request, { cache: 'no-cache' }) : e.request).then((r) => {
    if (r.ok) { const kopie = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, kopie)); }
    return r;
  }).catch(() => caches.match(e.request).then((r) => r || (eigen ? caches.match('index.html') : undefined))));
});
