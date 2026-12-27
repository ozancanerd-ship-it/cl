# Vorab-Registrierung „Aktien-Swing“ (27.12.2026)

Festgelegt **vor** dem Lauf. V3 trägt auf Aktien nicht (+0,01 R). Hier drei Ansätze, die für Aktien beschrieben sind,
mit Tageskerzen und kurzer Haltedauer.

- **Universum:** 60 große US-Aktien, die es seit mindestens 2005 gibt oder später dazukamen (Liste im Skript). Weil es
  heutige Gewinner sind, ist der Rohertrag geschönt. Entscheidend ist deshalb der **Mehrertrag** gegenüber dem
  Durchschnitt aller 60 Aktien über genau dieselben Tage.
- **Ablauf:** Signal am Tagesschluss, Kauf zur nächsten Eröffnung, nur Long. Stop 3 × ATR(14), Lücken zum
  Eröffnungskurs. Kosten 0,15 % je Seite.
| | Einstieg | Ausstieg |
|---|---|---|
| A1 Rücksetzer im Aufwärtstrend | Schluss über Schnitt 200, RSI(2) unter 10 | Schluss über Schnitt 5, spätestens nach 4 Handelstagen |
| A2 Neues Jahreshoch | Schluss über dem Hoch der 252 Vortage, Volumen über dem 1,5-Fachen des 20-Tage-Schnitts | nach 4 Handelstagen |
| A3 Panik im Aufwärtstrend | Schluss über Schnitt 200, Tagesverlust größer als 2 × ATR | nach 4 Handelstagen |

- **Entwicklung 2005–2015**, **Prüfung 2016–2026** (einmal, nur für Bestandene).
- **Weiter/bestanden** jeweils: n ≥ 200, Nettoertrag je Trade > 0 **und** untere Grenze des Mehrertrags nach Kosten
  (Tages-Bootstrap; Entwicklung 98,3 %, Prüfung 95 %) > 0. In der Prüfung zusätzlich beide Hälften positiv.
- Bestandenes geht als Test-Kandidat in die Paper-Phase. Echtgeld folgt daraus nicht.
