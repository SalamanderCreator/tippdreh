// Offline: App-Dateien aus dem Netz, ohne Netz aus dem Cache. Die Tipps selbst liegen im localStorage.
const CACHE = 'tippdreh-v5';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'zugang.js', 'leiste.js', 'manifest.webmanifest', 'icon.svg', 'videoeditor-192.png',
  ...['', 'index.html', 'reels.html', 'style.css', 'app.js', 'ausrichten.js', 'sprache.js', 'varianten.js', 'tippdreh.js', 'ablage.js', 'planen.js', 'paket.js', 'wolke.js', 'reels.js'].map((x) => 'schnitt/' + x)];
const LIB = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.80.0/+esm', 'https://cdn.jsdelivr.net/npm/mediabunny@1.66.8/dist/bundles/mediabunny.min.mjs'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).then(() => Promise.all(LIB.map((x) => c.add(x).catch(() => {}))))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const neu = await caches.open(CACHE);
    for (const k of (await caches.keys()).filter((x) => x.startsWith('tippdreh-') && x !== CACHE)) {
      const alt = await caches.open(k);             // schon geladene Bibliotheken behalten, sonst ginge der Schnitt offline erst wieder nach dem nächsten Laden
      for (const r of await alt.keys()) if (new URL(r.url).origin !== location.origin && !await neu.match(r)) await neu.put(r, await alt.match(r));
      await caches.delete(k);
    }
    await self.clients.claim();
  })());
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
