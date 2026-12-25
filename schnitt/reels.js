// Testreels ansehen, freigeben (normales Reel + YouTube-Short) oder absagen
import { liste, ansprueche, abspielen, rufen, NichtEingerichtet } from './wolke.js';
import { alsFeld } from './planen.js';
const $ = (id) => document.getElementById(id), el = (tag, o = {}, ...k) => { const e = Object.assign(document.createElement(tag), o); e.append(...k.filter((x) => x !== null && x !== undefined)); return e; };
const zeit = (t) => new Date(t).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const NAME = { test: 'Testreel', reel: 'Instagram-Reel', short: 'YouTube-Short' }, zahl = (x, n = 0) => Number(x).toLocaleString('de-DE', { maximumFractionDigits: n });
let vomLaptop = new Set();                         // „Kennung art“, was das Programm am Laptop selbst veröffentlicht
let offen = null;                                   // Video, dessen Freigabe gerade ausgefüllt wird

function standText(a) {
  if (a.status === 'fertig') return new Date(a.termin) > Date.now() && a.art === 'short' ? `liegt bei YouTube, öffentlich ab ${zeit(a.termin)}` : `online seit ${zeit(a.veroeffentlicht_am || a.termin)}`;
  return { geplant: `geplant für ${zeit(a.termin)}`, vorbereiten: `wird vorbereitet für ${zeit(a.termin)}`, bereit: `bereit für ${zeit(a.termin)}`, senden: 'wird gerade hochgeladen', fehler: 'hat nicht geklappt', pruefen: 'bitte nachsehen', entfallen: 'abgesagt' }[a.status];
}
export function werteText(w) {
  if (!w) return '';
  const p = (x) => (x <= 1 ? x * 100 : x), t = [];
  if (w.views != null) t.push(`${zahl(w.views)} Aufrufe`);
  if (w.ig_reels_avg_watch_time != null) t.push(`${zahl(w.ig_reels_avg_watch_time / 1000, 1)} s im Schnitt angesehen`);
  if (w.reels_skip_rate != null) t.push(`${zahl(p(w.reels_skip_rate))} % weggewischt`);
  if (w.shares != null || w.saved != null) t.push(`${zahl((w.shares || 0) + (w.saved || 0))} geteilt oder gespeichert`);
  return t.join(', ');
}
async function tun(b, name, p) {
  b.disabled = true;
  try { await rufen(name, p); offen = null; await laden(); } catch (e) { $('stand').textContent = e.message; $('stand').scrollIntoView({ block: 'center' }); b.disabled = false; }
}
function auftrag(a) {
  const z = el('div', { className: 'auftrag ' + a.status }, el('p', {}, el('b', { textContent: NAME[a.art] }), ` ${standText(a)}`));
  if (a.fehler && a.status !== 'entfallen') z.append(el('p', { className: 'leise', textContent: a.fehler }));
  if (a.werte) z.append(el('p', { textContent: werteText(a.werte) }), el('p', { className: 'leise', textContent: `Stand ${zeit(a.werte_am)}` }));
  const r = el('div', { className: 'reihe' }), knopf = (t, tu) => { const b = el('button', { textContent: t }); b.onclick = () => tu(b); r.append(b); };
  if (a.link && /^https:\/\//.test(a.link)) r.append(el('a', { className: 'wieKnopf', href: a.link, target: '_blank', rel: 'noopener', textContent: 'Ansehen' }));
  if (['geplant', 'vorbereiten', 'bereit', 'fehler'].includes(a.status)) knopf('Absagen', (b) => tun(b, 'absagen', { auftrag: a.id }));
  if (a.status === 'fehler') knopf('Nochmal versuchen', (b) => tun(b, 'nochmal', { auftrag: a.id }));
  if (a.status === 'pruefen') { knopf('Ist online', (b) => tun(b, 'ist_online', { auftrag: a.id })); knopf('Ist nicht online, nochmal', (b) => tun(b, 'nochmal', { auftrag: a.id })); }
  if (r.children.length) z.append(r);
  return z;
}
const frei = (v) => ['reel', 'short'].filter((x) => !v.uploads.some((a) => a.art === x && a.status !== 'entfallen') && !vomLaptop.has(`${v.kennung} ${x}`) && !(x === 'short' && (v.nur_reel || v.laenge > 180)));
function video(v) {                                 // erst auf Tippen laden: das kostet Datenvolumen
  const b = el('button', { textContent: 'Video abspielen' });
  b.onclick = async () => {
    b.disabled = true;
    try { const f = el('video', { src: await abspielen(v.video_pfad), controls: true, playsInline: true, autoplay: true }); b.replaceWith(f); } catch (e) { b.disabled = false; b.textContent = e.message; }
  };
  return el('div', { className: 'reihe film' }, b);
}
function freigabe(v) {
  const m = new Date(); m.setDate(m.getDate() + 1); m.setHours(18, 0, 0, 0);
  const ziele = frei(v);
  const wahl = Object.fromEntries(ziele.map((x) => [x, el('input', { type: 'checkbox', checked: true })])), wann = Object.fromEntries(ziele.map((x) => [x, el('input', { type: 'datetime-local', value: alsFeld(m) })]));
  const titel = el('input', { type: 'text', maxLength: 100, value: v.shorts_titel }), info = el('p', { className: 'leise', role: 'status' }), los = el('button', { className: 'haupt', textContent: 'Freigeben' }), nein = el('button', { textContent: 'Doch nicht' });
  let sicher = false; const zurueck = () => { sicher = false; los.textContent = 'Freigeben'; info.textContent = ''; };
  for (const x of [...Object.values(wahl), ...Object.values(wann), titel]) x.addEventListener('input', zurueck);
  nein.onclick = () => { offen = null; laden(); };
  los.onclick = () => {
    const an = ziele.filter((x) => wahl[x].checked), t = Object.fromEntries(an.map((x) => [x, new Date(wann[x].value)]));
    if (!an.length) return (info.textContent = 'Bitte Reel oder Short auswählen.');
    if (an.some((x) => isNaN(t[x]) || t[x] < Date.now() - 6e4)) return (info.textContent = 'Ein Termin fehlt oder liegt in der Vergangenheit.');
    if (an.includes('short') && !titel.value.trim()) return (info.textContent = 'Der Shorts-Titel fehlt.');
    if (!sicher) { sicher = true; los.textContent = 'Ja, so veröffentlichen'; info.textContent = an.map((x) => `${NAME[x]} am ${zeit(t[x])}`).join(', ') + '. Noch einmal tippen, dann ist es eingeplant.'; return; }
    tun(los, 'freigeben', { video: v.id, reel_termin: t.reel?.toISOString() ?? null, short_termin: t.short?.toISOString() ?? null, s_titel: an.includes('short') ? titel.value.trim() : null });
  };
  return el('div', { className: 'freigabe' }, ...ziele.flatMap((x) => [el('label', { className: 'haken' }, wahl[x], NAME[x]), wann[x]]),
    ...(ziele.includes('short') ? [el('label', {}, 'Shorts-Titel', titel)] : []), info, el('div', { className: 'reihe' }, nein, los));
}
function karte(v, vergeben) {
  const test = v.uploads.find((a) => a.art === 'test'), rest = ['reel', 'short'].map((x) => v.uploads.find((a) => a.art === x)).filter(Boolean);
  const k = el('article', { className: 'video' }, el('h3', { textContent: v.quelle === 'laptop' && v.variante ? `${v.titel}, Variante ${v.variante}` : `${v.titel} ${v.variante}`.trim() }), v.beschreibung ? el('p', { className: 'leise', textContent: v.beschreibung }) : null,
    v.hinweis ? el('p', { textContent: v.hinweis }) : null, v.video_pfad ? video(v) : null, ...[test, ...rest].filter(Boolean).map(auftrag));
  if (v.quelle === 'laptop') for (const x of ['reel', 'short']) if (vomLaptop.has(`${v.kennung} ${x}`)) k.append(el('p', { className: 'leise', textContent: `${NAME[x]}: hat schon der Laptop übernommen.` }));
  const ziele = frei(v);
  if (test?.status === 'fertig' && ziele.length && v.video_pfad && !v.weg && !(vergeben && !v.freigegeben_am)) {
    if (offen === v.id) k.append(freigabe(v));
    else { const b = el('button', { className: 'haupt', textContent: v.freigegeben_am ? 'Noch etwas freigeben' : ziele.length === 2 ? 'Als Reel und Short freigeben' : `Als ${NAME[ziele[0]]} freigeben` }); b.onclick = () => { offen = v.id; laden(); }; k.append(b); }
  }
  return k;
}
async function laden() {
  try {
    const [alle, an] = await Promise.all([liste(), ansprueche()]), l = alle.filter((v) => !(v.quelle === 'auftrag' && v.weg));   // vom Laptop zurückgeholt oder erledigt
    vomLaptop = new Set(an.filter((x) => x.wer === 'laptop').map((x) => `${x.kennung} ${x.art}`));
    const vergeben = new Set(l.filter((v) => v.freigegeben_am && v.tipp_id).map((v) => v.tipp_id));
    $('reels').replaceChildren(...l.map((v) => karte(v, vergeben.has(v.tipp_id))));
    $('stand').textContent = l.length ? 'Schau dir die Testreels an und gib die beste Variante frei. Von hier geht nur raus, was du freigibst. Am Laptop Eingeplantes steht auch hier und geht zum Termin von selbst online.' : 'Noch nichts da. Fertige Videos vom Handy planst du beim Schneiden ein. Testreels vom Laptop erscheinen hier, sobald sie online sind und der Laptop sie abgelegt hat.';
  } catch (e) { $('stand').textContent = e instanceof NichtEingerichtet ? 'Das Hochladen ist noch nicht eingerichtet.' : e.message; }
}
laden();
document.addEventListener('visibilitychange', () => { if (!document.hidden && !offen) laden(); });
