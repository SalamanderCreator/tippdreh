// Paket für den Laptop: ein ZIP je Reel mit fertigen Videos, Thumbnails, Texten und dem Schnitt (reel.json).
// Ungepackt gespeichert, denn Videos werden durch Packen nicht kleiner. Die Dateien bleiben dabei Verweise, nichts landet ganz im Arbeitsspeicher.
const TAB = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
async function crc32(blob, melde) {
  let c = 0xffffffff; const lies = blob.stream().getReader();
  for (;;) { const { done, value } = await lies.read(); if (done) break; for (let i = 0; i < value.length; i++) c = TAB[(c ^ value[i]) & 255] ^ (c >>> 8); melde(value.length); }
  return (c ^ 0xffffffff) >>> 0;
}
export const MAX = 3.9e9;                          // darüber bräuchte es ein anderes ZIP-Format
export async function zip(dateien, melde = () => {}) {  // [{name, blob}]
  const d = new Date(), zeit = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, tag = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
  const gesamt = dateien.reduce((a, x) => a + x.blob.size, 0); if (gesamt > MAX) throw new Error('Das Paket wäre zu groß. Bitte ohne die Clips speichern.');
  const teile = [], verz = []; let pos = 0, gelesen = 0;
  for (const { name, blob } of dateien) {
    const n = new TextEncoder().encode(name), crc = await crc32(blob, (k) => melde((gelesen += k) / gesamt));
    const kopf = (lokal) => {
      const v = new DataView(new ArrayBuffer(lokal ? 30 : 46)); let p = 0; const w2 = (x) => { v.setUint16(p, x, true); p += 2; }, w4 = (x) => { v.setUint32(p, x, true); p += 4; };
      w4(lokal ? 0x04034b50 : 0x02014b50); if (!lokal) w2(20); w2(20); w2(0x800); w2(0); w2(zeit); w2(tag); w4(crc); w4(blob.size); w4(blob.size); w2(n.length); w2(0);
      if (!lokal) { w2(0); w2(0); w2(0); w4(0); w4(pos); } return v.buffer;
    };
    verz.push(kopf(false), n); teile.push(kopf(true), n, blob); pos += 30 + n.length + blob.size;
  }
  const laenge = verz.reduce((a, x) => a + x.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, dateien.length, true); e.setUint16(10, dateien.length, true); e.setUint32(12, laenge, true); e.setUint32(16, pos, true);
  return new Blob([...teile, ...verz, e.buffer], { type: 'application/zip' });
}

export const dateiname = (titel, id, d = new Date()) => {
  const z = (n) => String(n).padStart(2, '0'), t = titel.replace(/[äöüß]/gi, (x) => ({ ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' })[x.toLowerCase()]).replace(/[^a-z\d]+/gi, '_').replace(/^_|_$/g, '').slice(0, 40);
  return `Tippdreh_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}_${t || 'Reel'}_${id.slice(0, 4)}.zip`;
};
// liste: fertige Videos eines Durchgangs; quellen: {name: File}, falls Clips mit hinein sollen
export async function packen(liste, quellen, melde) {
  const l = liste.filter((e) => e.plan), p = l[0].paket;
  const json = { format: 'tippdreh-reel', version: 1, ...p, varianten: l.map((e) => ({ id: e.id, name: e.name, bausteine: e.bausteine, laenge: e.laenge, video: `${e.name}.mp4`, cover: `${e.name}.jpg`, caption: e.caption,
    shorts_titel: e.shortsTitel || '', shorts_text: e.shortsText || '', eingeplant: !!e.geplant, plan: e.plan, thumbnail: e.coverPlan })) };
  json.clips = p.clips.map((c, i) => (quellen[i] ? { ...c, im_paket: `clips/${String(i).padStart(2, '0')}_${c.name.replace(/[^\w.-]+/g, '_').slice(-80)}` } : c));
  const dateien = [{ name: 'reel.json', blob: new Blob([JSON.stringify(json, null, 1)], { type: 'application/json' }) }, ...l.flatMap((e) => [{ name: `${e.name}.mp4`, blob: e.blob }, { name: `${e.name}.jpg`, blob: e.cover }]),
    ...json.clips.flatMap((c, i) => (c.im_paket ? [{ name: c.im_paket, blob: quellen[i] }] : []))];
  return { name: dateiname(p.titel, p.paket_id, new Date(p.erstellt)), blob: await zip(dateien, melde) };
}
