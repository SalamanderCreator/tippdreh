'use strict';
// Gemeinsame Leiste unten. Tipps und Schnitt gehen ohne Laptop, Videos/Reels/Mehr laufen über den Laptop (editor/).
// Die Seiten vom Laptop zeichnen dieselbe Leiste selbst (gui/static/handy.js im Videoeditor).
(function () {
  const ich = document.currentScript, basis = new URL('.', ich.src).href, aktiv = ich.dataset.aktiv || '';
  const T = [['tipps', '💡', 'Tipps', '#/'], ['schnitt', '✂️', 'Schnitt', 'schnitt/'],
    ['video', '🎞', 'Videos', 'editor/?zu=video', 1], ['reels', '🎬', 'Reels', 'editor/?zu=reels', 1], ['mehr', '☰', 'Mehr', 'editor/?zu=mehr', 1]];
  document.head.insertAdjacentHTML('beforeend', `<style>
    :root { --navi: calc(58px + env(safe-area-inset-bottom)); }
    body { padding-bottom: var(--navi) !important; }
    #navi { position: fixed; left: 0; right: 0; bottom: 0; height: var(--navi); padding-bottom: env(safe-area-inset-bottom); box-sizing: border-box; display: flex; background: #1a1d21; border-top: 1px solid #2c333d; z-index: 15; }
    #navi a { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; font: 12px/1.2 system-ui, sans-serif; color: #a7b1bd; text-decoration: none; }
    #navi b { font-size: 20px; font-weight: 400; line-height: 1.15; position: relative; }
    #navi a.an { color: #fff; box-shadow: inset 0 3px 0 #f5b83d; }
    #navi b i { position: absolute; right: -9px; top: 1px; width: 8px; height: 8px; border-radius: 50%; background: #6b7480; }
    #navi.da b i { background: #3dbb7a; }</style>`);
  const n = document.createElement('nav');
  n.id = 'navi';
  n.innerHTML = T.map(([k, z, name, ziel, l]) => `<a href="${basis}${ziel}" data-k="${k}"${k === aktiv ? ' class="an" aria-current="page"' : ''}><b>${z}${l ? '<i></i>' : ''}</b>${name}</a>`).join('');
  document.body.append(n);
  n.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && self.TD.offen && self.TD.offen() && !confirm(self.TD.offenText)) e.preventDefault();
  });
  // grüner Punkt = Laptop erreichbar
  let t = null;
  async function stand() {
    clearTimeout(t);
    if (document.visibilityState !== 'visible') return;
    let da = false;
    try { da = navigator.onLine && (await self.TD.laptop()).da; } catch { /* nicht angemeldet oder kein Netz */ }
    n.classList.toggle('da', da);
    n.querySelectorAll('i').forEach((i) => { i.title = da ? 'Laptop erreichbar' : 'Laptop nicht erreichbar'; });
    t = setTimeout(stand, 60000);
  }
  document.addEventListener('visibilitychange', stand);
  addEventListener('online', stand); addEventListener('offline', stand);
  setTimeout(stand, 800);
})();
