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
const leer = () => ({ tipps: [], drehs: [], ausgang: { drehs: {}, haken: {}, aenderungen: {}, tipps: {}, neu: {} }, laufend: null, filter: 'offen', typ: 'alle', pt: 24, zuletzt: null, email: '' });
let D = Object.assign(leer(), JSON.parse(localStorage.getItem(SPEICHER) || '{}'));
D.ausgang = Object.assign({ drehs: {}, haken: {}, aenderungen: {}, tipps: {}, neu: {} }, D.ausgang);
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
      // Anmeldung für die ganze App, auch für die Seiten vom Laptop (zugang.js); eigener Speicherschlüssel: andere Apps unter derselben github.io-Adresse haben ihre eigene Anmeldung
      auth: { persistSession: true, detectSessionInUrl: true, flowType: 'implicit', storageKey: TD.AUTH, storage: TD.speicher },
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
    // Bearbeitet am Handy (23.12.): neue Ideen als Zeile, geänderte Tipps (damit andere Geräte den Stand sehen),
    // dazu jede Änderung als Auftrag fürs Programm (tippdreh.aenderungen)
    // (schlägt das fehl – z. B. Datenbank noch nicht erweitert –, bleibt es im Ausgang und der Rest läuft weiter)
    try {
      for (const [id, row] of Object.entries(D.ausgang.neu)) {
        pruefe(await sb.from('tipps').upsert(row));
        if (D.ausgang.neu[id] === row) delete D.ausgang.neu[id];
      }
      for (const [id, w] of Object.entries(D.ausgang.tipps)) {
        pruefe(await sb.from('tipps').update(w).eq('id', id));
        if (D.ausgang.tipps[id] === w) delete D.ausgang.tipps[id];
      }
      const aend = Object.values(D.ausgang.aenderungen);
      if (aend.length) {
        pruefe(await sb.from('aenderungen').upsert(aend));
        for (const x of aend) if (D.ausgang.aenderungen[x.id] === x) delete D.ausgang.aenderungen[x.id];
      }
    } catch (e) { console.warn('Änderungen nicht gesendet', e); }
    sichern();
    // 2. Tipps und Drehs holen
    let r = await sb.from('tipps').select('id,typ,titel,hook,text,shots,status,sort,aktiv,haken,geaendert,felder,meta').order('sort');
    if (r.error && /felder|meta/.test(r.error.message)) r = await sb.from('tipps').select('id,typ,titel,hook,text,shots,status,sort,aktiv,haken,geaendert').order('sort');
    const tipps = pruefe(r);
    const server = pruefe(await sb.from('drehs').select('id,tipp_id,beginn,ende,beginn_lokal,ende_lokal,utc_versatz_min,verworfen,abgeholt').order('beginn', { ascending: false }).limit(500));
    for (const t of tipps) if (D.ausgang.haken[t.id]) t.haken = D.ausgang.haken[t.id].haken;
    for (const t of tipps) if (D.ausgang.tipps[t.id]) Object.assign(t, D.ausgang.tipps[t.id]);   // noch nicht gesendet
    for (const row of Object.values(D.ausgang.neu)) if (!tipps.some((t) => t.id === row.id)) tipps.push({ ...row });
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

// ---------------------------------------------------------------- Bearbeiten (23.12.)
// Bearbeitbare Felder (t.felder) und Beschreibung (t.meta: art idee|reel|neu, liste [[feld, name, zeilen]], basis =
// Stand des Laptops, freigebbar, hook_wahl, baukasten, feste). Hook, Text und Drehliste werden daraus sofort am Handy
// neu gebildet – die Drehliste ist also auch ohne Laptop gleich nutzbar. Das Programm übernimmt die Änderungen,
// sobald es läuft (je Feld gilt die spätere Änderung, die andere Fassung bleibt im Programm zum Zurückholen).
function shotsAus(shotlist) {
  const aus = [];
  for (let z of String(shotlist || '').split(/\n+/)) {
    z = z.replace(/^\s*(?:\d+[.)]|[-–•*])\s*/, '').trim();
    if (z) aus.push({ nr: aus.length + 1, text: z, archiv: /\barchiv/i.test(z) });
  }
  return aus;
}
const satz = (t) => { t = String(t || '').trim(); return !t || /[.!?…]$/.test(t) ? t : t + '.'; };

