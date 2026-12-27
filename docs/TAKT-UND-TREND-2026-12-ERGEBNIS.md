# Ergebnis 27.12.2026: Analyse-Takt (V7) und Trend-Ensemble

Registrierung vor dem Lauf: Commit `c6bd6559`. Skript `scripts/takt_und_trend.py`, Zahlen in `TAKT-UND-TREND-2026-12-ERGEBNIS.json`. Kosten Kraken-Futures. T4 reproduziert V5 exakt (n = 360, +0,139 R).

## Test A: Wie oft entscheiden? Nicht bestanden, es bleibt bei 4 Stunden
| Entscheidung | Prüfung 2024 bis 11/2026: Trades | Ø R | Summe R | größter Rückgang |
|---|---|---|---|---|
| **alle 4 Stunden (heute)** | 360 | **+0,14 ± 0,19** | **+50** | −17 R |
| jede Stunde, rollende 4H-Kerze | 492 | +0,07 ± 0,16 | +36 | −16 R |
| 1-Stunden-Kerzen | 672 | +0,06 ± 0,18 | +42 | −48 R |
| 15-Minuten-Kerzen | 1.177 | −0,10 ± 0,14 | −119 | −167 R |

Die Reihenfolge ist 2021–2023 dieselbe (+0,21 / +0,14 / +0,06 / −0,08). Kürzere Kerzen haben engere Stops, dadurch wiegen Kosten und Zufall schwerer. Die Unterschiede zwischen den ersten drei liegen im Zufallsbereich, 15 Minuten ist klar schlechter.

## Test B: Trend-Ensemble (SSRN 5209907). Nicht bestanden
| | ab 2021 | nach dem Papier (04/2025 bis 12/2026) |
|---|---|---|
| Trend-Ensemble | +10,6 %/Jahr, Sharpe 0,98, Rückgang −14 % | −2,6 % gesamt, Sharpe −0,14, Rückgang −14 % |
| Halten | +43,6 %/Jahr, Rückgang −86 % | −34,4 %, Rückgang −71 % |
| Halten + Bargeld, gleiche Schwankung | +9,3 %/Jahr, Sharpe 0,86 | −2,4 %, Sharpe −0,13 |

Es schützt vor großen Verlusten, verdient seit April 2025 aber nichts und ist nicht besser als „wenig halten“. Regeln 1 und 2 verfehlt, deshalb kein Paper-Kandidat.

Hauptkandidat bleibt V3 (B4-X2). Kein Echtgeld.
