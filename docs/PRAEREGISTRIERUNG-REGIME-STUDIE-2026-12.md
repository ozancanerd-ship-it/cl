# Vorab-Registrierung: Regime-Studie „Rückeroberung nach Liquiditätsgriff“ (16.12.2026)

Festgelegt und committet, **bevor** ein Ergebnis auf der langen Historie existiert. Nach dem Lauf werden diese Regeln nicht geändert. Abweichungen werden als solche dokumentiert.

## Anlass
Audit A1: Auf 1.269 Paper-Trades (Sep.–Dez. 2026) ist „Rückeroberung nach Liquiditätsgriff“ als Coin-Short die einzige Gruppe, die nach Kosten positiv ist: +0,21 R bei 0,6 % Kosten, n = 156. Der Effekt entstand fast ganz in der Crash-Phase ab Ende Oktober und wurde **nachträglich** aus vielen Schnitten ausgewählt. Er ist eine Hypothese, kein Befund.

## Hypothesen
- **H1 (Haupthypothese):** „Rückeroberung nach Liquiditätsgriff“ Short auf BTC, ETH, SOL hat **außerhalb** des Zeitraums, aus dem die Hypothese stammt, einen positiven Erwartungswert nach Kosten.
- **H2:** Der Effekt besteht nicht nur im Bärenmarkt, sondern mindestens in einem weiteren Trend-Regime.
- **Vergleich, keine Hypothese:** dasselbe Setup Long; „Ausbruch aus der Basis“ Long und Short; alle Setups zusammen (= alte Strategie).

## Daten und Verfahren
- Kerzen: Binance-Spot-Archiv (`scripts/hole_binance_npz.py`), BTCUSDT, ETHUSDT, SOLUSDT, 5m/15m/1h/4h/1d, 2020-09 bis 2026-11.
- Signale: der **unveränderte** Live-Scanner und die Live-Wachliste über `scripts/signal_replay.py` (Phase A–B), Bewertung alle 4 Stunden, nur Kerzen, die zum Zeitpunkt geschlossen waren (kein Blick in die Zukunft).
- Auswertungszeitraum der Signale: 2021-01-01 bis 2026-11-30 (davor Vorlauf für die Indikatoren).
- Ergebnis je Trade in R nach dem Plan der Wachliste (Drittel an jedem Ziel, Schutz-Stop) — dieselbe Rechnung wie die Bilanz (`scanner.performance.aus_wachliste`, `r_drittel`).
- Kosten: abgezogen als Kosten-% / Stopabstand-%. **Hauptannahme 0,6 % hin und zurück** (Bybit EU 0,25 % je Seite + Slippage), Nebenannahme 0,3 %.

## Zeiträume
- **Entwicklung (In-Sample):** 2021-01-01 bis 2023-12-31.
- **Prüfung (Out-of-Sample):** 2024-01-01 bis 2026-11-30.
- **Hypothesen-Fenster:** 2026-09-05 bis 2026-12-16. Hieraus stammt die Hypothese. Für H1 zählt die Prüfung **ohne** dieses Fenster; mit Fenster wird nur zusätzlich berichtet.
- **Walk-Forward:** Ergebnis je Kalenderjahr 2021–2026 einzeln.

## Regime-Definition (nur Daten bis zum Vortag des Signals)
- **Trend (Bitcoin, Tageskerzen):** SMA200 der Schlusskurse, Steigung = SMA200 heute / SMA200 vor 20 Tagen − 1.
  - Bulle: Schluss > SMA200 **und** Steigung > 0
  - Bär: Schluss < SMA200 **und** Steigung < 0
  - Seitwärts: alles andere
- **Volatilität (Bitcoin):** 30-Tage-Standardabweichung der täglichen Log-Renditen, annualisiert. Einteilung in niedrig / mittel / hoch über Terzile der **bis dahin** beobachteten Werte (expandierendes Fenster, ab 365 Tagen Vorlauf).
- **Eigener Trend des Coins:** dieselbe SMA200-Regel auf den Coin selbst — nur berichtet, nicht für H1/H2 verwendet.

## Kennzahlen je Gruppe
n, Summe R, Ø R, 95 %-Intervall (Normalnäherung), Trefferquote, Profitfaktor, größter Verlust in Folge (in R), maximaler Drawdown der R-Kurve. Gruppen mit n < 30: **keine Aussage**.

## Entscheidungsregeln (fest)
- **H1 bestanden**, wenn im Out-of-Sample ohne Hypothesen-Fenster: n ≥ 30, Ø R nach 0,6 % Kosten > 0 **und** die untere Grenze des 95 %-Intervalls > −0,10 R.
- **H2 bestanden**, wenn Ø R nach 0,6 % Kosten in **mindestens zwei** Trend-Regimen (je n ≥ 20) über den Gesamtzeitraum ohne Hypothesen-Fenster > 0 ist.
- **Folge:**
  - H1 und H2 bestanden → Setup geht als Kandidat in die neue Engine und in die Paper-Phase (nicht in Echtgeld).
  - Nur H1 → Kandidat nur mit Regime-Filter (Bär), ausdrücklich so gekennzeichnet.
  - H1 nicht bestanden → Setup wird nicht übernommen.
- **Mehrfachtests:** In dieser Studie werden 2 Hypothesen geprüft und 6 Vergleichsgruppen berichtet. Die Vergleichsgruppen dienen nur dem Vergleich und erzeugen keine neuen Kandidaten ohne eigene Vorab-Registrierung.

## Bekannte Grenzen
- Binance-Kurse statt Bybit-Kurse.
- Shorts sind bei Bybit EU nur über Spot-Margin möglich; Leihzins und Verfügbarkeit fehlen in der Rechnung (der Leihzins wird nach der Bybit-Anbindung nachgetragen).
- Bewertung alle 4 Stunden statt alle 10 Minuten wie live.
- Drei Coins, sechs Jahre: die Zahl der Trades pro Regime kann klein bleiben. Dann lautet das Ergebnis „keine Aussage“, nicht „bestanden“.
