# Vorab-Registrierung „Mehr Märkte“ (27.12.2026)

Festgelegt **vor** dem Lauf. Frage: Funktioniert V3 (B4-X2, Regeln unverändert) auf Aktien und Rohstoffen, die es
bei Kraken als Future gibt? Diese Märkte wurden für V1–V6 nie benutzt, der Test ist also unabhängig.

- **Aktien (14):** NVDA TSLA AAPL AMZN GOOGL META MSTR COIN HOOD PLTR AMD MU INTC MRVL. Auswahl nur danach, dass
  Kraken sie heute mit höchstens 0,15 % Spanne anbietet und es genug Geschichte gibt. Keine ETFs.
- **Rohstoffe (5):** Gold, Silber, Kupfer, Öl (WTI), Erdgas.
- **Daten:** Yahoo-Stundenkerzen, letzte rund 730 Handelstage. Handelspausen werden zusammengeschoben: 4 Handelsstunden
  sind eine 4H-Kerze. Kurslücken über Nacht treffen den Stop zum Eröffnungskurs. Haltedauer höchstens 4 Handelstage
  (Aktien 28, Rohstoffe 92 Handelsstunden). In einer Stundenkerze gilt der Stop zuerst.
- **Kosten je Seite:** Aktien 0,15 %, Rohstoffe 0,10 %, dazu 0,03 % Finanzierung je Kalendertag.
- **Eine Gruppe wird Test-Kandidat (Paper)**, wenn: n ≥ 100, Ø R > 0, untere 95-%-Grenze (Tages-Bootstrap) > −0,10 R,
  beide Zeithälften positiv und mindestens 60 % der Werte positiv. **Belegt** ist sie erst mit unterer Grenze > 0.
- Es entscheidet die Gruppe. Einzelne Gewinner werden **nicht** herausgepickt.
- Long und Short werden getrennt berichtet, aber nicht nachträglich getrennt gehandelt.
