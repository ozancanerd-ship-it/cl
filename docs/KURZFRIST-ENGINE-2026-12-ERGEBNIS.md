# Ergebnis Kurzfrist-Engine V1 + V2 (16.12.2026)

Vorab-Registrierungen: `docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-2026-12.md` (V1, Commit `fe95df0`) und `…-V2-2026-12.md` (V2, Commit `91cac57`), beide vor dem jeweiligen Lauf. Code: `src/trading_agent/kurzfrist/engine.py` (Tests: `tests/unit/test_kurzfrist_engine.py`). Lauf: `scripts/kurzfrist_studie.py --version 1|2`. Rohdaten: `docs/KURZFRIST-ENGINE-2026-12-ERGEBNIS.json`, `docs/KURZFRIST-ENGINE-V2-2026-12-ERGEBNIS.json`. Bitcoin, Ethereum, Solana; 2021-01 bis 2026-11; Binance-Spotkurse.

## Ergebnis: keine der 12 Varianten besteht
Werte: Ø R je Trade nach 0,6 % Kosten (+ Leihzins für Shorts), Prüfzeitraum 2024–2026.

| Variante | Setup | Ausstieg | n (Prüfung) | Ø R Prüfung | Ø R bei 0,3 % Kosten | Haltedauer (Median) |
|---|---|---|---|---|---|---|
| V1 E1 Ausbruch + Volumen | 1H | Ziel 2 R | 1.100 | −0,31 ± 0,09 | −0,13 | 10 h |
| V1 E1 | 1H | nachgezogen | 934 | −0,19 ± 0,14 | 0,00 | 13 h |
| V1 E2 Liquiditätsgriff | 1H | beide | ~1.500 | −0,90 / −0,96 | −0,47 / −0,52 | 3 h |
| V1 E3 Rücksetzer im Trend | 1H | beide | ~1.050 | −0,52 / −0,48 | −0,26 / −0,22 | 8–9 h |
| V1 E4 Ausbruch aus der Enge | 1H | beide | ~610 | −0,51 / −0,41 | −0,20 / −0,10 | 6–7 h |
| V2 E1 Ausbruch + Volumen | 4H | Ziel 2 R | 582 | −0,13 ± 0,10 | −0,03 | 43 h |
| **V2 E1 Ausbruch + Volumen** | **4H** | **nachgezogen** | **549** | **−0,06 ± 0,15** | **+0,04 ± 0,15** | **49 h** |
| V2 E4 Ausbruch aus der Enge | 4H | beide | ~276 | −0,38 / −0,36 | −0,25 / −0,23 | 25 h |

Ergebnis nach den festen Regeln: **keine Engine mit belegtem Vorteil.** Aus dieser Engine kommen keine Echtgeld-Signale.

## Was die Zahlen zeigen
1. **Vor Kosten gibt es einen Vorteil — beim Ausbruch in Trendrichtung.** Bestes Beispiel V2 E1 nachgezogen: brutto +0,19 R je Trade (Prüfzeitraum +0,15 R), Trefferquote 33 %, Gewinner im Median +5,0 %, Verlierer −3,5 %, Haltedauer rund 2 Tage. Das ist genau das Bild „1–2 Tage, ein paar Prozent mitnehmen“.
2. **Die Kosten entscheiden.** Mit 0,6 % hin und zurück bleibt nach Kosten nichts übrig. Mit 0,3 % (= Gebühr 0,1 % je Seite) liegt V2 E1 knapp im Plus, aber nicht belegbar (+0,04 ± 0,15).
3. **Je kürzer der Trade, desto schlimmer.** 1H-Setups haben Stops von 1–2 %. Dann kosten die Gebühren 0,3–0,6 R pro Trade. Liquiditätsgriff-Setups (3 h Haltedauer) haben schon vor Kosten keinen Vorteil.
4. **Ein Hebel löst das nicht.** Bei 3-fachem Hebel verdreifachen sich Gewinn, Verlust **und** Gebühren pro Trade. Am Erwartungswert je eingesetztem Risiko (R) ändert das nichts. Bei Ø ≈ 0 vergrößert ein Hebel nur die Schwankung.
5. **Drawdown:** Selbst bei Ø ≈ 0 ergibt der Monte-Carlo-Test über rund 550 Trades bei 1 % Risiko pro Trade einen p95-Drawdown von 58 %. Bei 180 Trades im Jahr summieren sich auch kleine negative Erwartungswerte schnell.
6. **Mehrfachtests:** 12 Versuche. V2 ist in Kenntnis der V1-Ergebnisse entstanden, deshalb ist die Aussagekraft von V2 etwas schwächer.

## Was jetzt den größten Unterschied macht
- **Die echte Bybit-EU-Gebühr.** Liegt sie bei 0,1 % je Seite und gelingen Limit-Orders ohne Slippage, verschiebt sich V2 E1 Richtung +0,04 bis +0,1 R. Das ist nicht belegt, aber der einzige realistische Hebel. → Bybit-Lese-Schlüssel und Cloudflare-Worker.
- **Paper-Phase mit V2 E1 (4H-Ausbruch, nachgezogener Stop) als einzigem Kandidaten**, mit echten Bybit-Kursen und echter Gebühr. Das ist der ehrliche Test auf neuen Daten.
- Nicht verfolgt: noch kürzere Setups (5M/15M) — dort sind die Kosten im Verhältnis noch höher.
