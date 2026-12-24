"use strict";
// Leitet alle Anfragen der Oberfläche (/api/…, /static/…) als Auftrag über Supabase an den Laptop.
importScripts("config.js", "speicher.js");
const PAKET = "fern-paket", BILDER = "fern-bilder", HUELLE = "fern-huelle-1";
const BASIS = new URL(self.registration.scope).pathname;
const HUELLE_DATEIEN = ["./", "index.html", "config.js", "speicher.js", "start.js", "manifest.webmanifest", "icon.png"];
const NICHT_DA_S = 20;                       // so lange darf der Laptop brauchen, einen Auftrag anzunehmen
const LANG_S = 280;                          // danach gibt das Handy auf (Rechnen läuft am Laptop weiter)
const schlaf = (ms) => new Promise(ok => setTimeout(ok, ms));
const jsonAntwort = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });
class Meldung extends Error { constructor(text, status) { super(text); this.status = status; } }

self.addEventListener("install", (e) => e.waitUntil(caches.open(HUELLE).then(c => c.addAll(HUELLE_DATEIEN)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("fern-huelle") && k !== HUELLE) await caches.delete(k);
  await self.clients.claim();
})()));

// ------------------------------------------------------------ Anmeldung

let erneuern = null;
async function sitzung() {
  const s = await fernDb.lesen("sitzung");
  if (!s) throw new Meldung("Nicht angemeldet.", 401);
  if (s.bis > Date.now()) return s;
  erneuern = erneuern || (async () => {
    const r = await fetch(`${FERN.url}/auth/v1/token?grant_type=refresh_token`, { method: "POST", headers: { apikey: FERN.key, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: s.refresh }) });
    if (r.status >= 400 && r.status < 500) throw new Meldung("Anmeldung abgelaufen.", 401);
    if (!r.ok) throw new Meldung("Anmeldung gerade nicht möglich.", 503);
    const d = await r.json(), neu = { access: d.access_token, refresh: d.refresh_token, bis: Date.now() + (d.expires_in - 120) * 1000, nutzer: d.user.id };
    await fernDb.schreiben("sitzung", neu);
    return neu;
  })().finally(() => { erneuern = null; });
  return erneuern;
}
async function sb(methode, pfad, daten, kopf = {}) {
  const s = await sitzung();
  let r;
  try {
    r = await fetch(FERN.url + pfad, { method: methode, body: daten, headers: { apikey: FERN.key, Authorization: `Bearer ${s.access}`,
      [methode === "GET" ? "Accept-Profile" : "Content-Profile"]: FERN.schema, ...kopf } });
  } catch (e) { throw new Meldung("Kein Internet.", 503); }
  if (!r.ok) throw new Meldung(`Datenbank: ${r.status} ${(await r.text()).slice(0, 200)}`, 502);
  return r;
}

// ------------------------------------------------------------ Aufträge: gesammelt abschicken, gemeinsam auf Antwort warten

let stapel = [], stapelT = null, wartet = new Map(), fragt = false;
function b64(puffer) {
  const u = new Uint8Array(puffer); let s = "";
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
  return btoa(s);
}
async function auftrag(methode, pfad, art, inhalt) {
  const id = crypto.randomUUID(), a = { id, methode, pfad, art: art || null, rumpf: null, ablage: null };
  if (inhalt && inhalt.byteLength > 200000) {
    a.ablage = `${(await sitzung()).nutzer}/rein/${id}`;
    await sb("POST", `/storage/v1/object/fern/${a.ablage}`, inhalt, { "Content-Type": "application/octet-stream" });
  } else if (inhalt && inhalt.byteLength) a.rumpf = b64(inhalt);
  return new Promise((ok, nein) => {
    stapel.push(a);
    wartet.set(id, { ok, nein, seit: 0 });
    stapelT = stapelT || setTimeout(abschicken, 30);
  });
}
async function abschicken() {
  const jetzt = stapel; stapel = []; stapelT = null;
  try {
    await sb("POST", "/rest/v1/fern_auftraege", JSON.stringify(jetzt), { "Content-Type": "application/json", Prefer: "return=minimal" });
    for (const a of jetzt) { const w = wartet.get(a.id); if (w) w.seit = Date.now(); }
    fragen();
  } catch (e) { for (const a of jetzt) { wartet.get(a.id)?.nein(e); wartet.delete(a.id); } }
}
async function fragen() {
  if (fragt) return;
  fragt = true;
  let fehler = 0;
  try {
    while (true) {
      const offen = [...wartet].filter(([, w]) => w.seit);
      if (!offen.length) break;
      const juengster = Math.min(...offen.map(([, w]) => Date.now() - w.seit));
      await schlaf(juengster < 8000 ? 350 : juengster < 30000 ? 900 : 2000);
      let zeilen;
      try {
        zeilen = await (await sb("GET", `/rest/v1/fern_auftraege?select=id,status,antwort&id=in.(${offen.slice(0, 60).map(([id]) => id).join(",")})`)).json();
        fehler = 0;
      } catch (e) {
        if (e.status === 401 || ++fehler > 8) { for (const [id, w] of offen) { w.nein(e); wartet.delete(id); } break; }
        await schlaf(1500); continue;
      }
      const nach = new Map(zeilen.map(z => [z.id, z]));
      for (const [id, w] of offen.slice(0, 60)) {
        const z = nach.get(id), s = (Date.now() - w.seit) / 1000;
        if (z && z.status === "fertig") { w.ok(z.antwort); wartet.delete(id); }
        else if ((!z || z.status === "neu") && s > NICHT_DA_S) {
          // zurücknehmen, damit der Befehl nicht später doch noch ausgeführt wird; hat der Laptop ihn eben genommen → weiter warten
          const weg = await (await sb("DELETE", `/rest/v1/fern_auftraege?id=eq.${id}&status=eq.neu&select=id`, null, { Prefer: "return=representation" })).json().catch(() => null);
          if (z && weg && !weg.length) continue;
          w.nein(new Meldung("Der Laptop antwortet nicht. Ist er an und der Videoeditor offen?", 504)); wartet.delete(id);
        } else if (s > LANG_S) { w.nein(new Meldung("Das dauert ungewöhnlich lange. Der Laptop rechnet vielleicht noch – schau gleich noch einmal nach.", 504)); wartet.delete(id); }
      }
    }
  } catch (e) { for (const [id, w] of wartet) { w.nein(e); wartet.delete(id); } }
  finally { fragt = false; if ([...wartet.values()].some(w => w.seit)) fragen(); }
}
async function auspacken(a) {
  if (a.adresse) return Response.redirect(a.adresse, 302);        // Video: direkt aus dem privaten Speicher (Spulen geht)
  let daten;
  if (a.ablage) daten = await (await fetch(a.ablage)).arrayBuffer();
  else daten = Uint8Array.from(atob(a.b64 || ""), c => c.charCodeAt(0));
  const strom = a.gz ? new Response(daten).body.pipeThrough(new DecompressionStream("gzip")) : daten;
  return new Response([204, 304].includes(a.status) ? null : strom, { status: a.status, headers: { "Content-Type": a.art } });
}

