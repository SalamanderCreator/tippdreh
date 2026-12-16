// Tippdreh – Tipp-Reels unterwegs drehen.
// Liste der offenen Tipps (vom Videobearbeitungsprogramm), je Tipp Hook, Selfie-Text (Teleprompter) und Drehliste
// zum Abhaken. „Aufnahme starten“ … „Fertig“ speichert ein Zeitfenster; das Programm ordnet beim Übertragen der
// Speicherkarte alle Osmo-Clips aus diesem Fenster dem Tipp zu. Alles läuft offline (localStorage) und wird
// abgeglichen, sobald Netz da ist.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const SPEICHER = 'td-daten';
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------------------------------------------------------------- Daten (lokal)
const leer = () => ({ tipps: [], drehs: [], ausgang: { drehs: {}, haken: {} }, laufend: null, filter: 'offen', pt: 24, zuletzt: null, email: '' });
let D = Object.assign(leer(), JSON.parse(localStorage.getItem(SPEICHER) || '{}'));
const sichern = () => localStorage.setItem(SPEICHER, JSON.stringify(D));

const zwei = (n) => String(n).padStart(2, '0');
function lokal(d) { return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}T${zwei(d.getHours())}:${zwei(d.getMinutes())}:${zwei(d.getSeconds())}`; }
const uhrzeit = (iso) => { const d = new Date(iso); return `${zwei(d.getHours())}:${zwei(d.getMinutes())}`; };
const datum = (iso) => { const d = new Date(iso); return `${zwei(d.getDate())}.${zwei(d.getMonth() + 1)}.`; };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));

const tipp = (id) => D.tipps.find((t) => t.id === id);
const drehsVon = (id) => D.drehs.filter((x) => x.tipp_id === id && !x.verworfen).sort((a, b) => a.beginn.localeCompare(b.beginn));
const gedreht = (id) => drehsVon(id).some((x) => x.ende);
const dreh_shots = (t) => (t.shots || []).filter((s) => !s.archiv);
const archiv_shots = (t) => (t.shots || []).filter((s) => s.archiv);

function meldung(text, ms = 2500) {
  const el = $('#meldung');
  el.textContent = text; el.hidden = false;
  clearTimeout(meldung.t); meldung.t = setTimeout(() => (el.hidden = true), ms);
}

// ---------------------------------------------------------------- Supabase
let sb = null, nutzer = null, syncStand = '', syncFehler = false;

async function verbinden() {
  try {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.80.0/+esm');
    sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      db: { schema: 'tippdreh' },
      // eigener Speicherschlüssel: andere Apps unter derselben github.io-Adresse haben ihre eigene Anmeldung
      auth: { persistSession: true, detectSessionInUrl: true, flowType: 'implicit', storageKey: 'td-auth' },
    });
    const { data } = await sb.auth.getSession();
    nutzer = data.session?.user || null;
    sb.auth.onAuthStateChange((_e, s) => setTimeout(() => {
      const vorher = nutzer; nutzer = s?.user || null;
      if (nutzer && !vorher) { abgleichen(); zeigen(); }
    }, 0));
  } catch (e) {
    console.warn('Supabase nicht erreichbar', e);   // offline: lokal weiterarbeiten
  }
}

const pruefe = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

let laeuftAbgleich = null;
function abgleichen() { return (laeuftAbgleich ||= _abgleichen().finally(() => (laeuftAbgleich = null))); }

async function _abgleichen() {
  if (!sb || !nutzer || !navigator.onLine) { syncStand = navigator.onLine ? '' : 'offline'; kopfAktualisieren(); return; }
  try {
    // 1. Ausgang hochladen (Drehs, Haken)
    const drehs = Object.values(D.ausgang.drehs);
    if (drehs.length) {
      pruefe(await sb.from('drehs').upsert(drehs.map((x) => ({ id: x.id, tipp_id: x.tipp_id, beginn: x.beginn, ende: x.ende,
        beginn_lokal: x.beginn_lokal, ende_lokal: x.ende_lokal, utc_versatz_min: x.utc_versatz_min, verworfen: !!x.verworfen }))));
      for (const x of drehs) if (D.ausgang.drehs[x.id] === x) delete D.ausgang.drehs[x.id];
    }
    for (const [id, h] of Object.entries(D.ausgang.haken)) {
      pruefe(await sb.from('tipps').update({ haken: h.haken, haken_geaendert: h.zeit }).eq('id', id));
      if (D.ausgang.haken[id] === h) delete D.ausgang.haken[id];
    }
    sichern();
    // 2. Tipps und Drehs holen
    const tipps = pruefe(await sb.from('tipps').select('id,typ,titel,hook,text,shots,status,sort,aktiv,haken,geaendert').order('sort'));
    const server = pruefe(await sb.from('drehs').select('id,tipp_id,beginn,ende,beginn_lokal,ende_lokal,utc_versatz_min,verworfen,abgeholt').order('beginn', { ascending: false }).limit(500));
    for (const t of tipps) if (D.ausgang.haken[t.id]) t.haken = D.ausgang.haken[t.id].haken;
    D.tipps = tipps;
    const offen = Object.values(D.ausgang.drehs);
    const lauf = D.laufend ? [D.laufend] : [];
    const ids = new Set([...offen, ...lauf].map((x) => x.id));
    D.drehs = [...server.filter((x) => !ids.has(x.id)), ...offen, ...lauf.filter((x) => !offen.some((o) => o.id === x.id))];
    D.zuletzt = new Date().toISOString();
    syncFehler = false; syncStand = '';
    sichern();
  } catch (e) {
    console.warn(e); syncFehler = true; syncStand = 'Abgleich fehlgeschlagen';
  }
  zeigen();
}

// ---------------------------------------------------------------- Aufnahme starten / fertig
function drehStarten(id) {
  if (D.laufend) drehBeenden(true);
  const jetzt = new Date();
  D.laufend = { id: uuid(), tipp_id: id, beginn: jetzt.toISOString(), beginn_lokal: lokal(jetzt), ende: null, ende_lokal: null,
    utc_versatz_min: -jetzt.getTimezoneOffset(), verworfen: false };
  D.drehs.push(D.laufend);
  D.ausgang.drehs[D.laufend.id] = { ...D.laufend };   // Beginn sofort sichern (falls das Handy ausgeht)
  sichern(); zeigen(); abgleichen();
}

function drehBeenden(still = false) {
  const x = D.laufend;
  if (!x) return;
  const jetzt = new Date();
  x.ende = jetzt.toISOString(); x.ende_lokal = lokal(jetzt);
  D.ausgang.drehs[x.id] = { ...x };
  D.laufend = null;
  sichern();
  if (!still) { meldung(`Gespeichert: ${uhrzeit(x.beginn)}–${uhrzeit(x.ende)}`); zeigen(); abgleichen(); }
}

function drehVerwerfen(id) {
  const x = D.drehs.find((d) => d.id === id);
  if (!x || !confirm('Dieses Zeitfenster verwerfen? Die Clips daraus werden dann nicht dem Tipp zugeordnet.')) return;
  x.verworfen = true;
  if (D.laufend?.id === id) { x.ende = new Date().toISOString(); x.ende_lokal = lokal(new Date()); D.laufend = null; }
  D.ausgang.drehs[id] = { ...x };
  sichern(); zeigen(); abgleichen();
}

function haken(id, nr) {
  const t = tipp(id);
  const h = new Set(t.haken || []);
  h.has(nr) ? h.delete(nr) : h.add(nr);
  t.haken = [...h].sort((a, b) => a - b);
  D.ausgang.haken[id] = { haken: t.haken, zeit: new Date().toISOString() };
  sichern(); zeigen(); abgleichen();
}

// ---------------------------------------------------------------- Ansichten
function kopf(titel, zurueck) {
  const stand = syncStand || (D.zuletzt ? `Stand ${datum(D.zuletzt)} ${uhrzeit(D.zuletzt)}` : 'noch nicht abgeglichen');
  const wartet = Object.keys(D.ausgang.drehs).length + Object.keys(D.ausgang.haken).length;
  return `<header class="kopf">${zurueck ? '<button class="knopf leer" data-a="zurueck" aria-label="zurück">←</button>' : ''}
    <h1>${esc(titel)}</h1>
    <span class="sync ${syncFehler || !navigator.onLine ? 'fehler' : ''}" id="sync">${esc(stand)}${wartet ? ` · ${wartet} wartet` : ''}</span>
    ${!zurueck ? '<button class="knopf leer" data-a="abgleich" aria-label="abgleichen">⟳</button>' : ''}</header>`;
}
function kopfAktualisieren() { const el = $('#sync'); if (el) zeigen(); }

function leisteHtml() {
  if (!D.laufend) return '';
  const t = tipp(D.laufend.tipp_id);
  return `<div class="leiste"><div class="innen"><span class="uhr" id="uhr"></span>
    <div style="flex:1;min-width:0"><span class="punkt"></span><b>Aufnahme läuft</b><div class="klein gedimmt" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t?.titel || '')}</div></div>
    ${location.hash !== '#/tipp/' + encodeURIComponent(D.laufend.tipp_id) ? `<button class="knopf" data-a="oeffnen" data-id="${esc(D.laufend.tipp_id)}">Text</button>` : ''}
    <button class="knopf rot" data-a="fertig">■ Fertig</button></div></div>`;
}

function listeHtml() {
  const q = (D.suche || '').toLowerCase();
  let tipps = D.tipps.filter((t) => t.aktiv !== false || gedreht(t.id));
  if (D.filter === 'offen') tipps = tipps.filter((t) => !gedreht(t.id));
  if (D.filter === 'gedreht') tipps = tipps.filter((t) => gedreht(t.id));
  if (q) tipps = tipps.filter((t) => [t.titel, t.hook, t.text, ...(t.shots || []).map((s) => s.text)].join(' ').toLowerCase().includes(q));
  const anmelden = !nutzer && sb ? `<div class="karte">Nicht angemeldet – Tipps werden nicht abgeglichen. <a href="#/anmelden">Anmelden</a></div>` : '';
  const leerText = !D.tipps.length ? 'Noch keine Tipps. Im Videobearbeitungsprogramm „Tipps aufs Handy“ drücken und hier ⟳.' : 'Keine Tipps für diese Auswahl.';
  return kopf('Tipps') + anmelden + `
    <input type="search" id="suche" placeholder="Suchen …" value="${esc(D.suche || '')}">
    <div class="filter">${[['offen', 'Noch zu drehen'], ['gedreht', 'Gedreht'], ['alle', 'Alle']].map(([k, l]) => `<button class="${D.filter === k ? 'an' : ''}" data-a="filter" data-k="${k}">${l}</button>`).join('')}</div>
    ${tipps.length ? tipps.map((t) => {
      const s = dreh_shots(t), h = (t.haken || []).filter((n) => s.some((x) => x.nr === n)).length;
      const lauf = D.laufend?.tipp_id === t.id;
      const m = lauf ? '<span class="marke laeuft">läuft</span>' : gedreht(t.id) ? '<span class="marke gedreht">gedreht</span>'
        : t.status === 'Text frei' ? '<span class="marke frei">Text frei</span>' : `<span class="marke">${esc(t.status || 'Idee')}</span>`;
      return `<button class="karte tipp" data-a="oeffnen" data-id="${esc(t.id)}"><div class="zeile1"><span class="titel">${esc(t.titel || t.id)}</span>${m}</div>
        <div class="klein gedimmt">${s.length} Shots${archiv_shots(t).length ? ` + ${archiv_shots(t).length} aus dem Archiv` : ''}${t.text ? ` · ca. ${Math.max(5, Math.round(t.text.split(/\s+/).length / 2.5))} s Text` : ''}</div>
        ${s.length ? `<div class="balken"><i style="width:${Math.round(100 * h / s.length)}%"></i></div>` : ''}</button>`;
    }).join('') : `<p class="gedimmt">${leerText}</p>`}
    <p class="klein gedimmt" style="margin-top:28px">${nutzer ? `Angemeldet als ${esc(nutzer.email)} · <a href="#" data-a="abmelden">abmelden</a>` : ''}</p>`;
}

function saetze(text) { return (text || '').trim().split(/(?<=[.!?…])\s+/).filter(Boolean); }
// Baukasten (16.12.): Zeilen „[A] …“ = ein Baustein je Zeile, mit Buchstaben davor; alles in einem Take sprechen
function bausteine(text) { return (text || '').split('\n').map((z) => z.match(/^\[([A-Z]\d?)\]\s*(.*)$/)).filter(Boolean); }
function prompterHtml(text) {
  const b = bausteine(text);
  if (b.length) return '<p class="gedimmt klein">Alles nacheinander in einem Take sprechen, kurze Pause zwischen den Bausteinen.</p>'
    + b.map((m) => `<p class="baustein"><span class="bs">${esc(m[1])}</span>${esc(m[2])}</p>`).join('');
  return saetze(text).map((x) => `<p>${esc(x)}</p>`).join('');
}

function tippHtml(id) {
  const t = tipp(id);
  if (!t) return kopf('Tipp', true) + '<p class="gedimmt">Diesen Tipp gibt es nicht mehr.</p>';
  const s = dreh_shots(t), a = archiv_shots(t), h = new Set(t.haken || []);
  const lauf = D.laufend?.tipp_id === id;
  const fenster = drehsVon(id);
  return kopf(t.titel || id, true) + `
    ${t.hook ? `<h2>Hook</h2><div class="hook">${esc(t.hook)}</div>` : ''}
    <h2 style="display:flex;align-items:center">Selfie-Text <span style="flex:1"></span>
      <span class="groesse"><button class="knopf leer klein" data-a="pt" data-d="-2">A−</button><button class="knopf leer klein" data-a="pt" data-d="2">A+</button></span></h2>
    <div class="prompter" style="--pt:${D.pt}px">${t.text ? prompterHtml(t.text) : '<p class="gedimmt">Noch kein Text.</p>'}</div>
    <h2>Drehliste${s.length ? ` (${[...h].filter((n) => s.some((x) => x.nr === n)).length}/${s.length})` : ''}</h2>
    <div class="karte" style="padding:2px 10px">${s.length ? s.map((x) => `<div class="shot ${h.has(x.nr) ? 'ok' : ''}" data-a="haken" data-nr="${x.nr}">
      <span class="box">${h.has(x.nr) ? '✓' : x.nr}</span><span class="was">${esc(x.text)}</span></div>`).join('') : '<p class="gedimmt">Keine Dreh-Shots.</p>'}</div>
    ${a.length ? `<details class="archiv"><summary>Aus dem Archiv, nicht drehen (${a.length})</summary><ul>${a.map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul></details>` : ''}
    <div style="margin:22px 0 8px">${lauf ? '<button class="knopf rot gross" data-a="fertig">■ Fertig</button>'
      : `<button class="knopf haupt gross" data-a="start" data-id="${esc(id)}">● Aufnahme starten</button>`}</div>
    <p class="klein gedimmt">Drücke „Aufnahme starten“, bevor du den ersten Clip zu diesem Tipp drehst, und „Fertig“ nach dem letzten. Alle Clips dazwischen ordnet das Programm diesem Tipp zu.</p>
    ${fenster.length ? `<h2>Zeitfenster</h2><ul class="drehs">${fenster.map((x) => `<li>${datum(x.beginn)} ${uhrzeit(x.beginn)}–${x.ende ? uhrzeit(x.ende) : 'läuft'}
      ${x.abgeholt ? ' · <span style="color:var(--gruen)">übernommen</span>' : D.ausgang.drehs[x.id] ? ' · wartet auf Netz' : ''}
      ${x.abgeholt ? '' : ` · <a href="#" data-a="verwerfen" data-id="${esc(x.id)}">verwerfen</a>`}</li>`).join('')}</ul>` : ''}`;
}

function anmeldenHtml() {
  return `<form class="anmelden" id="anmelden"><h1 style="margin:0">Tippdreh</h1>
    <p class="gedimmt" style="margin:0">Mit derselben E-Mail wie in der Haushaltskasse anmelden.</p>
    <input type="email" id="email" placeholder="E-Mail" required value="${esc(D.email || '')}" autocomplete="email">
    <div id="schritt2" hidden><input type="text" id="code" inputmode="numeric" autocomplete="one-time-code" placeholder="Code aus der E-Mail"></div>
    <div id="pw" hidden><input type="password" id="passwort" placeholder="Passwort" autocomplete="current-password"></div>
    <button class="knopf haupt" id="weiter">Code per E-Mail schicken</button>
    <button class="knopf leer" type="button" id="mitpw">Mit Passwort anmelden</button>
    ${D.tipps.length ? '<a href="#/">Ohne Anmeldung weiter (nur gespeicherte Tipps)</a>' : ''}</form>`;
}

// ---------------------------------------------------------------- Anzeige
let wachSperre = null;
async function wachHalten(an) {
  try {
    if (an && !wachSperre && 'wakeLock' in navigator) { wachSperre = await navigator.wakeLock.request('screen'); wachSperre.addEventListener('release', () => (wachSperre = null)); }
    if (!an && wachSperre) { await wachSperre.release(); wachSperre = null; }
  } catch { /* egal */ }
}

function zeigen() {
  const h = location.hash;
  const suchFokus = document.activeElement?.id === 'suche';
  const app = $('#app');
  const y = window.scrollY;
  if (h === '#/anmelden' || (sb && !nutzer && !D.tipps.length && navigator.onLine)) app.innerHTML = anmeldenHtml(), anmeldenBinden();
  else if (h.startsWith('#/tipp/')) app.innerHTML = tippHtml(decodeURIComponent(h.slice(7))) + leisteHtml();
  else app.innerHTML = listeHtml() + leisteHtml();
  if (zeigen.letzteSeite === h) window.scrollTo(0, y); else window.scrollTo(0, 0);
  zeigen.letzteSeite = h;
  wachHalten(h.startsWith('#/tipp/') || !!D.laufend);
  if (suchFokus) { const s = $('#suche'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  uhrTick();
}

function uhrTick() {
  const el = $('#uhr');
  if (!el || !D.laufend) return;
  const s = Math.max(0, Math.floor((Date.now() - new Date(D.laufend.beginn)) / 1000));
  el.textContent = `${Math.floor(s / 60)}:${zwei(s % 60)}`;
}
setInterval(uhrTick, 1000);

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const a = el.dataset.a;
  if (a !== 'filter' && a !== 'pt') e.preventDefault();
  if (a === 'oeffnen') location.hash = '#/tipp/' + encodeURIComponent(el.dataset.id);
  else if (a === 'zurueck') history.length > 1 ? history.back() : (location.hash = '#/');
  else if (a === 'filter') { D.filter = el.dataset.k; sichern(); zeigen(); }
  else if (a === 'abgleich') { syncStand = 'gleicht ab …'; zeigen(); abgleichen(); }
  else if (a === 'start') drehStarten(el.dataset.id);
  else if (a === 'fertig') drehBeenden();
  else if (a === 'verwerfen') drehVerwerfen(el.dataset.id);
  else if (a === 'haken') haken(decodeURIComponent(location.hash.slice(7)), Number(el.dataset.nr));
  else if (a === 'pt') { D.pt = Math.min(44, Math.max(16, D.pt + Number(el.dataset.d))); sichern(); zeigen(); }
  else if (a === 'abmelden') { if (confirm('Auf diesem Handy abmelden?')) sb.auth.signOut({ scope: 'local' }).finally(() => { nutzer = null; location.hash = '#/anmelden'; zeigen(); }); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'suche') { D.suche = e.target.value; zeigen(); } });

function anmeldenBinden() {
  let codeGeschickt = false, mitPasswort = false;
  $('#mitpw').onclick = () => { mitPasswort = true; $('#pw').hidden = false; $('#schritt2').hidden = true; $('#weiter').textContent = 'Anmelden'; $('#mitpw').hidden = true; };
  $('#anmelden').onsubmit = async (e) => {
    e.preventDefault();
    if (!sb) return meldung('Keine Verbindung – bitte mit Netz noch einmal versuchen.');
    const email = $('#email').value.trim();
    D.email = email; sichern();
    const knopf = $('#weiter'); knopf.disabled = true;
    try {
      if (mitPasswort) {
        pruefe(await sb.auth.signInWithPassword({ email, password: $('#passwort').value }));
      } else if (!codeGeschickt) {
        pruefe(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false } }));
        codeGeschickt = true; $('#schritt2').hidden = false; knopf.textContent = 'Anmelden'; $('#code').focus();
        meldung('E-Mail ist unterwegs: Code eintippen oder den Link antippen.', 4000);
        return;
      } else {
        const token = $('#code').value.trim();
        let r = await sb.auth.verifyOtp({ email, token, type: 'email' });
        if (r.error) r = await sb.auth.verifyOtp({ email, token, type: 'signup' });
        pruefe(r);
      }
      const { data } = await sb.auth.getSession();
      nutzer = data.session?.user || null;
      location.hash = '#/';
      await abgleichen();
    } catch (err) { meldung(err.message || String(err), 5000); }
    finally { knopf.disabled = false; }
  };
}

window.addEventListener('hashchange', zeigen);
window.addEventListener('online', () => abgleichen());
window.addEventListener('offline', () => { syncStand = 'offline'; zeigen(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { abgleichen(); if (D.laufend || location.hash.startsWith('#/tipp/')) wachHalten(true); } });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Start: gespeicherte Tipps sofort zeigen (offline), dann verbinden und abgleichen
zeigen();
verbinden().then(() => { zeigen(); abgleichen(); });
