import * as MB from 'https://cdn.jsdelivr.net/npm/mediabunny@1.66.8/dist/bundles/mediabunny.min.mjs';
import { stuecke, norm, RATE } from './ausrichten.js';
import { varianten, beschreibung, captionFuer, shortFuer } from './varianten.js';
import { tippsLesen, uebernehmen } from './tippdreh.js';
import { ablegen, leeren, holen } from './ablage.js';
import { planenZeigen } from './planen.js';
import { packen } from './paket.js';

const $ = (id) => document.getElementById(id), B = 1080, H = 1920, FPS = 30, ZOOM = 0.12, SHOT_MIN = 2, SHOT_MAX = 3.5, BITRATE = 8e6;
const nr = (x, n = 1) => x.toFixed(n).replace('.', ',');
let art = 'R6', haupt = null, clips = [], erg = null, plan = null, wahl = null, raus = new Set(), gewaehlt = -1, untertitel = true;
let einst = [], vListe = [], erster = 'A', shorts = {}, coverZeit = null, abbruch = false;   // einst: je Platz, was du geändert hast (gilt für alle Varianten)
const mess = {};

function fehler(e) { console.error(e); $('fehler').textContent = 'Das hat nicht geklappt: ' + (e?.message || e); $('fehler').hidden = false; }
addEventListener('unhandledrejection', (e) => fehler(e.reason));
function messen(k, v) { mess[k] = v; $('mess').textContent = Object.entries(mess).map(([a, b]) => `${a}: ${b}`).join('\n'); }
const merk = (k, v) => { try { if (v === undefined) return localStorage.getItem('wts-' + k); localStorage.setItem('wts-' + k, v); } catch { return null; } };
for (const id of ['skript', 'liste', 'caption', 'coverText']) { $(id).value = merk(id) || ''; $(id).addEventListener('input', () => merk(id, $(id).value)); }
async function akku() { try { return Math.round((await navigator.getBattery()).level * 100); } catch { return null; } }

// ---------------------------------------------------------------- Auswahl
function artSetzen(a) {
  art = a;
  for (const k of ['R6', 'R3']) { $('art' + k).classList.toggle('an', k === a); $('art' + k).setAttribute('aria-pressed', k === a); }
  $('hauptTitel').textContent = a === 'R6' ? 'Selfie-Aufnahme' : 'Sprachaufnahme';
  $('shotsTitel').textContent = a === 'R6' ? 'Zeige-Clips' : 'Ein oder mehrere Clips';
  if (!$('haupt').files.length) $('hauptInfo').textContent = a === 'R6' ? 'Ein Clip mit deinem ganzen Text' : 'Tonaufnahme oder Video, von dem nur der Ton zählt';
}
// Tipp aus Tippdreh: Text, Shotlist, Caption und Cover-Text auf einmal
const tipps = tippsLesen();
function tippNehmen(id) {
  const t = tipps.find((x) => x.id === id); if (!t) return;
  const u = uebernehmen(t); artSetzen(u.art); erster = u.erster; shorts = { titel: u.shortsTitel, text: u.shortsText };
  for (const [k, v] of [['skript', u.skript], ['liste', u.liste], ['caption', u.caption], ['coverText', u.cover]]) { $(k).value = v; merk(k, v); }
  $('tipp').value = id; merk('tipp', id);
}
$('tipp').append(new Option(tipps.length ? 'Bitte wählen' : 'Noch keine Tipps auf diesem Handy', ''), ...tipps.map((t) => new Option(`${t.typ || 'R6'}: ${t.titel || t.id}`, t.id)));
$('tipp').disabled = !tipps.length;
$('tipp').onchange = () => tippNehmen($('tipp').value);
$('artR6').onclick = () => artSetzen('R6'); $('artR3').onclick = () => artSetzen('R3');
const mb = (n) => nr(n / 1e6, 0) + ' MB';
$('haupt').onchange = () => { const f = $('haupt').files[0]; if (f) { $('hauptInfo').textContent = `${f.name}, ${mb(f.size)}`; $('haupt').parentNode.classList.add('da'); } };
$('shots').onchange = () => { const f = [...$('shots').files]; if (f.length) { $('shotsInfo').textContent = `${f.length} ${f.length === 1 ? 'Clip' : 'Clips'}, ${mb(f.reduce((a, x) => a + x.size, 0))}`; $('shots').parentNode.classList.add('da'); } };

async function oeffnen(datei) {
  const input = new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(datei) });
  const bild = await input.getPrimaryVideoTrack(), ton = await input.getPrimaryAudioTrack();
  const c = { datei, name: datei.name, url: URL.createObjectURL(datei), bild, ton, dauer: await input.computeDuration() };
  if (bild) {
    c.b = await bild.getDisplayWidth(); c.h = await bild.getDisplayHeight(); c.codec = await bild.getCodecParameterString(); c.lesbar = await bild.canDecode();
    if (c.lesbar) {
      try { const w = await new MB.CanvasSink(bild, { width: 90, height: 160, fit: 'cover' }).getCanvas(await bild.getFirstTimestamp() + c.dauer / 2); c.mini = w.canvas.toDataURL('image/jpeg', 0.7); } catch { /* ohne Vorschaubild */ }
    }
  }
  return c;
}
async function tonLesen(c) {
  if (!c.ton) throw new Error('In der Aufnahme ist kein Ton.');
  if (!await c.ton.canDecode()) throw new Error('Dieses Handy kann den Ton der Aufnahme nicht lesen.');
  let x = null, sr = 0;
  for await (const { buffer, timestamp } of new MB.AudioBufferSink(c.ton).buffers()) {
    if (!x) { sr = buffer.sampleRate; x = new Float32Array(Math.ceil((c.dauer + 1) * sr)); }
    const p = Math.max(0, Math.round(timestamp * sr)), K = buffer.numberOfChannels;
    for (let k = 0; k < K; k++) { const d = buffer.getChannelData(k); for (let i = 0; i < d.length && p + i < x.length; i++) x[p + i] += d[i] / K; }
  }
  if (!x) throw new Error('Die Aufnahme enthält keinen lesbaren Ton.');
  const o = new OfflineAudioContext(1, Math.ceil(x.length * RATE / sr), RATE), b = o.createBuffer(1, x.length, sr), q = o.createBufferSource();
  b.copyToChannel(x, 0); q.buffer = b; q.connect(o.destination); q.start();
  return { x, sr, klein: (await o.startRendering()).getChannelData(0).slice() };
}

