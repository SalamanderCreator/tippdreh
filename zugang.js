'use strict';
// Eine Anmeldung für die ganze App (Tipps, Schnitt am Handy, Laptop). Klassisches Skript, damit es auch der Service
// Worker von editor/ laden kann: der kommt nicht an den localStorage, deshalb liegt die Anmeldung in der IndexedDB.
// Format und Sperre („lock:td-auth“) sind die von supabase-js: Seite und Service Worker erneuern nie gleichzeitig.
self.TD = (function () {
  const URL_ = 'https://whfglxgmhujphrbyglnv.supabase.co', KEY = 'sb_publishable_GFtsusZkuRHl8JzWlWeBhg_3oxPnwsj', AUTH = 'td-auth';
  class Meldung extends Error { constructor(text, status) { super(text); this.status = status; } }

  // ---- kleiner Speicher (Name aus der ersten Fassung von editor/)
  const auf = () => new Promise((ok, nein) => {
    const r = indexedDB.open('fernschnitt', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('werte');
    r.onsuccess = () => ok(r.result); r.onerror = () => nein(r.error);
  });
  async function tun(art, f) {
    const db = await auf();
    try {
      return await new Promise((ok, nein) => {
        const t = db.transaction('werte', art), r = f(t.objectStore('werte'));
        t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => nein(t.error);
      });
    } finally { db.close(); }
  }
  const db = { lesen: (k) => tun('readonly', (s) => s.get(k)), schreiben: (k, w) => tun('readwrite', (s) => s.put(w, k)), loeschen: (k) => tun('readwrite', (s) => s.delete(k)) };

  // ---- Speicher für supabase-js; übernimmt vorhandene Anmeldungen (localStorage von Tippdreh, sonst die von editor/)
  const speicher = {
    async getItem(k) {
      const da = await db.lesen(k);
      if (da) return da;
      let alt = null;
      try { alt = self.localStorage ? localStorage.getItem(k) : null; } catch { /* Service Worker */ }
      if (!alt && k === AUTH) {
        const s = await db.lesen('sitzung');
        if (s && s.refresh) alt = JSON.stringify({ access_token: s.access, refresh_token: s.refresh, token_type: 'bearer', expires_in: 0, expires_at: 1, user: { id: s.nutzer } });
      }
      if (alt) { await db.schreiben(k, alt); try { localStorage.removeItem(k); } catch { /* egal */ } if (k === AUTH) await db.loeschen('sitzung'); }
      return alt;
    },
    async setItem(k, w) { await db.schreiben(k, w); },
    async removeItem(k) { await db.loeschen(k); if (k === AUTH) await db.loeschen('sitzung'); try { localStorage.removeItem(k); } catch { /* egal */ } },
  };

  async function gesperrt(f) {
    if (!navigator.locks) return f();
    const c = new AbortController(), t = setTimeout(() => c.abort(), 10000);
    try { return await navigator.locks.request('lock:' + AUTH, { signal: c.signal }, () => { clearTimeout(t); return f(); }); }
    catch (e) { if (e.name === 'AbortError') throw new Meldung('Die Anmeldung ist gerade beschäftigt. Bitte noch einmal versuchen.', 503); throw e; }
    finally { clearTimeout(t); }
  }
  const lesen = async () => { try { return JSON.parse(await speicher.getItem(AUTH)); } catch { return null; } };
  const frisch = (s) => s && s.access_token && s.expires_at * 1000 > Date.now() + 120000;

  // Gültige Anmeldung, bei Bedarf erneuert. Fehler: status 401 = neu anmelden, 503 = gerade kein Netz
  async function sitzung() {
    let s = await lesen();
    if (frisch(s)) return s;
    return gesperrt(async () => {
      s = await lesen();
      if (!s || !s.refresh_token) throw new Meldung('Nicht angemeldet.', 401);
      if (frisch(s)) return s;
      let r;
      try {
        r = await fetch(`${URL_}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh_token }) });
      } catch { throw new Meldung('Kein Internet.', 503); }
      if ([400, 401, 403].includes(r.status)) throw new Meldung('Anmeldung abgelaufen.', 401);
      if (!r.ok) throw new Meldung('Anmeldung gerade nicht möglich.', 503);
      const d = await r.json();
      if (!d.expires_at) d.expires_at = Math.floor(Date.now() / 1000) + d.expires_in;
      await speicher.setItem(AUTH, JSON.stringify(d));
      return d;
    });
  }

  // Ist der Laptop da? Er meldet sich etwa alle 15 bis 25 Sekunden, solange der Videoeditor offen ist.
  async function laptop() {
    const s = await sitzung();
    let r;
    try { r = await fetch(`${URL_}/rest/v1/fern_stand?select=gesehen,version`, { headers: { apikey: KEY, Authorization: `Bearer ${s.access_token}`, 'Accept-Profile': 'tippdreh' } }); }
    catch { throw new Meldung('Kein Internet.', 503); }
    if (!r.ok) throw new Meldung(`Datenbank: ${r.status}`, 502);
    const z = (await r.json())[0] || {};
    return { da: !!z.gesehen && Date.now() - new Date(z.gesehen) < 90000, gesehen: z.gesehen || null, version: z.version || null };
  }
  return { url: URL_, key: KEY, schema: 'tippdreh', AUTH, Meldung, db, speicher, sitzung, laptop };
})();
