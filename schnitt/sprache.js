// Hintergrund-Rechner: lädt das Sprachmodell (einmal, danach aus dem Handy-Speicher) und richtet das Skript aus.
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.min.mjs';
import { merkmale, zusammenlegen, RATE } from './ausrichten.js';
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
// Deutsches NeMo-Modell (NVIDIA, 115 Mio. Parameter, 8 Bit). Die Prüfsumme sichert ab, dass es genau diese Datei ist.
const MODELL = 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-stt_de_fastconformer_hybrid_large_pc-int8/resolve/main/model.int8.onnx';
const SUMME = 'fcf42d4fd55b42b0b11fed368b04467f0a636a52f44bcacd3f4667697c26e259', GROESSE = 131652945, TEIL = 27e6;
const melde = (was, wert) => postMessage({ was, wert });
let sitzung, tokens;

const db = () => new Promise((ok, nein) => { const r = indexedDB.open('wandertipp-schnitt', 1); r.onupgradeneeded = () => r.result.createObjectStore('modell'); r.onsuccess = () => ok(r.result); r.onerror = () => nein(r.error); });
const dbHol = async (k) => { try { const d = await db(); return await new Promise((ok) => { const r = d.transaction('modell').objectStore('modell').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); } catch { return null; } };
const dbLeg = async (k, v) => { try { const d = await db(); await new Promise((ok) => { const t = d.transaction('modell', 'readwrite'); t.objectStore('modell').put(v, k); t.oncomplete = t.onerror = t.onabort = ok; }); } catch { /* ohne Speicher geht es auch */ } };

const dbWeg = async (k) => { try { const d = await db(); await new Promise((ok) => { const t = d.transaction('modell', 'readwrite'); t.objectStore('modell').delete(k); t.oncomplete = t.onerror = t.onabort = ok; }); } catch { /* egal */ } };

async function laden() {
  if (sitzung) return;
  const puffer = new Uint8Array(GROESSE); let da = 0;
  // schon geladene Teile liegen im Handy-Speicher; ein abgebrochener Download geht dort weiter
  for (let i = 0; da < GROESSE; i++) {
    const teil = await dbHol('teil' + i);
    if (!teil) break;
    puffer.set(new Uint8Array(teil), da); da += teil.byteLength;
  }
  if (da < GROESSE) {
    let fertig = da;
    const r = await fetch(MODELL, da ? { headers: { Range: `bytes=${da}-` } } : {});
    if (!r.ok) throw new Error('Sprachmodell nicht ladbar (' + r.status + ')');
    if (da && r.status !== 206) da = fertig = 0;
    for (const lies = r.body.getReader(); ;) {
      const { done, value } = await lies.read();
      if (value) { puffer.set(value, da); da += value.length; melde('laden', da / GROESSE); }
      while (da - fertig >= TEIL || (done && da > fertig && da === GROESSE)) {
        const bis = Math.min(da, fertig + TEIL);
        await dbLeg('teil' + Math.round(fertig / TEIL), puffer.slice(fertig, bis).buffer); fertig = bis;
      }
      if (done) break;
    }
  }
  if (da !== GROESSE) throw new Error('Das Laden des Sprachmodells wurde unterbrochen. Bitte noch einmal versuchen.');
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', puffer))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hash !== SUMME) { for (let i = 0; i < 5; i++) await dbWeg('teil' + i); throw new Error('Sprachmodell beschädigt. Bitte noch einmal versuchen.'); }
  tokens = (await (await fetch('tokens.txt')).text()).trimEnd().split('\n').map((z) => z.slice(0, z.lastIndexOf(' ')));
  melde('start', 0);
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  sitzung = await ort.InferenceSession.create(puffer, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}

async function hoeren(x) {                         // in 20-s-Stücken mit 2 s Überlappung, damit der Speicher reicht
  const STK = 20 * RATE, UEB = 2 * RATE, teile = []; let V = 0;
  const n = Math.max(1, Math.ceil((x.length - UEB) / (STK - UEB)));
  for (let k = 0; k < n; k++) {
    const s = k * (STK - UEB), e = Math.min(x.length, s + STK), { daten, T } = merkmale(x.subarray(s, e));
    const r = await sitzung.run({ audio_signal: new ort.Tensor('float32', daten, [1, 80, T]), length: new ort.Tensor('int64', BigInt64Array.of(BigInt(T)), [1]) });
    const o = r[sitzung.outputNames[0]]; V = o.dims[2];
    const F = o.dims[1], von = k ? UEB / 2 / RATE / 0.08 : 0, bis = k < n - 1 ? Math.min(F, (STK - UEB / 2) / RATE / 0.08) : F;
    teile.push(o.data.slice(Math.round(von) * V, Math.round(bis) * V));
    melde('hoeren', (k + 1) / n);
  }
  const lp = new Float32Array(teile.reduce((a, t) => a + t.length, 0)); let p = 0;
  for (const t of teile) { lp.set(t, p); p += t.length; }
  return { lp, V, T: lp.length / V };
}

onmessage = async ({ data }) => {
  try {
    let t = performance.now(); await laden(); const ladeS = (performance.now() - t) / 1000;
    t = performance.now(); const { lp, V, T } = await hoeren(data.x);
    const e = zusammenlegen(lp, T, V, tokens, 0.08, data.text, data.x);
    melde('fertig', { ...e, ladeS, rechenS: (performance.now() - t) / 1000 });
  } catch (f) { melde('fehler', String(f?.message || f)); }
};