let arbeiter = null;
function sprache(x, text) {
  arbeiter ??= new Worker(new URL('sprache.js', import.meta.url), { type: 'module' });
  return new Promise((ok, nein) => {
    arbeiter.onerror = (e) => nein(new Error(e.message || 'Sprachmodell startet nicht'));
    arbeiter.onmessage = ({ data: { was, wert } }) => {
      if (was === 'fertig') ok(wert); else if (was === 'fehler') nein(new Error(wert));
      else if (was === 'start') { $('schritt').textContent = 'Sprachmodell wird gestartet …'; $('balken').removeAttribute('value'); }
      else { $('schritt').textContent = was === 'laden' ? 'Sprachmodell wird geladen (nur beim ersten Mal aus dem Netz) …' : 'Deine Wörter werden in der Aufnahme gesucht …'; $('balken').value = wert; }
    };
    arbeiter.postMessage({ x, text });
  });
}

$('los').onclick = async () => {
  $('fehler').hidden = true;
  const f = $('haupt').files[0], s = [...$('shots').files], text = $('skript').value;
  if (!f) return fehler('Bitte zuerst die Aufnahme mit deinem Text auswählen.');
  if (!norm(text)) return fehler('Bitte den gesprochenen Text einfügen.');
  if (art === 'R3' && !s.length) return fehler('Bitte mindestens einen Clip auswählen.');
  $('los').disabled = true; $('fortschritt').hidden = false; $('schritt').textContent = 'Clips werden geöffnet …'; $('balken').removeAttribute('value');
  try {
    for (const c of [haupt, ...clips]) if (c) URL.revokeObjectURL(c.url);
    clips = [];
    haupt = await oeffnen(f);
    if (art === 'R6' && !haupt.bild) throw new Error('Die Selfie-Aufnahme hat kein Bild. Für reinen Ton oben „Text über Clips“ wählen.');
    s.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
    if (!s.every((d) => /^(DJI|VID|PXL|IMG)?_?\d{8}/i.test(d.name))) s.sort((a, b) => a.lastModified - b.lastModified);
    for (const d of s) clips.push(await oeffnen(d));
    const zu = [haupt, ...clips].filter((c) => c.bild && !c.lesbar);
    for (const k of Object.keys(mess)) delete mess[k];
    messen('Gerät', navigator.userAgent.match(/Android [^;)]+|Windows[^;)]+|Linux[^;)]*/)?.[0] + `, ${navigator.hardwareConcurrency} Kerne, ${navigator.deviceMemory || '?'} GB`);
    messen('Aufnahme', `${haupt.bild ? `${haupt.b}×${haupt.h} ${haupt.codec}, ` : ''}${nr(haupt.dauer)} s`);
    messen('Clips', clips.map((c) => `${c.b}×${c.h} ${c.codec}`).filter((t, i, a) => a.indexOf(t) === i).join(' | ') || 'keine');
    if (zu.length) { messen('Nicht lesbar', zu.map((c) => c.codec).join(', ')); throw new Error(`Dieses Handy kann „${zu[0].name}“ im Browser nicht lesen (${zu[0].codec}).`); }
    let t = performance.now();
    $('schritt').textContent = 'Ton wird gelesen …';
    haupt.audio = await tonLesen(haupt);
    messen('Ton lesen', nr((performance.now() - t) / 1000) + ' s');
    erg = await sprache(haupt.audio.klein, text);
    messen('Sprachmodell laden', nr(erg.ladeS) + ' s'); messen('Wörter finden', nr(erg.rechenS) + ' s');
    if (!erg.saetze.some((q) => q.da)) throw new Error('Keiner deiner Sätze wurde in der Aufnahme gefunden. Passt der Text zum Clip?');
    raus = new Set(); gewaehlt = -1; wahl = null; einst = []; coverZeit = null; bausteineBauen(); neuPlanen();
    $('eingabe').hidden = true; $('schnitt').hidden = false; $('fortschritt2').hidden = true; scrollTo(0, 0);
  } catch (e) { fehler(e); } finally { $('los').disabled = false; $('fortschritt').hidden = true; }
};
$('neu').onclick = () => { halt(); $('schnitt').hidden = true; $('eingabe').hidden = false; scrollTo(0, 0); };

