// Fertige Videos als Testreels einplanen
import { hochladen, tippOffen, NichtEingerichtet } from './wolke.js';
import { ablegen } from './ablage.js';
const $ = (id) => document.getElementById(id);
export const UHR = ['10:00', '14:30', '19:00'];                // drei Testreels am Tag wie im Programm: 6 Varianten über 2 Tage
export const alsFeld = (d) => { const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
export function termine(n, jetzt = new Date()) {
  const aus = [];
  for (let tag = 1; aus.length < n; tag++) for (const u of UHR) { if (aus.length === n) break; const [h, m] = u.split(':'); aus.push(new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() + tag, +h, +m)); }
  return aus;
}
export function planenZeigen(liste) {
  const offen = liste.filter((e) => !e.geplant); $('planen').hidden = !liste.length;
  const t = termine(offen.length);
  $('planListe').replaceChildren(...offen.map((e, i) => {
    const l = document.createElement('label'), f = document.createElement('input');
    f.type = 'datetime-local'; f.value = alsFeld(t[i]); f.dataset.id = e.id; l.append(`${e.name}: ${e.text || e.titel}`, f); return l;
  }));
  const mb = offen.reduce((a, e) => a + e.blob.size + e.cover.size, 0) / 1e6;
  $('planLos').hidden = !offen.length; $('planLos').textContent = offen.length === 1 ? 'Als Testreel einplanen' : `${offen.length} Testreels einplanen`;
  $('planInfo').textContent = offen.length ? `Dafür werden rund ${Math.round(mb)} MB hochgeladen. Danach veröffentlicht der Server sie zum Termin, auch wenn dein Handy keinen Empfang hat.` : 'Alle Videos sind eingeplant.';
  $('planLos').onclick = async () => {
    const jobs = offen.map((e) => ({ e, zeit: new Date($('planListe').querySelector(`[data-id="${e.id}"]`).value) }));
    const sag = (x) => { $('planInfo').textContent = x; };
    if (jobs.some((j) => isNaN(j.zeit) || j.zeit < Date.now() - 6e4)) return sag('Mindestens ein Termin fehlt oder liegt in der Vergangenheit.');
    if (jobs.some((j) => !j.e.caption.trim())) return sag('Die Caption fehlt. Trag sie oben ein und erstelle die Videos noch einmal.');
    if (jobs.some((j) => j.e.blob.size > 50e6)) return sag('Ein Video ist größer als 50 MB. So große Dateien nimmt der Zwischenspeicher nicht.');
    $('planLos').disabled = true; let n = 0;
    try {
      sag('Verbindung wird geprüft …');
      if (await tippOffen(jobs[0].e.tipp) === false && $('planLos').dataset.trotz !== '1') { $('planLos').dataset.trotz = '1'; $('planLos').textContent = 'Trotzdem einplanen'; return sag('Dieser Tipp ist im Programm am Laptop schon erledigt. Vielleicht ist er dort schon hochgeladen.'); }
      for (const { e, zeit } of jobs) { sag(`${e.name} wird hochgeladen (${n + 1} von ${jobs.length}) …`); await hochladen(e, zeit); e.geplant = true; await ablegen(e).catch(() => {}); n++; }
      location.href = 'reels.html';
    } catch (x) {
      if (n) planenZeigen(liste);
      sag(x instanceof NichtEingerichtet ? 'Das Hochladen ist noch nicht eingerichtet. Bis dahin kannst du die Videos speichern oder teilen.' : `${n ? `${n} von ${jobs.length} sind eingeplant. ` : ''}${x.message}`);
    } finally { $('planLos').disabled = false; }
  };
}
