# Jackpot-Statistik – Projektnotizen

Private PWA (iPhone) des Nutzers: Eurojackpot-Archiv, Statistik, Tipp-Generator. Antworten auf Deutsch, kurz, Schritt für Schritt.

- Adresse: https://kleine-app-werkstatt.github.io/eurojackpot/ (GitHub Pages aus `main`, root).
- Reines HTML/CSS/JS ohne Build, alles lokal (localStorage-Schlüssel `ej.v1`). Kein Server, keine Kosten.
- Daten: `data/draws.json` (`{updated,count,draws:[{d,n:[5],e:[2]}]}`), aktualisiert von `.github/workflows/update.yml`
  mit `tools/update_draws.py` (generischer HTML/JSON-Parser, prüft Ziehungstage/Bereiche, löscht nie Daten).
- Regeln: Eurozahlen 1–8 bis 09.10.2014, 1–10 bis 24.03.2022, seitdem 1–12; Dienstagsziehung seit 29.03.2022.
- Bei Änderungen `VERSION` in `sw.js` erhöhen und `APP_VERSION` in `app.js` anpassen (wird unter „Mehr“ angezeigt).
- Ehrlich bleiben: Statistik erhöht die Gewinnchance nicht; nur „beliebte Zahlen meiden“ verbessert die erwartete Quote.
- Beliebtheit (`popularity()` in app.js) ist eine Schätzung aus Annahmen (Geburtstage, Muster, alte Gewinnzahlen), keine echten Spieldaten.
  Filter „Beliebte Zahlen meiden“ lässt nur Faktor < 0,85 zu. Strategie-Vergleich (`backtestStrategy`) rechnet rückwirkend ab Ziehung 101.