// ---------------------------------------------------------------- Erstschnitt
function bausteineBauen() {
  const da = [...new Set(erg.saetze.filter((s) => s.bs && s.da).map((s) => s.bs))], nimm = (l) => l.filter((b) => da.includes(b));
  const h = nimm(['A', 'B', 'C', 'D']), v = nimm(['M', 'N']), z = nimm(['Z', 'Z2', 'Z3']);
  $('bausteine').hidden = !(h.length || v.length || z.length);
  vListe = $('bausteine').hidden ? [] : varianten(da, erster);
  $('alle').hidden = vListe.length < 2; $('alle').textContent = `Alle ${vListe.length} Varianten erstellen`;
  $('fertig').textContent = vListe.length > 1 ? 'Nur diese Variante erstellen' : 'Video erstellen'; $('fertig').classList.toggle('haupt', vListe.length < 2);
  if ($('bausteine').hidden) return;
  $('vKnoepfe').replaceChildren(...vListe.map((v) => { const b = document.createElement('button'); b.textContent = v.name; b.title = beschreibung(v); b.onclick = () => { halt(); variante(v); neuPlanen(); }; return b; }));
  const fuell = (id, l, name, leer) => { $(id).replaceChildren(...(leer ? [new Option(leer, '')] : []), ...l.map((b) => new Option(`${name} ${b}`, b))); $(id).hidden = !l.length; };
  fuell('bsHook', h, 'Hook'); fuell('bsVor', v, 'Vorstellung', 'Ohne Vorstellung'); fuell('bsEnde', z, 'Schluss');
  variante(vListe[0]);
}
function variante(v) { $('bsHook').value = v.hook; $('bsVor').value = v.vor; $('bsEnde').value = v.ende; bausteinWahl(); }
function bausteinWahl() {
  wahl = [$('bsHook').value, $('bsVor').value, 'X', $('bsEnde').value];
  vListe.forEach((v, i) => { const an = v.hook === wahl[0] && v.vor === wahl[1] && v.ende === wahl[3], b = $('vKnoepfe').children[i]; b.classList.toggle('an', an); b.setAttribute('aria-pressed', an); });
}
for (const id of ['bsHook', 'bsVor', 'bsEnde']) $(id).onchange = () => { halt(); bausteinWahl(); neuPlanen(); };

function zitatZeit(zeile, worte) {                 // „… – zu „in den Ursack““ -> Zeitpunkt der Stelle
  const m = zeile.match(/zu[rm]?\s+[„"»“']([^“"«”']+)[“"«”']/); if (!m) return null;
  const ziel = m[1].split(/\s+/).map(norm).filter(Boolean), t = worte.map((w) => norm(w.wort)); let best = null;
  for (let i = 0; i < t.length; i++) {
    let k = 0, n = 0;
    for (let j = i; j < t.length && k < ziel.length && j - i < ziel.length + 4; j++) if (t[j] === ziel[k]) { k++; n++; }
    if (n && (!best || n > best.n)) best = { n, i };
  }
  return best && best.n >= Math.max(1, ziel.length / 2) ? worte[best.i].von : null;
}

function neuPlanen() {
  const aktiv = { ...erg, saetze: erg.saetze.filter((_, i) => !raus.has(i)) }, st = stuecke(aktiv, wahl);
  if (!st.length) { raus.clear(); return neuPlanen(); }
  let t = 0; const teile = st.map(([a, b]) => { const p = { a, b, start: t }; t += b - a; return p; });
  const imReel = (x) => { const p = teile.find((q) => x >= q.a - 0.01 && x <= q.b + 0.01); return p ? p.start + Math.max(0, x - p.a) : null; };
  const worte = [], enden = [];
  for (const s of aktiv.saetze) {
    if (!s.da || (s.bs && wahl && !wahl.includes(s.bs))) continue;
    for (const w of s.zeiten) { const von = imReel(w.von); if (von !== null) worte.push({ wort: w.wort, von, bis: imReel(w.bis) ?? von + 0.2 }); }
    enden.push(imReel(s.bis) ?? t);
  }
  worte.sort((a, b) => a.von - b.von); enden.sort((a, b) => a - b);
  const bloecke = []; let akt = [];
  worte.forEach((w, i) => {
    akt.push(w); const n = worte[i + 1];
    if (!n || akt.length >= 5 || (akt.length >= 2 && (/[.!?,;:]$/.test(w.wort) || n.von - w.bis > 0.5))) { bloecke.push({ von: akt[0].von, bis: n ? Math.min(n.von, w.bis + 0.35) : w.bis + 0.35, worte: akt }); akt = []; }
  });
  plan = { teile, laenge: t, worte, bloecke, plaetze: [] };
  plan.plaetze = plaetzeBauen(t, worte, enden);
  for (const p of plan.plaetze) {                  // deine Änderungen wieder einsetzen
    const e = einst[p.k]; if (!e) continue;
    if (e.clip !== undefined) { p.clip = e.clip; p.ab = Math.max(0, (clips[p.clip].dauer - p.laenge) / 2); }
    if (e.zoom !== undefined) p.zoom = e.zoom;
    if (e.mitte !== undefined) p.ab = Math.max(0, Math.min(clips[p.clip].dauer - p.laenge, e.mitte - p.laenge / 2));
  }
  gewaehlt = Math.min(gewaehlt, plan.plaetze.length - 1);
  if (gewaehlt < 0 && plan.plaetze.length) gewaehlt = 0;
  $('coverZeit').max = plan.laenge - 0.1; zeichnen(); springen(0); coverZeichnen().catch(fehler);
}