function ableiten(t) {
  const f = t.felder || {}, m = t.meta || {};
  if (m.art === 'reel') {
    if (m.baukasten) {
      const fe = m.feste || {};
      const teile = [['A', f.hook_1], ['B', f.hook_2], ['C', f.hook_3], ['D', f.hook_4], ['M', fe.M], ['N', fe.N],
        ['X', f.text], ['Z', fe.Z], ['Z2', fe.Z2], ['Z3', f.schluss_frage]];
      t.hook = '';
      t.text = teile.filter(([, x]) => String(x || '').trim()).map(([b, x]) => `[${b}] ${b === 'X' ? String(x).trim() : satz(x)}`).join('\n');
    } else {
      t.hook = f['hook_' + ((m.hook_wahl || 0) + 1)] || f.hook_1 || '';
      t.text = f.text || '';
    }
  } else {
    t.titel = f.idee || t.titel;
    t.hook = f.hook || '';
    t.text = f.text || '';
  }
  if ((t.typ || m.typ) === 'R6' && 'shotlist' in f) t.shots = shotsAus(f.shotlist);
}

const zeitJetzt = () => new Date().toISOString();
function aenderungMerken(t, feld, wert) {
  const m = t.meta || {};
  const a = { id: uuid(), tipp_id: t.id, ziel: m.art === 'reel' ? 'reel' : 'idee', feld, wert,
    vorher: (m.basis || {})[feld] ?? null, zeit: zeitJetzt() };
  D.ausgang.aenderungen[a.id] = a;
}
function tippZeileMerken(t) {
  const w = { felder: t.felder, titel: t.titel, hook: t.hook, text: t.text, shots: t.shots || [], status: t.status, meta: t.meta };
  if ((t.meta || {}).art === 'neu') D.ausgang.neu[t.id] = { id: t.id, typ: t.typ, sort: t.sort ?? 999, aktiv: true, haken: t.haken || [], ...w };
  else D.ausgang.tipps[t.id] = w;
}

function speichernForm(id) {
  const t = tipp(id);
  if (!t) return 0;
  let n = 0;
  for (const el of document.querySelectorAll('[data-feld]')) {
    const k = el.dataset.feld, v = el.value.replace(/\s+$/, '');
    if ((t.felder[k] ?? '') === v) continue;
    t.felder[k] = v; n++;
    if (t.meta.art !== 'neu') aenderungMerken(t, k, v);
  }
  if (n) { ableiten(t); if (t.meta.art === 'neu') neuAuftrag(t); tippZeileMerken(t); }
  return n;
}
function neuAuftrag(t) {
  // die Idee entsteht im Programm aus dem letzten Stand (ein Auftrag je neuer Idee, wird ersetzt)
  const alt = Object.values(D.ausgang.aenderungen).find((a) => a.tipp_id === t.id && a.feld === '_neu');
  const a = { id: alt?.id || uuid(), tipp_id: t.id, ziel: 'idee', feld: '_neu', vorher: null, zeit: alt?.zeit || zeitJetzt(),
    wert: JSON.stringify({ typ: t.typ, status: t.status, ...t.felder }) };
  D.ausgang.aenderungen[a.id] = a;
}

function bearbeitenSichern(id, freigeben) {
  const t = tipp(id);
  const n = speichernForm(id);
  if (freigeben) {
    t.status = 'Text frei'; t.meta.freigebbar = false;
    if (t.meta.art === 'neu') neuAuftrag(t);
    else aenderungMerken(t, '_freigeben', '');
    tippZeileMerken(t);
  }
  sichern();
  meldung(freigeben ? ((t.typ === 'R6' && dreh_shots(t).length) ? 'Freigegeben – die Drehliste steht bereit.' : 'Freigegeben.')
    : n ? 'Gespeichert.' : 'Nichts geändert.');
  location.hash = '#/tipp/' + encodeURIComponent(id);
  abgleichen();
}

