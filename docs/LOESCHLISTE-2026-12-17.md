# Löschliste 17.12.2026 — zur gezielten Freigabe

Nichts davon ist gelöscht. Jede Gruppe (A1–A5) kann einzeln freigegeben werden. Sie wird dann als eigener Commit gelöscht.

**Wie geprüft wurde**
1. Import-Graph ab allen Workflows. Kein Modul aus Gruppe A wird vom laufenden Betrieb erreicht.
2. Textsuche nach jedem Modulnamen in `src`, `scripts`, `tests`, `.github`, `site` und `worker`.
3. **Probelauf:** Alle Gruppen A1–A5 wurden in einer Kopie des Repos gelöscht, in zwei gemischten Testdateien nur die betroffenen Tests entfernt. Ergebnis: alle 1.930 verbleibenden Tests (Unit + Integration) grün. Jedes Paket unter `src/trading_agent` ist importierbar. Alle Importe der Workflow-Skripte lösen sich auf.
4. Probelauf-Umfang: 35 Dateien, 6.576 Zeilen.

**Rückfall:** Ausgangsstand ist Commit `2594420` (main, 17.12.2026, 06:32 UTC). Jede Gruppe kommt als eigener Commit; `git revert <commit>` stellt genau diese Gruppe wieder her, ohne den Rest anzufassen. Einen Git-Tag konnte ich nicht anlegen (Push von Tags wird aus meiner Umgebung abgelehnt). Der Commit-Hash erfüllt denselben Zweck.

## Gruppe A — löschbar

### A1 · Leere Gerüste (ca. 90 Zeilen)
| Modul | Was drin ist | Nutzer | Ersetzt? | Risiko |
|---|---|---|---|---|
| `ai/` (contract, reasoning, advisor) | leere Platzhalter, 13 Zeilen | keine | — | keins |
| `scanner/signal_engine.py` | Platzhalter, 24 Zeilen | keine | Signale kommen aus `scanner` + `kurzfrist` | keins |
| `runtime/scheduler.py`, `runtime/drivers/live_driver.py` | Platzhalter/Gerüst | keine | Takt läuft über GitHub-Taktgeber | keins |
| `investment/engine.py` | Platzhalter, 4 Zeilen | keine | — | keins |

### A2 · Gold-Day-Trading (verworfen)
| Modul | Was drin ist | Nutzer | Ersetzt? | Risiko |
|---|---|---|---|---|
| `strategy/setups/daytrade_ausbruch.py` | Gold-Ausbruch im Tageshandel | nur die Skripte unten + 2 eigene Tests | ja: Gold ist nicht mehr im aktiven Universum; Workflow-Schritte am 16.12. entfernt, Reiter ausgeblendet | gering |
| `scripts/daytrade_alarme.py`, `daytrade_tor_pruefung.py`, `daytrade_studie.py`, `stundenprofil_studie.py` | Alarme/Studien dazu | nur untereinander | ja | gering |
| Tests `test_daytrade_chart.py`, `test_daytrade_alarme.py` | — | — | — | — |

Hinweis: In der App liegt noch der ausgeblendete Reiter „Day-Trading“. Er liest eine Datei, die nicht mehr erzeugt wird, und zeigt dann nichts an. Diesen Reiter würde ich danach als eigenen Schritt aus der App nehmen.

### A3 · Gold-/FX-Anbindungen (Gold/FX nicht mehr aktiv)
| Modul | Was drin ist | Nutzer | Ersetzt? | Risiko |
|---|---|---|---|---|
| `data/providers/ctrader.py` (642) + Skripte `ctrader_link`, `ctrader_account_test`, `gold_fx_readonly_test`, Test `test_ctrader.py` | Pepperstone/cTrader-Anbindung, nie eingerichtet | keine im Betrieb | nicht ersetzt, aber nicht mehr gebraucht | gering; käme Gold/FX zurück, holt `git revert` sie wieder |
| `data/providers/dukascopy.py` + `scripts/ingest_dukascopy.py` + 5 Tests in `test_gold_fx_providers.py` | Gold-/FX-Tickhistorie | keine im Betrieb | Krypto-Historie kommt aus dem Binance-Archiv | gering; die Yahoo-Tests in derselben Datei bleiben |
| `data/providers/mt5.py` + 1 Test in `test_live_adapters.py` | MetaTrader-5-Platzhalter | keine | — | keins |