function plaetzeBauen(laenge, worte, enden) {
  if (!clips.length) return [];
  const zeilen = $('liste').value.split('\n').map((z) => z.trim()).filter(Boolean), neu = (clip, start, l, text, k = clip) => ({ k, clip, start, laenge: l, ab: Math.max(0, (clips[clip].dauer - l) / 2), zoom: true, text: text || '' });
  if (art === 'R3') {                              // Clips füllen das ganze Reel, Wechsel an Satzenden
    const n = clips.length === 1 ? 1 : Math.max(1, Math.min(Math.floor(laenge / SHOT_MIN), Math.max(clips.length, Math.ceil(laenge / 4.5)))), g = [0];   // mehrere Clips: höchstens rund 4,5 s je Bild, dann reihum
    for (let k = 1; k < n; k++) { const z = laenge * k / n, e = enden.filter((x) => x > g[k - 1] + SHOT_MIN && x < laenge - SHOT_MIN * (n - k)).sort((a, b) => Math.abs(a - z) - Math.abs(b - z))[0]; g.push(e !== undefined && Math.abs(e - z) < 1.5 ? e : Math.max(z, g[k - 1] + 1)); }
    const oft = Math.ceil(n / clips.length);
    return g.map((s, k) => {
      const c = k % clips.length, p = neu(c, s, (g[k + 1] ?? laenge) - s, zeilen[c], k);
      p.ab = Math.max(0, clips[c].dauer - p.laenge) * (Math.floor(k / clips.length) + 0.5) / oft; return p;
    });
  }
  let b0 = enden.length > 1 ? enden[0] + 0.1 : 0.4 * laenge, b1 = laenge - 2;
  if (b1 - b0 < 2) { b0 = 0.3 * laenge; b1 = laenge - 0.5; }
  const n = Math.min(clips.length, Math.max(1, Math.floor((b1 - b0) / SHOT_MIN))), raster = (b1 - b0) / n;
  const posten = Array.from({ length: n }, (_, k) => { const z = zeilen[k] || '', q = z ? zitatZeit(z, worte) : null; return { k, z, fest: q !== null, t: Math.min(Math.max(q ?? b0 + raster * (k + 0.1), b0), b1 - SHOT_MIN) }; });
  posten.sort((a, b) => a.t - b.t);
  const aus = [];
  posten.forEach((p, i) => {
    const l = aus[aus.length - 1], rest = posten.length - i;
    let s = Math.max(p.t, l ? l.start + SHOT_MIN : b0); s = Math.max(b0, Math.min(s, b1 - SHOT_MIN * rest));
    if (l) l.laenge = Math.min(l.laenge, s - l.start);
    aus.push(neu(p.k, s, Math.min(SHOT_MAX, b1 - s, clips[p.k].dauer), p.z));
  });
  for (const p of aus) p.ab = Math.max(0, (clips[p.clip].dauer - p.laenge) / 2);
  return aus;
}

// ---------------------------------------------------------------- Oberfläche
function zeichnen() {
  $('spur').replaceChildren(...plan.plaetze.map((p, i) => {
    const b = document.createElement('button'); b.textContent = i + 1; b.className = i === gewaehlt ? 'an' : ''; b.setAttribute('aria-label', `Platz ${i + 1}`);
    b.style.cssText = `left:${100 * p.start / plan.laenge}%;width:${100 * p.laenge / plan.laenge}%`; if (clips[p.clip].mini) b.style.backgroundImage = `url(${clips[p.clip].mini})`;
    b.onclick = (e) => { e.stopPropagation(); halt(); gewaehlt = i; zeichnen(); springen(p.start + 0.01); }; return b;
  }));
  const p = plan.plaetze[gewaehlt]; $('platz').hidden = !p;
  if (p) {
    const c = clips[p.clip];
    $('platzTitel').textContent = `Platz ${gewaehlt + 1}` + (p.text ? `: ${p.text}` : '');
    $('schieber').max = Math.max(0, c.dauer - p.laenge); $('schieber').value = p.ab; schieberText();
    $('zoom').classList.toggle('an', p.zoom); $('zoom').setAttribute('aria-pressed', p.zoom); $('zoom').textContent = p.zoom ? 'Zoom an' : 'Zoom aus';
    $('clipWahl').replaceChildren(...clips.map((q, k) => new Option(`${k + 1}: ${q.name} (${nr(q.dauer)} s)`, k, false, k === p.clip)));
  }
  $('saetze').replaceChildren(...erg.saetze.map((s, i) => {
    const b = document.createElement('button'), em = document.createElement('em'), drin = s.da && !raus.has(i) && !(s.bs && wahl && !wahl.includes(s.bs));
    b.textContent = (s.bs ? `${s.bs}  ` : '') + s.text; b.className = drin ? '' : 'aus'; b.disabled = !s.da; b.setAttribute('aria-pressed', drin);
    if (!s.da) { em.textContent = 'Nicht gefunden'; em.className = 'rot'; b.append(em); } else if (s.guete < 0.7) { em.textContent = `Gehört: „${s.gehoert}“`; b.append(em); }
    b.onclick = () => { if (s.bs && wahl && !wahl.includes(s.bs)) return; raus.has(i) ? raus.delete(i) : raus.add(i); neuPlanen(); }; return b;
  }));
}
function schieberText() { const p = plan.plaetze[gewaehlt]; $('schieberInfo').textContent = `Sekunde ${nr(p.ab)} bis ${nr(p.ab + p.laenge)} von ${nr(clips[p.clip].dauer)}` + (p.laenge > clips[p.clip].dauer + 0.05 ? '. Der Clip ist zu kurz, am Ende bleibt das letzte Bild stehen.' : ''); }
function schieben(v) { const p = plan.plaetze[gewaehlt]; halt(); p.ab = Math.max(0, Math.min(+$('schieber').max, v)); $('schieber').value = p.ab; schieberText(); springen(p.start + 0.01); aendern(p, { mitte: p.ab + p.laenge / 2 }); }
function aendern(p, e) { einst[p.k] = { ...einst[p.k], ...e }; }
$('schieber').oninput = () => schieben(+$('schieber').value);
$('zurueck').onclick = () => schieben(plan.plaetze[gewaehlt].ab - 0.2); $('vor').onclick = () => schieben(plan.plaetze[gewaehlt].ab + 0.2);
$('zoom').onclick = () => { const p = plan.plaetze[gewaehlt]; p.zoom = !p.zoom; aendern(p, { zoom: p.zoom }); zeichnen(); bildZeigen(); };
$('platzSpiel').onclick = () => { const p = plan.plaetze[gewaehlt]; springen(p.start); spielen(p.start + p.laenge); };
$('clipWahl').onchange = () => { const p = plan.plaetze[gewaehlt]; p.clip = +$('clipWahl').value; p.ab = Math.max(0, (clips[p.clip].dauer - p.laenge) / 2); halt(); zeichnen(); springen(p.start + 0.01); aendern(p, { clip: p.clip, mitte: undefined }); };
$('utAn').onclick = () => { untertitel = !untertitel; $('utAn').classList.toggle('an', untertitel); $('utAn').setAttribute('aria-pressed', untertitel); bildZeigen(); };
$('leiste').onclick = (e) => { const r = $('leiste').getBoundingClientRect(); halt(); springen(plan.laenge * (e.clientX - r.left) / r.width); };

