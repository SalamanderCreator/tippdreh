// Fertige Videos liegen im Speicher des Handys, damit sie noch da sind, wenn Chrome die Seite zwischendurch schließt.
const oeffnen = () => new Promise((ok, nein) => { const r = indexedDB.open('wandertipp-fertig', 1); r.onupgradeneeded = () => r.result.createObjectStore('videos'); r.onsuccess = () => ok(r.result); r.onerror = () => nein(r.error); });
async function mit(art, tu) {
  const d = await oeffnen();
  try { return await new Promise((ok, nein) => { const t = d.transaction('videos', art), r = tu(t.objectStore('videos')); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => nein(t.error); }); } finally { d.close(); }
}
export const ablegen = (e) => mit('readwrite', (s) => s.put(e, e.name));
export const leeren = () => mit('readwrite', (s) => s.clear());
export const holen = () => mit('readonly', (s) => s.getAll()).catch(() => []);
