-- Tippdreh – fertige Reels vom Handy hochladen (Testreel, nach Freigabe normales Reel und YouTube-Short)
-- Einmal komplett im Supabase SQL Editor ausführen, NACH schema.sql. Kann gefahrlos mehrfach laufen.
-- Veröffentlicht wird erst etwas, wenn die Funktion „hochladen“ mit deinen Zugängen eingerichtet ist (HOCHLADEN.md).

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Nur für den Server: Geheimwort des Zeitplans, erneuerter Instagram-Zugang, Kontoinhaber
create table if not exists tippdreh.intern (name text primary key, wert text not null, zeit timestamptz not null default now());
revoke all on tippdreh.intern from anon, authenticated;
grant all on tippdreh.intern to service_role;
alter table tippdreh.intern enable row level security;          -- absichtlich ohne Regel: niemand kommt über die App heran
insert into tippdreh.intern(name, wert) values ('takt', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (name) do nothing;
-- Das Projekt teilen sich mehrere Apps. Hochladen darf nur das Konto, dem die Tipps gehören.
insert into tippdreh.intern(name, wert)
  select 'besitzer', user_id::text from tippdreh.tipps group by user_id order by count(*) desc limit 1
  on conflict (name) do nothing;

create or replace function tippdreh.ist_besitzer() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from tippdreh.intern where name = 'besitzer' and wert = auth.uid()::text) $$;

create table if not exists tippdreh.videos (
  id uuid primary key,                      -- vom Handy erzeugt: derselbe Auftrag kommt nie doppelt an
  user_id uuid not null references auth.users on delete cascade,
  tipp_id text not null default '',
  titel text not null default '',
  variante text not null default '',
  beschreibung text not null default '',
  laenge real,
  video_pfad text,                          -- leer, sobald die Datei aufgeräumt ist
  cover_pfad text,
  caption text not null default '',
  shorts_titel text not null default '',
  shorts_text text not null default '',
  freigegeben_am timestamptz,
  angelegt timestamptz not null default now()
);
create unique index if not exists videos_eine_freigabe on tippdreh.videos(user_id, tipp_id) where freigegeben_am is not null and tipp_id <> '';

create table if not exists tippdreh.uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  video_id uuid not null references tippdreh.videos on delete cascade,
  art text not null check (art in ('test', 'reel', 'short')),
  termin timestamptz not null,
  status text not null default 'geplant'
    check (status in ('geplant', 'vorbereiten', 'bereit', 'senden', 'fertig', 'fehler', 'pruefen', 'entfallen')),
  container_id text,                        -- Instagram-Container bzw. Upload-Adresse bei YouTube
  extern_id text,
  link text,
  fehler text,
  versuche int not null default 0,
  naechster timestamptz,                    -- wann der Server das nächste Mal nachsieht
  gesperrt_bis timestamptz,
  werte jsonb,
  werte_am timestamptz,
  veroeffentlicht_am timestamptz,
  unique (video_id, art)
);
create index if not exists uploads_faellig on tippdreh.uploads(naechster) where naechster is not null;

-- Die App darf lesen; ändern geht nur über die Funktionen unten.
revoke all on tippdreh.videos, tippdreh.uploads from anon, authenticated;
grant select on tippdreh.videos, tippdreh.uploads to authenticated;
grant all on tippdreh.videos, tippdreh.uploads to service_role;
alter table tippdreh.videos enable row level security;
alter table tippdreh.uploads enable row level security;
drop policy if exists videos_lesen on tippdreh.videos;
create policy videos_lesen on tippdreh.videos for select to authenticated using (user_id = auth.uid());
drop policy if exists uploads_lesen on tippdreh.uploads;
create policy uploads_lesen on tippdreh.uploads for select to authenticated using (user_id = auth.uid());

create or replace function tippdreh.vorlauf(art text, termin timestamptz) returns timestamptz language sql stable set search_path = '' as
$$ select greatest(now(), termin - interval '30 minutes') $$;

