# Vorab festgelegt: V11, bessere Signale (28.12.2026)

Vier Versuche, je eine feste Einstellung. Kraken-Kosten (0,10 % je Seite, 0,03 % Finanzierung je Tag).

## A. Lernender Filter für das Sofort-Signal (F1, F2)
- Trades der unveränderten Regel V8 S1 auf 21 Coins sind das Lernmaterial. Bewertet werden nur BTC, ETH, SOL.
- Merkmale, alle vor dem Einstieg bekannt: Rendite 4 Std., 1, 3, 7, 28 Tage (in Richtung des Trades), Schwankung, Stop-Abstand, Volumen, Breite der Spanne, Abstand zum EMA50, RSI, Uhrzeit, Wochenende, Finanzierung (letzte und 7 Tage), Bitcoin 1 und 7 Tage, Schwankung Bitcoin, Anteil der Coins über EMA50.
- F1: Ridge-Regression (alpha = 100, standardisiert). F2: Gradient Boosting (100 Bäume, Tiefe 3, Lernrate 0,03, mindestens 100 Trades je Blatt). Ziel: Ergebnis in R, begrenzt auf −1,5 bis +5.
- Walk-Forward: Für 2023, 2024, 2025, 2026 wird jeweils nur mit Trades gelernt, die vor Jahresbeginn beendet waren. Genommen wird ein Trade, wenn seine Vorhersage mindestens so hoch ist wie der Median der Vorhersagen im Lernmaterial.
- **Hürde:** Ø R der genommenen Trades mindestens 0,08 über allen Trades, in mindestens 3 von 4 Jahren besser, Zufallstest (Vorhersagen je Jahr gemischt, 10.000-mal) p ≤ 0,0125.

## B. Nachkaufen im Gewinn (N)
- V8 S1; erreicht der Trade +1 R, wird dieselbe Menge noch einmal gekauft. Der gemeinsame Stop liegt dann am ersten Einstieg (wie bisher), Ausstieg unverändert.
- **Hürde 1 (2021–2023):** Summe R geteilt durch größten Rückgang besser als ohne Nachkauf. **Hürde 2 (2024 bis 11/2026):** dasselbe, und t der Wochenwerte ≥ 1,65.

## C. Stärkste Aktien (K)
- 60 große US-Aktien. Am Monatsende die 5 mit der höchsten Rendite der letzten 12 Monate ohne den letzten Monat, gleich gewichtet, einen Monat halten. Kosten 0,15 % je Seite auf den gewechselten Teil.
- Die Liste besteht aus Firmen, die heute groß sind. Deshalb zählt nur der Mehrertrag gegenüber allen 60 gleich gewichtet.
- **Hürde 1 (2005–2015):** Mehrertrag > 0 und t ≥ 2,24. **Hürde 2 (2016–11/2026):** Mehrertrag > 0 und t ≥ 1,65. Ältere Kurse dienen nur zum Anlauf.

Bestanden heißt Test-Spur, kein Echtgeld. Sonst verworfen, ohne Nachbesserung auf denselben Daten.
