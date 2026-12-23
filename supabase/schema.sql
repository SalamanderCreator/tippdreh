-- Tippdreh – Datenbank für Supabase
-- Einmal komplett im Supabase SQL Editor ausführen (Dashboard → SQL Editor → New query → Run).
-- Alles liegt im eigenen Schema "tippdreh", damit es sich das Supabase-Projekt mit der Haushaltskasse teilt.
-- Danach: Project Settings → Data API → Exposed schemas → "tippdreh" hinzufügen.
-- Das Skript kann gefahrlos mehrfach laufen.

create schema if not exists tippdreh;
grant usage on schema tippdreh to anon, authenticated, service_role;
alter default privileges in schema tippdreh grant all on tables to authenticated, service_role;

-- Tipps (vom Videobearbeitungsprogramm hochgeladen). Das Handy ändert nur "haken".
create table if not exists tippdreh.tipps (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,                         -- z. B. "idee12" (Nummer aus der Ideenliste)
  typ text not null default 'R6',
  titel text,
  hook text,
  text text,                                -- Selfie-Text (wird eingesprochen)
  shots jsonb not null default '[]',        -- [{nr, text, archiv}]
  status text,                              -- Status in der Ideenliste (Idee, Text frei, …)
  sort int not null default 0,
  aktiv boolean not null default true,      -- false = nicht mehr zu drehen (gedreht/gepostet/verworfen)
  haken jsonb not null default '[]',        -- abgehakte Shot-Nummern (vom Handy)
  haken_geaendert timestamptz,
  geaendert timestamptz not null default now(),
  primary key (user_id, id)
);

-- Drehs: ein Zeitfenster je "Aufnahme starten" … "Fertig" auf dem Handy.
create table if not exists tippdreh.drehs (
  id uuid primary key,                      -- vom Handy erzeugt (offline möglich)
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  tipp_id text not null,
  beginn timestamptz not null,
  ende timestamptz,
  beginn_lokal text,                        -- Ortszeit des Handys, JJJJ-MM-TTTHH:MM:SS
  ende_lokal text,
  utc_versatz_min int,                      -- Ortszeit = UTC + Versatz
  verworfen boolean not null default false,
  abgeholt timestamptz,                     -- vom Programm übernommen
  angelegt timestamptz not null default now()
);
create index if not exists drehs_tipp on tippdreh.drehs(user_id, tipp_id);

grant all on tippdreh.tipps, tippdreh.drehs to authenticated, service_role;

alter table tippdreh.tipps enable row level security;
alter table tippdreh.drehs enable row level security;

drop policy if exists tipps_eigene on tippdreh.tipps;
create policy tipps_eigene on tippdreh.tipps for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists drehs_eigene on tippdreh.drehs;
create policy drehs_eigene on tippdreh.drehs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 23.12.: Ideen und Textvorschläge (R6 + R3) am Handy bearbeiten
alter table tippdreh.tipps add column if not exists felder jsonb not null default '{}';  -- bearbeitbare Felder
alter table tippdreh.tipps add column if not exists meta jsonb not null default '{}';    -- Feldliste, Ziel, Freigabe

-- Änderungen vom Handy (Feld bearbeitet, "_freigeben", "_neu"); das Programm holt sie ab und trägt abgeholt ein.
create table if not exists tippdreh.aenderungen (
  id uuid primary key,                      -- vom Handy erzeugt (offline möglich)
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  tipp_id text not null,
  ziel text,                                -- idee / reel
  feld text not null,
  wert text,
  vorher text,                              -- Wert, den das Handy vor der Änderung hatte (Konflikt erkennen)
  zeit timestamptz not null default now(),
  abgeholt timestamptz,
  ergebnis text
);
create index if not exists aenderungen_offen on tippdreh.aenderungen(user_id, abgeholt);
grant all on tippdreh.aenderungen to authenticated, service_role;
alter table tippdreh.aenderungen enable row level security;
drop policy if exists aenderungen_eigene on tippdreh.aenderungen;
create policy aenderungen_eigene on tippdreh.aenderungen for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
notify pgrst, 'reload schema';