// ------------------------------------------------------------ Oberfläche (Paket vom Laptop, bleibt auf dem Handy)

const seite = () => new URL("fern-seite", self.registration.scope).href;
async function paketVersion() { const r = await (await caches.open(PAKET)).match(seite()); return r ? r.headers.get("x-version") : null; }
let holt = null;
function paketHolen() {
  holt = holt || (async () => {
    const d = await (await auspacken(await auftrag("GET", "/fern/paket"))).json();
    if (!d.dateien) throw new Meldung(d.fehler || "Oberfläche nicht bekommen.", 502);
    const c = await caches.open(PAKET);
    for (const [pfad, f] of Object.entries(d.dateien))
      await c.put(pfad === "seite" ? seite() : new URL(pfad, location.origin).href, new Response(Uint8Array.from(atob(f.b64), x => x.charCodeAt(0)), { headers: { "Content-Type": f.art, "x-version": d.version } }));
  })().finally(() => { holt = null; });
  return holt;
}
async function app(laden) {
  const alt = await paketVersion();
  let fehler = null;
  try {
    await sitzung();
    const s = await Promise.race([sb("GET", "/rest/v1/fern_stand?select=version").then(r => r.json()), schlaf(4000).then(() => null)]);
    if (!alt || (s && s[0] && s[0].version && s[0].version !== alt)) await paketHolen();
  } catch (e) { fehler = e; }
  if (fehler && (fehler.status === 401 || !alt)) return laden ? jsonAntwort({ fehler: fehler.message }, fehler.status || 500) : Response.redirect(self.registration.scope, 302);
  if (laden) return jsonAntwort({ ok: true });
  const r = await (await caches.open(PAKET)).match(seite());
  return new Response(r.body, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// ------------------------------------------------------------ Verteiler

const GEBREMST = /^\/api\/(laeufe|handy\/laeufe|kalender_abgleich_stand|ig_fortschritt|yt_nachpflege_stand|nachtlauf|anmeldungen)$/;
const laufend = new Map(), zuletzt = new Map();
async function weiter(req, url) {
  const pfad = url.pathname + url.search;
  if (req.method !== "GET") {
    zuletzt.clear();                                              // nach einem Befehl gleich den neuen Stand zeigen
    return auspacken(await auftrag("POST", pfad, req.headers.get("Content-Type"), await req.arrayBuffer()));
  }
  const bild = /^\/api\/(bild|reel_bild|igs_bild)$/.test(url.pathname), c = bild && await caches.open(BILDER);
  if (bild) { const r = await c.match(url.href); if (r) return r; }
  if (GEBREMST.test(url.pathname)) { const z = zuletzt.get(pfad); if (z && Date.now() - z.zeit < 3000) return z.antwort.clone(); }
  if (!laufend.has(pfad)) laufend.set(pfad, auftrag("GET", pfad).then(auspacken).finally(() => laufend.delete(pfad)));
  const r = await laufend.get(pfad);
  if (r.type === "opaqueredirect" || r.status === 302) return Response.redirect(r.headers.get("Location"), 302);
  if (GEBREMST.test(url.pathname)) zuletzt.set(pfad, { zeit: Date.now(), antwort: r.clone() });
  if (bild && r.ok) {
    await c.put(url.href, r.clone());
    if (Math.random() < 0.02) { const k = await c.keys(); for (const x of k.slice(0, Math.max(0, k.length - 3000))) await c.delete(x); }
  }
  return r.clone();
}
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname === BASIS + "app") { e.respondWith(app(url.searchParams.has("laden"))); return; }
  if (url.pathname.startsWith(BASIS)) {
    e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => { if (r.ok && e.request.method === "GET") { const k = r.clone(); caches.open(HUELLE).then(c => c.put(url.origin + url.pathname, k)); } return r; })
      .catch(() => caches.match(url.origin + url.pathname).then(r => r || Response.error())));
    return;
  }
  if (!/^\/(api|static)\//.test(url.pathname)) return;
  e.respondWith((async () => {
    if (url.pathname.startsWith("/static/")) { const r = await (await caches.open(PAKET)).match(url.origin + url.pathname); if (r) return r; }
    try { return await weiter(e.request, url); } catch (f) { return jsonAntwort({ fehler: f.message }, f.status || 500); }
  })());
});
