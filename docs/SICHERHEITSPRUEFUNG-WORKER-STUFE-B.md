# Sicherheitsprüfung Bybit-Worker, Stufe B (nur lesen) — 16.12.2026

Geprüfter Stand: `worker/src/bybit.js`, `worker/src/index.js`, `worker/wrangler.toml`, Einzeldatei `worker/dist/worker.js` (erzeugt von `scripts/worker_bundle.py`, Prüfsumme steht in der ersten Zeile). Tests: `worker/test/bybit.test.mjs` (5), `worker/test/index.test.mjs` (8), laufen bei jedem Push (Workflow „JS-Tests“), dazu eine Prüfung, dass die Einzeldatei zum Quellcode passt.

**Art der Prüfung:** Durchsicht des Codes durch Claude plus automatische Tests. Das ist **keine unabhängige Prüfung** durch Dritte. Vor Stufe F (Handeln) wird die Prüfung neu gemacht, dann auch durch eine zweite, getrennte Instanz.

## Was der Worker darf
| Endpunkt | Wer | Was passiert |
|---|---|---|
| `GET /pruefung` | jeder | ruft `https://api.bybit.eu/v5/market/time` **ohne** Schlüssel auf und meldet den HTTP-Status. Kein Schlüssel, keine Kontodaten. |
| `GET /konto` | nur mit App-Token | liest Konto, Gebührenrate, offene Orders, Ausführungen, Margin-Status — nur, wenn der Bybit-Schlüssel rein lesend ist |
| alles andere | — | 404 bzw. 405 (nur GET) |

## Prüfpunkte
| # | Prüfpunkt | Ergebnis | Beleg |
|---|---|---|---|
| 1 | Keine Order möglich | ✅ Nur GET-Aufrufe an Bybit; eine feste Liste erlaubter Lese-Pfade, `/v5/order/create` u. a. stehen nicht darin und werden vor dem Signieren abgewiesen | `bybit.js` `ERLAUBT`; Test „Order-Pfade sind gesperrt“ |
| 2 | Nur Lese-Schlüssel wird benutzt | ✅ Vor allen anderen Abfragen wird `/v5/user/query-api` gelesen. Bei `readOnly ≠ 1` oder Auszahlungsrecht: Abbruch, keine Kontodaten | `pruefeLeseSchluessel`; Test „Konto mit Handels-Schlüssel liefert keine Daten“ |
| 3 | Bybit-Schlüssel verlässt den Worker nie | ✅ Nur als Cloudflare-Secret (`env`); wird nur zum Signieren benutzt, nie in Antworten oder URLs | Tests „/pruefung … gibt keinen Schlüssel preis“, „Antwort enthält nie den Schlüssel, auch nicht im Fehlerfall“ |
| 4 | Signatur korrekt | ✅ identisch zur bestehenden Python-Implementierung | Test „Signatur stimmt mit der Python-Implementierung überein“ |
| 5 | Zugriff nur mit App-Token | ✅ Bearer-Token, zeitkonstanter Vergleich; fehlt `APP_TOKEN` im Worker, ist alles gesperrt | Tests 401 ohne/mit falschem Token, ohne gesetztes Token |
| 6 | Token nicht erratbar | ✅ wenn 32 Byte Zufall (64 Hex-Zeichen) — Brute Force ist praktisch unmöglich. Die App erzeugt das Token auf dem Gerät | Einrichtungsanleitung Schritt 5 |
| 7 | Nur GET | ✅ POST/PUT/DELETE → 405 | Test „nur GET“ |
| 8 | Browser-Zugriff nur von der App | ✅ CORS nur `https://ozancanerd-ship-it.github.io`. (CORS schützt nur gegen fremde Webseiten; gegen direkte Aufrufe schützt das Token) | Test „CORS nur für die App-Adresse“ |
| 9 | Keine Zwischenspeicherung | ✅ `Cache-Control: no-store` | Test |
| 10 | Keine Protokolle | ✅ kein `console.log`; Cloudflare-Beobachtung in `wrangler.toml` aus. **Im Dashboard prüfen:** Settings → Observability → Logs aus | `wrangler.toml` |
| 11 | Keine fremden Abhängigkeiten | ✅ kein npm-Paket, nur Web-Standard (fetch, WebCrypto) | Quellcode |
| 12 | Fehler verraten nichts | ✅ Fehlertexte enthalten Pfad, HTTP-Status oder Bybits Fehlermeldung, nie Schlüssel oder Signatur | Test Punkt 3 |
| 13 | Einzeldatei = getesteter Code | ✅ CI baut die Einzeldatei neu und bricht ab, wenn sie abweicht | Workflow „JS-Tests“ |

## Restrisiken (bewusst, für Stufe B vertretbar)
1. **Keine IP-Bindung möglich.** Cloudflare hat keine feste Ausgangs-IP. Folge: Der Bybit-Schlüssel läuft nach 90 Tagen ab. Gelangt er trotzdem nach außen, kann man mit ihm nur lesen.
2. **Token auf dem Handy.** Das App-Token liegt im Speicher der App (wie heute schon der GitHub-Zugang für den Depot-Abgleich). Wer das Handy oder die App-Seite kompromittiert, kann den Kontostand lesen, aber nicht handeln.
3. **`/pruefung` ist öffentlich.** Jeder kann damit einen Zeit-Abruf bei Bybit auslösen. Das verrät nichts. Bei Missbrauch greift das Gratis-Tageslimit von 100.000 Anfragen; der Worker steht dann bis Mitternacht UTC still.
4. **Erreichbarkeit ungeklärt.** Ob Bybit EU Anfragen aus Cloudflare annimmt, zeigt erst `/pruefung` im echten Konto. Die Antwort meldet auch das Rechenzentrum (`ort`) und das Land.

## Was in Stufe B ausdrücklich NICHT geht
Orders setzen, ändern oder löschen; Auszahlungen; Übertragungen; Hebel ändern; Margin ein- oder ausschalten. Für Stufe F (Handeln nach Freigabe) gibt es einen eigenen Schlüssel, eine eigene Prüfung und Ozans ausdrückliche Zustimmung.
