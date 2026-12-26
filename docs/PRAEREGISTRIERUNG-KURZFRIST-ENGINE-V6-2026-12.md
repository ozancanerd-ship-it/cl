# Vorab-Registrierung V6: neue Bausteine für V3 (26.12.2026)

Festgelegt **vor** dem Lauf. Basis ist V3 (B4-X2) mit Futures-Kosten wie in V5
(0,10 % je Seite inkl. Slippage, Funding pauschal 0,03 %/Tag für beide Seiten).
Neu gegenüber V1–V5 sind vor allem **neue Daten**: wer aggressiv kauft (Taker-Anteil) und die
Finanzierung am Terminmarkt zum Zeitpunkt des Signals.

## Bausteine (Schwellen vorab fest, keine Suche)
| | Regel |
|---|---|
| F1 Kaufdruck | Long nur, wenn in der Ausbruchskerze mindestens 52 % des Umsatzes aggressive Käufe waren; Short höchstens 48 % |
| F2 Finanzierung | Mittel der letzten 9 Zahlungen (3 Tage): Long nur bis 0,02 % je 8 h, Short nur ab 0 % |
| F3 Gleichschritt | 4H-Richtung von BTC stimmt mit der Trade-Richtung überein (für BTC selbst: ETH) |
| F4 Größerer Ausbruch | 5 Tage (30 Kerzen) statt 2 Tage (12 Kerzen) |
| F5 Früher Zeitstopp | nach 24 h schließen, wenn der Trade dann im Minus ist |
| F6 Limit-Einstieg | Limit zum Signalschluss, 1 h gültig, gefüllt nur wenn der Kurs den Preis **durchschreitet**; Einstieg 0,02 % statt 0,10 %; sonst kein Trade |

## Entwicklung (Auswahl)
11 Coins (BTC, ETH, SOL + 8 Coins aus V4), **nur 2021–2023**. Ein Baustein wird übernommen, wenn
der Durchschnitt je Trade um mindestens **+0,03 R** steigt **und** die Verbesserung sowohl bei
BTC/ETH/SOL als auch bei den 8 anderen nicht negativ ist. V6 = V3 + alle übernommenen Bausteine.
Wird keiner übernommen, bleibt V3 unverändert und es gibt keine Prüfung.

## Prüfung (genau einmal)
- **A:** BTC, ETH, SOL, 2024 bis 11/2026. Diese Daten wurden für V3–V5 schon angesehen, sie sind
  also nicht mehr ganz unberührt.
- **B:** 10 Coins, die diese Engine noch nie gesehen hat: TRX, BCH, ATOM, UNI, NEAR, FIL, ETC,
  XLM, AAVE, ALGO, 2021 bis 11/2026.

## Bestehensregeln
1. A: Ø R > 0, untere 95-%-Grenze > −0,10 R, n ≥ 30.
2. B: Ø R > 0 und mindestens 6 von 10 Coins positiv.
3. V6 besser als V3 in A **und** in B (Ø R).
4. A: Monte-Carlo-Drawdown p95 ≤ 25 % bei 1 % Risiko.

## Folge
- **Bestanden:** V6 läuft als neuer Test-Kandidat in der Paper-Phase mit. Echtgeld folgt daraus nicht.
- **Nur Regel 3 erfüllt:** Der Baustein wird als Beobachtung notiert, V3 bleibt.
- **Nicht bestanden:** V3 bleibt unverändert.
