// @ts-nocheck
// Tippdreh: lädt fertige Reels zum Termin hoch (Testreel, nach Freigabe normales Reel und YouTube-Short).
// Läuft als Supabase Edge Function „hochladen“, gerufen vom Zeitplan in hochladen.sql. Die Zugänge stehen nur in den Secrets.
// Grundregel: lieber einmal nachfragen als doppelt veröffentlichen. Ist unklar, ob etwas ankam, wird nichts wiederholt.

const EIMER = 'tippdreh-videos', MIN = 60e3, STD = 60 * MIN, TAG = 24 * STD;
const METRIKEN = ['views', 'reach', 'ig_reels_avg_watch_time', 'reels_skip_rate', 'shares', 'saved'];
class Endgueltig extends Error {}          // Wiederholen hilft nicht
class Unklar extends Error {}              // keine verlässliche Antwort

export function maschine({ env, hole = fetch, jetzt = () => Date.now() }) {
  const S = env('SUPABASE_URL'), K = env('SUPABASE_SERVICE_ROLE_KEY');
  const iso = (t) => new Date(t).toISOString();

  // ---------------------------------------------------------------- Datenbank und Speicher
  async function db(methode, pfad, daten, extra = {}) {
    const r = await hole(`${S}/rest/v1/${pfad}`, { method: methode, body: daten && JSON.stringify(daten), headers: { apikey: K, authorization: `Bearer ${K}`,
      'content-type': 'application/json', 'accept-profile': 'tippdreh', 'content-profile': 'tippdreh', prefer: 'return=representation', ...extra } });
    const t = await r.text();
    if (!r.ok) throw new Error(`Datenbank: ${t.slice(0, 200)}`);
    return t ? JSON.parse(t) : null;
  }
  // Nur ändern, wenn der Auftrag noch in dem Zustand ist, den wir gelesen haben (sonst wurde er gerade abgesagt)
  async function setzen(a, w, bleibtGesperrt = false) {
    const l = await db('PATCH', `uploads?id=eq.${a.id}&status=eq.${a.status}`, { ...(bleibtGesperrt ? {} : { gesperrt_bis: null }), ...w });
    if (!l.length) return false;
    Object.assign(a, l[0]); return true;
  }
  const speicher = (pfad, o = {}) => hole(`${S}/storage/v1/${pfad}`, { ...o, headers: { apikey: K, authorization: `Bearer ${K}`, ...o.headers } });
  async function adresse(pfad) {
    const r = await speicher(`object/sign/${EIMER}/${pfad}`, { method: 'POST', body: '{"expiresIn":86400}', headers: { 'content-type': 'application/json' } });
    if (!r.ok) throw new Error('Die Videodatei liegt nicht mehr im Zwischenspeicher.');
    return `${S}/storage/v1${(await r.json()).signedURL}`;
  }
  async function datei(pfad) {
    const r = await speicher(`object/${EIMER}/${pfad}`);
    if (!r.ok) throw new Error('Die Videodatei liegt nicht mehr im Zwischenspeicher.');
    return new Uint8Array(await r.arrayBuffer());
  }

  // ---------------------------------------------------------------- Instagram
  let igToken = null;
  async function igZugang() {
    if (igToken) return igToken;
    const t = env('INSTAGRAM_TOKEN'); if (!t) throw new Endgueltig('Der Instagram-Zugang ist noch nicht hinterlegt.');
    if (t.startsWith('EAA')) { if (!env('INSTAGRAM_ID')) throw new Endgueltig('INSTAGRAM_ID fehlt.'); return (igToken = t); }
    // Zugänge von „Instagram Login“ gelten 60 Tage; wöchentlich verlängern und das Ergebnis nur serverseitig merken
    const quelle = t.slice(-12), alt = (await db('GET', 'intern?name=eq.ig_token&select=wert,zeit'))[0], d = alt ? JSON.parse(alt.wert) : null;
    igToken = d?.quelle === quelle ? d.token : t;
    if (d?.quelle !== quelle || jetzt() - Date.parse(alt.zeit) > 7 * TAG) {
      const r = await hole(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(igToken)}`).catch(() => null);
      const j = r?.ok ? await r.json() : null;      // klappt es nicht (Zugang jünger als 24 Stunden), gilt der bisherige weiter
      if (j?.access_token) { igToken = j.access_token; await db('POST', 'intern', { name: 'ig_token', wert: JSON.stringify({ quelle, token: igToken }), zeit: iso(jetzt()) }, { prefer: 'resolution=merge-duplicates' }); }
    }
    return igToken;
  }
  async function ig(methode, pfad, p = {}) {
    const tok = await igZugang(), fb = tok.startsWith('EAA');
    if (pfad.startsWith('me/') && fb) pfad = env('INSTAGRAM_ID') + pfad.slice(2);
    const u = `https://${fb ? 'graph.facebook.com/v27.0' : 'graph.instagram.com/v27.0'}/${pfad}`, q = new URLSearchParams({ ...p, access_token: tok });
    let r, j;
    try { r = await (methode === 'GET' ? hole(`${u}?${q}`) : hole(u, { method: 'POST', body: q })); j = await r.json(); } catch { throw new Unklar('Instagram hat nicht geantwortet.'); }
    if (r.status >= 500) throw new Unklar('Instagram hat gerade eine Störung.');
    if (!r.ok || j.error) {
      const f = j.error || {}, text = f.code === 190 ? 'Der Instagram-Zugang ist abgelaufen. Bitte neu hinterlegen.' : `Instagram: ${f.error_user_msg || f.message || r.status}`;
      throw Object.assign(f.code === 190 ? new Endgueltig(text) : new Error(text), { code: f.code });
    }
    return j;
  }
  async function angaben(a, v) {
    const p = { media_type: 'REELS', video_url: await adresse(v.video_pfad), caption: v.caption, share_to_feed: String(a.art === 'reel') };
    if (v.cover_pfad) p.cover_url = await adresse(v.cover_pfad);
    if (a.art === 'test') p.trial_params = '{"graduation_strategy":"MANUAL"}';
    return p;
  }
  async function instagram(a, v) {
    const t = Date.parse(a.termin), n = jetzt();
    if (a.status === 'geplant') {
      const { id } = await ig('POST', 'me/media', await angaben(a, v));
      return setzen(a, { status: 'vorbereiten', container_id: id, naechster: iso(n + MIN), fehler: null });
    }
    if (a.status === 'vorbereiten') {
      const { status_code: s, status } = await ig('GET', a.container_id, { fields: 'status_code,status' });
      if (s === 'FINISHED') return setzen(a, { status: 'bereit', naechster: iso(Math.max(t, n)) });
      if (s === 'ERROR' || s === 'EXPIRED') { await setzen(a, { status: 'geplant', container_id: null }, true); throw new Error(`Instagram konnte das Video nicht verarbeiten${status ? `: ${status}` : '.'}`); }
      if (n > Math.max(t, Date.parse(a.gesperrt_bis) || 0) + 2 * STD) throw new Endgueltig('Instagram ist mit dem Video nicht fertig geworden.');
      return setzen(a, { naechster: iso(n + MIN) });
    }
    if (a.status === 'bereit') {
      if (!await setzen(a, { status: 'senden' }, true)) return;          // ab hier kann niemand mehr absagen
      let id;
      try { id = (await ig('POST', 'me/media_publish', { creation_id: a.container_id })).id; } catch (e) {
        if (e instanceof Unklar || !e.code) return nachsehen(a);
        if (e.code === 9007) return setzen(a, { status: 'vorbereiten', naechster: iso(n + MIN) });   // doch noch nicht verarbeitet
        return setzen(a, { status: 'fehler', fehler: e.message, naechster: null });                   // klare Absage von Instagram
      }
      const link = await ig('GET', id, { fields: 'permalink' }).then((j) => j.permalink, () => null);
      return setzen(a, { status: 'fertig', extern_id: id, link, fehler: null, veroeffentlicht_am: iso(jetzt()), naechster: a.art === 'test' ? iso(jetzt() + STD) : null });
    }
    if (a.status === 'senden') return nachsehen(a);                       // Lauf ist mittendrin abgebrochen
  }
  async function nachsehen(a) {
    const s = await ig('GET', a.container_id, { fields: 'status_code' }).then((j) => j.status_code, () => null);
    if (s === 'PUBLISHED') return setzen(a, { status: 'fertig', veroeffentlicht_am: iso(jetzt()), naechster: null, fehler: null });
    return setzen(a, { status: 'pruefen', naechster: null, fehler: 'Unklar, ob Instagram es veröffentlicht hat. Bitte in Instagram nachsehen.' });
  }
  async function werteHolen(a) {
    const n = jetzt(), alter = n - Date.parse(a.veroeffentlicht_am || a.termin);
    const lies = (m) => ig('GET', `${a.extern_id}/insights`, { metric: m.join(',') });
    let j; try { j = await lies(METRIKEN); } catch (e) { if (e instanceof Endgueltig || e instanceof Unklar) throw e; j = await lies(METRIKEN.filter((m) => m !== 'reels_skip_rate')); }
    const w = Object.fromEntries((j.data || []).map((x) => [x.name, x.values?.[0]?.value ?? x.total_value?.value ?? null]));
    return setzen(a, { werte: w, werte_am: iso(n), fehler: null, versuche: 0, naechster: alter > 14 * TAG ? null : iso(n + (alter > 3 * TAG ? 6 : 1) * STD) });
  }

  // ---------------------------------------------------------------- YouTube
  async function ytZugang() {
    const [c, s, t] = ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN'].map(env);
    if (!c || !s || !t) throw new Endgueltig('Der YouTube-Zugang ist noch nicht hinterlegt.');
    const r = await hole('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: c, client_secret: s, refresh_token: t, grant_type: 'refresh_token' }) });
    const j = await r.json().catch(() => ({}));
    if (j.error === 'invalid_grant') throw new Endgueltig('Der YouTube-Zugang ist abgelaufen. Bitte neu hinterlegen.');
    if (!j.access_token) throw new Error('YouTube-Anmeldung hat nicht geklappt.');
    return j.access_token;
  }
  const ytFehler = async (r) => { const j = await r.json().catch(() => ({})); return new Error(`YouTube: ${j.error?.message || r.status}`); };
  async function short(a, v) {
    const n = jetzt(), t = Date.parse(a.termin);
    if (a.status === 'geplant') {
      const auth = { authorization: `Bearer ${await ytZugang()}` }, d = await datei(v.video_pfad), spaeter = t > n + 5 * MIN;
      const eigene = (v.shorts_tags || '').split(',').map((x) => x.trim()).filter(Boolean);      // vom Laptop fertig mitgeschickt
      const tags = eigene.length ? eigene : [...new Set((v.shorts_text.match(/#[\p{L}\d_]+/gu) || []).map((x) => x.slice(1)).filter((x) => x.toLowerCase() !== 'shorts'))].slice(0, 25);
      const r = await hole('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false', {
        method: 'POST', headers: { ...auth, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(d.length) },
        body: JSON.stringify({ snippet: { title: v.shorts_titel, description: v.shorts_text, tags, categoryId: '19', defaultLanguage: 'de', defaultAudioLanguage: 'de' },
          status: { privacyStatus: spaeter ? 'private' : 'public', ...(spaeter ? { publishAt: iso(t) } : {}), selfDeclaredMadeForKids: false, embeddable: true, license: 'youtube' } }) });
      if (!r.ok) throw await ytFehler(r);
      const ziel = r.headers.get('location'); if (!ziel) throw new Error('YouTube hat keine Upload-Adresse geschickt.');
      if (!await setzen(a, { status: 'senden', container_id: ziel }, true)) return;
      return shortSenden(a, v, auth, d, 0);
    }
    if (a.status === 'senden') {                 // abgebrochen: YouTube kennt über die Adresse den Stand, also kein zweiter Upload
      const auth = { authorization: `Bearer ${await ytZugang()}` }, d = await datei(v.video_pfad);
      const r = await hole(a.container_id, { method: 'PUT', headers: { ...auth, 'content-range': `bytes */${d.length}` } });
      if (r.ok) return shortFertig(a, v, auth, await r.json());
      if (r.status === 308) return shortSenden(a, v, auth, d, Number(r.headers.get('range')?.split('-')[1] ?? -1) + 1);
      if (r.status >= 500) throw new Error('YouTube hat gerade eine Störung.');
      return setzen(a, { status: 'pruefen', naechster: null, fehler: 'Unklar, ob das Short bei YouTube angekommen ist. Bitte in YouTube Studio nachsehen.' });
    }
  }
  async function shortSenden(a, v, auth, d, ab) {
    let r;
    try {
      r = await hole(a.container_id, { method: 'PUT', body: d.subarray(ab), headers: { ...auth, 'content-type': 'video/mp4', ...(ab ? { 'content-range': `bytes ${ab}-${d.length - 1}/${d.length}` } : {}) } });
    } catch { r = null; }
    if (r?.ok) return shortFertig(a, v, auth, await r.json());
    if (r && r.status >= 400 && r.status < 500) return setzen(a, { status: 'fehler', fehler: (await ytFehler(r)).message, naechster: null });
    return weiter(a, 'Der Upload zu YouTube ist abgebrochen und wird fortgesetzt.');
  }
  async function shortFertig(a, v, auth, j) {
    await setzen(a, { status: 'fertig', extern_id: j.id, link: `https://www.youtube.com/shorts/${j.id}`, fehler: null, veroeffentlicht_am: iso(Math.max(jetzt(), Date.parse(a.termin))), naechster: null });
    if (v.cover_pfad) {                          // Titelbild ist Zugabe: klappt es nicht, bleibt das Short trotzdem gültig
      try { await hole(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?uploadType=media&videoId=${j.id}`, { method: 'POST', headers: { ...auth, 'content-type': 'image/jpeg' }, body: await datei(v.cover_pfad) }); } catch { /* siehe oben */ }
    }
  }

  // ---------------------------------------------------------------- Ablauf
  function weiter(a, text) {                     // nach 6 Fehlversuchen aufhören und am Handy melden
    const n = a.versuche + 1, aus = n >= 6;
    const unklar = a.status === 'senden';
    return setzen(a, { versuche: n, fehler: text, naechster: aus ? null : iso(jetzt() + Math.min(30, 3 * n) * MIN), ...(aus ? { status: unklar ? 'pruefen' : 'fehler' } : {}) });
  }
  async function schritt(a) {
    try {
      if (a.status === 'fertig') return await werteHolen(a);
      const v = (await db('GET', `videos?id=eq.${a.video_id}`))[0];
      if (a.art !== 'test' && !v.freigegeben_am) return await setzen(a, { status: 'entfallen', naechster: null });   // ohne Freigabe geht nichts raus
      if (a.status !== 'senden' && jetzt() > Date.parse(a.termin) + 12 * STD) throw new Endgueltig('Der Termin ist über 12 Stunden vorbei. Bitte neu einplanen.');
      return await (a.art === 'short' ? short(a, v) : instagram(a, v));
    } catch (e) {
      const text = String(e?.message || e).slice(0, 300);
      if (a.status === 'fertig') return a.versuche >= 10 ? setzen(a, { naechster: null }) : setzen(a, { versuche: a.versuche + 1, naechster: iso(jetzt() + 3 * STD) });
      if (e instanceof Endgueltig) return setzen(a, { status: a.status === 'senden' ? 'pruefen' : 'fehler', fehler: text, naechster: null });
      return weiter(a, text);
    }
  }
  // Dateien löschen, sobald sie niemand mehr braucht: Reel und Short sind raus, eine andere Variante hat gewonnen,
  // am Laptop erledigt oder 21 Tage alt. Nie, solange ein Auftrag offen ist.
  async function aufraeumen() {
    const alle = await db('GET', 'videos?video_pfad=not.is.null&select=id,tipp_id,angelegt,weg,video_pfad,cover_pfad,uploads(art,status)');
    const raus = (x) => x.uploads.filter((u) => u.art !== 'test' && u.status === 'fertig').length;
    const unnoetig = (x) => x.weg || raus(x) === 2 || Date.parse(x.angelegt) < jetzt() - 21 * TAG || (x.tipp_id && !raus(x) && alle.some((y) => y.tipp_id === x.tipp_id && raus(y)));
    for (const v of alle.filter((x) => unnoetig(x) && x.uploads.every((u) => ['fertig', 'entfallen'].includes(u.status)))) {
      const r = await speicher(`object/${EIMER}`, { method: 'DELETE', body: JSON.stringify({ prefixes: [v.video_pfad, v.cover_pfad].filter(Boolean) }), headers: { 'content-type': 'application/json' } });
      if (r.ok) await db('PATCH', `videos?id=eq.${v.id}`, { video_pfad: null, cover_pfad: null });
    }
  }
  async function takt() {
    const start = jetzt(); let n = 0, raus = false;
    while (jetzt() - start < 50e3 && n < 20) {   // die Funktion darf 150 Sekunden laufen; ein Short-Upload muss noch hineinpassen
      const a = (await db('POST', 'rpc/auftrag_holen', {}))[0]; if (!a) break;
      const vorher = a.status;
      await schritt(a); n++;
      if (a.art !== 'test' && a.status === 'fertig' && vorher !== 'fertig') raus = true;
    }
    if (!n || raus) await aufraeumen();
    return n;
  }
  const erlaubt = async (wort) => !!wort && (await db('GET', 'intern?name=eq.takt&select=wert'))[0]?.wert === wort;
  // Nur nachsehen, ob die Zugänge gelten (anmelden und lesen). Veröffentlicht nichts, gibt keine Zugangsdaten zurück.
  async function pruefen() {
    const versuch = (f) => f().then(() => 'ok', (e) => String(e?.message || e).slice(0, 200));
    return {
      instagram: await versuch(() => ig('GET', 'me/content_publishing_limit', { fields: 'quota_usage' })),
      youtube: await versuch(async () => {
        const r = await hole('https://oauth2.googleapis.com/tokeninfo', { method: 'POST', body: new URLSearchParams({ access_token: await ytZugang() }) });
        const j = await r.json();
        if (!/auth\/youtube(\.upload|\.force-ssl)?(\s|$)/.test(j.scope || '')) throw new Error('Dem YouTube-Zugang fehlt das Recht zum Hochladen.');
      }),
    };
  }
  // Generalprobe: Nimmt Instagram ein gespeichertes Video als Testreel an? Legt nur den unveröffentlichten Entwurf an, der
  // nach 24 Stunden verfällt. Mit dessen Nummer aufgerufen, sagt es, ob die Verarbeitung geklappt hat. Veröffentlicht nie.
  async function probe(was) {
    if (/^\d+$/.test(was)) return await ig('GET', was, { fields: 'status_code,status' });
    const v = (await db('GET', 'videos?video_pfad=not.is.null&weg=eq.false&order=angelegt.desc&limit=1'))[0];
    if (!v) return { fehler: 'Kein Video im Speicher.' };
    return { entwurf: (await ig('POST', 'me/media', await angaben({ art: 'test' }, v))).id };
  }
  return { takt, schritt, erlaubt, pruefen, probe };
}

if (globalThis.Deno?.serve) {
  Deno.serve(async (anfrage) => {
    const m = maschine({ env: (k) => (Deno.env.get(k) || '').trim() });
    try {
      if (!await m.erlaubt(anfrage.headers.get('x-takt'))) return new Response('Nein', { status: 403 });
      if (anfrage.headers.get('x-probe')) return Response.json(await m.probe(anfrage.headers.get('x-probe')).catch((e) => ({ fehler: String(e?.message || e).slice(0, 200) })));
      if (anfrage.headers.get('x-pruefen')) return Response.json(await m.pruefen());
      return Response.json({ erledigt: await m.takt() });
    } catch (e) { console.error(String(e?.message || e)); return new Response('Fehler', { status: 500 }); }
  });
}
