# Einrichtung Testnetz-Worker (nur Spielgeld)

Erst dran, wenn der Lese-Worker läuft (`EINRICHTUNG-CLOUDFLARE-WORKER.md`). Dieser zweite Worker führt freigegebene Test-Trades aus. Er kennt nur Bybits Testserver und kann kein echtes Geld bewegen.

**Stand 25.12.2026:** Nur gegen eine nachgebaute Börse getestet, noch nie gegen Bybit. Bedienung in der App: Reiter Alarme, „Trades auf Bybits Testserver“.

1. **Testschlüssel:** Auf testnet.bybit.com ein eigenes Testkonto anlegen, dort Testguthaben holen und einen Schlüssel „System-generated“ mit Spot-Handel erstellen. Keine Auszahlungsrechte. **Nie den Schlüssel deines echten Bybit-Kontos verwenden.** Ob ein Konto aus der EU hier zugelassen wird, ist offen und zeigt sich beim Anlegen.
2. **Worker:** Cloudflare → Workers & Pages → Create → Name `trading-bybit-test`. Inhalt von `worker/dist/worker-test.js` einfügen, Deploy.
3. **Datenbank:** Storage & Databases → D1 → Create, Name `trading-test`. Im Worker unter Settings → Bindings → D1 mit dem Namen `DB` verbinden.
4. **Variablen:** `HANDEL_MODUS` = `testnet`, `KAPITAL_USD` = `330`.
5. **Secrets:** `TEST_API_KEY`, `TEST_API_SECRET` und `HANDEL_TOKEN`. Das Token erzeugst du in der App (Alarme → Trades auf Bybits Testserver → „Token erzeugen“); es ist ein eigenes, nicht das des Lese-Workers.
6. **Zeitplan:** Settings → Triggers → Cron `* * * * *`.
7. **Protokolle aus:** Settings → Observability.

Bleibt ein Einstieg ungeklärt, sperrt der Worker neue Freigaben, bis jemand an der Börse nachgesehen hat. Das ist Absicht. Danach in der App „An der Börse geprüft, Sperre lösen“ antippen.

## Kraken-Demo (ab 26.12.2026 der empfohlene Weg)
Gründe: Anmeldung mit einem Klick, echte Futures (Short ohne Leihe, Ausstiege „nur verkleinern“) und dieselbe
Schnittstelle wie Krakens echte Futures-Börse, deren Gebühr mit 0,05 % ein Fünftel von Bybit EU beträgt.
Ordner `worker/einrichten/kraken-demo`, Übersetzung in `worker/src/kraken.js`, Ablauflogik unverändert aus `handel.js`.
Getestet gegen eine nachgebaute Demo (`worker/test/kraken.test.mjs`), noch nicht gegen die echte: Sie antwortet der
Arbeitsumgebung mit 403. Ob Cloudflare durchkommt, zeigt der erste Probe-Trade.

## Stand 27.12.2026: Bybit-EU-Demo statt Kraken-Demo
`demo-futures.kraken.com` leitet aus Deutschland auf eine Werbeseite um; eine Hilfeseite von Kraken nennt die Demo
abgeschaltet und nur noch auf Anfrage verfügbar. Der Ordner `kraken-demo` bleibt im Repo, ist aber nicht nutzbar.
Neuer Weg: Demo-Modus im bestehenden Bybit-EU-Konto (`https://api-demo.bybit.eu`, nur Spot, USDC-Paare), Ordner
`worker/einrichten/bybit-demo`. `wallet-balance` antwortet dort laut Dritten mit 404; der Bestand wird dann aus den
Ausführungen gerechnet. Ob Stop-Orders im Demo-Modus gehen, zeigt erst der erste Probe-Trade.
