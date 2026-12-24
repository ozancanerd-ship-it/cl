# Einrichtung Cloudflare-Worker (Stufe B, nur lesen)

Reihenfolge wie von Ozan festgelegt: **erst Verbindungstest, dann Sicherheitsprüfung ansehen, erst danach Schlüssel.** Schritte 1–4 brauchen keinen Schlüssel.

## 1. Konto
cloudflare.com → kostenloses Konto anlegen (macht Ozan selbst).

## 2. Worker anlegen (ohne Schlüssel)
1. Im Dashboard links **Workers & Pages** → **Create** → **Create Worker**.
2. Name: `trading-bybit` → **Deploy** (es wird erst ein „Hello World“ angelegt).
3. **Edit code** → den ganzen Inhalt löschen → den Inhalt von `worker/dist/worker.js` aus dem Repo einfügen (Link: `https://github.com/ozancanerd-ship-it/cl/blob/main/worker/dist/worker.js`, dort „Raw“ → alles kopieren) → **Deploy**.
4. Die erste Zeile der Datei nennt eine Prüfsumme. Sie muss mit der Datei im Repo übereinstimmen.

## 3. Protokolle aus
Worker → **Settings** → **Observability** → Logs **aus**.

## 4. Verbindungstest
Im Handy-Browser öffnen: `https://trading-bybit.<dein-name>.workers.dev/pruefung`

- Erwartet bei Erfolg: `{"bybit_eu":200,"ok":true,"ort":"FRA",…}` (oder ein anderes europäisches Rechenzentrum).
- `"bybit_eu":403` heißt: Bybit EU sperrt diesen Weg. Dann **keinen Schlüssel eintragen**. Wir suchen einen anderen Weg.

Ergebnis an Claude schicken (Text oder Screenshot). Es enthält keine Geheimnisse.

## 5. Erst nach erfolgreichem Test und gelesener Sicherheitsprüfung
1. **App-Token:** In der App im Reiter **Depot**, Kasten „Bybit EU · Konto (nur lesen)“: erst „Worker-Adresse eintragen“, dann „App-Token erzeugen“. Das Token entsteht auf dem Handy (32 Byte Zufall) und wird nur einmal angezeigt. Im Worker unter **Settings → Variables and Secrets → Add** als Typ **Secret** mit Namen `APP_TOKEN` eintragen.
2. **Bybit-Lese-Schlüssel:** bybit.eu → API → **Create New Key** → „System-generated“ → Verwendung **API Transaction** (nicht „Connect to Third-Party Applications“) → Rechte **Read-Only**, keine Auszahlung. Im Worker als **Secret** eintragen: `BYBIT_API_KEY` und `BYBIT_API_SECRET`.
   Der Schlüssel lässt sich nur auf der Webseite anlegen, nicht in der Bybit-App, und braucht Google Authenticator.
3. Nie in den Chat, nie in GitHub.

## 6. Prüfen
Die App zeigt danach unter Portfolio das Bybit-Konto: Kontostand, Coins, offene Orders, Gebührenrate und die Resttage des Schlüssels. Bei einem Schlüssel mit Handels- oder Auszahlungsrecht zeigt sie statt Daten eine Warnung.

## Danach in der App

„Verbindung zu Bybit prüfen“ ruft `/pruefung` auf (ohne Schlüssel). „Konto laden“ ruft `/konto` mit dem App-Token auf und zeigt Kontowert, Coins, geliehene Beträge, Gebührenrate laut Konto, offene Orders, letzte Ausführungen und den Schlüsselstatus (nur lesen, Auszahlung gesperrt, Resttage).
