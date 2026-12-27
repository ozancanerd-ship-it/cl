# Freigabekriterien für den ersten echten Trade

Festgelegt am 24.12.2026 bei 2 abgeschlossenen Paper-Trades, also bevor das Ergebnis bekannt ist. Vorschlag von Claude; Ozan kann die Werte ändern, aber nicht nachträglich, um ein schlechtes Ergebnis passend zu machen. Jede Änderung wird hier mit Datum notiert.

Geprüft wird Kandidat **V3 (B4-X2)**, mit den Kosten der Plattform, für die Ozan sich entscheidet (bis dahin Bybit EU: 0,25 % + 0,05 % je Seite).

| Nr. | Kriterium | Grenze |
|---|---|---|
| 1 | Abgeschlossene Paper-Trades auf neuen Daten | mindestens 30 |
| 2 | Schnitt je Trade nach Kosten | über 0 R |
| 3 | Profitfaktor nach Kosten | mindestens 1,2 |
| 4 | Größter Rückgang | höchstens 15 R (bei 0,5 % Risiko rund 7,5 % vom Konto) |
| 5 | Verbindung zur Plattform geprüft, Schlüssel ohne Auszahlungsrecht | ja |
| 6 | Vollständige Testnetz-Trades ohne Ausführungsfehler | mindestens 10 |
| 7 | Plattform entschieden | durch Ozan |
| 8 | Ausdrückliche Freigabe | durch Ozan |

**Was das bedeutet und was nicht.** 30 Trades beweisen keinen Vorteil. Bei der Streuung dieser Strategie (rund 1,8 R je Trade, gerechnet aus dem V5-Prüfzeitraum: ±0,188 R bei 360 Trades) liegt die Unsicherheit des Schnitts dann noch bei etwa ±0,65 R. Die Kriterien verhindern einen Start mit einer Strategie, die sichtbar nicht trägt; sie garantieren keinen Gewinn. Deshalb beginnt Echtgeld mit 0,5 % Risiko je Trade.

**Nichts schaltet sich selbst frei.** Sind 1–6 erfüllt, zeigt die App das an. Handeln ist erst nach 7 und 8 möglich und braucht zusätzlich eine Codeänderung: Der Ausführungsteil (`worker/src/handel.js`) kennt nur Testserver.

## Änderungen

**27.12.2026, bei 2 abgeschlossenen Paper-Trades (beide im Minus):**
- **Kosten:** Plattform ist Kraken-Futures (Ozan folgte der Empfehlung vom 27.12.). Die Kriterien 2 bis 4 rechnen deshalb mit 0,10 % je Seite und 0,03 % Finanzierung je Tag, wie oben vorgesehen. Die beiden Trades stehen damit bei −2,09 R statt −2,23 R.
- **Kriterium 6:** Für Kraken-Futures gibt es aus Deutschland keine nutzbare Testbörse. Gezählt werden stattdessen 10 fehlerfreie Probeläufe nach echtem Signal (echtes Orderbuch, keine Order). Das ist schwächer: Ob Kraken die Orders dieses Kontos annimmt, zeigt erst ein kleinster echter Trade nach Kriterium 8.
- Das Sofort-Signal (V8 S1) wird getrennt gezählt und erfüllt die Kriterien von V3 nicht mit.

**28.12.2026, weiterhin 2 abgeschlossene Paper-Trades:**
- Der Ausführungsteil für echtes Geld ist gebaut (`worker/src/echt.js`, eigener Worker), aber nicht ausgeliefert und nicht verbunden. Statt einer Codeänderung sperrt jetzt ein Schalter bei Cloudflare, den nur Ozan umstellt: `ECHTGELD` = NEIN (Vorgabe), TEST (nur Technik-Test bis 8 $) oder JA (auch Signale). Dazu kommen eine Bestätigung je Order und höchstens 10 $ je Order.
- Die Grenzen 1 bis 4 sind unverändert und nicht erfüllt. Der Technik-Test prüft nur, ob Kraken die Orders annimmt, und zählt nicht für die Strategie.
- Mindestgröße bei Kraken korrigiert: Vorher galt die 5-$-Grenze von Bybit, dadurch wären kleine Orders im Probelauf abgelehnt worden.
