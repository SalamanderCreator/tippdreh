'use strict';
// Übergang zur Oberfläche vom Laptop („app“): Anmeldung aus Tippdreh nehmen, prüfen, ob der Laptop da ist, öffnen.
const $ = (id) => document.getElementById(id);
const ZU = { video: '#video', reels: '#reels', mehr: '#mehr' };
const zu = new URLSearchParams(location.search).get('zu') || 'video';
document.querySelector(`#navi a[data-k="${zu in ZU ? zu : 'video'}"]`)?.classList.add('an');
const zeig = (titel, text, nochmal, trotzdem) => { $('titel').textContent = titel; $('text').textContent = text; $('nochmal').hidden = !nochmal; $('trotzdem').hidden = !trotzdem; };
const oeffnen = () => location.replace('app' + (ZU[zu] || '#video'));
const OHNE = 'Tipps, Drehen und der Schnitt am Handy gehen auch ohne Laptop.';
async function los() {
  zeig('Laptop', 'Wird verbunden …');
  const r = await fetch('app?laden=1');
  const a = await r.json().catch(() => ({ fehler: 'Keine Antwort. Lade die Seite bitte neu.' }));
  if (a.status === 401) { sessionStorage.setItem('td-weiter', zu); location.replace('../#/anmelden'); return; }
  if (a.netz === false) { zeig('Kein Internet', `Für Videos und Reels vom Laptop brauchst du Empfang. ${OHNE}`, true); return; }
  if (a.laptop && !a.laptop.da) {
    const g = a.laptop.gesehen && new Date(a.laptop.gesehen).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
    zeig('Laptop nicht erreichbar', `Schalte ihn ein und öffne den Videoeditor.${g ? ` Zuletzt war er am ${g} Uhr da.` : ''}\n\n${OHNE}`, true, a.paket);
    return;
  }
  if (a.fehler) { zeig('Das hat nicht geklappt', a.fehler, true, a.paket); return; }
  oeffnen();
}
$('nochmal').onclick = () => los().catch(fehler); $('trotzdem').onclick = oeffnen;
const fehler = (e) => zeig('Das hat nicht geklappt', e.message, true);
(async () => {
  if (!('serviceWorker' in navigator)) { zeig('Laptop', 'Bitte in Chrome öffnen, nicht im privaten Modus.'); return; }
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  // neue Fassung erst fertig einrichten lassen (z. B. nach dem Zusammenlegen der Apps)
  const neu = reg.installing || reg.waiting;
  if (neu) await new Promise((ok) => { neu.addEventListener('statechange', () => { if (['activated', 'redundant'].includes(neu.state)) ok(); }); setTimeout(ok, 6000); });
  await navigator.serviceWorker.ready;
  const eigener = () => navigator.serviceWorker.controller?.scriptURL.endsWith(new URL('sw.js', location.href).pathname);
  if (!eigener()) await new Promise((ok) => { navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }); setTimeout(ok, 3000); });
  await TD.speicher.getItem(TD.AUTH);              // vorhandene Anmeldung für den Service Worker bereitlegen
  await los();
})().catch(fehler);
