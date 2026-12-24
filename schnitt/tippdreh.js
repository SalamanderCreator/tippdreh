// Tipps aus der App Tippdreh: gleiche Adresse, also gleicher Speicher auf dem Handy. Nur lesen, nie schreiben.
export function tippsLesen() {
  try {
    return (JSON.parse(localStorage.getItem('td-daten') || '{}').tipps || []).filter((t) => (t.text || '').trim() && t.aktiv !== false);
  } catch { return []; }
}
const satz = (t) => { t = String(t || '').trim(); return !t || /[.!?…]$/.test(t) ? t : t + '.'; };

export function uebernehmen(t) {
  const m = t.meta || {}, p = m.post || {}, bau = /^\[[A-Z]\d?\]/m.test(t.text);
  // ohne Baukasten steht der Hook einzeln und wird mitgesprochen, sofern er nicht schon im Text steht
  const mitHook = !bau && t.hook && !t.text.toLowerCase().includes(t.hook.toLowerCase().replace(/[.!?…]+$/, ''));
  return {
    art: (t.typ || 'R6') === 'R3' ? 'R3' : 'R6',
    skript: mitHook ? `${satz(t.hook)}\n${t.text}` : t.text,
    liste: (t.shots || []).filter((s) => !s.archiv).map((s) => s.text).join('\n'),
    caption: [p.caption, p.hashtags].map((x) => (x || '').trim()).filter(Boolean).join('\n\n'),
    shortsTitel: (p.shorts_titel || '').trim(), shortsText: (p.shorts_beschreibung || '').trim(),
    cover: (p.cover || '').trim(),
    erster: 'ABCD'[m.hook_wahl || 0] || 'A',
  };
}
