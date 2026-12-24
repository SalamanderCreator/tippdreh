// Tipp-Baukasten wie im PC-Programm (tipp_baukasten.varianten): 6 Testreels aus einem Selfie-Take.
export const HOOKS = ['A', 'B', 'C', 'D'], VORSTELLUNG = ['M', 'N'], SCHLUSS = ['Z', 'Z2', 'Z3'];

// da = Bausteine, die in der Aufnahme gefunden wurden; erster = in Tippdreh gewählter Hook (steht in V1)
export function varianten(da, erster = 'A', n = 6) {
  let h = HOOKS.filter((b) => da.includes(b));
  if (h.includes(erster)) h = [erster, ...h.filter((b) => b !== erster)];
  if (!h.length) h = [''];
  const v = ['', ...VORSTELLUNG.filter((b) => da.includes(b))], z = SCHLUSS.filter((b) => da.includes(b));
  if (!z.length) z.push('');
  const aus = [];
  for (let i = 0; i < n; i++) {
    const x = { hook: h[i % h.length], vor: v[i % v.length], ende: z[(i + Math.floor(i / v.length)) % z.length] };
    if (!aus.some((y) => y.hook === x.hook && y.vor === x.vor && y.ende === x.ende)) aus.push(x);   // fehlt viel, gibt es weniger
  }
  return aus.map((x, i) => ({ name: `V${i + 1}`, ...x }));
}
export const beschreibung = (v) => [v.hook && `Hook ${v.hook}`, v.vor ? `Vorstellung ${v.vor}` : 'ohne Vorstellung', v.ende && `Schluss ${v.ende}`].filter(Boolean).join(', ');

// Caption samt Hashtags; bei Varianten ist die erste Zeile der Hook der Variante (wie reel_test.caption)
export function captionFuer(caption, hook) {
  const c = caption.trim();
  if (!c || !hook) return c;
  const z = c.split('\n'); z[0] = hook;
  return z.join('\n');
}

// Titel und Beschreibung für YouTube: eigene Shorts-Texte, sonst Hook und Caption; Hashtags kommen aus der Caption
export function shortFuer(caption, hook, titel, text) {
  const c = caption.trim(), tags = c.match(/#[\p{L}\d_]+/gu) || [], kurz = (titel || hook || c.split('\n')[0]).replace(/[<>]/g, '').trim();
  const t = [...tags.filter((x) => x.toLowerCase() !== '#shorts'), '#Shorts'].join(' ');
  return { titel: kurz.length > 100 ? kurz.slice(0, 99).replace(/\s+\S*$/, '') + '…' : kurz, text: `${text ? text.trim() : c.replace(/#[\p{L}\d_]+/gu, '').trim()}\n\n${t}`.trim().replace(/[<>]/g, '') };
}