### A4 · Altes Backtest-/Paper-Gerüst (Stufe 2a/2b)
| Modul | Was drin ist | Nutzer | Ersetzt? | Risiko |
|---|---|---|---|---|
| `engine/reference_backtest.py`, `runtime/drivers/backtest_driver.py` | alter Referenz-Backtest | nur eigener Integrationstest | **ja**: `kurzfrist/engine.py` (`simuliere`) mit Bybit-/Futures-Kosten, Stop-vor-Ziel, Leihzinsen | gering |
| `execution/simulation.py`, `execution/brokers/paper.py`, `execution/router.py` | alter Paper-Broker, Kosten-/Margin-Modell, Sperre für Live-Orders | nur untereinander + Tests | **ja**: Paper läuft über `kurzfrist/paper.py`; echte Ausführung kommt in den Cloudflare-Worker (nur nach Bestätigung) | mittel: die Sperre `LiveOrderBlocked` fällt mit weg. Sie schützt heute nichts, weil der Router nirgends benutzt wird. Der Worker bekommt eine eigene Sperre. |
| Tests `test_execution.py`, `integration/test_backtest_2a.py`, `integration/test_paper_live_2b.py` | — | — | — | — |

`execution/brokers/base.py` bleibt (Schnittstellen, die die Konto-Adapter-Tests nutzen).

### A5 · Aktien-Kapitalmaßnahmen
| Modul | Was drin ist | Nutzer | Ersetzt? | Risiko |
|---|---|---|---|---|
| `refdata/corporate_actions.py` + Test | Split-/Dividendenanpassung für Aktien-Backtests | keine | Aktien werden nur beobachtet, nicht gebacktestet | gering |

## Gruppe B — jetzt NICHT löschen, später entscheiden

| Modul | Warum nicht jetzt |
|---|---|
| `agents/` (7 Rollen, Runner; 310 Zeilen, nur Tests) | Die Bot-Architektur ist offen. Du wolltest mehrere Analyse-Rollen, wenn sie messbaren Nutzen haben. Entscheidung, sobald die Kurzfrist-Engine Rollen bekommt. |
| `investment/stock_analysis.py`, `analysis/fundamentals.py`, `earnings.py`, `breadth.py`, `data/providers/sec_edgar.py` | Könnten **Warnungen für gehaltene Aktien** liefern (z. B. Quartalszahlen stehen an), ohne Kaufsignal. Passt zu „ganzes Portfolio beobachten“. |
| `scripts/portfolio_hub.py`, `cockpit.py`, `build_dashboard.py`, `chart/annotations.py` | `portfolio_hub` führt Konten zusammen (Bybit, Kraken, Binance) — genau das brauchen wir für das Gesamtvermögen. Das alte lokale Dashboard daneben kann weg, sobald `portfolio_hub` in die App übernommen ist. |
| `config/loader.py`, `data/registry.py`, `data/router.py` | Kette ohne Betrieb, aber mit Datenpipeline-Tests verwoben; erst nach genauerer Prüfung. |

## Gruppe C — behalten (nicht auf der Löschliste)

| Modul | Grund |
|---|---|
| `data/providers/bybit_account.py` | Wird im CI als **Referenz für die Worker-Signatur** benutzt (`tests-js.yml`). Löschen würde die Sicherheitsprüfung des Workers brechen. Außerdem von `portfolio_hub` genutzt. |
| `data/providers/kraken_account.py`, `binance_account.py` | Gesamtportfolio. |
| `execution/brokers/base.py`, `utils/tracing.py` | Von Tests produktiver Module benutzt. |
| `research/*`, `engine/backtest.py`, `data/providers/binance_vision.py` | Forschungswerkzeuge. |