// ---------------------------------------------------------------- Vorschau: Selfie gibt den Takt, Clips liegen darüber
const V = $('vHaupt'), O = [$('vA'), $('vB')];
let zeit = 0, laeuft = false, stop = Infinity, teilNr = 0;
const platzBei = (t) => plan.plaetze.findIndex((p) => t >= p.start && t < p.start + p.laenge);
const quelle = (v, url) => { if (v.dataset.url !== url) { v.dataset.url = url; v.src = url; } };
const setzen = (v, t) => { if (Math.abs(v.currentTime - t) > 0.04) v.currentTime = t; };

function bildZeigen() {
  if (!plan) return;
  const i = platzBei(zeit), p = plan.plaetze[i], q = plan.plaetze[p ? i + 1 : plan.plaetze.findIndex((x) => x.start > zeit)];
  const jetzt = p ? O[i % 2] : null;
  for (const v of O) if (v !== jetzt) { v.style.visibility = 'hidden'; if (!v.paused) v.pause(); }
  if (p) {
    const soll = p.ab + zeit - p.start; quelle(jetzt, clips[p.clip].url);
    if (!laeuft || jetzt.paused || Math.abs(jetzt.currentTime - soll) > 0.35) setzen(jetzt, soll);
    if (laeuft && jetzt.paused) jetzt.play().catch(() => {});
    if (!laeuft && !jetzt.paused) jetzt.pause();
    jetzt.style.visibility = 'visible'; jetzt.style.transform = `scale(${p.zoom ? 1 + ZOOM * (zeit - p.start) / p.laenge : 1})`;
  }
  if (q) { const v = O[plan.plaetze.indexOf(q) % 2]; if (v !== jetzt) { quelle(v, clips[q.clip].url); setzen(v, q.ab); } }
  const b = untertitel && plan.bloecke.find((x) => zeit >= x.von && zeit < x.bis);
  $('ut').replaceChildren(...(b ? b.worte.flatMap((w, k) => { const e = document.createElement(zeit >= w.von && (k === b.worte.length - 1 || zeit < b.worte[k + 1].von) ? 'b' : 'span'); e.textContent = w.wort; return [e, ' ']; }) : []));
  $('kopf').style.left = 100 * zeit / plan.laenge + '%'; $('zeit').textContent = `${nr(zeit)} von ${nr(plan.laenge)} s`;
}
function springen(t) {
  zeit = Math.max(0, Math.min(t, plan.laenge - 0.02)); teilNr = plan.teile.findIndex((p) => zeit < p.start + p.b - p.a); if (teilNr < 0) teilNr = plan.teile.length - 1;
  quelle(V, haupt.url); setzen(V, plan.teile[teilNr].a + zeit - plan.teile[teilNr].start); bildZeigen();
}
function halt() { laeuft = false; V.pause(); O.forEach((v) => v.pause()); $('buehne').classList.add('steht'); $('spiel').setAttribute('aria-label', 'Abspielen'); }
function spielen(bis = Infinity) { stop = bis; laeuft = true; $('buehne').classList.remove('steht'); $('spiel').setAttribute('aria-label', 'Anhalten'); V.play().catch(fehler); requestAnimationFrame(takt); }
function takt() {
  if (!laeuft) return;
  const p = plan.teile[teilNr];
  if (!V.seeking) {
    if (V.currentTime >= p.b - 0.02 || V.ended) {
      if (++teilNr >= plan.teile.length) { halt(); springen(0); return; }
      V.currentTime = plan.teile[teilNr].a; zeit = plan.teile[teilNr].start;
    } else zeit = Math.max(p.start, p.start + V.currentTime - p.a);
    if (zeit >= stop) { halt(); bildZeigen(); return; }
  }
  bildZeigen(); requestAnimationFrame(takt);
}
$('spiel').onclick = () => { if (laeuft) return halt(); if (zeit > plan.laenge - 0.1) springen(0); spielen(); };
halt();

// ---------------------------------------------------------------- Fertiges Video
function utMalen(g, t) {
  const b = plan.bloecke.find((x) => t >= x.von && t < x.bis); if (!b) return;
  g.font = '800 69px system-ui, Roboto, sans-serif'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 12; g.strokeStyle = '#000';
  const zeilen = [[]]; let n = 0;
  for (const w of b.worte) { if (n && n + w.wort.length > 22) { zeilen.push([]); n = 0; } zeilen[zeilen.length - 1].push(w); n += w.wort.length + 1; }
  const jetzt = [...b.worte].reverse().find((w) => t >= w.von), leer = g.measureText(' ').width;
  zeilen.forEach((z, i) => {
    let x = (B - z.reduce((a, w) => a + g.measureText(w.wort).width, leer * (z.length - 1))) / 2; const y = H * 0.66 + (i - (zeilen.length - 1) / 2) * 82;
    for (const w of z) { g.strokeText(w.wort, x, y); g.fillStyle = w === jetzt ? '#f5b83d' : '#fff'; g.fillText(w.wort, x, y); x += g.measureText(w.wort).width + leer; }
  });
}
function tonSchneiden() {
  const { x, sr } = haupt.audio, n = Math.round(plan.laenge * sr), aus = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: sr }), d = aus.getChannelData(0), f = Math.round(0.012 * sr);
  for (const p of plan.teile) { const a = Math.round(p.a * sr), l = Math.round((p.b - p.a) * sr), s = Math.round(p.start * sr); for (let i = 0; i < l && s + i < n; i++) d[s + i] = (x[a + i] || 0) * Math.min(1, i / f, (l - i) / f); }
  const laut = []; for (let i = 0; i + sr / 10 < n; i += Math.round(sr / 10)) { let e = 0; for (let j = 0; j < sr / 10; j++) e += d[i + j] ** 2; laut.push(Math.sqrt(e / (sr / 10))); }
  laut.sort((a, b) => a - b); const g = Math.min(8, 0.16 / (laut[Math.floor(laut.length * 0.7)] || 0.16));   // Sprache auf Reel-Lautstärke, Spitzen weich begrenzt
  for (let i = 0; i < n; i++) { const v = d[i] * g, a = Math.abs(v); d[i] = a < 0.7 ? v : Math.sign(v) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28)); }
  return aus;
}
function stelle(t) {                               // Reel-Zeit -> Clip, Sekunde im Clip, Zoom
  const i = platzBei(t), p = plan.plaetze[i];
  if (p) { const c = clips[p.clip]; return { k: 'p' + i, c, s: Math.min(c.dauer - 0.05, p.ab + t - p.start), z: p.zoom ? 1 + ZOOM * (t - p.start) / p.laenge : 1 }; }
  const j = Math.max(0, plan.teile.findLastIndex((q) => t >= q.start)), q = plan.teile[j];
  return { k: 't' + j, c: haupt, s: Math.min(haupt.dauer - 0.05, q.a + t - q.start), z: 1 };
}
function bildMalen(g, bild, z) { const m = Math.max(B / bild.displayWidth, H / bild.displayHeight) * z, w = bild.displayWidth * m, h = bild.displayHeight * m; bild.draw(g, (B - w) / 2, (H - h) / 2, w, h); }