function neuAnlegen() {
  const typ = $('#neu_typ').value;
  const felder = { idee: $('#neu_idee').value.trim(), hook: $('#neu_hook').value.trim(), text: $('#neu_text').value.trim() };
  if (typ === 'R6') felder.shotlist = $('#neu_shotlist').value.trim();
  if (!felder.idee) return meldung('Bitte die Idee eintragen.');
  const liste = Object.keys(felder).map((k) => [k, { idee: 'Idee', hook: 'Hook', text: typ === 'R6' ? 'Selfie-Text' : 'Text zum Einsprechen', shotlist: 'Shotlist – eine Zeile je Shot' }[k], k === 'text' ? 8 : k === 'shotlist' ? 6 : 2]);
  const t = { id: 'neu-' + uuid(), typ, titel: felder.idee, status: 'Idee', sort: -1, aktiv: true, haken: [], shots: [],
    felder, meta: { art: 'neu', typ, liste, freigebbar: true, basis: {} } };
  ableiten(t);
  D.tipps.unshift(t);
  neuAuftrag(t); tippZeileMerken(t); sichern();
  meldung('Idee angelegt – das Programm übernimmt sie beim nächsten Abgleich.', 4000);
  location.hash = '#/tipp/' + encodeURIComponent(t.id);
  abgleichen();
}

// ---------------------------------------------------------------- Ansichten
function kopf(titel, zurueck) {
  const stand = syncStand || (D.zuletzt ? `Stand ${datum(D.zuletzt)} ${uhrzeit(D.zuletzt)}` : 'noch nicht abgeglichen');
  const wartet = Object.keys(D.ausgang.drehs).length + Object.keys(D.ausgang.haken).length + Object.keys(D.ausgang.aenderungen).length;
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
  if (D.typ !== 'alle') tipps = tipps.filter((t) => (t.typ || 'R6') === D.typ);
  if (D.filter === 'offen') tipps = tipps.filter((t) => !gedreht(t.id));
  if (D.filter === 'gedreht') tipps = tipps.filter((t) => gedreht(t.id));
  if (q) tipps = tipps.filter((t) => [t.titel, t.hook, t.text, ...(t.shots || []).map((s) => s.text)].join(' ').toLowerCase().includes(q));
  const anmelden = !nutzer && sb ? `<div class="karte">Nicht angemeldet – Tipps werden nicht abgeglichen. <a href="#/anmelden">Anmelden</a></div>` : '';
  const leerText = !D.tipps.length ? 'Noch keine Tipps. Im Videobearbeitungsprogramm „Tipps aufs Handy“ drücken und hier ⟳.' : 'Keine Tipps für diese Auswahl.';
  return kopf('Tipps') + anmelden + `
    <div style="display:flex;gap:8px"><input type="search" id="suche" placeholder="Suchen …" value="${esc(D.suche || '')}" style="flex:1">
      <button class="knopf" data-a="neu" title="Neue Idee">＋ Idee</button></div>
    <div class="filter">${[['offen', 'Noch offen'], ['gedreht', 'Gedreht'], ['alle', 'Alle']].map(([k, l]) => `<button class="${D.filter === k ? 'an' : ''}" data-a="filter" data-k="${k}">${l}</button>`).join('')}</div>
    <div class="filter">${[['alle', 'R6 + R3'], ['R6', 'R6 Tipps'], ['R3', 'R3 Einsprechen']].map(([k, l]) => `<button class="${D.typ === k ? 'an' : ''}" data-a="typ" data-k="${k}">${l}</button>`).join('')}</div>
    ${tipps.length ? tipps.map((t) => {
      const s = dreh_shots(t), h = (t.haken || []).filter((n) => s.some((x) => x.nr === n)).length;
      const lauf = D.laufend?.tipp_id === t.id;
      const m = lauf ? '<span class="marke laeuft">läuft</span>' : gedreht(t.id) ? '<span class="marke gedreht">gedreht</span>'
        : t.status === 'Text frei' ? '<span class="marke frei">Text frei</span>' : `<span class="marke">${esc(t.status || 'Idee')}</span>`;
      return `<button class="karte tipp" data-a="oeffnen" data-id="${esc(t.id)}"><div class="zeile1"><span class="titel"><span class="typ">${esc(t.typ || 'R6')}</span> ${esc(t.titel || t.id)}</span>${m}</div>
        <div class="klein gedimmt">${(t.typ || 'R6') === 'R3' ? 'Einsprechen' : `${s.length} Shots`}${archiv_shots(t).length ? ` + ${archiv_shots(t).length} aus dem Archiv` : ''}${t.text ? ` · ca. ${Math.max(5, Math.round(t.text.split(/\s+/).length / 2.5))} s Text` : ''}</div>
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
  const r6 = (t.typ || 'R6') === 'R6';
  const bearb = (t.meta?.liste || []).length;
  return kopf(t.titel || id, true) + `
    ${bearb ? `<div style="display:flex;gap:8px;margin:4px 0 6px"><span class="marke">${esc(t.status || 'Idee')}</span><span style="flex:1"></span>
      <a class="knopf" href="#/bearbeiten/${encodeURIComponent(id)}">✎ Bearbeiten${t.meta.freigebbar ? ' / Freigeben' : ''}</a></div>` : ''}
    ${t.text ? `<a class="knopf" style="display:inline-block;margin:4px 0 6px" href="schnitt/#${encodeURIComponent(id)}">✂ Reel schneiden</a>` : ''}
    ${t.hook ? `<h2>Hook</h2><div class="hook">${esc(t.hook)}</div>` : ''}
    <h2 style="display:flex;align-items:center">${r6 ? 'Selfie-Text' : 'Text zum Einsprechen'} <span style="flex:1"></span>
      <span class="groesse"><button class="knopf leer klein" data-a="pt" data-d="-2">A−</button><button class="knopf leer klein" data-a="pt" data-d="2">A+</button></span></h2>
    <div class="prompter" style="--pt:${D.pt}px">${t.text ? prompterHtml(t.text) : '<p class="gedimmt">Noch kein Text.</p>'}</div>
    ${r6 ? `<h2>Drehliste${s.length ? ` (${[...h].filter((n) => s.some((x) => x.nr === n)).length}/${s.length})` : ''}</h2>
    <div class="karte" style="padding:2px 10px">${s.length ? s.map((x) => `<div class="shot ${h.has(x.nr) ? 'ok' : ''}" data-a="haken" data-nr="${x.nr}">
      <span class="box">${h.has(x.nr) ? '✓' : x.nr}</span><span class="was">${esc(x.text)}</span></div>`).join('') : '<p class="gedimmt">Keine Dreh-Shots.</p>'}</div>
    ${a.length ? `<details class="archiv"><summary>Aus dem Archiv, nicht drehen (${a.length})</summary><ul>${a.map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul></details>` : ''}
    <div style="margin:22px 0 8px">${lauf ? '<button class="knopf rot gross" data-a="fertig">■ Fertig</button>'
      : `<button class="knopf haupt gross" data-a="start" data-id="${esc(id)}">● Aufnahme starten</button>`}</div>
    <p class="klein gedimmt">Drücke „Aufnahme starten“, bevor du den ersten Clip zu diesem Tipp drehst, und „Fertig“ nach dem letzten. Alle Clips dazwischen ordnet das Programm diesem Tipp zu.</p>` : ''}
    ${fenster.length ? `<h2>Zeitfenster</h2><ul class="drehs">${fenster.map((x) => `<li>${datum(x.beginn)} ${uhrzeit(x.beginn)}–${x.ende ? uhrzeit(x.ende) : 'läuft'}
      ${x.abgeholt ? ' · <span style="color:var(--gruen)">übernommen</span>' : D.ausgang.drehs[x.id] ? ' · wartet auf Netz' : ''}
      ${x.abgeholt ? '' : ` · <a href="#" data-a="verwerfen" data-id="${esc(x.id)}">verwerfen</a>`}</li>`).join('')}</ul>` : ''}`;
}

