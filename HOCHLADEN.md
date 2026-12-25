# Hochladen und Freigeben am Handy einrichten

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
- Testreels, die das Programm am Laptop veröffentlicht, legt es danach von selbst dort ab (Programm offen, Internet an). Danach kann der Laptop aus sein.
- Unter Schnitt → „Testreels ansehen und freigeben“ stehen Video, Link und Werte. Erst nach „Freigeben“ und einem zweiten Tippen kommen normales Reel und Short.
- Ist unklar, ob etwas online ging, wird nichts wiederholt. Dann steht dort „bitte nachsehen“.
- Der Laptop wertet seine Tests weiter wie bisher aus. Reel und Short bekommt jeweils der, der zuerst dran ist, Handy oder Laptop. Der andere lässt es dann bleiben.
- Dateien werden gelöscht, sobald Reel und Short draußen sind, spätestens nach 21 Tagen. Der Laptop hört bei 650 MB auf, neue abzulegen. Der Gratis-Tarif hat 1 GB.

## Wenn du es schon einmal eingerichtet hast

Nach einer Änderung Schritt 1 und 2 mit dem neuen Inhalt wiederholen. Die Zugänge bleiben.

## Ausschalten

Im SQL Editor: `select cron.unschedule('tippdreh-hochladen');`

## Geplantes vom Laptop

Das Programm übergibt geplante Instagram-Uploads (Testreels und Reels) von selbst hierher: Video, Titelbild, Text und Termin werden hochgeladen, danach darf der Laptop aus sein. Was übergeben ist und was am Laptop bleibt, steht im Kalender unter „Alle Uploads“. Dort lässt es sich auch abschalten.

- Am Laptop bleibt, was in weniger als 45 Minuten online gehen soll, was zu groß für den Speicher ist und alles, solange noch kein Testreel ohne Laptop geklappt hat.
- Klappt es hier nicht, übernimmt der Laptop, sobald das Programm wieder läuft.
- Shorts brauchen das nicht: Sie liegen nach dem Hochladen mit Termin bei YouTube. Die Auswertung der Tests macht das Programm, dafür muss es nach den 48 Stunden einmal laufen.
- Nach einer Änderung an `supabase/hochladen.sql` die Datei noch einmal ganz im SQL-Editor ausführen.
