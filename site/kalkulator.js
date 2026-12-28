/* Trade-Kalkulator (16.12.2026) — eine Rechnung fuer App und spaetere Ausfuehrung.

   Reihenfolge wie im Auftrag (Ergaenzung B, Punkt 4): erst das erlaubte Risiko, dann der
   technische Stop, daraus die Positionsgroesse. Der Hebel folgt aus der Groesse, nie
   umgekehrt. Er bestimmt nur, wie viel Margin gebunden ist und wie nah die Liquidation
   liegt — das Risiko bis zum Stop haengt allein an Groesse und Stopabstand.

   Bybit EU = Spot und Spot-Margin (keine Perpetuals). Long ohne Leihen, solange die
   Position ins Kapital passt; Short heisst immer: Coin leihen und verkaufen. Laufende
   Kosten sind Leihzinsen, kein Funding.

   Alle Betraege in Euro. Kurse duerfen in USD/USDT kommen — die Rechnung arbeitet nur mit
   Prozentabstaenden, die Waehrung kuerzt sich heraus.

   Geschaetzt (in der Ausgabe als Annahme markiert): Gebuehr je Seite, Slippage,
   Leihzins, Wartungsmarge. Sobald der Bybit-Lese-Schluessel steht, kommen die echten
   Werte aus /v5/account/fee-rate und den Margin-Endpunkten.

   Dieselbe Datei laeuft im Browser (build_site.py setzt sie in die Seite ein) und unter
   Node (tests/js/kalkulator.test.mjs, spaeter der Ausfuehrungs-Worker). */
