# Vorab-Registrierung 27.12.2026: Analyse-Takt (V7) und Trend-Ensemble

Vor dem Lauf festgelegt. Anlass: Ozan findet eine Entscheidung alle 4 Stunden zu grob.

## Test A: öfter entscheiden (BTC, ETH, SOL)
Regel B4-X2 unverändert (Ausbruch über 48 h, starke Kerze, Volumen 1,5x, 4H- und Tagestrend, Chandelier). Kosten Kraken-Futures 0,10 % je Seite, Funding 0,03 %/Tag. Binance-Kurse wie V3/V5.
- **T4** (heute): 4H-Kerzen, Entscheidung alle 4 Stunden.
- **R4**: rollende 4H-Kerze, jede Stunde neu ausgewertet (vier versetzte Raster; der erste Einstieg zählt, je Coin eine Position). Vereinfachung: Jedes Raster verwaltet seine Position auf seinem eigenen Raster; ein Raster, das selbst in einem verworfenen Trade steckt, meldet solange nichts.
- **T1**: 1H-Kerzen, Fenster 48. **T15**: 15M-Kerzen, Fenster 192.
Auswahl auf 2021–2023 nach Summe R. Prüfung 2024-01 bis 2026-11. **Übernahme als zusätzlicher Paper-Kandidat** nur, wenn in der Prüfung Ø R > 0 UND Ø R >= T4 UND Summe R > T4. Der Prüfzeitraum ist schon mehrfach benutzt; ein Bestehen ist deshalb nur ein Hinweis.

## Test B: Trend-Ensemble (Zarattini, Pagani, Barbon 2025, SSRN 5209907)
Regeln aus dem Papier, nichts angepasst: neun Donchian-Modelle auf Tagesschluss (5, 10, 20, 30, 60, 90, 150, 250, 360 Tage), nur Long. Einstieg bei höchstem Schluss der letzten n Tage, Ausstieg bei Schluss <= nachgezogener Kanalmitte. Gewicht je Coin = Anteil aktiver Modelle x min(25 % / 90-Tage-Volatilität, 1), kein Hebel. Volatilitätsbedingte Änderungen erst ab 20 %. BTC, ETH, SOL je ein Drittel. Gewicht vom Vortagesschluss. Yahoo-Tageskurse.
Kosten: Kraken-Futures 0,10 % je Seite + Funding 0,03 %/Tag; zum Vergleich Bybit-EU-Spot 0,30 % je Seite.
- **Hauptprüfung: 2025-04-01 bis 2026-12-26**, also nach dem Datenende des Papiers.
- Vergleich: Halten zu je einem Drittel, und Halten + Bargeld mit gleicher Schwankung.
**Übernahme als Paper-Kandidat** nur, wenn mit Kraken-Kosten (1) Hauptprüfung > 0, (2) Sharpe dort über „Halten + Bargeld“, (3) ab 2021 Sharpe >= 0,8 und Rückgang <= 20 %.

Kein Ergebnis gibt Echtgeld frei.
