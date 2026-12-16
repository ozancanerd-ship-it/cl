# Vorab-Registrierung V5: dieselben Kandidaten mit Futures-Kosten (17.12.2026, 01:10)

Festgelegt **vor** dem Lauf. Es wird keine neue Strategie gebaut und keine ausgewählt. Geprüft werden die bereits festgelegten Kandidaten unter einem anderen, **extern belegten** Kostenmodell.

## Anlass
V1–V4 zeigen dasselbe Bild: Ausbrüche haben vor Kosten einen Vorteil, die Bybit-EU-Spotkosten (0,25 % je Seite) fressen ihn auf. Kraken Pro, schon eine von Ozans Plattformen, bietet EU-Kunden MiFID-regulierte Perpetual-Futures mit bis zu 10x Hebel. Laut Kraken-Gebührentabelle kosten sie in Stufe 1 **0,02 % (Maker) / 0,05 % (Taker)**.

## Kostenmodell „Futures“ (Annahmen, vorab fest)
- 0,05 % Gebühr (Taker) + 0,05 % Slippage je Seite = **0,10 % je Seite**.
- **Funding** pauschal 0,03 % pro Tag, als Kosten für Long **und** Short. Das ist konservativ, weil Shorts bei positivem Funding eigentlich Geld bekommen.
- Kein Leihzins (Futures).

## Kandidaten (keine neue Auswahl)
1. **V3 B4-X2** (Haupt-Kandidat aus V3, allein auf 2021–2023 gewählt)
2. **V2 E1-X2** (4H-Ausbruch, Basis)

## Bestehensregeln
Wie V1–V3 auf BTC/ETH/SOL (IS > 0; OOS n ≥ 30, Ø > 0, untere Grenze > −0,10 R; ≥ 2 Trend-Regime; ≥ 2 Coins; Monte-Carlo-p95-Drawdown ≤ 25 % bei 1 % Risiko; Robustheit ±20 % ≥ 75 %).
**Zusätzlich:** Auf den 8 unabhängigen Prüf-Coins aus V4 (Ø R > 0 und ≥ 5 von 8 Coins positiv).

## Folge
- **Bestanden:** Ozan entscheidet, ob er für die Ausführung Kraken-Futures statt Bybit-EU-Spot nutzen will. Das ist eine Plattform-Entscheidung, die nur er trifft. Bis dahin läuft der Kandidat zusätzlich in der Paper-Phase mit Futures-Kosten.
- **Nicht bestanden:** Auch niedrige Kosten reichen nicht. Die Ausbruchs-Engine wird nicht weiterverfolgt.

## Bekannte Risiken
- ESMA hat am 24.02.2026 angedeutet, dass Perpetuals unter nationale CFD-Regeln fallen könnten. Dann gälte für Privatkunden ein Hebel von höchstens 2x. Für diese Strategie wäre das unkritisch: Die nötige Positionsgröße bei 1–2 % Risiko und 4 % Stop passt ohne Hebel ins Konto.
- Kraken-Futurespreise (Perpetual) weichen leicht vom Binance-Spot ab, auf dem getestet wird.
