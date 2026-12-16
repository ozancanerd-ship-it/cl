# Vorab-Registrierung: Kurzfrist-Engine Version 3 (17.12.2026, 00:10)

Festgelegt **vor** dem Lauf. Basis: V2 E1 (4H-Ausbruch mit Volumen, Stop 2 × ATR4H), der einzige Ansatz mit klarem Vorteil vor Kosten (brutto +0,19 R).

## Kosten — jetzt belegt
Bybit EU, offizielle Gebührentabelle (Stand 17.12.2026): **0,25 % je Seite für Spot und Spot-Margin, VIP 0, kein Unterschied zwischen Maker und Taker** (einheitlich seit 05.10.2026). Günstiger wird es erst ab 100.000 € Guthaben oder 1 Mio. € Monatsvolumen. Futures gibt es bei Bybit EU nicht, also auch kein Funding. Shorts kosten stündlichen Leihzins (Annahme weiter 0,05 %/Tag, bis die echte Rate aus dem Konto kommt).
→ Marktorder: 0,25 % + 0,05 % Slippage je Seite. **Limit-Einstieg (Retest): 0,25 % ohne Slippage.**

## Ziel
Netto-Erwartung verbessern durch **weniger, bessere** Trades — ohne Überoptimierung.

## Einstiegs-Bausteine (je zusätzlich zur V2-Basis)
| | Name | Regel |
|---|---|---|
| B0 | Basis (Kontrolle) | V2 E1 unverändert |
| B1 | Starke Ausbruchskerze | Schluss im äußeren 30 % der Kerzenspanne **und** Kerzenkörper > 0,5 × ATR4H |
| B2 | Tagestrend | zusätzlich letzter abgeschlossener Tagesschluss > EMA20 (Tag) bei Long, < bei Short |
| B3 | Retest (Limit) | statt Marktorder: Limit am Ausbruchsniveau, gültig 12 h. Ohne Rücklauf kein Trade. Stop = Niveau − 2 × ATR4H |
| B4 | B1 + B2 | beide Filter |

## Ausstiegsmodelle
| | Regel |
|---|---|
| X2 | Kontrolle: ab +1 R Einstand, Chandelier 3 × ATR4H |
| X3 | Teilverkauf: 50 % bei +2 R, Rest wie X2 |
| X4 | Festes Ziel 3 R, Einstand ab +1,5 R |
| X5 | Chandelier 2 × ATR4H von Anfang an, kein Einstand |

Alle: Ungültigkeit (4H-Schluss falsche Seite EMA50), **maximal 96 h**, Stop vor Ziel in derselben 15M-Kerze.
→ **20 Kombinationen.** Zusammen mit V1/V2 sind das 32 Versuche.

## Auswahl ohne Blick in die Prüfdaten
1. **Haupt-Kandidat:** die eine Kombination mit dem höchsten Ø R in der **Entwicklung 2021–2023** (Kosten wie oben, n ≥ 60). Nur sie wird gegen die Bestehensregeln geprüft.
2. **Je Coin (Punkt 4 des Auftrags):** je Coin die beste Kombination aus der Entwicklung (n ≥ 25), dann je Coin einmal auf 2024–2026 geprüft. Nur berichtet. Übernommen wird eine Coin-eigene Regel nur, wenn sie für diesen Coin die Bestehensregeln 2 (n ≥ 30) und 5 erfüllt **und** im Gesamt-Ergebnis besser ist als der Haupt-Kandidat.
3. Alle 20 Kombinationen werden vollständig berichtet, auch im Prüfzeitraum. Das dient nur der Transparenz, nicht der Auswahl.

## Bestehensregeln
Wie V1/V2: IS > 0; OOS n ≥ 30, Ø > 0, untere 95 %-Grenze > −0,10 R; ≥ 2 Trend-Regime positiv (n ≥ 20); ≥ 2 Coins positiv; Monte-Carlo-p95-Drawdown ≤ 25 % bei 1 % Risiko; Robustheit ±20 % ≥ 75 % positiv.

Besteht der Haupt-Kandidat, ersetzt er in der Paper-Phase den V2-Kandidaten **nicht**. Er läuft daneben als zweiter Test. Echtgeld gibt es erst nach bestandener Paper-Phase und Ozans ausdrücklicher Zustimmung.
