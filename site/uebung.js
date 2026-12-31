/* Uebungskonto (24.12.2026): Signale der Paper-Phase selbst freigeben oder ablehnen.

   Derselbe Ablauf wie spaeter mit echtem Geld — Vorschlag, Gruende, Groesse, Freigabe mit
   Ablaufzeit und Kurspruefung — nur mit Spielgeld. Ausgestiegen wird nach der Engine.
   Reine Funktionen: Speichern und Klicks liegen im Template. Es wird nie eine Order gesendet. */
const Uebung = (() => {
  const F = typeof Kurzfrist !== 'undefined' ? Kurzfrist : require('./kurzfrist.js');
  const K = typeof Kalkulator !== 'undefined' ? Kalkulator : require('./kalkulator.js');
  const NAMEN = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' };
  const FENSTER = 2 * 3600e3, WEG_R = 0.25, KOSTEN = K.KRAKEN.gebuehrPct + K.KRAKEN.slippagePct, FUNDING = K.KRAKEN.zinsPctTag, STUFEN = [0.5, 1, 2], H4 = 4 * 3600e3;
  const key = t => `${t.coin}:${t.einstieg_t}:${t.seite}`;
  const z = (v, d) => Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const eur = v => (v < 0 ? '−' : '') + z(Math.abs(v), 2) + ' €';
  const usd = v => z(v, v >= 10000 ? 0 : 2) + ' $';
  const uhr = t => new Date(t).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
  const neu = kapital => ({ start: kapital, seit: null, wahl: [] });

  function offeneSignale(KP, KP3) {
    const m = new Map();
    for (const [v, d] of [['V3', KP3], ['V2', KP]]) for (const o of (d && d.offen) || []) if (!m.has(key(o))) m.set(key(o), Object.assign({ v }, o));
    return [...m.values()];
  }

  /* Signale, ueber die Ozan jetzt entscheiden kann. "zu" nennt den Grund, warum nicht mehr. */
  function anstehend(st, KP, KP3, live, jetzt) {
    const da = new Set(st.wahl.map(w => w.key));
    return offeneSignale(KP3 ? null : KP, KP3).filter(o => !da.has(key(o)) && jetzt - o.einstieg_t < 24 * 3600e3 && jetzt >= o.einstieg_t).map(o => {
      const kurs = live && live[o.coin], R = Math.abs(o.einstieg - o.stop_start);
      let zu = null;
      if (jetzt - o.einstieg_t > FENSTER) zu = 'Das Signal ist älter als zwei Stunden.';
      else if (!(kurs > 0)) zu = 'Gerade kommt kein Live-Kurs an. Ohne ihn keine Freigabe.';
      else if (o.seite * (kurs - o.stop) <= 0) zu = 'Der Kurs ist schon am Stop.';
      else if (Math.abs(kurs - o.einstieg) / R > WEG_R) zu = 'Der Kurs ist seit dem Signal zu weit gelaufen.';
      return Object.assign({ key: key(o), kurs, R, zu }, o);
    });
  }

  const groesse = (s, kapital, risikoPct) => K.rechne({ kapital, risikoPct, einstieg: s.kurs, stop: s.stop, richtung: s.seite === 1 ? 'long' : 'short',
    ziele: [], annahmen: K.KRAKEN });

  function entscheide(st, s, ja, risikoPct, kapital, jetzt) {
    if (st.wahl.some(w => w.key === s.key)) return st;
    if (ja && (s.zu || !STUFEN.includes(risikoPct))) return st;
    const g = ja ? groesse(s, kapital, risikoPct) : null;
    if (ja && !g.ok) return st;
    return { start: st.start, seit: st.seit || jetzt, wahl: [...st.wahl, { key: s.key, v: s.v, coin: s.coin, seite: s.seite, einstieg_t: s.einstieg_t,
      ja, t: jetzt, kurs: s.kurs || null, stop: s.stop, risikoPct: ja ? risikoPct : null, position: ja ? g.positionEur : null, risiko: ja ? g.risikoEur : null }] };
  }

  function ergebnis(w, aus, ausT) {
    const brutto = w.seite * (aus - w.kurs) / w.kurs, tage = Math.max(0, ausT - w.t) / 864e5;
    return w.position * (brutto - KOSTEN / 100 * (1 + aus / w.kurs) - FUNDING / 100 * tage);
  }

  function stand(st, KP, KP3, live, jetzt) {
    const trades = new Map(), offen = new Map(offeneSignale(KP, KP3).map(o => [key(o), o]));
    for (const d of [KP, KP3]) for (const t of (d && d.trades) || []) trades.set(key(t), t);
    let konto = st.start, schwebend = 0;
    const zeilen = st.wahl.map(w => {
      const t = trades.get(w.key), o = offen.get(w.key);
      if (!w.ja) return Object.assign({ art: 'nein', r: t ? t.r : null }, w);
      if (t) { const e = ergebnis(w, t.ausstieg, t.ausstieg_t); konto += e; return Object.assign({ art: 'zu', eur: e, r: e / w.risiko, grund: t.grund }, w); }
      const k = o && live && live[w.coin] > 0 ? live[w.coin] : null, e = k ? ergebnis(w, k, jetzt) : null;
      if (e != null) schwebend += e;
      return Object.assign({ art: 'offen', eur: e, akt: o ? o.stop : null }, w);
    });
    const gesehen = new Set(st.wahl.map(w => w.key));
    const verpasst = st.seit ? [...trades.values()].filter(t => t.einstieg_t >= st.seit && !gesehen.has(key(t))).length : 0;
    return { konto, schwebend, zeilen, verpasst };
  }

  function signalKarte(s, kapital, KP3) {
    const wort = s.seite === 1 ? 'Long' : 'Short', x = ((KP3 && KP3.status) || {})[s.coin] || {};
    const pro = ['4-Stunden-Schluss über die Ausbruchsmarke, mit mindestens 1,5-fachem Volumen'.replace('über', s.seite === 1 ? 'über' : 'unter'), `4-Stunden-Trend zeigt nach ${s.seite === 1 ? 'oben' : 'unten'}`];
    if (s.v === 'V3') pro.push('Starke Ausbruchskerze, und der Tagestrend passt');
    const contra = ['Im Backtest scheitern rund zwei von drei Ausbrüchen', 'Die Strategie ist nach Kosten noch nicht bestätigt'];
    if (s.v !== 'V3') contra.unshift('Die strengere Variante V3 nimmt dieses Signal nicht');
    if (s.seite === -1) contra.push('Shorts liefen im Backtest schlechter als Longs');
    return `<div class="kf-c ue-s"><div class="kf-k"><b>${NAMEN[s.coin]}</b><span class="kf-p ${s.seite === 1 ? 'lang' : 'kurz'}">Übungs-${wort}</span><span class="mono kf-kurs">${s.kurs ? usd(s.kurs) : '—'}</span></div>
      ${F.kerzenSvg(x.kerzen, { titel: NAMEN[s.coin], linien: [{ p: s.einstieg, t: 'Signal', f: 'var(--accent)' }, { p: s.stop, t: 'Stop', f: 'var(--bad)' }] })}
      <p class="kf-s"><b>Dafür:</b> ${pro.join('. ')}.</p><p class="kf-s"><b>Dagegen:</b> ${contra.join('. ')}.</p>
      ${s.zu ? `<p class="kf-s dn">${s.zu} Keine Freigabe mehr möglich.</p><p class="kf-l"><button type="button" data-ue="nein" data-uek="${s.key}">Ausblenden</button></p>`
      : `<table class="kalk"><tr><th>Risiko</th>${STUFEN.map(r => `<td class="kopf">${z(r, 1)} %</td>`).join('')}</tr>
        ${[['Position', g => z(g.positionEur, 0) + ' €'], ['Hebel', g => g.geliehenEur > 0 ? z(g.hebel, 1) + 'x' : 'ohne'], ['Verlust am Stop', g => '−' + z(g.verlustStopEur, 2) + ' €'],
          ['Liquidation', g => g.liquidationAbstandPct == null ? 'keine' : z(g.liquidationAbstandPct, 0) + ' % weg']]
          .map(([n, f]) => `<tr><th>${n}</th>${STUFEN.map(r => `<td>${f(groesse(s, kapital, r))}</td>`).join('')}</tr>`).join('')}</table>
        <p class="kf-s">Ungültig, sobald eine 4-Stunden-Kerze auf der falschen Seite des Trends schließt. Freigabe möglich bis ${uhr(s.einstieg_t + FENSTER)} Uhr.</p>
        <p class="kf-l">${STUFEN.map(r => `<button type="button" data-ue="ja" data-uek="${s.key}" data-uer="${r}">Freigeben, ${z(r, 1)} %</button>`).join('')}<button type="button" data-ue="nein" data-uek="${s.key}">Ablehnen</button></p>`}</div>`;
  }

  /* Startkriterien, festgelegt in docs/FREIGABEKRITERIEN-ERSTER-ECHTER-TRADE.md. Die Anzeige
     schaltet nichts frei. */
  function kriterien(KP3, x) {
    const s = F.statistik((KP3 && KP3.trades) || []), reif = s.n >= 30;
    return [
      { ok: reif, t: '30 Test-Trades', w: `${s.n} von 30` },
      { ok: reif && s.mittel > 0, t: 'Im Schnitt Gewinn nach Kosten', w: s.n ? `${s.mittel > 0 ? '+' : '−'}${z(Math.abs(s.mittel), 2)} R` : '—' },
      { ok: reif && (s.pf == null ? s.summe > 0 : s.pf >= 1.2), t: 'Profitfaktor mindestens 1,2', w: s.n && s.pf != null ? z(s.pf, 2) : '—' },
      { ok: reif && s.rueckgang >= -15, t: 'Rückgang höchstens 15 R', w: s.n ? `${z(Math.abs(s.rueckgang), 1)} R` : '—' },
      { ok: !!(x && (x.verbunden || x.kraken)), t: 'Verbindung zur Börse geprüft', w: x && (x.verbunden || x.kraken) ? 'steht' : 'braucht dich' },
      { ok: ((x && x.testnetz) || 0) >= 10, t: '10 fehlerfreie Probeläufe nach echtem Signal', w: `${(x && x.testnetz) || 0} von 10` },
      { ok: true, t: 'Plattform entschieden', w: 'Kraken-Futures' },
      { ok: false, t: 'Deine ausdrückliche Freigabe', w: 'ganz am Ende' },
    ];
  }
  return { neu, anstehend, entscheide, stand, signalKarte, kriterien, ergebnis, FENSTER };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Uebung;
