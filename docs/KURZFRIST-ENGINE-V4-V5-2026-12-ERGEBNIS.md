# Ergebnis V4 (unabhängige Coins) und V5 (Futures-Kosten) — 17.12.2026

Vorab-Registrierungen: `…-V4-2026-12.md` (Commit `ee40252`) und `…-V5-2026-12.md`, jeweils vor dem Lauf. Rohdaten: `KURZFRIST-ENGINE-V4-2026-12-ERGEBNIS.json`, `KURZFRIST-ENGINE-V5-2026-12-ERGEBNIS.json`, `KURZFRIST-ENGINE-V5-UNABHAENGIG-ERGEBNIS.json`.

## V4: nur Long + keine hohe Volatilität, geprüft auf 8 nie benutzten Coins
| | n | Ø R (Bybit-EU-Spotkosten) | Coins positiv |
|---|---|---|---|
| B4-X2 unverändert | 1.744 | −0,09 ± 0,07 (signifikant < 0) | — |
| **V4** (nur Long, keine hohe Vola) | 831 | **−0,02 ± 0,12** | 5 von 8 |

→ **Nicht bestanden** (Regel 1: Ø nicht > 0). Die Filter verbessern das Ergebnis zwar auch auf unabhängigen Daten um rund 0,07 R. Nach Bybit-Spotkosten reicht das aber nicht. Laut Registrierung gelten die beiden Hypothesen damit als verworfen.

## V5: dieselben Kandidaten mit Futures-Kosten
Kraken Pro bietet EU-Kunden MiFID-regulierte Perpetual-Futures. Laut Kraken-Gebührentabelle kosten sie in Stufe 1 0,02 % (Maker) / 0,05 % (Taker), gegenüber 0,25 % bei Bybit EU Spot. Kostenmodell: 0,05 % + 0,05 % Slippage je Seite, Funding 0,03 %/Tag für Long und Short.

| Kandidat (keine neue Auswahl) | Prüfung 2024–2026 | gleicher Kandidat mit Bybit-Spotkosten |
|---|---|---|
| **V3 B4-X2** | **+0,14 ± 0,19 R** (n = 360, PF 1,28, Treffer 31 %) | +0,02 |
| V2 E1-X2 | +0,07 ± 0,15 R (n = 549) | −0,06 |

B4-X2 mit Futures-Kosten im Detail:
- **Marktphasen:** Bulle +0,17, Bär +0,21, Seitwärts +0,12 R
- **Coins:** BTC +0,24, ETH +0,17, SOL +0,12 R
- **Jahre:** 2021 +0,06, 2022 +0,23, 2023 +0,38, 2024 +0,03, 2025 +0,23, 2026 +0,17 R
- **Long/Short (Prüfung):** Long +0,31, Short −0,03 R
- **Robustheit (nur zur Information):** Alle 6 Parameter-Abwandlungen um ±20 % bleiben positiv (+0,09 bis +0,17 R).
- **Monte-Carlo-Drawdown p95:** 15 % bei 0,5 % Risiko, 22 % bei 0,75 %, **28 % bei 1 %**, 50 % bei 2 %.

**Bestehensregeln:** 1 ✅, 2 ✅ (untere Grenze −0,05 > −0,10), 3 ✅, 4 ✅, **5 ❌** (28 % > 25 % bei 1 % Risiko), 6 vorab nicht vorgesehen, weil 5 nicht bestanden war. Unabhängige Coins: **Ø −0,00 R, 4 von 8 positiv → nicht bestanden.**

→ **Formal nicht bestanden.** Es ist aber der erste Kandidat, der auf BTC/ETH/SOL in allen Marktphasen, Coins und Jahren positiv ist und die Robustheitsprüfung schafft. Durchgefallen ist er aus zwei Gründen:
1. **Risiko je Trade:** Bei 1 % ist der Drawdown zu hoch. Bei 0,75 % läge er unter der Grenze. Die Grenze nachträglich zu ändern wäre aber Zielverschiebung. Das passiert hier nicht.
2. **Übertragbarkeit:** Auf anderen Coins ist der Vorteil nicht da. Er kann also auch zufällig nur auf den drei großen Coins auftreten.

## Was das praktisch heißt
- **Die Handelskosten sind der entscheidende Hebel, nicht der Einstieg.** Mit denselben Regeln liegt der Kandidat bei Bybit-EU-Spot bei +0,02 R und bei Futures-Gebühren bei +0,14 R pro Trade.
- **Plattform-Frage (Entscheidung Ozan):** Bybit EU bietet derzeit keine Futures. Kraken-Futures in der EU kosten ein Fünftel der Bybit-Spotgebühr. Risiko: ESMA prüft, ob Perpetuals für Privatkunden auf 2x Hebel begrenzt werden. Für diese Strategie wäre das unkritisch.
- **Paper-Phase:** Beide Test-Kandidaten zeichnen ab sofort auch das Ergebnis mit Futures-Kosten auf. Das ist der echte Prüfstein auf neuen Daten.
- **Echtgeld:** keine Freigabe. Weder die Regeln noch die Paper-Phase sind bestanden.