function bearbeitenHtml(id) {
  const t = tipp(id);
  if (!t || !(t.meta?.liste || []).length) return kopf('Bearbeiten', true) + '<p class="gedimmt">Hier gibt es nichts zu bearbeiten.</p>';
  const m = t.meta;
  const hinweis = m.art === 'reel' ? 'KI-Textvorschlag – Änderungen gehen beim nächsten Abgleich ins Programm.'
    : m.art === 'neu' ? 'Neue Idee – das Programm legt sie beim nächsten Abgleich an.' : 'Idee aus der Ideenliste.';
  return kopf(t.titel || id, true) + `<form id="bearbeiten" class="formular"><p class="klein gedimmt">${hinweis}</p>
    ${m.liste.map(([k, name, zeilen]) => `<label>${esc(name)}<textarea data-feld="${esc(k)}" rows="${zeilen || 2}">${esc(t.felder[k] ?? '')}</textarea></label>`).join('')}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="knopf haupt" type="submit">Speichern</button>
    ${m.freigebbar ? `<button class="knopf" type="button" data-a="freigeben" data-id="${esc(id)}">✓ Speichern + Freigeben</button>` : ''}</div>
    ${m.freigebbar ? `<p class="klein gedimmt">Freigeben: Text ist fertig${(t.typ || 'R6') === 'R6' ? ', die Drehliste aus der Shotlist steht sofort bereit' : ''}. Das Programm gibt das Reel beim nächsten Abgleich frei.</p>` : ''}</form>`;
}

