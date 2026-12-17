# Audit A2 — Module und Reiter (17.12.2026)

Methode: Import-Graph per `ast` ab allen Einstiegspunkten der Workflows (28 Pakete, 20 Skripte + `trading_agent.kurzfrist.paper`). „Genutzt" = vom Produktivbetrieb erreicht. Nicht erreicht heißt nicht automatisch wertlos: Forschungsskripte laufen von Hand.

Quellcode `src/`: 53559 Zeilen, davon im Betrieb erreicht 41656 (77 %).

| Paket | Zeilen | im Betrieb |
|---|---:|---:|
| strategy | 13117 | 12627 |
| scanner | 9757 | 9353 |
| data | 8773 | 3888 |
| portfolio_intel | 4137 | 3970 |
| analysis | 3504 | 2674 |
| engine | 1932 | 722 |
| runtime | 1923 | 1809 |
| core | 1595 | 1591 |
| refdata | 1268 | 470 |
| ops | 1205 | 1007 |
| research | 954 | 0 |
| execution | 716 | 0 |
| governance | 631 | 631 |
| kurzfrist | 617 | 617 |
| risk | 492 | 492 |
| investment | 357 | 0 |
| journal | 330 | 322 |
| safety | 321 | 313 |
| agents | 310 | 0 |
| state | 290 | 290 |
| net | 242 | 242 |
| chart | 218 | 0 |
| security | 214 | 214 |
| config | 172 | 0 |
| portfolio | 171 | 171 |
| api | 161 | 161 |
| utils | 139 | 92 |
| ai | 13 | 0 |

## Urteil je Bereich

**Behalten (trägt den Betrieb):** strategy, scanner, portfolio_intel, governance, kurzfrist, risk, state, net, security, api, portfolio, core, journal, safety, ops (Benachrichtigung). Inhaltlich gilt weiter Audit A1: das alte Setup-System ist nach Kosten negativ; es bleibt nur als Beobachtung/Warnung, aktive Signale kommen nur für BTC/ETH/SOL.

**Behalten, aber nur Forschung (nicht im Betrieb):** research/* (Validierung, Robustheit, Kosten), engine.backtest, data.providers.binance_vision, strategy.cost_profiles.

**Verbessern:** data.providers.kraken_account / binance_account (Gesamtvermögen — Ozan will alle Konten sehen; laufen heute nicht automatisch), analysis.macro / news (nur Kontext, nie Signal).

**Löschen-Kandidaten (nicht im Betrieb, Strategie verworfen oder Ersatz vorhanden):**
- strategy.setups.daytrade_ausbruch (Gold-Day-Trading verworfen, Reiter ausgeblendet)
- data.providers.bybit_account (GitHub erreicht Bybit EU nicht, 403; ersetzt durch Cloudflare-Worker)
- data.providers.ctrader, mt5, dukascopy (Gold/FX nicht mehr im aktiven Universum)
- investment.stock_analysis, analysis.fundamentals/earnings/breadth (langfristige Aktienanalyse — nicht mehr Strategie; Aktien nur Beobachtung)
- agents/* und ai/* (Rollen-Gerüst/Stubs, nur Tests)
- execution/* (alter Paper-Broker; Ausführung kommt in den Worker)
- runtime.drivers, runtime.scheduler, scanner.signal_engine, chart.annotations, config.loader, engine.reference_backtest, utils.tracing, refdata.corporate_actions
Gelöscht wird erst nach Ozans Bestätigung bzw. wenn der Ersatz läuft (Regel aus dem Umsetzungsplan). Alles bleibt über Git wiederherstellbar.

## Reiter der App

| Reiter | Urteil |
|---|---|
| Markt | behalten — Fokus BTC/ETH/SOL + „nur Beobachtung" für gehaltene Werte |
| Chart | behalten |
| Analyse | behalten, später auf Kurzfrist-Engine umstellen |
| Portfolio/Depot | behalten — neu: Bybit-Konto (nur lesen) |
| Sync | behalten, bis Konten automatisch kommen |
| **Plan** | **ausgeblendet (17.12.)** — Big Plan = langfristige Momentum-Regel |
| Alarme | behalten — Paper-TEST-Karten v2/v3 |
| News | behalten, nur Kontext |
| Bilanz | behalten, umstellen auf Kurzfrist-Paper |
| Chat | behalten (lokal, kostenlos) |
| System | behalten |
| Day-Trading | ausgeblendet (16.12.) |
| Lernen | behalten |

## Umgesetzt am 17.12.

- Big Plan verschickt keine Kauf-/Verkauf-Mails und keinen Wochenstand mehr; er wird nur noch berechnet (Datenspur). Grund: Ozan, 16.12. — kein langfristiges System, aktive Signale nur BTC/ETH/SOL.
- Reiter Plan ausgeblendet, „Big Plan"-Zeile in den Coin-Karten entfernt, Chat-Antwort angepasst.
- Test `test_big_plan_wird_nicht_mehr_verschickt`.