-- Ein hochgeladenes Video als Testreel einplanen
create or replace function tippdreh.test_planen(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); v uuid := (p->>'id')::uuid; t text := coalesce(p->>'tipp_id', ''); pf text := p->>'video_pfad'; cp text := p->>'cover_pfad';
begin
  if u is null or not tippdreh.ist_besitzer() then raise exception 'Dieses Konto darf nichts hochladen.'; end if;
  if exists (select 1 from tippdreh.videos where id = v and user_id = u) then return v; end if;      -- schon angekommen
  if pf is null or pf not like u::text || '/%' or (cp is not null and cp not like u::text || '/%') then raise exception 'Die Videodatei fehlt.'; end if;
  if (p->>'termin')::timestamptz is null then raise exception 'Der Termin fehlt.'; end if;
  perform pg_advisory_xact_lock(hashtext(u::text || t));
  if t <> '' and exists (select 1 from tippdreh.videos x join tippdreh.uploads a on a.video_id = x.id
      where x.user_id = u and x.tipp_id = t and x.variante = coalesce(p->>'variante', '') and a.art = 'test' and a.status not in ('entfallen', 'fehler')) then
    raise exception '% ist für diesen Tipp schon eingeplant. Sag den alten Termin zuerst ab.', coalesce(nullif(p->>'variante', ''), 'Das Video');
  end if;
  insert into tippdreh.videos(id, user_id, tipp_id, titel, variante, beschreibung, laenge, video_pfad, cover_pfad, caption, shorts_titel, shorts_text)
    values (v, u, t, coalesce(p->>'titel', ''), coalesce(p->>'variante', ''), coalesce(p->>'beschreibung', ''), (p->>'laenge')::real, pf, cp,
            coalesce(p->>'caption', ''), coalesce(p->>'shorts_titel', ''), coalesce(p->>'shorts_text', ''));
  insert into tippdreh.uploads(user_id, video_id, art, termin, naechster)
    values (u, v, 'test', (p->>'termin')::timestamptz, tippdreh.vorlauf('test', (p->>'termin')::timestamptz));
  return v;
end $$;

-- Freigabe nach dem Test: normales Reel und/oder Short. Ohne diesen Schritt gibt es dafür keinen Auftrag.
create or replace function tippdreh.freigeben(video uuid, reel_termin timestamptz, short_termin timestamptz, s_titel text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); v tippdreh.videos; a record;
begin
  if u is null or not tippdreh.ist_besitzer() then raise exception 'Dieses Konto darf nichts hochladen.'; end if;
  select * into v from tippdreh.videos where id = video and user_id = u for update;
  if not found then raise exception 'Das Video gibt es nicht mehr.'; end if;
  if not exists (select 1 from tippdreh.uploads x where x.video_id = v.id and x.art = 'test' and x.status = 'fertig') then
    raise exception 'Das Testreel ist noch nicht veröffentlicht.'; end if;
  if v.video_pfad is null then raise exception 'Die Videodatei wurde schon aufgeräumt.'; end if;
  if reel_termin is null and short_termin is null then raise exception 'Bitte Reel oder Short auswählen.'; end if;
  if v.tipp_id <> '' and exists (select 1 from tippdreh.videos x where x.user_id = u and x.tipp_id = v.tipp_id and x.id <> v.id and x.freigegeben_am is not null) then
    raise exception 'Für diesen Tipp ist schon eine andere Variante freigegeben.'; end if;
  if short_termin is not null and length(trim(coalesce(s_titel, v.shorts_titel))) not between 1 and 100 then
    raise exception 'Der Shorts-Titel braucht 1 bis 100 Zeichen.'; end if;
  update tippdreh.videos set freigegeben_am = coalesce(freigegeben_am, now()), shorts_titel = coalesce(trim(s_titel), shorts_titel) where id = v.id;
  for a in select * from (values ('reel', reel_termin), ('short', short_termin)) w(art, termin) where w.termin is not null loop
    insert into tippdreh.uploads(user_id, video_id, art, termin, naechster) values (u, v.id, a.art, a.termin, tippdreh.vorlauf(a.art, a.termin))
      on conflict (video_id, art) do update set termin = excluded.termin, naechster = excluded.naechster, status = 'geplant',
        container_id = null, fehler = null, versuche = 0 where uploads.status = 'entfallen';
  end loop;
end $$;