// ---- Thumbnail: Bild aus dem Hook (40 % der ersten Einstellung), Text weiß/gelb
const coverStandard = () => Math.min(plan.plaetze[0]?.start || plan.laenge, plan.teile[0].b - plan.teile[0].a) * 0.4;
async function coverMalen(flaeche) {
  const g = flaeche.getContext('2d'), { c, s, z } = stelle(Math.min(coverZeit ?? coverStandard(), plan.laenge - 0.1)), text = $('coverText').value.trim(), lage = [550, 960, 1370][+$('coverLage').value];
  const bild = c.bild ? await new MB.VideoSampleSink(c.bild).getSample(Math.max(await c.bild.getFirstTimestamp(), s)) : null;
  g.fillStyle = '#000'; g.fillRect(0, 0, B, H); if (bild) { bildMalen(g, bild, z); bild.close(); }
  if (!text) return;
  let gr = 128; const worte = text.split(/\s+/), breite = B - 140; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.strokeStyle = '#000';
  const schrift = () => { g.font = `900 ${gr}px system-ui, Roboto, sans-serif`; };
  schrift(); while (gr > 70 && worte.some((w) => g.measureText(w).width > breite)) { gr -= 4; schrift(); }
  const zeilen = ['']; for (const w of worte) { const l = zeilen[zeilen.length - 1], n = l ? `${l} ${w}` : w; if (l && g.measureText(n).width > breite) zeilen.push(w); else zeilen[zeilen.length - 1] = n; }
  g.lineWidth = gr / 6;
  zeilen.forEach((l, i) => { const y = lage + (i - (zeilen.length - 1) / 2) * gr * 1.12; g.strokeText(l, B / 2, y); g.fillStyle = zeilen.length > 1 && i === zeilen.length - 1 ? '#f5b83d' : '#fff'; g.fillText(l, B / 2, y); });
}
let coverLauf = null, coverNochmal = false;
async function coverZeichnen() {                   // immer nur ein Bild gleichzeitig holen, das letzte zählt
  if (coverLauf) { coverNochmal = true; return coverLauf; }
  $('coverZeit').value = coverZeit ?? coverStandard();
  coverLauf = (async () => { do { coverNochmal = false; await coverMalen($('cover')); } while (coverNochmal); })().finally(() => { coverLauf = null; });
  return coverLauf;
}
$('coverZeit').oninput = () => { coverZeit = +$('coverZeit').value; coverZeichnen().catch(fehler); };
$('coverText').addEventListener('input', () => coverZeichnen().catch(fehler)); $('coverLage').onchange = () => coverZeichnen().catch(fehler);

// ---- ein Video aus dem aktuellen Plan
async function rendern(melde) {
  const flaeche = new OffscreenCanvas(B, H), g = flaeche.getContext('2d', { alpha: false }), N = Math.round(plan.laenge * FPS);
  const out = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new MB.BufferTarget() });
  if (!await MB.canEncodeVideo('avc', { width: B, height: H, bitrate: BITRATE })) throw new Error('Dieses Handy kann im Browser kein 1080×1920-Video erstellen.');
  const vq = new MB.CanvasSource(flaeche, { codec: 'avc', bitrate: BITRATE, keyFrameInterval: 2 }); out.addVideoTrack(vq, { frameRate: FPS });
  const ton = tonSchneiden(), tc = await MB.canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: ton.sampleRate, bitrate: 128e3 }) ? 'aac' : 'opus';
  const aq = new MB.AudioBufferSource({ codec: tc, bitrate: 128e3 }); out.addAudioTrack(aq);   // Instagram nimmt höchstens 128 kbit/s
  await out.start();
  const tonFertig = aq.add(ton).then(() => aq.close());
  const strecken = [];
  for (let n = 0; n < N; n++) { const q = stelle((n + 0.5) / FPS); if (strecken[strecken.length - 1]?.k !== q.k) strecken.push({ k: q.k, c: q.c, bilder: [] }); strecken[strecken.length - 1].bilder.push({ n, ...q }); }
  try {
    for (const st of strecken) {
      const erst = st.c.bild ? await st.c.bild.getFirstTimestamp() : 0, fertig = async (b) => {
        if (abbruch) throw new Abbruch();
        if (untertitel) utMalen(g, b.n / FPS);
        await vq.add(b.n / FPS, 1 / FPS); if (b.n % 15 === 0) melde(b.n / N);
      };
      if (!st.c.bild) { for (const b of st.bilder) { g.fillStyle = '#000'; g.fillRect(0, 0, B, H); await fertig(b); } continue; }
      let i = 0;
      for await (const bild of new MB.VideoSampleSink(st.c.bild).samplesAtTimestamps(st.bilder.map((b) => Math.max(erst, b.s)))) { const b = st.bilder[i++]; if (bild) { bildMalen(g, bild, b.z); bild.close(); } await fertig(b); }
    }
    vq.close(); await tonFertig; await out.finalize();
  } catch (e) { await out.cancel().catch(() => {}); throw e; }
  return { blob: new Blob([ohneSchnittliste(out.target.buffer)], { type: 'video/mp4' }), tc };
}
class Abbruch extends Error {}
// Instagram verlangt MP4 ohne Schnittlisten (edts); hier stehen darin nur Null-Versätze, also als „frei“ kennzeichnen
function ohneSchnittliste(puffer) {
  const d = new DataView(puffer), typ = (p) => String.fromCharCode(d.getUint8(p + 4), d.getUint8(p + 5), d.getUint8(p + 6), d.getUint8(p + 7));
  const geh = (a, b) => { for (let p = a; p + 8 <= b;) { const n = d.getUint32(p), t = typ(p); if (n < 8) return; if (t === 'moov' || t === 'trak') geh(p + 8, p + n); else if (t === 'edts') d.setUint32(p + 4, 0x66726565); p += n; } };
  geh(0, puffer.byteLength); return puffer;
}

