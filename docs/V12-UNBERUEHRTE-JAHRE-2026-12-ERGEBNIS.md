# Ergebnis V12: Prüfung auf unberührten Jahren (28.12.2026, abends)

Vorab festgelegt in `PRAEREGISTRIERUNG-V12-UNBERUEHRTE-JAHRE-2026-12.md` (Commit `b3827b7c`, vor dem Lauf). Ein Lauf, keine Varianten. BTC und ETH, 1.1.2018 bis 31.8.2020, Kraken-Kosten von heute.

**Regel V8 S1: bestätigt. Nachkauf im Gewinn: bestätigt.** Das ist die erste Prüfung in diesem Projekt, die auf wirklich unberührten Kursen besteht.

| | Trades | Ø R | Summe R | größter Rückgang | Verhältnis | t |
|---|---|---|---|---|---|---|
| ohne Nachkauf | 217 | +0,50 | 108,3 | 11,9 | 9,1 | 3,24 |
| mit Nachkauf | 217 | +0,81 | 176,2 | 13,1 | 13,5 | 3,13 |

Beide Coins und alle drei Jahre im Plus. Bei doppelten Kosten +0,43 und +0,70 R.

## Versucht, es zu widerlegen
- **Kurse aus der Zukunft?** Alle Daten nach dem Einstieg abgeschnitten: 667 Trades (alle 217 alten, 450 zufällige ab 2021), jedes Signal entsteht gleich, mit gleichem Stop. Die erste Fassung dieser Probe schlug fälschlich an, weil sie die laufende 4H-Kerze nicht mitgab. Skript: `scripts/v12_vorausblick_probe.py`.
- **Datenlücken?** 22 Lücken je Coin; über Lücken hinweg wird nicht gehandelt. 4H-Kerzen passen zu den 15M-Kerzen.
- **Nur Glückstreffer?** Die 5 besten Trades sind 37 % des Gewinns. Ohne sie bleibt +0,53 R (mit Nachkauf).

## Was dagegen spricht: Der Vorteil wird kleiner
Ø R je Trade, nur BTC und ETH:

| | 2018 | 2019 | 2020 (bis Aug.) | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 (bis Nov.) |
|---|---|---|---|---|---|---|---|---|---|
| ohne | 0,48 | 0,39 | 0,64 | −0,01 | 0,23 | 0,22 | 0,27 | 0,16 | 0,22 |
| mit Nachkauf | 0,79 | 0,53 | 1,19 | −0,07 | 0,39 | 0,47 | 0,34 | 0,25 | 0,58 |

Die hohen Werte von 2018 bis 2020 sind keine Erwartung für heute. Für Euro-Rechnungen gelten weiter nur die Zahlen ab 2024. Kraken-Futures zu diesen Kosten gab es damals so nicht.

## Folge
Echtgeld-Sperre und die 30 Test-Trades auf neuen Kursen bleiben. Der Nachkauf darf als Nächstes in den Probelauf (ohne Geld) eingebaut werden.

## Nachtrag 29.12.2026: Nachkauf im Probelauf
Eingebaut im Worker (nur Modus `kraken-trocken`), als eigene zweite Position mit eigenem Stop. Nur wenn Ozan ihn bei der jeweiligen Freigabe erlaubt, höchstens ein Versuch, nur zwischen +1 R und +1,25 R, nicht bei Not-Aus, Sperre oder erreichtem Verlustlimit. Im Echtgeld-Teil gesperrt. Unterschied zur Studie: Geprüft wird einmal je Minute am Mark-Kurs statt in der 15M-Kerze.
