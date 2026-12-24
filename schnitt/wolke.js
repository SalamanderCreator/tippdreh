// Verbindung zu Supabase, mit der Anmeldung aus Tippdreh (gleicher Speicher auf dem Handy)
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
const EIMER = 'tippdreh-videos';
let sb = null;
export async function verbinden() {
  if (!sb) {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.80.0/+esm');
    sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { db: { schema: 'tippdreh' }, auth: { persistSession: true, detectSessionInUrl: false, flowType: 'implicit', storageKey: TD.AUTH, storage: TD.speicher } });
  }
  const { data } = await sb.auth.getSession(), nutzer = data.session?.user;
  if (!nutzer) throw new Error('Bitte melde dich zuerst unter „Tipps“ an.');
  return nutzer;
}
function pruefe({ data, error }) {
  if (!error) return data;
  if (['PGRST202', 'PGRST205', '42P01'].includes(error.code)) throw new NichtEingerichtet();
  throw new Error(/fetch|network/i.test(error.message) ? 'Kein Empfang. Bitte später noch einmal versuchen.' : error.message);
}
export class NichtEingerichtet extends Error { constructor() { super('Das Hochladen ist noch nicht eingerichtet.'); } }

export const liste = async () => { await verbinden(); return pruefe(await sb.from('videos').select('*, uploads(*)').order('angelegt', { ascending: false }).limit(60)); };
export const ansprueche = async () => { await verbinden(); return pruefe(await sb.from('anspruch').select('kennung, art, wer')); };
export async function abspielen(pfad) { await verbinden(); return pruefe(await sb.storage.from(EIMER).createSignedUrl(pfad, 3600)).signedUrl; }
export const rufen = async (name, p) => { await verbinden(); return pruefe(await sb.rpc(name, p)); };
// Steht der Tipp im Programm noch offen? null = kein Tipp oder unbekannt
export async function tippOffen(id) { if (!id) return null; await verbinden(); const l = pruefe(await sb.from('tipps').select('aktiv').eq('id', id)); return l.length ? l[0].aktiv : null; }

export async function hochladen(e, termin) {
  const n = await verbinden(), pfad = `${n.id}/${e.id}`;
  for (const [blob, endung] of [[e.cover, 'jpg'], [e.blob, 'mp4']]) {
    for (let k = 0; ; k++) {                       // unterwegs reißt die Verbindung gern ab: dreimal versuchen
      const { error } = await sb.storage.from(EIMER).upload(`${pfad}.${endung}`, blob, { contentType: blob.type, upsert: true });
      if (!error) break;
      if (/bucket not found/i.test(error.message)) throw new NichtEingerichtet();
      if (k === 2) throw new Error(/fetch|network/i.test(error.message) ? 'Der Empfang reicht gerade nicht. Was schon oben ist, bleibt oben.' : error.message);
      await new Promise((ok) => setTimeout(ok, 3000 * (k + 1)));
    }
  }
  return rufen('test_planen', { p: { id: e.id, tipp_id: e.tipp || '', variante: e.name, titel: e.titel, beschreibung: e.text, laenge: e.laenge, video_pfad: `${pfad}.mp4`, cover_pfad: `${pfad}.jpg`,
    caption: e.caption, shorts_titel: e.shortsTitel || '', shorts_text: e.shortsText || '', termin: termin.toISOString() } });
}
