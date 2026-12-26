# Ergebnis V6: neue Bausteine für V3 (26.12.2026)

Vorab-Registrierung: `docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-V6-2026-12.md` (Commit `08fb20f4`, vor dem Lauf).
Rohdaten: `docs/KURZFRIST-ENGINE-V6-2026-12-ERGEBNIS.json`. Skript: `scripts/kurzfrist_v6.py`.

**Ergebnis: Kein Baustein erreicht die vorab gesetzte Schwelle. V3 bleibt unverändert.**

Entwicklungsdaten 2021–2023, 11 Coins, Futures-Kosten. V3 selbst: Ø +0,064 ± 0,088 R (n = 1.188).

| Baustein | n | Ø R | Differenz alle | BTC/ETH/SOL | 8 andere | übernommen |
|---|---|---|---|---|---|---|
| F1 Kaufdruck | 887 | +0,068 | +0,004 | −0,059 | +0,027 | nein |
| F2 Finanzierung | 862 | +0,084 | +0,020 | +0,066 | −0,007 | nein |
| F3 Gleichschritt mit BTC | 1.015 | +0,075 | +0,011 | −0,002 | +0,012 | nein |
| F4 größerer Ausbruch (5 Tage) | 1.004 | +0,033 | −0,031 | +0,035 | −0,057 | nein |
| F5 früher Zeitstopp (24 h) | 1.255 | +0,044 | −0,020 | −0,020 | −0,020 | nein |
| F6 Limit-Einstieg | 1.161 | +0,086 | +0,022 | +0,014 | +0,024 | nein |

- Alle Differenzen sind kleiner als die Unsicherheit. Sie können Zufall sein.
- **F6 (Limit-Einstieg)** hilft als Einziger in beiden Gruppen, liegt aber unter der Schwelle von +0,03 R. Der
  Effekt ist vor allem gesparte Gebühr. Er gilt nur auf einer Börse mit günstigerer Maker-Gebühr
  (Kraken-Futures), nicht bei Bybit EU. Das kann erst bei der Ausführung echt gemessen werden.
- **F5** verschlechtert das Ergebnis überall: Trades, die nach einem Tag im Minus sind, nicht vorzeitig schließen.
- Die Prüfdaten (2024–2026 und die 10 neuen Coins) wurden laut Registrierung **nicht** ausgewertet. Die 10 Coins
  bleiben damit unberührt für einen späteren Kandidaten.

**Folge:** Mehr Filter auf denselben Kursdaten bringen nichts Belegbares mehr. Entscheidend sind jetzt die echten
Test-Trades und die Handelskosten.
