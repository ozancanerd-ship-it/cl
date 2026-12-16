# Vorab-Registrierung: Kurzfrist-Engine Version 2 (16.12.2026, 23:40)

Festgelegt **vor** dem Lauf von V2. Grundlage und Begründung: das Ergebnis von V1 (`docs/KURZFRIST-ENGINE-2026-12-ERGEBNIS.md`).

## Was V1 gezeigt hat (und warum es eine V2 gibt)
- **Vor Kosten** haben die Ausbruch-Einstiege einen Vorteil: E1 +0,17 R, E4 +0,20 R je Trade. Der Liquiditätsgriff (E2) hat keinen (−0,03 R).
- **Nach Kosten** ist alles negativ. Die Stops auf 1H-Basis sind eng (Median 1,0–2,0 %). Bei 0,6 % Kosten hin und zurück kostet jeder Trade 0,3–0,6 R. Das frisst den Vorteil auf.
- Ein Hebel ändert daran nichts: Gewinn, Verlust und Gebühren wachsen mit der Positionsgröße gleich mit.
- Ozans Bild: Bitcoin, Ethereum oder Solana 1–2 Tage halten und eine Bewegung von mehreren Prozent mitnehmen. Genau das prüft V2. Setup und Stop kommen von der **4H**-Ebene, nicht von 1H. Größere Bewegungen machen die Kosten im Verhältnis klein.

**Offen gesagt:** V2 ist in Kenntnis der V1-Ergebnisse über den ganzen Zeitraum entstanden, also auch der Prüfdaten. Die Wahl „4H statt 1H“ ist deshalb nicht völlig unabhängig von den Prüfdaten. Der endgültige Beweis ist deshalb die anschließende Paper-Phase mit neuen Daten.

## Änderungen gegenüber V1 (sonst alles gleich)
- **Setup-Ebene 4H** statt 1H. Signal am Schluss einer 4H-Kerze, Einstieg zur nächsten 15M-Eröffnung.
- **Richtung:** wie V1 (EMA50 auf 4H, Steigung über 6 Kerzen), bezogen auf dieselbe abgeschlossene 4H-Kerze.
- **ATR** = ATR14 auf 4H.
- Nur die beiden Einstiege mit Vorteil vor Kosten:
  - **E1 Ausbruch mit Volumen:** 4H-Schluss > höchstes Hoch der vorigen 12 Kerzen (2 Tage), Volumen > 1,5 × Ø 20 Kerzen, Stop Einstieg − 2 × ATR.
  - **E4 Ausbruch aus der Enge:** Bollinger-Breite der Vorkerze im untersten Fünftel der letzten 30 Kerzen (5 Tage), Schluss > oberes Band, Volumen > 1,5 × Ø 20, Stop Einstieg − 1,5 × ATR.
- **Ausstiege:** X1 (Ziel 2 R) und X2 (ab +1 R Einstand, dann Chandelier = bester 4H-Schluss − 3 × ATR4H, nachgezogen bei jedem 4H-Schluss). Ungültigkeit und Zeitausstieg nach 96 h wie V1.
- → **4 Varianten.** Zusammen mit V1 sind das 12 Versuche.

## Bestehensregeln
Genau wie V1 (Kosten 0,6 %, IS > 0; OOS n ≥ 30, Ø > 0, untere Grenze > −0,10 R; ≥ 2 Trend-Regime; ≥ 2 Coins; Monte-Carlo-Drawdown p95 ≤ 25 % bei 1 % Risiko; Robustheit ±20 % ≥ 75 % positiv).

Zusätzlich berichtet, aber **nicht** fürs Bestehen gewertet: das Ergebnis bei 0,3 % Kosten. Das entspräche Bybit-EU-Gebühren von 0,1 % je Seite. Die echte Rate kommt mit dem Lese-Schlüssel.