const Kalkulator = (() => {
  const STANDARD = {
    gebuehrPct: 0.25,      // je Seite, Annahme: hoechste gefundene Bybit-EU-Angabe
    slippagePct: 0.05,     // je Seite
    zinsPctTag: 0.05,      // Leihzins je Tag auf den geliehenen Betrag (Annahme)
    wartungsmarge: 0.10,   // Liquidation, wenn Eigenkapital <= 10 % der Schuld (Annahme)
    maxHebel: 10,          // Bybit EU Spot-Margin
    minOrderEur: 5,        // Mindestorder (ca. 5 USDT)
    minTeilgewinnEur: 5,   // darunter lohnt kein Teilverkauf
    haltedauerTage: 2,
    liqAbstandFaktor: 3,   // Liquidation soll mindestens 3x so weit weg sein wie der Stop
  };

  /* Kraken-Futures, Privatkunde im EWR (gewaehlte Plattform seit 27.12.). Gebuehr laut Kraken
     0,05 % je Seite, dazu 0,05 % angenommene Abweichung und 0,03 % Finanzierung je Tag auf die ganze
     Position, long wie short, wie in der Studie V5. Nichts wird geliehen. Hebel hier hoechstens 3. */
  const KRAKEN = { futures: true, gebuehrPct: 0.05, slippagePct: 0.05, zinsPctTag: 0.03, wartungsmarge: 0.05, maxHebel: 3, minOrderEur: 1 };

  /* Seit 28.12. hoechstens 2 %: Darueber halbiert sich das Konto im Rueckblick zu oft
     (docs/RISIKO-VERGLEICH-2026-12-28.md). Dieselben Stufen wie im Uebungskonto. */
  const STUFEN = [
    { id: 'vorsichtig', name: 'Vorsichtig', risikoPct: 0.5 },
    { id: 'normal', name: 'Normal', risikoPct: 1 },
    { id: 'aggressiv', name: 'Aggressiv', risikoPct: 2 },
  ];

  const r2 = v => Math.round(v * 100) / 100;

  /* Liquidationskurs als Faktor auf den Einstieg (1 = Einstieg), vereinfachtes Cross-Margin
     mit dem ganzen Kapital als Sicherheit und nur dieser einen Position:
       Long mit Schuld B:  N*r - B           <= m*B    ->  r = B*(1+m)/N
       Short Schuld N*r:   K + N - N*r       <= m*N*r  ->  r = (K+N)/(N*(1+m))
     Long ohne Schuld kann nicht liquidiert werden. */
  function liquidation(lang, kapital, notional, m) {
    if (lang) {
      const schuld = notional - kapital;
      if (schuld <= 0) return null;
      return (schuld * (1 + m)) / notional;
    }
    return (kapital + notional) / (notional * (1 + m));
  }

  function rechne(e) {
    const o = Object.assign({}, STANDARD, e.annahmen || {});
    const einstieg = +e.einstieg, stop = +e.stop, kapital = +e.kapital;
    // Ohne Angabe folgt die Richtung aus der Lage des Stops.
    const lang = e.richtung ? e.richtung !== 'short' : !(stop > einstieg);
    const fehler = [];
    if (!(einstieg > 0) || !(stop > 0) || !(kapital > 0)) {
      return { ok: false, fehler: ['Einstieg, Stop oder Kapital fehlt'] };
    }
    if (lang ? stop >= einstieg : stop <= einstieg) {
      return { ok: false, fehler: ['Stop liegt auf der falschen Seite des Einstiegs'] };
    }
    const stopAbst = Math.abs(einstieg - stop) / einstieg;
    const kostSeite = (o.gebuehrPct + o.slippagePct) / 100;
    const risikoEur = kapital * (+e.risikoPct || 1) / 100;

    // Groesse so, dass der Verlust am Stop INKLUSIVE Ein- und Ausstiegskosten dem Risiko
    // entspricht (Auftrag B, Punkt 5: maximaler Verlust inklusive Kosten).
    let notional = risikoEur / (stopAbst + 2 * kostSeite);
    let gedeckelt = false;
    if (notional > kapital * o.maxHebel) { notional = kapital * o.maxHebel; gedeckelt = true; }

    const geliehenEur = lang || o.futures ? Math.max(0, notional - kapital) : notional;
    const hebel = notional / kapital;
    const art = o.futures ? `Futures (${lang ? 'Long' : 'Short'})` : lang ? (geliehenEur > 0 ? 'Spot-Margin (Long, geliehen)' : 'Spot ohne Leihen')
      : 'Spot-Margin (Short, Coin geliehen)';
    const tage = +e.haltedauerTage || o.haltedauerTage;
    const zinsEur = (o.futures ? notional : geliehenEur) * o.zinsPctTag / 100 * tage;
    const einstiegKosten = notional * kostSeite;

    const liqFaktor = liquidation(lang, kapital, notional, o.wartungsmarge);
    const liqPreis = liqFaktor == null ? null : einstieg * liqFaktor;
    const liqAbst = liqFaktor == null ? null : Math.abs(1 - liqFaktor);
    let liqUrteil = 'keine';
    if (liqAbst != null) {
      if (liqAbst <= stopAbst * 1.2) { liqUrteil = 'vor_stop'; fehler.push('Liquidation läge vor oder am Stop — so nicht handelbar'); }
      else if (liqAbst < stopAbst * o.liqAbstandFaktor) liqUrteil = 'nah';
      else liqUrteil = 'weit';
    }

    const verlustStop = notional * stopAbst + einstiegKosten + notional * (1 - (lang ? stopAbst : -stopAbst)) * kostSeite + zinsEur;

    const ziele = (e.ziele || []).filter(v => v > 0).map((tp, i) => {
      const bew = (lang ? tp - einstieg : einstieg - tp) / einstieg;
      const brutto = notional * bew;
      const ausstiegsWert = notional * (1 + (lang ? bew : -bew));
      const kosten = einstiegKosten + ausstiegsWert * kostSeite + zinsEur;
      const netto = brutto - kosten;
      return { name: 'TP' + (i + 1), kurs: tp, bewegungPct: r2(bew * 100), bruttoEur: r2(brutto),
        kostenEur: r2(kosten), nettoEur: r2(netto), r: r2(netto / verlustStop), richtig: bew > 0 };
    });
    if (ziele.some(z => !z.richtig)) fehler.push('Ein Ziel liegt auf der falschen Seite');

    // Teilverkauf nur, wenn die halbe Position am ersten Ziel netto genug bringt
    // (Auftrag B, Punkt 2). Sonst bleibt alles drin und der Stop geht auf Einstand.
    let teilverkauf = null;
    if (ziele.length >= 2) {
      const halb = ziele[0].nettoEur / 2;
      teilverkauf = halb >= o.minTeilgewinnEur && notional / 2 >= o.minOrderEur
        ? { ja: true, text: `Bei Ziel 1 die Hälfte verkaufen (etwa ${r2(halb).toLocaleString('de-DE')} €), den Stop auf den Einstieg ziehen und den Rest bis Ziel 2 laufen lassen.` }
        : { ja: false, text: `Bei Ziel 1 nichts verkaufen, die Hälfte brächte nur etwa ${r2(halb).toLocaleString('de-DE')} €. Dort den Stop auf den Einstieg ziehen und bis Ziel 2 laufen lassen.` };
    }

    const kostenAnteilR = (2 * einstiegKosten + zinsEur) / verlustStop;
    if (notional < o.minOrderEur) fehler.push(`Position unter der Mindestorder (${o.minOrderEur} €)`);

    return {
      ok: fehler.length === 0,
      fehler,
      richtung: lang ? 'long' : 'short',
      art,
      risikoPct: +e.risikoPct || 1,
      risikoEur: r2(risikoEur),
      stopAbstandPct: r2(stopAbst * 100),
      positionEur: r2(notional),
      marginEur: r2(Math.min(kapital, lang ? notional : kapital)),
      geliehenEur: r2(geliehenEur),
      hebel: Math.round(hebel * 10) / 10,
      gedeckelt,
      liquidationKurs: liqPreis,
      liquidationAbstandPct: liqAbst == null ? null : r2(liqAbst * 100),
      liquidationUrteil: liqUrteil,
      verlustStopEur: r2(verlustStop),
      verlustStopPctKapital: r2(verlustStop / kapital * 100),
      zinsEur: r2(zinsEur),
      kostenAnteilR: r2(kostenAnteilR),
      ziele,
      teilverkauf,
      annahmen: { gebuehrPct: o.gebuehrPct, slippagePct: o.slippagePct, zinsPctTag: o.zinsPctTag,
        wartungsmarge: o.wartungsmarge, haltedauerTage: tage },
    };
  }

  /* Welche Stufe das System vorschlaegt — gemessen, nicht gefuehlt.
     Der Score sagte bisher den Ausgang nicht voraus (Spearman -0,10, n=630), deshalb
     haengt der Vorschlag an der gemessenen Bilanz der Setup-Art:
       aggressiv  — Note A/A+, >= 30 abgeschlossene Trades, Durchschnitt netto > +0,2 R
       normal     — Setup kommt durchs Alarm-Tor (bewaehrt) und Note mindestens A
       vorsichtig — alles andere
     Waehlen darf Ozan jede Stufe; der Vorschlag ist eine Auskunft, keine Sperre. */
  function vorschlag(info) {
    const i = info || {};
    // 16.12.2026: Ohne bestandenen Langzeittest (vorab registriert, Out-of-Sample) wird keine
    // hoehere Stufe vorgeschlagen — Paper-Zahlen allein reichen nicht (Regime-Studie:
    // der Paper-Kandidat fiel auf sechs Jahren BTC/ETH/SOL durch).
    if (i.validiert === false) {
      return { id: 'vorsichtig', grund: 'Noch kein Setup hat einen Langzeittest (2021–2026, nach Kosten) bestanden. Deshalb nur die vorsichtige Stufe.' };
    }
    const top = ['A+', 'A'].includes(String(i.note || ''));
    if (top && (i.n || 0) >= 30 && (i.mittelR || 0) > 0.2) {
      return { id: 'aggressiv', grund: `Note ${i.note}, ${i.n} Trades dieser Art, im Schnitt ${(i.mittelR).toFixed(2)} R netto.` };
    }
    if (top && i.bewaehrt) return { id: 'normal', grund: `Note ${i.note} und die Setup-Art ist bisher im Plus.` };
    const fehlt = !top ? `Note ${i.note || '—'} (nicht A/A+)` : 'Setup-Art bisher nicht im Plus';
    return { id: 'vorsichtig', grund: `${fehlt}. Für mehr Risiko fehlt ein gemessener Vorteil.` };
  }

  return { rechne, KRAKEN, vorschlag, STUFEN, STANDARD };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Kalkulator;