create or replace function tippdreh.absagen(auftrag uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  update tippdreh.uploads set status = 'entfallen', naechster = null, container_id = null
    where id = auftrag and user_id = auth.uid() and status in ('geplant', 'vorbereiten', 'bereit', 'fehler') returning video_id into v;
  if v is null then raise exception 'Das lässt sich nicht mehr absagen, das Hochladen hat schon begonnen.'; end if;
  update tippdreh.videos set freigegeben_am = null where id = v
    and not exists (select 1 from tippdreh.uploads where video_id = v and art in ('reel', 'short') and status <> 'entfallen');
end $$;

-- Nach einem Fehler, oder wenn du bei „bitte nachsehen“ geprüft hast, dass nichts online ist
create or replace function tippdreh.nochmal(auftrag uuid, neu timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
begin
  update tippdreh.uploads set status = 'geplant', container_id = null, fehler = null, versuche = 0, termin = greatest(neu, now()),
      naechster = tippdreh.vorlauf(art, greatest(neu, now())), gesperrt_bis = null
    where id = auftrag and user_id = auth.uid() and status in ('fehler', 'pruefen');
  if not found then raise exception 'Dieser Auftrag läuft schon wieder.'; end if;
end $$;

-- Nachgesehen und es IST online: Auftrag abschließen, damit nichts doppelt kommt
create or replace function tippdreh.ist_online(auftrag uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update tippdreh.uploads set status = 'fertig', fehler = null, naechster = null, veroeffentlicht_am = coalesce(veroeffentlicht_am, now())
    where id = auftrag and user_id = auth.uid() and status = 'pruefen';
  if not found then raise exception 'Dieser Auftrag ist schon erledigt.'; end if;
end $$;

-- Server: nächsten fälligen Auftrag holen und 4 Minuten sperren (zwei Läufe bekommen nie denselben)
create or replace function tippdreh.auftrag_holen() returns setof tippdreh.uploads language sql security definer set search_path = '' as $$
  update tippdreh.uploads set gesperrt_bis = now() + interval '4 minutes' where id = (
    select a.id from tippdreh.uploads a where a.naechster <= now() and (a.gesperrt_bis is null or a.gesperrt_bis < now())
      and a.user_id::text = (select wert from tippdreh.intern where name = 'besitzer')
      order by (a.status = 'fertig'), a.termin limit 1 for update skip locked) returning * $$;

revoke all on all functions in schema tippdreh from public, anon, authenticated;
grant execute on function tippdreh.ist_besitzer(), tippdreh.test_planen(jsonb), tippdreh.freigeben(uuid, timestamptz, timestamptz, text),
  tippdreh.absagen(uuid), tippdreh.nochmal(uuid, timestamptz), tippdreh.ist_online(uuid) to authenticated;
grant execute on all functions in schema tippdreh to service_role;

-- Zwischenspeicher für die Videos: nicht öffentlich, höchstens 50 MB je Datei (Grenze im Gratis-Tarif)
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('tippdreh-videos', 'tippdreh-videos', false, 52428800, array['video/mp4', 'image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists tippdreh_videos on storage.objects;
create policy tippdreh_videos on storage.objects for all to authenticated
  using (bucket_id = 'tippdreh-videos' and (storage.foldername(name))[1] = auth.uid()::text and tippdreh.ist_besitzer())
  with check (bucket_id = 'tippdreh-videos' and (storage.foldername(name))[1] = auth.uid()::text and tippdreh.ist_besitzer());

-- Jede Minute nachsehen; die Funktion wird nur gerufen, wenn etwas fällig ist (und einmal am Tag zum Aufräumen)
select cron.schedule('tippdreh-hochladen', '* * * * *', $$
  select net.http_post(url := 'https://whfglxgmhujphrbyglnv.supabase.co/functions/v1/hochladen', body := '{}'::jsonb, timeout_milliseconds := 5000,
    headers := jsonb_build_object('content-type', 'application/json', 'x-takt', (select wert from tippdreh.intern where name = 'takt')))
  where exists (select 1 from tippdreh.uploads where naechster <= now() and (gesperrt_bis is null or gesperrt_bis < now()))
     or (to_char(now(), 'HH24:MI') = '02:17' and exists (select 1 from tippdreh.videos where video_pfad is not null))
$$);

notify pgrst, 'reload schema';
select case when exists (select 1 from tippdreh.intern where name = 'besitzer') then 'Fertig eingerichtet.'
  else 'Noch keine Tipps in der Datenbank: bitte zuerst „Tipps aufs Handy“ im Programm drücken und dann dieses SQL noch einmal ausführen.' end as ergebnis;
