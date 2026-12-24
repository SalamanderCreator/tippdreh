# 🎬 Tippdreh

Handy-App zum Drehen von Tipp-Reels unterwegs: Hook, Selfie-Text (Teleprompter) und Drehliste der offenen Tipps aus dem
Videobearbeitungsprogramm, Shots abhaken, je Tipp „Aufnahme starten“ … „Fertig“. Das Programm ordnet beim Übertragen
der Speicherkarte alle Clips aus diesem Zeitfenster dem Tipp zu.

- Statische Seite ohne Build-Schritt, GitHub Pages (`main` / root), am Handy „Zum Startbildschirm hinzufügen“.
- Läuft offline: Tipps liegen im Speicher des Handys, Zeitfenster und Haken werden abgeglichen, sobald Netz da ist.
- Daten in Supabase im eigenen Schema `tippdreh` (Projekt der Haushaltskasse), Einrichtung: `supabase/schema.sql`,
  Schema unter Data API → Exposed schemas freigeben, Redirect-URL `https://salamandercreator.github.io/tippdreh/**`.
- Die Tipp-Texte stehen nicht im Repository, sondern nur (zeilengeschützt) in Supabase.
- `schnitt/`: Reel direkt am Handy schneiden (R6 und R3). Die Videos bleiben dabei auf dem Handy, das Sprachmodell kommt einmalig von Hugging Face.
- `schnitt/reels.html`: Testreels ansehen, Gewinner als Reel und Short freigeben. Einrichtung des Hochladens: `HOCHLADEN.md`.
- `schnitt/paket.js`: fertiges Reel mit Schnitt, Texten und Thumbnails als eine Datei für den Laptop. Das Programm holt sie per Kabel oder WLAN („Reels vom Handy holen“).
