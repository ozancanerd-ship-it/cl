# Vorab-Registrierung: Kurzfrist-Engine BTC/ETH/SOL (16.12.2026)

Festgelegt und committet **vor** dem ersten Lauf. Nach dem Lauf werden Regeln und Parameter nicht verändert. Jede spätere Änderung ist eine neue Version mit eigener Registrierung.

## Vision (Ozan, 16.12.)
Nur Bitcoin, Ethereum und Solana. Kurzfristiges Swing-Trading, Haltedauer Stunden bis höchstens 4 Tage. Long und Short. Gewinne gezielt realisieren, ungültige Setups sofort verlassen, ohne gutes Setup nicht handeln.

## Gemeinsame Regeln
- **Daten:** Binance-Spot-Archiv, BTCUSDT, ETHUSDT, SOLUSDT, 2020-09 bis 2026-11. Auswertung der Signale ab 2021-01-01.
- **Zeitebenen:** 4H für die Richtung, 1H für das Setup, 15M für Einstieg und Ausstieg (Prüfung von Stop/Ziel).
- **Richtung (4H):** Long nur, wenn Schluss > EMA50(4H) und EMA50 höher als vor 6 Kerzen. Short nur, wenn Schluss < EMA50 und EMA50 tiefer als vor 6 Kerzen. Es zählt nur die zuletzt **abgeschlossene** 4H-Kerze.
- **Signal** am Schluss einer 1H-Kerze, **Einstieg** zum Eröffnungskurs der nächsten 15M-Kerze.
- Höchstens eine Position je Coin. Keine Nachkäufe.
- **Stop/Ziel:** geprüft auf 15M-Hoch/Tief. Werden Stop und Ziel in derselben Kerze berührt, zählt der Stop (konservativ).
- **Ungültigkeit:** Dreht die 4H-Richtung gegen die Position (Schluss jenseits EMA50 auf der falschen Seite), Ausstieg zum Eröffnungskurs der nächsten 15M-Kerze.
- **Zeitausstieg:** nach 96 Stunden zum nächsten Eröffnungskurs.
- **Kosten:** 0,30 % je Seite (Gebühr 0,25 % + Slippage 0,05 %) = **0,6 % hin und zurück**. Zusätzlich berichtet: 0,3 % hin und zurück. Shorts zusätzlich 0,05 % Leihzins pro Tag (Bybit-EU-Spot-Margin, Annahme).
- **Ergebnis in R** = Netto-Ergebnis in % / Stopabstand in %.
- ATR = ATR14(1H, Wilder), RSI = RSI14(1H, Wilder).

## Einstiege (4)
| | Name | Long-Bedingung (Short spiegelbildlich) | Stop |
|---|---|---|---|
| E1 | Ausbruch mit Volumen | 1H-Schluss > höchstes Hoch der vorigen 48 Stunden, Volumen > 1,5 × Ø 20 Stunden | Einstieg − 2 × ATR |
| E2 | Liquiditätsgriff mit Rückeroberung | 1H-Tief < tiefstes Tief der vorigen 24 Stunden, Schluss wieder darüber | Tief der Griff-Kerze − 0,25 × ATR |
| E3 | Rücksetzer im Trend | RSI kreuzt von unter 40 auf ≥ 40 | Einstieg − 1,5 × ATR |
| E4 | Ausbruch aus der Enge | Bollinger-Breite (20, 2) der Vorkerze im untersten Fünftel der letzten 120 Stunden, Schluss > oberes Band, Volumen > 1,5 × Ø 20 | Einstieg − 1,5 × ATR |

Alle nur in Richtung der 4H-Richtung.

## Ausstiege (2)
- **X1 Festes Ziel:** Ziel 2 R, sonst Stop, Ungültigkeit oder Zeit.
- **X2 Nachgezogen:** Ab +1 R Stop auf Einstand. Danach Chandelier-Stop = höchster 1H-Schluss seit Einstieg − 3 × ATR (Short gespiegelt), nur nachziehen, nie zurück. Dazu Ungültigkeit und Zeit.

→ **8 Varianten** (E1–E4 × X1–X2). Sie werden alle berichtet. Das ist ein Mehrfachtest mit 8 Versuchen.

## Zeiträume
- Entwicklung (In-Sample): 2021-01-01 bis 2023-12-31
- Prüfung (Out-of-Sample): 2024-01-01 bis 2026-11-30
- Walk-Forward: jedes Jahr einzeln

## Regime (nur Daten bis zum Vortag)
Bitcoin-Tageskerzen: Bulle = Schluss > SMA200 und SMA200 steigend (20 Tage); Bär = Schluss < SMA200 und fallend; sonst Seitwärts. Volatilität: 30-Tage-Volatilität, Terzile aus den bis dahin beobachteten Werten.

## Bestehensregeln (je Variante, Kosten 0,6 %)
Eine Variante **besteht** nur, wenn alles gilt:
1. In-Sample Ø R > 0 (sonst wird sie nicht weiter betrachtet).
2. Out-of-Sample: n ≥ 30, Ø R > 0, untere 95 %-Grenze > −0,10 R.
3. Mindestens 2 von 3 Trend-Regimen über den ganzen Zeitraum mit Ø R > 0 (je n ≥ 20).
4. Mindestens 2 von 3 Coins über den ganzen Zeitraum mit Ø R > 0.
5. Monte-Carlo (5.000 zufällige Reihenfolgen der OOS-Trades): 95 %-Wert des maximalen Drawdowns wird berichtet. Bei 1 % Risiko je Trade darf er 25 % des Kontos nicht überschreiten.
6. Robustheit: Jeder Zahlenparameter des Einstiegs einzeln ±20 %. Der OOS-Ø bleibt in mindestens 75 % der Abwandlungen > 0.

**Besteht keine Variante, lautet das Ergebnis: keine Engine mit belegtem Vorteil.** Dann gibt es auch keine Kaufsignale aus dieser Engine. Bestehende Varianten gehen in die Paper-Phase, nicht in Echtgeld.

## Nicht in diesem Lauf
5M-Bestätigung (wird als eigene Version nachgereicht, falls eine Variante besteht), News/Makro, Orderflow.