async function erstellen(liste) {                  // liste: Varianten, oder [null] = genau das, was gerade zu sehen ist
  halt(); $('fehler').hidden = true; abbruch = false; $('alle').disabled = $('fertig').disabled = true; $('fortschritt2').hidden = false; $('balken2').value = 0;
  const zurueck = wahl && { hook: wahl[0], vor: wahl[1], ende: wahl[3] };
  for (const v of [V, ...O]) { v.removeAttribute('src'); delete v.dataset.url; v.load(); }          // gibt die Video-Bausteine des Handys frei
  let wach = null; try { wach = await navigator.wakeLock.request('screen'); } catch { /* nicht überall erlaubt */ }
  const a0 = await akku(), t0 = performance.now(), tipp = $('tipp').value, titel = tipps.find((t) => t.id === tipp)?.titel || 'Reel'; let sek = 0, n = 0;
  try {
    await leeren().catch(() => {}); ergebnisseZeigen([]);
    const fertig = [], art0 = art, clip = (c) => ({ name: c.name, groesse: c.datei.size, dauer: c.dauer, geaendert: c.datei.lastModified, breite: c.b || 0, hoehe: c.h || 0 });
    // was der Laptop braucht, um das Reel mit demselben Schnitt zu kennen; Clip 0 ist die Selfie- bzw. Sprachaufnahme
    const paket = { paket_id: crypto.randomUUID(), tipp_id: tipp, typ: art0, titel, erstellt: new Date().toISOString(), skript: $('skript').value, shotlist: $('liste').value, caption: $('caption').value, clips: [haupt, ...clips].map(clip) };
    for (const v of liste) {
      if (v) { variante(v); neuPlanen(); halt(); }
      $('schritt2').textContent = `${v ? `${v.name} (${n + 1} von ${liste.length})` : 'Video'} wird erstellt. Bitte den Bildschirm anlassen.`;
      const { blob, tc } = await rendern((x) => { $('balken2').value = (n + x) / liste.length; });
      if (coverLauf) await coverLauf;
      const flaeche = new OffscreenCanvas(B, H); await coverMalen(flaeche);
      const hook = wahl ? erg.saetze.filter((s) => s.bs === wahl[0]).map((s) => s.text).join(' ') : '';
      const jetzt = wahl && { hook: wahl[0], vor: wahl[1], ende: wahl[3] };
      const kurz = shortFuer($('caption').value, hook, shorts.titel, shorts.text);
      const e = { id: crypto.randomUUID(), tipp, shortsTitel: kurz.titel, shortsText: kurz.text, name: v?.name || vListe.find((x) => jetzt && x.hook === jetzt.hook && x.vor === jetzt.vor && x.ende === jetzt.ende)?.name || 'Video', titel, text: jetzt ? beschreibung(jetzt) : '', laenge: plan.laenge,
        paket, bausteine: jetzt, coverPlan: { text: $('coverText').value.trim(), lage: +$('coverLage').value, zeit: coverZeit ?? coverStandard() },
        plan: { laenge: plan.laenge, untertitel, teile: plan.teile.map((p) => ({ ...p })), bloecke: plan.bloecke.map((b) => ({ von: b.von, bis: b.bis, worte: b.worte.map((w) => ({ ...w })) })),
          plaetze: plan.plaetze.map((p) => ({ clip: p.clip + 1, start: p.start, laenge: p.laenge, ab: p.ab, zoom: p.zoom, text: p.text })) },
        blob, cover: await flaeche.convertToBlob({ type: 'image/jpeg', quality: 0.92 }), caption: captionFuer($('caption').value, hook) };
      sek += plan.laenge; n++; fertig.push(e);
      await ablegen(e).catch(() => {}); ergebnisseZeigen(fertig);
      const s = (performance.now() - t0) / 1000, a1 = await akku();
      messen('Videos erstellen', `${n} in ${nr(s)} s, zusammen ${nr(sek)} s Reel (${nr(s / sek)}-fache Länge)`); messen('Datei', `${mb(blob.size)}, Ton ${tc}`);
      if (a0 !== null) messen('Akku', `${a0} % vorher, ${a1} % nachher`);
    }
  } catch (e) { if (!(e instanceof Abbruch)) fehler(e); } finally {
    wach?.release().catch(() => {}); $('alle').disabled = $('fertig').disabled = false; $('fortschritt2').hidden = true;
    if (zurueck) variante(zurueck); neuPlanen(); planenZeigen(letzteListe);
  }
}
$('alle').onclick = () => erstellen(vListe); $('fertig').onclick = () => erstellen([null]); $('abbrechen').onclick = () => { abbruch = true; $('schritt2').textContent = 'Wird abgebrochen …'; };

