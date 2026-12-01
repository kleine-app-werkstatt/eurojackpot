# Jackpot-Statistik

Private Web-App (PWA) fürs iPhone: Eurojackpot-Archiv aller Ziehungen seit 2012, Statistik und Tipp-Generator.
Läuft komplett auf dem Gerät (localStorage), ohne Konto, Server oder Kosten.

- **Daten:** `data/draws.json` wird per GitHub Action (`.github/workflows/update.yml`) dienstags und freitags
  nach der Ziehung automatisch aktualisiert (`tools/update_draws.py`, nur Python-Standardbibliothek).
  Komplettes Archiv neu laden: Actions → „Ziehungen aktualisieren“ → Run workflow → „Komplettes Archiv“.
- **Installation:** Seite in Safari öffnen → Teilen → „Zum Home-Bildschirm“.
- **Hinweis:** Keine Gewähr für die Zahlen; verbindlich sind die offiziellen Gewinnzahlen.
  Statistik erhöht die Gewinnchance nicht – jede Kombination ist gleich wahrscheinlich.

Schrift: Nunito (SIL Open Font License, `fonts/OFL-LICENSE.txt`).
