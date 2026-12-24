// Reine Rechenlogik: Ton -> Merkmale, bekanntes Skript auf die Aufnahme legen, Sprechpausen finden.
export const RATE = 16000;
const HOP = 160, WIN = 400, NFFT = 512, MEL = 80;

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const w = -2 * Math.PI / len, h = len >> 1;
    for (let k = 0; k < h; k++) {
      const c = Math.cos(w * k), s = Math.sin(w * k);
      for (let i = k; i < n; i += len) {
        const a = i + h, xr = re[a] * c - im[a] * s, xi = re[a] * s + im[a] * c;
        re[a] = re[i] - xr; im[a] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
  }
}

function melbank() {                               // Slaney-Mel wie librosa/NeMo
  const f2m = (f) => f < 1000 ? f * 3 / 200 : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27);
  const m2f = (m) => m < 15 ? m * 200 / 3 : 1000 * Math.exp((m - 15) * Math.log(6.4) / 27);
  const top = f2m(RATE / 2), p = Array.from({ length: MEL + 2 }, (_, i) => m2f(top * i / (MEL + 1)));
  return Array.from({ length: MEL }, (_, m) => {
    const [a, b, c] = p.slice(m, m + 3), g = [];
    for (let k = 0; k <= NFFT / 2; k++) {
      const f = k * RATE / NFFT, w = Math.min((f - a) / (b - a), (c - f) / (c - b));
      if (w > 0) g.push([k, w * 2 / (c - a)]);
    }
    return g;
  });
}
const BANK = melbank();
const HANN = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1)));

export function merkmale(x) {                      // -> {daten: Float32Array(80*T), T}, je Mel normiert
  const T = Math.floor(x.length / HOP) + 1, aus = new Float32Array(MEL * T);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT), pow = new Float64Array(NFFT / 2 + 1);
  for (let t = 0; t < T; t++) {
    re.fill(0); im.fill(0);
    const s = t * HOP - WIN / 2;
    for (let i = 0; i < WIN; i++) {
      const j = s + i;
      if (j >= 0 && j < x.length) re[i + 56] = (x[j] - 0.97 * (j ? x[j - 1] : 0)) * HANN[i];
    }
    fft(re, im);
    for (let k = 0; k < pow.length; k++) pow[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < MEL; m++) { let e = 0; for (const [k, w] of BANK[m]) e += pow[k] * w; aus[m * T + t] = Math.log(e + 2 ** -24); }
  }
  for (let m = 0; m < MEL; m++) {
    let mu = 0, v = 0;
    for (let t = 0; t < T; t++) mu += aus[m * T + t];
    mu /= T;
    for (let t = 0; t < T; t++) v += (aus[m * T + t] - mu) ** 2;
    const sd = Math.sqrt(v / Math.max(1, T - 1)) + 1e-5;
    for (let t = 0; t < T; t++) aus[m * T + t] = (aus[m * T + t] - mu) / sd;
  }
  return { daten: aus, T };
}

export function pegel(x) {                         // dB je 20 ms + Schwelle „Stimme da“ (wie im PC-Programm)
  const f = RATE / 50, n = Math.floor(x.length / f), db = new Float32Array(n);
  for (let i = 0; i < n; i++) { let e = 0; for (let j = 0; j < f; j++) e += x[i * f + j] ** 2; db[i] = 10 * Math.log10(e / f + 1e-9); }
  const s = Float32Array.from(db).sort();
  return { db, grenze: s[Math.floor(n * 0.1)] + 8 };
}

// ---- gehörte Wörter (nur als Wegweiser, um Versprecher und Wiederholungen zu finden)
export function gehoert(lp, T, V, tokens, sprung) {
  const aus = [], leer = V - 1;
  let vor = leer;
  for (let t = 0; t < T; t++) {
    let b = 0, w = -Infinity;
    for (let v = 0; v < V; v++) if (lp[t * V + v] > w) { w = lp[t * V + v]; b = v; }
    if (b !== leer && b !== vor) {
      const s = tokens[b];
      if (s.startsWith('▁') || !aus.length) aus.push({ wort: s.replace('▁', ''), von: t * sprung, bis: (t + 1) * sprung });
      else { const l = aus[aus.length - 1]; l.wort += s; if (/[\p{L}\d]/u.test(s)) l.bis = (t + 1) * sprung; }
    }
    vor = b;
  }
  return aus.filter((w) => norm(w.wort));
}

