# Ergebnis Regime-Studie „Rückeroberung nach Liquiditätsgriff“ (16.12.2026)

Vorab-Registrierung: `docs/PRAEREGISTRIERUNG-REGIME-STUDIE-2026-12.md` (Commit `987186e`, vor dem Lauf). Rohdaten: `docs/REGIME-STUDIE-2026-12-ERGEBNIS.json`, `data/replay/studie-2026-12/`. Lauf: GitHub Actions 49887332330 (1 h 23 min). Regeln unverändert angewendet; keine Abweichungen.

## Entscheidung
| | Regel | Ergebnis |
|---|---|---|
| **H1** | Out-of-Sample ohne Hypothesen-Fenster: n ≥ 30, Ø > 0, untere Grenze > −0,10 R (0,6 % Kosten) | **nicht bestanden**: n = 46, Ø −0,23 ± 0,30 R |
| **H2** | ≥ 2 Trend-Regime mit n ≥ 20 und Ø > 0 | **nicht bestanden**: kein Regime positiv |
| **Folge** | | **Setup wird nicht übernommen.** |

## Kandidat: Rückeroberung nach Liquiditätsgriff, Short (BTC, ETH, SOL)
Netto bei 0,6 % Kosten, Ø R je Trade ± 95 %-Intervall:

| Zeitraum / Gruppe | n | Ø R | Trefferquote | Aussage |
|---|---|---|---|---|
| Entwicklung 2021–2023 | 41 | −0,38 ± 0,26 | 32 % | signifikant < 0 |
| Prüfung 2024–2026 (ohne Fenster) | 46 | −0,23 ± 0,30 | 33 % | nicht von 0 unterscheidbar |
| Bulle | 49 | −0,24 ± 0,28 | 31 % | nicht von 0 unterscheidbar |
| Bär | 18 | −0,29 ± 0,53 | 44 % | keine Aussage (n < 30) |
| Seitwärts | 16 | −0,50 ± 0,29 | 25 % | keine Aussage |
| Volatilität niedrig / mittel / hoch | 44 / 23 / 7 | −0,37 / −0,13 / +0,03 | | nur „niedrig“ aussagefähig: < 0 |
| Jahre 2021–2026 | 8–19 je Jahr | alle negativ | | je keine Aussage |

Brutto (vor Kosten) liegt die Prüfphase bei ±0,00 R. Der Paper-Gewinn vom Herbst (+0,21 R) stammte überwiegend von Altcoins in der Crash-Phase. Auf den drei Kernwerten gibt es im Hypothesen-Fenster nur einen einzigen Trade.

## Vergleich: die alte Strategie insgesamt
| Gruppe | Entwicklung | Prüfung | Bulle | Bär | Seitwärts |
|---|---|---|---|---|---|
| alle Setups, beide Richtungen | −0,26 (n 350) | **−0,22 (n 422)** | −0,25 | −0,21 | −0,22 |
| alle Long | −0,25 | −0,20 | −0,26 | −0,09 | −0,29 |
| alle Short | −0,27 | −0,23 | −0,24 | −0,33 | −0,16 |

Alle Werte in R netto bei 0,6 % Kosten. Bis auf wenige kleine Gruppen sind alle signifikant negativ. Einzige Gruppe mit positivem Punktwert und n ≥ 30 in der Prüfphase: „Ausbruch aus der Basis“ Long, +0,10 ± 0,27, nicht von 0 unterscheidbar. Sie war nicht vorab als Hypothese registriert und ist deshalb kein Kandidat.

## Was daraus folgt
1. **Die bisherige Setup-Engine hat auf BTC/ETH/SOL über sechs Jahre keinen Vorteil.** Sie verliert nach Kosten in jeder Marktphase, also nicht nur im Crash. Die Bestätigung kommt von zwei unabhängigen Seiten: Paper-Daten (Audit A1) und lange Historie.
2. **Eine neue Engine ist nötig, nicht nur ein besserer Filter.** Das bestätigt den Strategiewechsel. Die neue Engine (Schritt C/D) wird von Anfang an gegen diese Studie als Messlatte getestet: gleiche Daten, gleiche Kosten, gleiche Regeln.
3. **App:** Die Trade-Kalkulation schlägt keine höhere Risikostufe mehr vor, solange kein Setup einen vorab registrierten Langzeittest bestanden hat. Wählbar bleiben alle Stufen.
4. **Die Bewertung alle 4 Stunden** (statt alle 10 Minuten wie live) und Binance- statt Bybit-Kurse sind bekannte Grenzen. Für eine Strategie ohne Vorteil vor Kosten ändern sie das Bild nicht.

## Grenzen
Binance-Kurse statt Bybit-Kurse. Leihzins für Shorts fehlt (er würde Shorts weiter verschlechtern). Drei Coins. Regime-Gruppen teils unter n = 30.
