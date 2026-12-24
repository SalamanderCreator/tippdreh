"use strict";
// Kleiner Speicher (IndexedDB), den Seite und Service Worker gemeinsam lesen: Anmeldung.
self.fernDb = (function () {
  const auf = () => new Promise((ok, nein) => {
    const r = indexedDB.open("fernschnitt", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("werte");
    r.onsuccess = () => ok(r.result); r.onerror = () => nein(r.error);
  });
  const tun = async (art, f) => {
    const db = await auf();
    try {
      return await new Promise((ok, nein) => {
        const t = db.transaction("werte", art), r = f(t.objectStore("werte"));
        t.oncomplete = () => ok(r.result); t.onerror = () => nein(t.error);
      });
    } finally { db.close(); }
  };
  return { lesen: (k) => tun("readonly", s => s.get(k)), schreiben: (k, w) => tun("readwrite", s => s.put(w, k)), loeschen: (k) => tun("readwrite", s => s.delete(k)) };
})();