export const norm = (w) => w.toLowerCase().replace(/[^\p{L}\d]/gu, '');

const EINER = ['null', 'ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf',
  'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
const ZEHNER = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'];
function zahl(n) {
  if (n === 1) return 'eins';
  if (n < 20) return EINER[n];
  if (n < 100) return (n % 10 ? EINER[n % 10] + 'und' : '') + ZEHNER[Math.floor(n / 10)];
  if (n < 1000) return (n < 200 ? 'ein' : EINER[Math.floor(n / 100)]) + 'hundert' + (n % 100 ? zahl(n % 100) : '');
  if (n < 1e6) return (n < 2000 ? 'ein' : zahl(Math.floor(n / 1000))) + 'tausend' + (n % 1000 ? zahl(n % 1000) : '');
  return String(n);
}
const KURZ = { km: 'Kilometer', hm: 'Höhenmeter', kg: 'Kilogramm', g: 'Gramm', m: 'Meter', l: 'Liter', ml: 'Milliliter', '%': 'Prozent', '€': 'Euro', pct: 'PCT' };
export function gesprochen(wort) {                 // „4000“ -> „viertausend“, „km“ -> „Kilometer“
  const m = wort.match(/^[^\p{L}\d%€]*(\d[\d.]*)([^\d]*)$/u);
  if (m) { const e = m[2].match(/^(km|hm|kg|g|m|l|ml|%|€)\b/i); return zahl(parseInt(m[1].replace(/\./g, ''), 10)) + (e ? ' ' + KURZ[e[1].toLowerCase()] : ''); }
  const k = wort.replace(/[.,!?…:;„“"()]/g, '');
  return KURZ[k] || k;
}

export function skriptTeile(text) {                // „[A] …“-Zeilen (Baukasten) oder normaler Text -> Sätze
  const zeilen = text.split('\n').map((z) => z.trim()).filter(Boolean), aus = [];
  let bs = '';
  for (const z of zeilen) {
    const m = z.match(/^\[([A-Z]\d?)\]\s*(.*)$/);
    if (m) bs = m[1];
    for (const s of (m ? m[2] : z).split(/(?<=[.!?…])\s+/)) if (norm(s)) aus.push({ bs, text: s, woerter: s.split(/\s+/).filter((w) => norm(w) || /[%€]/.test(w)) });
  }
  return aus;
}

// Ähnlichkeit von soll mit h[i..j) für alle j auf einmal (Buchstabenabstand, verzeiht falsch gehörte Wörter)
function besteStelle(soll, h, i, jMax) {
  const n = soll.length; let d = Float32Array.from({ length: n + 1 }, (_, k) => k), len = 0, best = null;
  for (let j = i; j < jMax; j++) {
    for (const c of h[j]) {
      const e = new Float32Array(n + 1); e[0] = ++len;
      for (let k = 1; k <= n; k++) e[k] = Math.min(e[k - 1] + 1, d[k] + 1, d[k - 1] + (soll[k - 1] === c ? 0 : 1));
      d = e;
    }
    if (len > n * 1.8) break;
    const w = 1 - d[n] / Math.max(n, len);
    if (!best || w > best.w) best = { i, j: j + 1, w };
  }
  return best;
}

// Je Skriptsatz die passende Stelle; bei mehreren Anläufen gewinnt der letzte gute.
export function saetzeFinden(saetze, hoer) {
  const h = hoer.map((w) => norm(w.wort)), N = h.length;
  const kand = saetze.map((s) => {
    const soll = s.woerter.map((w) => norm(gesprochen(w))).join(''), n = s.woerter.length, alle = [];
    for (let i = 0; i < N; i++) {
      const best = besteStelle(soll, h, i, Math.min(N, i + Math.ceil(n * 1.5) + 4));
      if (best && best.w > 0.45) alle.push(best);
    }
    alle.sort((a, b) => b.w - a.w);
    // mehrere gute Anläufe gelten als gleich gut, dann entscheidet unten der spätere
    alle.forEach((k, i) => { k.wert = !alle.slice(0, i).some((q) => q.i < k.j && k.i < q.j) && k.w > alle[0].w - 0.1 ? alle[0].w : k.w; });
    return alle.slice(0, 40);
  });
  // beste Reihenfolge: Sätze laufen in der Aufnahme nach vorn; fehlende Sätze erlaubt
  let lagen = [{ ende: 0, w: 0, weg: [] }];
  kand.forEach((ks, si) => {
    const neu = lagen.map((l) => ({ ...l, weg: [...l.weg, null] }));
    for (const k of ks) {
      let vor = null, vw = -Infinity;              // Sätze, die direkt aufeinander folgen, gehören eher zusammen
      for (const l of lagen) if (l.ende <= k.i) { const w = l.w + (l.ende && k.i - l.ende <= 2 ? 0.2 : 0); if (w > vw) { vor = l; vw = w; } }
      if (vor) neu.push({ ende: k.j, w: vw + (k.wert - 0.3) * Math.min(3, Math.sqrt(saetze[si].woerter.length)) + 0.1 * k.i / Math.max(1, N), weg: [...vor.weg, k] });
    }
    neu.sort((a, b) => a.ende - b.ende || b.w - a.w);
    lagen = []; let hoch = -Infinity;
    for (const l of neu) if (l.w > hoch - 0.25) { lagen.push(l); hoch = Math.max(hoch, l.w); }
  });
  return lagen.reduce((a, b) => (b.w > a.w ? b : a)).weg;
}

// ---- bekannten Text Zeichen für Zeichen auf die Tonspur legen (CTC-Zwangsausrichtung)
export function zerlegen(wort, stuecke, maxLen) {
  const s = '▁' + wort, n = s.length, best = [{ k: 0, vor: -1, id: -1 }];
  for (let i = 1; i <= n; i++) {
    let b = null;
    for (let l = 1; l <= Math.min(maxLen, i); l++) {
      const id = stuecke.get(s.slice(i - l, i)), v = best[i - l];
      if (id !== undefined && v && (!b || v.k + 1 < b.k)) b = { k: v.k + 1, vor: i - l, id };
    }
    best[i] = b;
  }
  if (!best[n]) return null;
  const aus = [];
  for (let i = n; i > 0; i = best[i].vor) aus.unshift(best[i].id);
  return aus;
}

export function ausrichten(lp, V, t0, t1, woerter, stuecke, maxLen) {   // -> je Wort [erster, letzter Zeitschritt]
  const ids = [], zu = [];
  woerter.forEach((w, i) => {
    for (const teil of gesprochen(w).split(' ')) for (const id of zerlegen(teil, stuecke, maxLen) || zerlegen(teil.toLowerCase(), stuecke, maxLen) || []) { ids.push(id); zu.push(i); }
  });
  const T = t1 - t0, S = 2 * ids.length + 1, leer = V - 1;
  if (!ids.length || T < ids.length) return null;
  let d = new Float64Array(S).fill(-Infinity);
  const weg = new Uint8Array(T * S);
  const p = (t, s) => lp[(t0 + t) * V + (s & 1 ? ids[s >> 1] : leer)];
  d[0] = p(0, 0); d[1] = p(0, 1);
  for (let t = 1; t < T; t++) {
    const n = new Float64Array(S).fill(-Infinity);
    for (let s = 0; s < S; s++) {
      let b = d[s], k = 0;
      if (s > 0 && d[s - 1] > b) { b = d[s - 1]; k = 1; }
      if ((s & 1) && s > 1 && ids[s >> 1] !== ids[(s >> 1) - 1] && d[s - 2] > b) { b = d[s - 2]; k = 2; }
      n[s] = b + p(t, s); weg[t * S + s] = k;
    }
    d = n;
  }
  let s = d[S - 1] > d[S - 2] ? S - 1 : S - 2;
  if (!isFinite(d[s])) return null;
  const aus = woerter.map(() => null);
  for (let t = T - 1; t >= 0; t--) {
    if (s & 1) { const i = zu[s >> 1]; aus[i] = aus[i] ? [t0 + t, aus[i][1]] : [t0 + t, t0 + t]; }
    s -= weg[t * S + s];
  }
  return aus;
}

function stimmeEnde({ db, grenze }, t, r, halt) {  // ab t in Richtung r bis zur ersten Stille (höchstens 0,5 s)
  let i = Math.floor(t * 50), leise = 0, letzte = t;
  while (i >= 0 && i < db.length && Math.abs(i / 50 - t) <= 0.5 && (i / 50 - halt) * r < 0) {
    if (db[i] > grenze) { leise = 0; letzte = (i + (r > 0 ? 1 : 0)) / 50; } else if (++leise >= 4) break;
    i += r;
  }
  return r > 0 ? Math.max(t, letzte) : Math.min(t, letzte);
}

export function zusammenlegen(lp, T, V, tokens, sprung, text, x) {
  const stuecke = new Map(tokens.map((t, i) => [t, i])), maxLen = Math.max(...tokens.map((t) => t.length));
  const saetze = skriptTeile(text), hoer = gehoert(lp, T, V, tokens, sprung), fund = saetzeFinden(saetze, hoer), h = pegel(x), dauer = x.length / RATE;
  const erg = saetze.map((s, k) => {
    const f = fund[k];
    if (!f) return { ...s, da: false };
    const a = hoer[f.i].von, b = hoer[f.j - 1].bis, vorher = f.i ? hoer[f.i - 1].bis : 0, nachher = f.j < hoer.length ? hoer[f.j].von : dauer;
    const t0 = Math.max(0, Math.round(Math.max(a - 0.24, (a + vorher) / 2) / sprung)), t1 = Math.min(T, Math.round(Math.min(b + 0.4, (b + nachher) / 2) / sprung) + 1);
    let z = ausrichten(lp, V, t0, t1, s.woerter, stuecke, maxLen);
    if (!z) z = s.woerter.map((_, i) => { const w = hoer[Math.min(f.j - 1, f.i + Math.floor(i * (f.j - f.i) / s.woerter.length))]; return [w.von / sprung, w.bis / sprung]; });
    const w = s.woerter.map((wort, i) => ({ wort, von: z[i] ? z[i][0] * sprung : null, bis: z[i] ? (z[i][1] + 1) * sprung : null })).filter((q) => q.von !== null);
    // liegt der Wortanfang in der Stille, bis zum Einsatz der Stimme vorrücken
    for (const halt = w.length > 1 ? w[1].von : w[0].bis; w[0].von < halt - 0.1 && !(h.db[Math.floor(w[0].von * 50)] > h.grenze && h.db[Math.floor(w[0].von * 50) + 1] > h.grenze);) w[0].von += 0.02;
    const von = stimmeEnde(h, w[0].von, -1, (vorher + w[0].von) / 2), bis = stimmeEnde(h, w[w.length - 1].bis, 1, Math.max(w[w.length - 1].bis, (nachher + w[w.length - 1].bis) / 2));
    return { ...s, da: true, guete: f.w, von, bis, naechstes: nachher, zeiten: w, gehoert: hoer.slice(f.i, f.j).map((q) => q.wort).join(' ') };
  });
  return { saetze: erg, hoer, h, dauer };
}

// Behaltene Stücke der Aufnahme für die gewählten Bausteine; Sprechpausen über 0,4 s fallen weg.
export function stuecke({ saetze, h, dauer }, wahl) {
  const roh = [];
  for (const s of saetze) {
    if (!s.da || (s.bs && wahl && !wahl.includes(s.bs))) continue;
    let a = s.von;
    for (let i = Math.floor(s.von * 50), st = -1; i <= Math.ceil(s.bis * 50); i++) {
      const leise = i < h.db.length && h.db[i] <= h.grenze;
      if (leise && st < 0) st = i;
      if (!leise && st >= 0) { if (i - st > 20 && st / 50 > a) { roh.push([a, st / 50]); a = i / 50; } st = -1; }
    }
    roh.push([a, s.bis]);
  }
  const RAND = 0.13, aus = [], naechstes = Math.min(dauer, ...saetze.filter((s) => s.da && roh.length && s.bis === roh[roh.length - 1][1]).map((s) => s.naechstes));
  for (const [a, b] of roh) {
    const l = aus[aus.length - 1];
    if (l && a >= l[1] - 0.3 && a - l[1] <= 0.4) l[1] = Math.max(l[1], b); else aus.push([a, b]);
  }
  return aus.map(([a, b], i) => {
    return [Math.max(0, a - RAND), i === aus.length - 1 ? Math.max(b, Math.min(b + 0.5, naechstes)) : Math.min(dauer, b + RAND)];
  });
}
