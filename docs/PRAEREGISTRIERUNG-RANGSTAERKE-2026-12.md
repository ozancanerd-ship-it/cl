# Vorab-Registrierung: Relative Stärke über viele Coins (26.12.2026)

Festgelegt **vor** dem ersten Lauf. Anlass: Ozan will nicht nur Bitcoin, Ethereum und Solana, sondern die Coins, die sich lohnen. Die Ausbruchs-Regel überträgt sich nicht auf andere Coins (V4: −0,09 R, n = 1.744). Geprüft wird deshalb eine andere, aus der Literatur bekannte Idee: Coins mit relativ starker Entwicklung laufen kurzfristig weiter.

## Daten
- Binance-Archiv, USDT-Spot, Tageskerzen 2020-09 bis 2026-11, **einschließlich ausgelisteter Coins**.
- Ausgeschlossen: Stablecoins, Fiat, Gold-Token, Hebel-Token (UP/DOWN/BULL/BEAR), verpackte Doppel (WBTC, WBETH, BNSOL …).
- **Universum je Stichtag:** die 30 Coins mit dem höchsten Median-Tagesumsatz der letzten 30 Tage, mindestens 90 Tage Historie. Nur Wissen bis zum Stichtag.

## Regel
- Alle 4 Tage (Ozans Obergrenze für die Haltedauer) Rangliste nach Rendite der letzten L Tage zum Tagesschluss, Ausführung zur Eröffnung des nächsten Tages, gleiche Gewichte.
- Wird ein Coin während der Haltezeit ausgelistet, zählt der letzte Kurs mit zusätzlich −20 %.
- Varianten (6): L ∈ {7, 14, 28} × Bauart {**M**: Top 5 long, nur wenn Bitcoin über seinem 50-Tage-Schnitt steht, sonst Cash; **LS**: Top 5 long, Flop 5 short, je halbes Kapital}.

## Kosten
0,05 % Gebühr + 0,10 % Slippage je Seite auf den Umsatz, dazu 0,03 % Finanzierung je Tag auf das eingesetzte Volumen. Zum Vergleich Bybit-Spot (0,25 % + 0,10 %).

## Auswahl und Prüfung
- **Entwicklung 2021–2023:** Variante mit der höchsten Sharpe Ratio nach Kosten. Danach steht sie fest.
- **Prüfung 2024-01 bis 2026-11:** genau ein Lauf für die gewählte Variante.
- Vergleich: Bitcoin halten, gleichgewichtetes Universum halten.

## Bestanden nur, wenn alles gilt
1. Mittlere Rendite je 4-Tage-Block nach Kosten > 0 und untere Grenze des 90-%-Bootstrap-Intervalls > 0
2. Mindestens 2 von 3 Prüfjahren positiv
3. Größter Rückgang in der Prüfung ≤ 35 %
4. Nachbar-Varianten (gleiche Bauart, andere L) in der Prüfung im Mittel > 0
5. Ergebnis hängt nicht an den Start-Tagen: Mittel über alle 4 möglichen Rhythmus-Verschiebungen > 0

Nicht bestanden heißt: kein Einbau, keine Nachbesserung auf denselben Prüfdaten. Bestanden heißt: Paper-Phase, kein Echtgeld.
