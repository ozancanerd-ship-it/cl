# Audit A1 — alle Paper-Trades nach Kosten (16.12.2026)

Teil von Schritt A des Umbauplans. Reproduzierbar: `python3 scripts/verlustquellen.py` (brutto) und die Netto-Rechnung unten auf `trade_analyse.laden()`. Nur Paper/Shadow, keine echten Orders.

## Datenbasis
- 1.336 gezählte Trades (Wachliste + Archiv), davon 67 bekannte Messartefakte (Sofort-Stops 06.–11.09.). Ausgewertet: 1.269.
- Zeitraum: Anfang September bis Mitte Dezember 2026.
- Kosten sind Annahmen: 0,3 % hin und zurück (Gebühr 0,1 % je Seite + Slippage) und 0,6 % (Gebühr 0,25 % je Seite + Slippage). Die echte Bybit-EU-Rate wird mit dem Lese-Schlüssel gemessen.
- Intervalle: 95 %-Normalnäherung je Trade. Trades am selben Tag hängen zusammen, die Intervalle sind eher zu eng.

## Ergebnis gesamt (brutto)
| Gruppe | n | Summe R | Ø R | Aussage |
|---|---|---|---|---|
| alle ohne Artefakte | 1.269 | −111,1 | −0,088 ± 0,054 | signifikant < 0 |
| Krypto | 883 | −9,4 | −0,011 ± 0,066 | nicht von 0 unterscheidbar |
| Aktien | 344 | −94,3 | −0,274 ± 0,096 | signifikant < 0 |
| Gold | 42 | −7,3 | −0,174 ± 0,231 | keine Aussage |

## Krypto nach Kosten (Ø R je Trade)
| Gruppe | n | brutto | netto 0,3 % | netto 0,6 % |
|---|---|---|---|---|
| Krypto alle | 883 | −0,011 | −0,099 ± 0,068 | −0,188 ± 0,071 |
| Krypto Long | 463 | −0,176 | −0,255 ± 0,083 | −0,333 ± 0,084 |
| Krypto Short | 420 | +0,172 | +0,072 ± 0,106 | −0,028 ± 0,115 |
| Rückeroberung nach Liquiditätsgriff, Short | 156 | +0,375 | +0,290 ± 0,160 | **+0,206 ± 0,161** |
| Rückeroberung nach Liquiditätsgriff, Long | 191 | −0,095 | −0,167 ± 0,133 | −0,238 ± 0,133 |
| Ausbruch aus der Basis, Short | 172 | +0,114 | +0,037 ± 0,172 | −0,040 ± 0,172 |
| Ausbruch aus der Basis, Long | 95 | −0,135 | −0,213 ± 0,209 | −0,290 ± 0,210 |
| ohne Setup-Namen, Long | 164 | −0,308 | −0,394 ± 0,117 | −0,480 ± 0,118 |

Median-Stopabstand Krypto: 4,5 % (Quartile 3,6–5,4 %).

## Befunde
1. **Das Gesamtsystem verliert nach Kosten.** Kein Setup-Typ über alle Richtungen ist positiv.
2. **Die Richtung erklärt fast alles.** Krypto Long −0,33 R, Krypto Short ≈ 0 nach Kosten. Im selben Zeitraum fiel Bitcoin von rund 84.000 $ (Mitte Oktober) auf rund 43.500 $ (10.12.; Kraken-Wochenschlüsse). Die Ergebnisse spiegeln vor allem die Marktphase, nicht die Qualität der Einstiege.
3. **Einziger Kandidat: „Rückeroberung nach Liquiditätsgriff“ als Short bei Krypto** (+0,21 R netto bei 0,6 % Kosten). Aber: erste Hälfte (ab 18.09.) +0,01 ± 0,21, zweite Hälfte (ab 23.10.) +0,41 ± 0,24 — der Vorteil kommt aus der Crash-Phase. Die Gruppe wurde nachträglich aus vielen Schnitten ausgewählt. Das ist eine Hypothese für die neue Engine, kein Beweis.
4. **Aktien verlieren in jeder Aufteilung** (Long −0,20, Short −0,37, „Rücksetzer im Trend“ −0,40). Für die neue Bybit-Strategie ohnehin nicht im Universum.
5. **Trades ohne Setup-Namen** (frühe Phase) sind die schlechtesten (−0,48 R netto bei Long).
6. **Stops sind der Verlusttreiber:** 532 Stops = −401,7 R; 153 Zielerreichungen = +254,0 R; 584 Invalidierungen ≈ +36,6 R. 476 Trades waren zwischendurch mindestens +1 R im Plus.

## Folgen für die neue Engine (Schritt C/D)
- **Marktregime entscheidet über die Richtung.** Ein Regime-Bot (übergeordneter Trend, Volatilität) muss Long und Short freigeben oder sperren. Ohne ihn hätte das alte System im Crash weiter Longs gemeldet.
- **Short ist bei Bybit EU nur über Spot-Margin möglich** (Coin leihen). Verfügbarkeit und Leihzins je Coin muss Schritt B klären.
- **Kosten sind bei 4–5 % Stops beherrschbar** (0,6 % hin und zurück ≈ 0,13 R), bei engen Stops nicht.
- **Ausstieg:** 476 Trades mit ≥ 1 R Zwischengewinn bei insgesamt negativem Ergebnis — Gewinnsicherung wird in Schritt E mit vorab festgelegten Varianten getestet (nicht nachträglich auf diesen Daten optimiert).
- **Rückeroberung Short** geht als vorab registrierte Hypothese in die Tests und die Paper-Phase, nicht direkt in Echtgeld.

## Noch offen in Schritt A
- Urteil je Modul (behalten / verbessern / löschen) für die 245 Quelldateien und 13 App-Reiter.
- Echte Bybit-Historie (braucht den Lese-Schlüssel).
- Historische Kerzen BTC/ETH/SOL und Kandidaten aus dem Binance-Archiv laden und prüfen.
