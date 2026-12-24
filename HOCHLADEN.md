# Hochladen vom Handy einrichten

Einmal am Rechner, dauert etwa 15 Minuten. Vorher wird nichts hochgeladen, das Schneiden am Handy geht auch ohne.
Die Zugänge trägst du selbst in Supabase ein. Sie stehen nie in der App und nie in diesem Repository. Bitte auch nicht in einen Chat kopieren.

1. **Datenbank:** Supabase → SQL Editor → New query. Den ganzen Inhalt von `supabase/hochladen.sql` einfügen und auf Run tippen. Am Ende steht „Fertig eingerichtet.“
2. **Funktion:** Supabase → Edge Functions → Deploy a new function → Via Editor. Name genau `hochladen`. Den vorhandenen Beispieltext löschen, den ganzen Inhalt von `supabase/functions/hochladen/index.ts` einfügen, Deploy.
3. **Prüfung umstellen:** In den Einstellungen der Funktion „Verify JWT“ ausschalten. Die Funktion prüft stattdessen ein eigenes Geheimwort, das Schritt 1 angelegt hat.
4. **Zugänge:** Edge Functions → Secrets. Diese Einträge anlegen. Die Werte liegen auf dem Laptop im Ordner `%APPDATA%\pct_video` (so in die Adresszeile des Explorers eingeben).

   | Name | Datei | Eintrag darin |
   |---|---|---|
   | `INSTAGRAM_TOKEN` | `instagram_token.json` | `token` |
   | `INSTAGRAM_ID` | `instagram_token.json` | `ig_id` (nur nötig, wenn das Token mit `EAA` beginnt) |
   | `YOUTUBE_CLIENT_ID` | `youtube_token.json` | `client_id` |
   | `YOUTUBE_CLIENT_SECRET` | `youtube_token.json` | `client_secret` |
   | `YOUTUBE_REFRESH_TOKEN` | `youtube_token.json` | `refresh_token` |

   Jeweils nur den Wert ohne Anführungszeichen.

## Ablauf

- Fertige Videos am Handy als Testreels einplanen. Sie liegen dann in einem nicht öffentlichen Zwischenspeicher, und der Server veröffentlicht sie zum Termin.
- Unter „Hochgeladene Reels“ stehen Link und Werte. Erst nach „Freigeben“ und einem zweiten Tippen kommen normales Reel und Short.
- Ist unklar, ob etwas online ging, wird nichts wiederholt. Dann steht dort „bitte nachsehen“.
- Dateien werden 21 Tage nach dem Hochladen gelöscht, wenn kein Auftrag mehr offen ist.

## Ausschalten

Im SQL Editor: `select cron.unschedule('tippdreh-hochladen');`
