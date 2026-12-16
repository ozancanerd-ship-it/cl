# Ergebnis Kurzfrist-Engine V3 (17.12.2026)

Vorab-Registrierung: `docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-V3-2026-12.md` (Commit `97b8bf9`, vor dem Lauf). Rohdaten: `docs/KURZFRIST-ENGINE-V3-2026-12-ERGEBNIS.json`. Nach dem Umbau der Engine reproduzieren sich V1 und V2 exakt.

## Gebühren (Punkt 1 des Auftrags)
- **Bybit EU, Spot und Spot-Margin:** 0,25 % je Seite bei VIP 0. Maker und Taker kosten gleich viel (einheitlich seit 05.10.2026). Günstiger wird es erst ab 100.000 € Guthaben (0,22 %) oder 1 Mio. € Monatsvolumen (VIP 1: 0,12 %). Mit 311 € gilt sicher VIP 0.
- **Futures/Perpetuals:** bei Bybit EU nicht verfügbar → kein Funding. Shorts laufen über Spot-Margin mit stündlichem Leihzins je Coin.
- **Folge:** Limit-Orders sparen bei Bybit EU nur die Slippage, nicht die Gebühr. Eine volle Runde kostet mindestens 0,5 %.
- Die Rate in deinem Konto selbst ist noch nicht ausgelesen: Im Chrome war Bybit nicht angemeldet, und der Lese-Schlüssel fehlt noch.

## Ergebnis
**Haupt-Kandidat** (allein auf 2021–2023 ausgewählt): **B4-X2** = starke Ausbruchskerze + Tagestrend, Einstand ab +1 R, Chandelier 3 × ATR4H.

| | V2-Basis (B0-X2) | **V3 B4-X2** |
|---|---|---|
| Trades pro Jahr (3 Coins) | 180 | **119** |
| Entwicklung 2021–2023 Ø R | +0,06 | +0,12 |
| **Prüfung 2024–2026 Ø R** | −0,06 ± 0,15 | **+0,02 ± 0,19** (n = 360) |
| Prüfung bei 0,1 % Gebühr | +0,04 | +0,11 |
| Trend-Regime Bulle / Bär / Seitwärts | +0,01 / +0,03 / −0,08 | **+0,07 / +0,10 / +0,02** |
| Coins BTC / ETH / SOL | −0,04 / +0,04 / 0,00 | **+0,10 / +0,07 / +0,05** |
| Monte-Carlo-Drawdown p95 bei 1 % Risiko | 58 % | 40 % |
| Haltedauer (Median) | 49 h | 49 h |

Bestehensregeln: 1 ✅, 2 ❌ (untere Grenze −0,17 < −0,10), 3 ✅, 4 ✅, 5 ❌ (40 % > 25 %), 6 nicht geprüft → **nicht bestanden.**

Weitere Befunde:
- **Retest-Einstieg (B3) ist schlechter** in jeder Kombination (Prüfung −0,14 bis −0,19 R). Viele gute Ausbrüche laufen ohne Rücklauf davon.
- **Teilverkauf (X3), festes Ziel 3 R (X4) und enger Chandelier (X5)** sind durchweg schlechter als X2. Gewinner laufen zu lassen bringt hier mehr als frühes Sichern.
- **Je Coin** (Auswahl nur 2021–2023): BTC B4-X2 → Prüfung +0,10 ± 0,39 (n = 116); ETH B2-X2 → −0,02; SOL B4-X4 → −0,12. Keine Coin-eigene Regel ist belegbar besser. **Es bleibt eine gemeinsame Regel für alle drei Coins.**

## Beobachtungen — nur Hypothesen, nicht übernommen
Diese Muster stammen aus den Prüfdaten. Übernommen werden sie erst nach einem eigenen, vorab registrierten Test auf Daten, die noch nicht angeschaut wurden:
1. **Long vs. Short:** B4-X2 Prüfung Long +0,20 R (n = 178), Short −0,15 R (n = 182). Shorts tragen bei Bybit EU zusätzlich Leihzins.
2. **Volatilität:** niedrige Volatilität +0,18 R (n = 397), hohe −0,47 R (n = 55).

## Was ich als Nächstes vorschlage
1. **Unabhängige Prüfung von Hypothese 1 und 2 auf anderen liquiden Coins** (z. B. XRP, BNB, ADA, LINK, AVAX, DOGE; 2021–2026). Diese Daten wurden noch nie benutzt. Sie dienen **nur als Prüfstein**, gehandelt werden weiter nur BTC, ETH, SOL.
2. **B4-X2 als zweiter Paper-Kandidat** neben V2 (wie vorab festgelegt).
3. **Risiko pro Trade:** Bei diesem Erwartungswert ist 1 % je Trade zu viel (Drawdown-p95 40 %). Für eine spätere Echtgeld-Stufe eher 0,5 %.