function neuHtml() {
  return kopf('Neue Idee', true) + `<form id="neu" class="formular">
    <label>Typ<select id="neu_typ"><option value="R6">R6 Tipp (Selfie + Zeige-Clips)</option><option value="R3">R3 Einsprechen über Clip</option></select></label>
    <label>Idee<textarea id="neu_idee" rows="2" placeholder="Worum geht es?"></textarea></label>
    <label>Hook<textarea id="neu_hook" rows="2"></textarea></label>
    <label>Text<textarea id="neu_text" rows="6"></textarea></label>
    <label id="neu_shot_l">Shotlist – eine Zeile je Shot<textarea id="neu_shotlist" rows="4"></textarea></label>
    <button class="knopf haupt" type="submit" style="margin-top:12px">Anlegen</button></form>`;
}

function anmeldenHtml() {
  return `<form class="anmelden" id="anmelden"><h1 style="margin:0">Videoeditor</h1>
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
  // im Formular nicht neu zeichnen (ein Abgleich im Hintergrund würde das Getippte löschen) – nur der Stand oben
  if ((h.startsWith('#/bearbeiten/') || h === '#/neu') && zeigen.letzteSeite === h && $('form.formular')) {
    const s = $('#sync'), k = document.createElement('div'); k.innerHTML = kopf('', true);
    const neu = k.querySelector('#sync'); if (s && neu) s.replaceWith(neu);
    return;
  }
  if (h === '#/anmelden' || (sb && !nutzer && !D.tipps.length && navigator.onLine)) app.innerHTML = anmeldenHtml(), anmeldenBinden();
  else if (h.startsWith('#/tipp/')) app.innerHTML = tippHtml(decodeURIComponent(h.slice(7))) + leisteHtml();
  else if (h.startsWith('#/bearbeiten/')) { app.innerHTML = bearbeitenHtml(decodeURIComponent(h.slice(13))); formBinden(); }
  else if (h === '#/neu') { app.innerHTML = neuHtml(); formBinden(); }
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
  else if (a === 'typ') { D.typ = el.dataset.k; sichern(); zeigen(); }
  else if (a === 'neu') location.hash = '#/neu';
  else if (a === 'freigeben') bearbeitenSichern(el.dataset.id, true);
  else if (a === 'abgleich') { syncStand = 'gleicht ab …'; zeigen(); abgleichen(); }
  else if (a === 'start') drehStarten(el.dataset.id);
  else if (a === 'fertig') drehBeenden();
  else if (a === 'verwerfen') drehVerwerfen(el.dataset.id);
  else if (a === 'haken') haken(decodeURIComponent(location.hash.slice(7)), Number(el.dataset.nr));
  else if (a === 'pt') { D.pt = Math.min(44, Math.max(16, D.pt + Number(el.dataset.d))); sichern(); zeigen(); }
  else if (a === 'abmelden') { if (confirm('Auf diesem Handy abmelden?')) sb.auth.signOut({ scope: 'local' }).finally(() => { nutzer = null; location.hash = '#/anmelden'; zeigen(); }); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'suche') { D.suche = e.target.value; zeigen(); } });

function formBinden() {
  const f = $('#bearbeiten');
  if (f) f.onsubmit = (e) => { e.preventDefault(); bearbeitenSichern(decodeURIComponent(location.hash.slice(13)), false); };
  const n = $('#neu');
  if (n) {
    const typ = () => { $('#neu_shot_l').hidden = $('#neu_typ').value !== 'R6'; };
    $('#neu_typ').onchange = typ; typ();
    n.onsubmit = (e) => { e.preventDefault(); neuAnlegen(); };
  }
}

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
      const weiter = sessionStorage.getItem('td-weiter');     // kam von Videos/Reels/Mehr
      sessionStorage.removeItem('td-weiter');
      location.hash = '#/';
      await abgleichen();
      if (nutzer && weiter) location.href = 'editor/?zu=' + encodeURIComponent(weiter);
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
