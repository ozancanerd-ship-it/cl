# Vorab festgelegt: V10, sieben andere Ideen (28.12.2026)

Anlass: Ozan will weitersuchen. Damit die Suche keinen Zufall findet, stehen Regeln, Zahl der Versuche und Hürde vorher fest. Keine Parametersuche: je Idee genau eine Einstellung.

Daten: Binance BTC/ETH/SOL, 1H und 4H. Kosten Kraken-Futures: 0,10 % je Seite und Position, 0,03 % Finanzierung je Tag (Long zahlt, Short zahlt ebenfalls, vorsichtig gerechnet). Entscheidung auf abgeschlossener Kerze, Ausführung zur nächsten Eröffnung.

| Kürzel | Idee | Regel |
|---|---|---|
| P1 | Paar kehrt zurück | log-Verhältnis ETH/BTC, SOL/BTC, SOL/ETH, 1H. z über 336 Std.; bei \|z\| > 2 gegen die Abweichung, raus bei z = 0 oder nach 96 Std. Zwei Beine, doppelte Kosten |
| P2 | Paar läuft weiter | dieselben Paare, alle 96 Std.: stärkeren Coin der letzten 14 Tage kaufen, schwächeren verkaufen |
| M1 | Trend 28 Tage | alle 5 Tage: long, wenn 28-Tage-Rendite positiv, sonst short |
| M2 | Trend 28 Tage, nur long | wie M1, sonst kein Trade |
| N1 | Nacht | BTC, ETH, SOL von 21 Uhr bis 15 Uhr UTC long, wenn Tagesschluss über EMA20 |
| Q1 | Ruhe vor Ausbruch | 4H: Bollinger-Breite(20) im untersten Fünftel der letzten 540 Kerzen; Schluss außerhalb des Bandes in Richtung handeln, raus an der Bandmitte oder nach 96 Std. |
| W1 | Wochenende | Sonntag 23 Uhr UTC gegen die Bewegung seit Freitag 21 Uhr, wenn sie größer als der 14-Tage-Durchschnitt der Tagesspanne ist, 48 Std. halten |

**Messung:** Netto-Rendite je Trade, je Woche summiert (Ausstiegswoche), t-Wert der Wochenwerte.
**Hürde 1 (2021–2023):** Schnitt > 0 und t ≥ 2,45 (einseitig 5 %, geteilt durch 7 Versuche).
**Hürde 2 (2024 bis 11/2026, nur für Bestandene):** Schnitt > 0 und t ≥ 1,65.
Beide bestanden: eigene Test-Spur, kein Echtgeld. Sonst verworfen, ohne Nachbesserung auf denselben Daten.
