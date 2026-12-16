# Vorab-Registrierung: V4 — unabhängige Prüfung zweier Hypothesen (17.12.2026, 00:20)

Festgelegt **vor** dem Lauf und bevor eine einzige Kerze der Prüf-Coins angesehen wurde.

## Herkunft der Hypothesen
Aus den V3-Prüfdaten (BTC/ETH/SOL 2024–2026), also nachträglich gefunden (siehe `docs/KURZFRIST-ENGINE-V3-2026-12-ERGEBNIS.md`):
- **H-A (nur Long):** B4-X2 Long +0,20 R, Short −0,15 R.
- **H-B (keine hohe Volatilität):** B4-X2 bei hoher Bitcoin-Volatilität −0,47 R, sonst positiv.

Auf denselben Daten kann man sie nicht ehrlich prüfen. Deshalb kommt ein **unabhängiger Datensatz**.

## Prüf-Datensatz
Acht liquide Coins, die in keinem bisherigen Test vorkamen: **XRP, BNB, ADA, DOGE, LINK, AVAX, LTC, DOT** (Binance USDT-Spot, Signale 2021-01 bis 2026-11). Sie dienen **nur als Prüfstein**. Gehandelt werden weiterhin ausschließlich Bitcoin, Ethereum und Solana.

## Regel V4 (eine einzige, keine Auswahl)
B4-X2 aus V3 unverändert, mit zwei Änderungen:
1. **Nur Long** (Short-Signale werden nicht erzeugt).
2. **Kein Einstieg bei hoher Bitcoin-Volatilität.** Das Regime ist dasselbe wie in der Regime-Studie: 30-Tage-Volatilität, Terzile ohne Blick nach vorn. Trades, deren Einstieg in „hoch“ fällt, entfallen. Vereinfachung: Ein entfallener Trade blockiert den Coin nicht.

Kosten wie V3: 0,25 % je Seite + 0,05 % Slippage (Bybit EU).

## Bestehensregeln (auf den 8 Prüf-Coins, ganzer Zeitraum)
1. n ≥ 100, Ø R > 0, untere 95 %-Grenze > −0,05 R.
2. Mindestens 5 von 8 Coins mit Ø R > 0.
3. Zum Vergleich wird B4-X2 ohne die beiden Änderungen auf denselben Coins berichtet. V4 muss besser sein.

## Folge
- **Bestanden:** V4 auf BTC/ETH/SOL kommt als **dritter Paper-Kandidat** dazu. Echtgeld gibt es auch dann nicht; das entscheidet die Paper-Phase.
- **Nicht bestanden:** Die Hypothesen werden verworfen. Sie gelten als Zufallsmuster der Prüfdaten.
