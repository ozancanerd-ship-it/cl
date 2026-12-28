# Ergebnis V11: bessere Signale (28.12.2026)

Vorab festgelegt in `PRAEREGISTRIERUNG-V11-SIGNALFILTER-2026-12.md` (Commit `80569ddb`, vor dem Lauf). Skripte: `scripts/v11_signalfilter.py`, `scripts/v11_minuten.py`.

**Formal besteht keiner der vier Versuche.** Der Nachkauf im Gewinn ist aber der erste, der das Verhältnis von Gewinn zu Rückgang in beiden Zeiträumen klar verbessert.

## A. Lernender Filter: nein
5.500 Trades auf 21 Coins, bewertet auf 540 Trades BTC/ETH/SOL 2023 bis 11/2026 (alle: +0,175 R).

| | genommen | Ø R | Vorsprung | p |
|---|---|---|---|---|
| F1 Ridge | 371 | +0,183 | +0,008 | 0,47 |
| F2 Boosting | 270 | +0,162 | −0,013 | 0,55 |

Aus den 21 Merkmalen lässt sich nicht vorhersagen, welches Signal gewinnt.

## B. Nachkauf im Gewinn: Verhältnis besser, Hürde t ≥ 1,65 verfehlt (1,24)

| | Ø R | Summe R | größter Rückgang | Verhältnis | 2 Wochen im Plus |
|---|---|---|---|---|---|
| 2021–2023 ohne | +0,181 | 68,5 | 25,5 | 2,69 | 43 % |
| 2021–2023 mit | +0,319 | 120,6 | 27,5 | 4,39 | 37 % |
| 2024–11/2026 ohne | +0,147 | 60,8 | 23,3 | 2,61 | 47 % |
| 2024–11/2026 mit | +0,281 | 116,2 | 28,4 | 4,09 | 39 % |

Zahlen aus der Minuten-Nachprüfung. Sie war nötig, weil in je 5 Kerzen unklar war, ob erst +1 R oder erst der Stop kam. Nahm man dort immer den schlechten Fall an, fiel das Verhältnis ab 2024 auf 2,83. Die Minutenkurse zeigen: ab 2024 trat er nie ein.

**Dagegen spricht:**
- Bei doppelten Kosten (und der strengen Annahme) ist der Vorteil ab 2024 weg (Verhältnis 0,89 gegen 0,90).
- Auf 18 anderen Coins verliert die Regel, mit Nachkauf mehr als ohne.
- Die 5 besten Trades machen 86 % des Gewinns ab 2024 aus, mit und ohne Nachkauf.
- Weniger 2-Wochen-Abschnitte im Plus: Es wird mehr, aber nicht gleichmäßiger.

1.000 €, ein Jahr, 1 % Risiko, 20.000 Wege: typisch 1.303 € statt 1.168 €; schlechteste 10 % unter 764 € statt 844 €; typischer Rückgang 25 % statt 17 %; Jahr im Minus 28 % statt 28 %; 2 Wochen mit mindestens 50 € in 23 % statt 19 %.

## C. Stärkste Aktien: nein
2005–2015: +20,3 % im Jahr gegen +13,9 % für alle 60 Aktien, Mehrertrag 0,57 % im Monat, t 1,37 (Hürde 2,24), Rückgang 46 %. Beide Zahlen sind geschönt, weil die Liste nur heutige Gewinner enthält. Der Prüfzeitraum wurde nicht geöffnet.

## Folge und Abweichung von der Vorab-Regel
Vorab stand: nicht bestanden heißt verworfen. Der Nachkauf wird trotzdem **mitgerechnet** (Feld `r_nachkauf` in den Paper-Trades V3 und V8). Grund: Es kostet keinen zusätzlichen Trade, und nur neue Kurse können die Frage klären. Er wird nicht ausgeführt, löst keine Meldung aus und zählt nicht für die Freigabekriterien.
Entschieden wird nach 30 neuen Trades: Verhältnis Summe R zu Rückgang besser als ohne Nachkauf und Ø R höher. Vorher keine Umstellung.