// ---- Ergebnisse: speichern, teilen, Caption kopieren
let adressen = [], letzteListe = [];
function ergebnisseZeigen(liste) {
  letzteListe = liste; $('planen').hidden = true; laptopZeigen(liste);
  adressen.forEach((u) => URL.revokeObjectURL(u)); adressen = [];
  const url = (b) => { const u = URL.createObjectURL(b); adressen.push(u); return u; }, el = (tag, o = {}, ...k) => { const e = Object.assign(document.createElement(tag), o); e.append(...k); return e; };
  const laden = (u, name) => { const a = el('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); };
  $('ergebnis').hidden = !liste.length;
  $('videos').replaceChildren(...liste.map((e) => {
    const v = url(e.blob), c = url(e.cover), datei = `${e.titel.replace(/[äöüß]/gi, (x) => ({ ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' })[x.toLowerCase()]).replace(/[^a-z\d]+/gi, '_').slice(0, 40)}_${e.name}`;
    const knoepfe = el('div', { className: 'reihe' });
    const knopf = (t, tu, haupt) => { const b = el('button', { textContent: t, className: haupt ? 'haupt' : '' }); b.onclick = () => tu(b); knoepfe.append(b); };
    const f = new File([e.blob], datei + '.mp4', { type: 'video/mp4' });
    if (navigator.canShare?.({ files: [f] })) knopf('Teilen', () => navigator.share({ files: [f] }).catch((x) => { if (x.name !== 'AbortError') fehler(x); }), true);
    knopf('Video speichern', () => laden(v, datei + '.mp4')); knopf('Thumbnail speichern', () => laden(c, datei + '.jpg'));
    if (e.caption) knopf('Caption kopieren', async (b) => { try { await navigator.clipboard.writeText(e.caption); b.textContent = 'Kopiert'; } catch { b.textContent = 'Kopieren nicht erlaubt'; } setTimeout(() => { b.textContent = 'Caption kopieren'; }, 2000); });
    return el('article', { className: 'video' }, el('h3', { textContent: `${e.name}, ${nr(e.laenge)} s` }), el('p', { className: 'leise', textContent: e.text }),
      el('div', { className: 'bilder' }, el('video', { src: v, poster: c, controls: true, playsInline: true, preload: 'none' }), el('img', { src: c, alt: 'Thumbnail' })), knoepfe, ...(e.caption ? [el('pre', { textContent: e.caption })] : []));
  }));
}
// ---- Paket für den Laptop: landet unter „Downloads“, das Programm holt es per Kabel oder WLAN
function laptopZeigen(liste) {
  const l = liste.filter((e) => e.plan), da = l.length && haupt && l[0].paket.clips.length === clips.length + 1 && l[0].paket.clips[0].name === haupt.name && l[0].paket.clips[0].groesse === haupt.datei.size;
  $('laptop').hidden = !l.length; if (!l.length) return;
  $('mitClipsZeile').hidden = !da; if (!da) $('mitClips').checked = false;
  const quellen = () => (da ? [haupt, ...clips].map((c) => ($('mitClips').checked || !c.bild ? c.datei : null)) : []);   // reine Tonaufnahmen gibt es nur auf dem Handy: immer mitnehmen
  const info = () => { $('laptopInfo').textContent = `Eine Datei mit ${mb(l.reduce((a, e) => a + e.blob.size + e.cover.size, 0) + quellen().reduce((a, f) => a + (f?.size || 0), 0))}. Sie liegt danach unter „Downloads“ auf dem Handy.`; };
  $('mitClips').onchange = info; info();
  $('laptopLos').onclick = async () => {
    $('laptopLos').disabled = true;
    try {
      const p = await packen(l, quellen(), (x) => { $('laptopInfo').textContent = `Wird gepackt: ${Math.round(100 * x)} %`; }), u = URL.createObjectURL(p.blob), a = Object.assign(document.createElement('a'), { href: u, download: p.name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 600e3);
      $('laptopInfo').textContent = `Gespeichert als ${p.name}. Am Laptop in der Ideenliste auf „Reels vom Handy holen“ klicken.`;
    } catch (e) { $('laptopInfo').textContent = e.message; } finally { $('laptopLos').disabled = false; }
  };
}
holen().then((l) => { if (!l?.length) return; $('letzte').hidden = false; $('letzteAuf').onclick = () => { ergebnisseZeigen(l); planenZeigen(l); $('ergebnis').scrollIntoView(); }; });

// Leiste unten: vor dem Wechseln fragen, solange ein Schnitt offen ist (die Clips müssten sonst neu ausgewählt werden)
TD.offen = () => !$('schnitt').hidden || !$('fortschritt').hidden;
TD.offenText = 'Dein angefangener Schnitt geht dabei verloren. Trotzdem wechseln?';
document.querySelector('header a').addEventListener('click', (e) => { if (TD.offen() && !confirm(TD.offenText)) e.preventDefault(); });

// Aufruf aus Tippdreh: schnitt/#idee12
tippNehmen(decodeURIComponent(location.hash.slice(1)));
addEventListener('hashchange', () => tippNehmen(decodeURIComponent(location.hash.slice(1))));
$('kopieren').onclick = async () => { try { await navigator.clipboard.writeText($('mess').textContent); $('kopieren').textContent = 'Kopiert'; } catch { getSelection().selectAllChildren($('mess')); $('kopieren').textContent = 'Markiert, bitte kopieren'; } setTimeout(() => { $('kopieren').textContent = 'Messwerte kopieren'; }, 2500); };
