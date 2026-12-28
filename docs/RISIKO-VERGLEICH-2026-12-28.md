# Mehr Risiko je Trade: was bringt es? (28.12.2026)

Frage von Ozan: mindestens 50 bis 100 € Plus alle 1 bis 2 Wochen mit 1.000 €, notfalls mit mehr Risiko.
Grundlage: V8 S1, 2024 bis 11/2026, Kraken-Kosten, 414 Trades, +0,147 R, Treffer 29 %. 20.000 zufällige Jahre aus 2-Wochen-Abschnitten (`scripts/risiko_vergleich.py`).

| Risiko | Median nach 1 Jahr | Jahr im Minus | Konto halbiert | 2 Wochen mit mind. 50 € |
|---|---|---|---|---|
| 0,5 % | 1.086 € | 27 % | 0 % | 5 % |
| 1 % | 1.168 € | 28 % | 0 % | 19 % |
| 2 % | 1.309 € | 30 % | 4 % | 29 % |
| 3 % | 1.416 € | 33 % | 17 % | 32 % |
| 5 % | 1.498 € | 37 % | 41 % | 35 % |
| 10 % | 1.041 € | 49 % | 72 % | 35 % |
| 20 % | 85 € | 72 % | 92 % | 28 % |

53 % der 76 echten 2-Wochen-Abschnitte waren im Minus. Kein Risiko schafft das Ziel in mehr als rund einem Drittel der Fälle. Ohne echten Vorteil sind alle Werte schlechter (1 %: 57 % der Jahre im Minus).

**Folge:** Im Probelauf sind 0,5 % und 1 % wählbar. Die Obergrenze von 1 % im Worker bleibt. Gleichzeitig offene Trades werden nacheinander gerechnet; das ist vereinfacht.
