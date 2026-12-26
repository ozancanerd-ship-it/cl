/* Kurzfrist-Ansichten (24.12.2026) — Lage, Paper-Bilanz, Kalender und Journal fuer
   Bitcoin, Ethereum und Solana.

   Reine Funktionen: Daten rein, HTML raus. Kein DOM, kein Netz, kein Speicher — deshalb
   laeuft dieselbe Datei im Browser und unter Node (tests/js/kurzfrist.test.mjs).

   Quelle ist ausschliesslich die Paper-Phase (kurzfrist_paper*.json). Alles hier ist TEST:
   kein Kaufknopf, kein Alarm, keine Empfehlung. */
const Kurzfrist = (() => {
  const NAMEN = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' };
  const H4 = 4 * 3600e3;
  const MINDEST = 30;              // ab hier darf eine Bilanz etwas aussagen
  const TREFFER_BACKTEST = 0.31;   // V3 B4-X2, Pruefzeitraum 2024–2026
  const TRADES_JAHR = 119;         // V3 B4-X2, ebenda
  const GRUND = { stop: 'Stop', einstand: 'Einstand', zeit: '4 Tage um', ungueltig: 'Setup ungültig', ziel: 'Ziel' };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const z = (v, d) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const stellen = v => Math.abs(v) >= 10000 ? 0 : 2;
  const usd = v => v == null || !isFinite(v) ? '—' : z(v, stellen(v)) + ' $';
  const vz = (v, d) => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '±') + z(Math.abs(v), d);
  const rText = v => vz(v, 2) + ' R';
  const kl = v => v > 0 ? 'up' : v < 0 ? 'dn' : '';
  const datum = (t, o) => new Date(t).toLocaleString('de-DE', Object.assign({ timeZone: 'Europe/Berlin' }, o));
  const tagKey = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const zeitKurz = t => datum(t, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  /* Beide Kandidaten nehmen oft denselben Trade. Im Journal steht er dann einmal. */
  function zusammen(KP, KP3) {
    const m = new Map();
    for (const [v, d] of [['V3', KP3], ['V2', KP]]) for (const t of (d && d.trades) || []) {
      const k = t.coin + ':' + t.einstieg_t + ':' + t.seite;
      if (m.has(k)) m.get(k).varianten.push(v); else m.set(k, Object.assign({}, t, { varianten: [v] }));
    }
    return [...m.values()].sort((a, b) => a.ausstieg_t - b.ausstieg_t);
  }

  function statistik(trades, feld) {
    const f = feld || 'r';
    const w = (trades || []).map(t => t[f]).filter(v => typeof v === 'number' && isFinite(v));
    const n = w.length, summe = w.reduce((a, b) => a + b, 0);
    const plus = w.filter(v => v > 0), minus = w.filter(v => v <= 0);
    const verlust = -minus.reduce((a, b) => a + b, 0);
    let hoch = 0, stand = 0, rueck = 0; const kurve = [0];
    for (const v of w) { stand += v; kurve.push(stand); hoch = Math.max(hoch, stand); rueck = Math.min(rueck, stand - hoch); }
    return { n, summe, mittel: n ? summe / n : null, gewinner: plus.length, treffer: n ? plus.length / n : null,
      pf: verlust > 0 ? plus.reduce((a, b) => a + b, 0) / verlust : null, rueckgang: rueck, kurve };
  }

  /* Wahrscheinlichkeit fuer hoechstens k Gewinner bei n Trades (Binomial). Ordnet eine
     Pechstraehne ein: normal fuer die Strategie — oder ein Hinweis, dass sie nicht mehr passt. */
  function hoechstens(k, n, p) {
    let s = 0, c = 1;
    for (let i = 0; i <= k; i++) { s += c * Math.pow(p, i) * Math.pow(1 - p, n - i); c = c * (n - i) / (i + 1); }
    return Math.min(1, s);
  }

  /* Was fehlt einem Coin noch bis zum Test-Einstieg? Eine Rechnung fuer Anzeige und Kopfzeile. */
  function lageCoin(coin, KP, KP3, live) {
    const x = ((KP3 || KP || {}).status || {})[coin] || ((KP || {}).status || {})[coin];
    if (!x) return null;
    const kurs = live > 0 ? live : x.kurs;
    const s = x.richtung;
    const offen = [...((KP3 && KP3.offen) || []).map(o => Object.assign({ v: 'V3' }, o)), ...((KP && KP.offen) || []).map(o => Object.assign({ v: 'V2' }, o))].find(o => o.coin === coin) || null;
    const marke = s === 1 ? x.ausbruch_oben : s === -1 ? x.ausbruch_unten : null;
    const abstand = marke ? s * (marke - kurs) / kurs * 100 : null;
    const stopAb = x.stop_abstand || 2 * x.atr_4h;
    const schluss = x.letzte_4h ? Date.parse(x.letzte_4h) + H4 : null;
    const tag = x.tagestrend == null ? null : x.tagestrend === s;
    return { coin, name: NAMEN[coin], x, kurs, live: live > 0, s, offen, marke, abstand, ueber: abstand != null && abstand <= 0,
      stop: marke ? marke - s * stopAb : null, stopPct: marke ? stopAb / marke * 100 : null, schluss, tag };
  }

  function kerzenSvg(kerzen, o) {
    const k = kerzen || []; if (k.length < 3) return '';
    const e = o || {}, W = 360, H = e.hoehe || 132, R = 56, linien = (e.linien || []).filter(l => l.p > 0), marken = e.marken || [];
    let lo = Math.min(...k.map(c => c[3]), ...linien.map(l => l.p)), hi = Math.max(...k.map(c => c[2]), ...linien.map(l => l.p));
    const pad = (hi - lo) * 0.07 || 1; lo -= pad; hi += pad;
    const b = (W - R) / k.length, X = i => (i + 0.5) * b, Y = p => 6 + (hi - p) / (hi - lo) * (H - 12);
    const n1 = v => v.toFixed(1);
    const kz = k.map((c, i) => {
      const auf = c[4] >= c[1], f = auf ? 'var(--long)' : 'var(--bad)', o1 = Y(Math.max(c[1], c[4])), u = Y(Math.min(c[1], c[4]));
      return `<path d="M${n1(X(i))} ${n1(Y(c[2]))}V${n1(Y(c[3]))}" stroke="${f}" stroke-width="1"/><rect x="${n1(X(i) - b * 0.32)}" y="${n1(o1)}" width="${n1(b * 0.64)}" height="${n1(Math.max(1, u - o1))}" fill="${f}"/>`;
    }).join('');
    // Beschriftungen nach Hoehe sortiert und mindestens 11 px auseinander
    const lab = linien.map(l => Object.assign({ y: Y(l.p) }, l)).sort((a, c) => a.y - c.y);
    let zuletzt = -99; for (const l of lab) { l.ly = Math.max(l.y, zuletzt + 11); zuletzt = l.ly; }
    const uebermass = Math.max(0, zuletzt - (H - 5)); if (uebermass) for (const l of lab) l.ly -= uebermass;
    const ln = lab.map(l => `<path d="M0 ${n1(l.y)}H${W - R}" stroke="${l.f}" stroke-width="1.2" stroke-dasharray="${l.fest ? '0' : '4 3'}"/><text x="${W - R + 4}" y="${n1(l.ly + 3.2)}" font-size="9.5" fill="${l.f}">${esc(l.t)}</text>`).join('');
    const mk = marken.map(m => { const i = k.findIndex(c => m.t >= c[0] && m.t < c[0] + H4); if (i < 0) return '';
      return `<circle cx="${n1(X(i))}" cy="${n1(Y(m.p))}" r="4" fill="${m.f}" stroke="var(--bg)" stroke-width="1.5"/>`; }).join('');
    return `<svg class="kf-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(e.titel || '4-Stunden-Kerzen')}">${kz}${ln}${mk}</svg>`;
  }

  /* Die Skala: Kurse steigen von links nach rechts, der Zeiger ist der Kurs. Beim Long liegt
     der Ausloeser rechts, beim Short links — so wie im Markt. */
  function skala(kurs, punkte) {
    const p = punkte.filter(x => x.p > 0), alle = [...p.map(x => x.p), kurs];
    let lo = Math.min(...alle), hi = Math.max(...alle); const rand = (hi - lo) * 0.06 || 1; lo -= rand; hi += rand;
    const X = v => ((v - lo) / (hi - lo) * 100).toFixed(2);
    return `<div class="sk" role="img" aria-label="${esc(p.map(x => x.t + ' ' + usd(x.p)).join(', ') + ', Kurs ' + usd(kurs))}">
      <div class="sk-b">${p.map(x => `<i class="${x.k}" style="left:${X(x.p)}%"></i>`).join('')}<b style="left:${X(kurs)}%"></b></div>
      <div class="sk-l">${p.map(x => { const w = Number(X(x.p)); return `<span class="${x.k}" style="${w > 50 ? `right:${(100 - w).toFixed(2)}%;text-align:right` : `left:${w}%`}">${x.t}<br><strong>${usd(x.p)}</strong></span>`; }).join('')}</div></div>`;
  }

  const haken = (ok, text) => `<li class="${ok ? 'ok' : ''}"><i aria-hidden="true">${ok ? '✓' : '○'}</i><span>${text}</span></li>`;

  function coinKarte(L, opt) {
    const { x, s } = L, o = L.offen;
    const pille = s === 1 ? '<span class="kf-p lang">Long möglich</span>' : s === -1 ? '<span class="kf-p kurz">Short möglich</span>' : '<span class="kf-p">keine Richtung</span>';
    const kopf = `<div class="kf-k"><b>${L.name}</b>${o ? `<span class="kf-p ${o.seite === 1 ? 'lang' : 'kurz'}">Test-${o.seite === 1 ? 'Long' : 'Short'} offen</span>` : pille}
      <span class="mono kf-kurs">${usd(L.kurs)}${L.live ? ' <small class="up">LIVE</small>' : ''}</span></div>`;
    if (o) {
      const einheit = Math.abs(o.einstieg - o.stop_start), r = o.seite * (L.kurs - o.einstieg) / einheit;
      return `<div class="kf-c" data-kfcoin="${L.coin}">${kopf}
        ${skala(L.kurs, [{ p: o.stop, t: 'Stop', k: 'st' }, ...(Math.abs(o.stop - o.einstieg) / o.einstieg > 0.002 ? [{ p: o.einstieg, t: 'Einstieg', k: 'au' }] : [])])}
        ${kerzenSvg(x.kerzen, { titel: L.name + ', Test-Position', linien: [{ p: o.einstieg, t: 'Einstieg', f: 'var(--accent)', fest: true }, { p: o.stop, t: 'Stop', f: 'var(--bad)' }] })}
        <p class="kf-s">Steht bei <b class="${kl(r)}">${rText(r)}</b> vor Kosten. Einstieg ${usd(o.einstieg)}, Stop ${usd(o.stop)}${o.einstand ? ' (kein Verlust vor Kosten mehr möglich, außer bei Kurslücken)' : ''}. Spätestens raus am ${zeitKurz(o.spaetestens_t)} Uhr.</p></div>`;
    }
    if (!s) return `<div class="kf-c" data-kfcoin="${L.coin}">${kopf}${kerzenSvg(x.kerzen, { titel: L.name })}
      <p class="kf-s">Kurs und 4-Stunden-Trend sind sich nicht einig. Kein Test-Einstieg möglich.</p></div>`;
    const hin = s === 1 ? 'über' : 'unter', wort = s === 1 ? 'Long' : 'Short';
    const vol = x.volumen_noetig > 0 && x.volumen_letzte != null ? x.volumen_letzte / x.volumen_noetig : null;
    const k = opt.rechne ? opt.rechne({ kapital: opt.kapital, risikoPct: 1, einstieg: L.marke, stop: L.stop, richtung: s === 1 ? 'long' : 'short' }) : null;
    const fehlt = ['Ausbruch', 'Volumen', ...(L.tag === false ? ['Tagestrend'] : [])];
    return `<div class="kf-c" data-kfcoin="${L.coin}">${kopf}
      <p class="kf-s kf-w">${L.ueber
        ? `Der Kurs steht <b>${hin} dem Auslöser</b>. Es zählt aber erst der 4-Stunden-Schluss${L.schluss ? ` um ${datum(L.schluss, { hour: '2-digit', minute: '2-digit' })} Uhr` : ''}.`
        : `Noch <b>${z(L.abstand, 1)} %</b> bis zum Auslöser für einen Test-${wort}.`}</p>
      ${skala(L.kurs, [{ p: L.marke, t: 'Auslöser', k: 'au' }, { p: L.stop, t: 'Stop dann', k: 'st' }])}
      ${kerzenSvg(x.kerzen, { titel: `${L.name}: Auslöser ${usd(L.marke)}`, linien: [{ p: L.marke, t: 'Auslöser', f: 'var(--accent)' }, { p: L.stop, t: 'Stop dann', f: 'var(--bad)' }] })}
      <details class="mehr"><summary>Es fehlen noch: ${fehlt.join(', ')}</summary>
      <ul class="kf-h">
        ${haken(true, `4-Stunden-Trend zeigt nach ${s === 1 ? 'oben' : 'unten'}`)}
        ${L.tag == null ? '' : haken(L.tag, L.tag ? 'Tagestrend passt dazu' : 'Tagestrend zeigt dagegen (Variante V3 bleibt draußen)')}
        ${haken(false, `Ausbruch: eine 4-Stunden-Kerze schließt ${hin} ${usd(L.marke)}`)}
        ${haken(false, `Volumen: Diese Kerze braucht das 1,5-Fache vom Schnitt${vol != null ? ` (letzte Kerze: ${z(vol * 1.5, 1)}-fach)` : ''}`)}
      </ul>
      ${k && k.positionEur ? `<h4>So sähe der Test-Trade aus</h4>
        <p class="kf-s">Einstieg etwa ${usd(L.marke)}, Stop etwa ${usd(L.stop)} (${z(L.stopPct, 1)} % entfernt). Ab +1 R rückt der Stop auf den Einstieg und zieht dann nach. Nach spätestens 4 Tagen ist Schluss.</p>
        <p class="kf-s">Bei ${z(opt.kapital, 0)} € Kapital und 1 % Risiko wären das rund ${z(k.positionEur, 0)} € Position ${k.geliehenEur > 0 ? `(${wort === 'Short' ? 'Coin geliehen' : 'Hebel ' + z(k.hebel, 1) + 'x'})` : 'ohne Hebel'}, Verlust am Stop etwa ${z(k.verlustStopEur, 2)} €. Davon gehen ${z(k.kostenAnteilR * 100, 0)} % allein für Gebühren und Slippage drauf (Bybit EU, 0,25 % je Seite).</p>` : ''}
      <p class="kf-l"><button type="button" data-kfchart="${L.coin}">Großen Chart öffnen</button></p></details>
    </div>`;
  }

  function kopfSatz(lagen) {
    const offen = lagen.filter(l => l.offen);
    if (offen.length) return `${offen.length === 1 ? 'Eine Test-Position ist' : offen.length + ' Test-Positionen sind'} offen: ${offen.map(l => l.name).join(', ')}.`;
    const mit = lagen.filter(l => l.abstand != null).sort((a, b) => a.abstand - b.abstand);
    if (!mit.length) return 'Kein Trade: Keiner der drei Coins hat gerade eine klare Richtung.';
    const n = mit[0];
    return n.ueber ? `${n.name} steht am Auslöser. Der nächste 4-Stunden-Schluss entscheidet.`
      : `Kein Trade. Am nächsten dran ist ${n.name}, noch ${z(n.abstand, 1)} % bis zum Auslöser.`;
  }

  function lageHtml(KP, KP3, opt) {
    const o = opt || {}, lagen = Object.keys(NAMEN).map(c => lageCoin(c, KP, KP3, (o.live || {})[c])).filter(Boolean);
    if (!lagen.length) return '';
    const stand = Date.parse((KP3 || KP).stand), alt = o.jetzt && stand ? (o.jetzt - stand) / 60000 : 0;
    const fehler = [...new Set([...((KP && KP.fehler) || []), ...((KP3 && KP3.fehler) || [])])];
    return `<section class="kf"><p class="kf-satz kf-gross">${kopfSatz(lagen)}</p>
      ${alt > 90 ? `<p class="kf-s dn">Achtung: Die Auswertung ist ${z(alt / 60, 1)} Stunden alt. Bis zur nächsten gilt nichts davon als aktuell.</p>` : ''}
      ${fehler.length ? `<p class="kf-s dn">Unvollständig: ${esc(fehler.join('; '))}</p>` : ''}
      <div class="kf-g">${lagen.map(l => coinKarte(l, o)).join('')}</div>
      <p class="kf-f"><b>Test, kein echtes Geld und keine Kaufempfehlung.</b> Kerzen und Marken: Kraken, Stand ${stand ? zeitKurz(stand) : '—'} Uhr. Handeln könntest du die drei Coins auf Bybit gegen Dollar (USDT).</p></section>`;
  }

  /* Eine einzelne Karte fuer den Analyse-Reiter — dieselbe wie in der Lage. */
  function coinHtml(coin, KP, KP3, opt) {
    const l = lageCoin(coin, KP, KP3, ((opt || {}).live || {})[coin]);
    return l ? `<section class="kf"><div class="kf-t"><span class="kf-test">Test</span> <h2>Lage der Paper-Phase</h2></div>${coinKarte(l, opt || {})}</section>` : '';
  }

  function kurveSvg(a, b) {
    const W = 360, H = 96, alle = [...a, ...b], n = Math.max(a.length, b.length) - 1;
    const lo = Math.min(0, ...alle), hi = Math.max(0, ...alle), sp = hi - lo || 1;
    const X = i => 4 + i / Math.max(1, n) * (W - 48), Y = v => 8 + (hi - v) / sp * (H - 16);
    const pf = k => k.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
    const gleich = JSON.stringify(a) === JSON.stringify(b), ende = a[a.length - 1];
    return `<svg class="kf-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Verlauf in R"><path d="M0 ${Y(0).toFixed(1)}H${W - 42}" stroke="var(--rule-strong)" stroke-dasharray="3 3"/>
      ${gleich || b.length < 2 ? '' : `<path d="${pf(b)}" fill="none" stroke="var(--ink-3)" stroke-width="1.5" stroke-dasharray="4 3"/>`}
      <path d="${pf(a)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
      <text x="${W - 38}" y="${(Y(ende) + 3).toFixed(1)}" font-size="10" fill="var(--ink)">${rText(ende)}</text></svg>`;
  }

  function einordnung(st) {
    if (!st.n) return 'Noch kein abgeschlossener Test-Trade.';
    const p = hoechstens(st.gewinner, st.n, TREFFER_BACKTEST);
    const satz = `${st.gewinner} von ${st.n} im Plus. Im Backtest gewannen rund 31 % der Trades; so ein Stand oder schlechter kommt dabei in ${z(p * 100, 0)} % der Fälle vor.`;
    return satz + (p < 0.05 ? ' Das ist auffällig schlecht und ein Zeichen, dass die Strategie auf neuen Daten nicht hält.' : ' Das sagt bisher weder dafür noch dagegen etwas.');
  }

  function wasPassiert(t) {
    const m = t.mfe_r, s = t.seite === 1 ? 'nach oben' : 'nach unten';
    if (t.grund === 'stop' && t.brutto_pct <= 0) {
      if (m == null) return 'Der Kurs lief in den Stop.';
      if (m < 0.3) return `Fehlausbruch: Der Ausbruch ${s} drehte fast sofort. Mehr als ${rText(m)} war der Trade nie im Plus.`;
      return `Der Ausbruch ${s} lief bis ${rText(m)}, reichte aber nicht bis +1 R. Der Stop blieb deshalb am Ausgangspunkt und wurde getroffen.`;
    }
    if (t.grund === 'stop') return `Der nachgezogene Stop hat den Gewinn mitgenommen${m != null ? `. Am besten Punkt waren es ${rText(m)}` : ''}.`;
    if (t.grund === 'einstand') return `Der Trade war über +1 R im Plus${m != null ? ` (bis ${rText(m)})` : ''}, kam zurück und ging am Einstieg raus. Übrig bleiben die Kosten.`;
    if (t.grund === 'zeit') return 'Nach vier Tagen war die maximale Haltedauer erreicht.';
    if (t.grund === 'ungueltig') return 'Der Kurs schloss auf der falschen Seite des 4-Stunden-Trends. Das Setup galt nicht mehr, also raus vor dem Stop.';
    return '';
  }

  function tradeHtml(t, opt) {
    const einheitPct = t.risiko_pct, brutto = t.brutto_pct / einheitPct, kosten = brutto - t.r;
    const eur = opt && opt.kapital ? t.r * opt.kapital / 100 : null;
    return `<details class="kf-j" data-kftag="${tagKey(t.ausstieg_t)}"><summary><span class="kf-jd">${datum(t.ausstieg_t, { day: '2-digit', month: '2-digit' })}</span>
        <span>${NAMEN[t.coin] || esc(t.coin)} ${t.seite === 1 ? 'Long' : 'Short'}<small>${GRUND[t.grund] || esc(t.grund)} nach ${z(t.stunden, 0)} Std. · ${t.varianten.length > 1 ? 'V2 und V3' : t.varianten[0]}</small></span>
        <b class="mono ${kl(t.r)}">${rText(t.r)}</b></summary>
      ${kerzenSvg(t.kerzen, { hoehe: 150, titel: 'Verlauf des Test-Trades', linien: [{ p: t.einstieg, t: 'Einstieg', f: 'var(--accent)' }, { p: t.stop, t: 'Stop', f: 'var(--bad)' }],
        marken: [{ t: t.einstieg_t, p: t.einstieg, f: 'var(--accent)' }, { t: t.ausstieg_t, p: t.ausstieg, f: t.r > 0 ? 'var(--long)' : 'var(--bad)' }] })}
      <p class="kf-s">${wasPassiert(t)}</p>
      <table class="kalk"><tr><th>Einstieg</th><td>${zeitKurz(t.einstieg_t)}</td><td>${usd(t.einstieg)}</td></tr>
        <tr><th>Ausstieg</th><td>${zeitKurz(t.ausstieg_t)}</td><td>${usd(t.ausstieg)}</td></tr>
        <tr><th>Stop am Anfang</th><td>${z(einheitPct, 1)} % entfernt</td><td>${usd(t.stop)}</td></tr>
        ${t.mfe_r == null ? '' : `<tr><th>Unterwegs</th><td>am besten ${rText(t.mfe_r)}</td><td>am schlechtesten ${rText(t.mae_r)}</td></tr>`}
        <tr><th>Ergebnis</th><td>${rText(brutto)} vor Kosten</td><td>${rText(-kosten)} Kosten</td></tr>
        <tr><th>Mit Futures-Kosten</th><td></td><td>${rText(t.r_futures)}</td></tr></table>
      ${eur == null ? '' : `<p class="kf-s">Mit ${z(opt.kapital, 0)} € Kapital und 1 % Risiko je Trade wären das ${vz(eur, 2)} € gewesen.</p>`}</details>`;
  }

  function kalenderHtml(trades, monat, startMs) {
    const [j, m] = monat.split('-').map(Number), tage = new Date(Date.UTC(j, m, 0)).getUTCDate();
    const versatz = (new Date(Date.UTC(j, m - 1, 1)).getUTCDay() + 6) % 7, proTag = {};
    for (const t of trades) (proTag[tagKey(t.ausstieg_t)] = proTag[tagKey(t.ausstieg_t)] || []).push(t);
    const start = tagKey(startMs); let summe = 0, anzahl = 0, zellen = '<i></i>'.repeat(versatz);
    for (let d = 1; d <= tage; d++) {
      const key = `${monat}-${String(d).padStart(2, '0')}`, l = proTag[key];
      if (!l) { zellen += `<span class="${key < start ? 'vor' : ''}">${d}</span>`; continue; }
      const r = l.reduce((a, t) => a + t.r, 0); summe += r; anzahl += l.length;
      zellen += `<button type="button" class="${r > 0 ? 'plus' : 'minus'}" data-kfoeffne="${key}" aria-label="${d}.: ${l.length} Trade${l.length > 1 ? 's' : ''}, ${rText(r)}">${d}<small>${vz(r, 1)}</small></button>`;
    }
    const titel = new Date(Date.UTC(j, m - 1, 15)).toLocaleDateString('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return `<div class="kf-kh"><button type="button" data-kfmonat="-1" aria-label="Monat zurück">‹</button><b>${titel}</b><button type="button" data-kfmonat="1" aria-label="Monat vor">›</button></div>
      <div class="kf-kal">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(w => `<em>${w}</em>`).join('')}${zellen}</div>
      <p class="kf-s">${anzahl ? `${anzahl} Trade${anzahl > 1 ? 's' : ''} beendet, zusammen ${rText(summe)}. Tag antippen öffnet den Trade.` : 'In diesem Monat wurde kein Test-Trade beendet.'}</p>`;
  }

  function gruppen(trades) {
    const zeile = (n, l) => { const s = statistik(l); return s.n ? `<tr><th>${n}</th><td>${s.n}</td><td>${s.gewinner}</td><td class="${kl(s.summe)}">${rText(s.summe)}</td></tr>` : ''; };
    return `<table class="kalk"><tr><th></th><td class="kopf">Trades</td><td class="kopf">im Plus</td><td class="kopf">Summe</td></tr>
      ${Object.keys(NAMEN).map(c => zeile(NAMEN[c], trades.filter(t => t.coin === c))).join('')}
      ${zeile('Long', trades.filter(t => t.seite === 1))}${zeile('Short', trades.filter(t => t.seite === -1))}</table>`;
  }

  function bilanzHtml(KP, KP3, opt) {
    if (!KP && !KP3) return '';
    const o = opt || {}, alle = zusammen(KP, KP3), v3 = statistik((KP3 || {}).trades), v2 = statistik((KP || {}).trades);
    const f3 = statistik((KP3 || {}).trades, 'r_futures'), f2 = statistik((KP || {}).trades, 'r_futures');
    const start = (KP3 || KP).start_ms, haupt = v3.n || !v2.n ? v3 : v2;
    const fertig = new Date(start + MINDEST / TRADES_JAHR * 365 * 864e5).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    const zeile = (t, a, b, f) => `<tr><th>${t}</th><td>${f(a)}</td><td>${f(b)}</td></tr>`;
    return `<section class="kf"><div class="kf-t"><span class="kf-test">Test</span> <h2>Paper-Phase seit ${datum(start, { day: '2-digit', month: '2-digit' })}</h2></div>
      <div class="kf-fort"><div style="width:${Math.min(100, haupt.n / MINDEST * 100).toFixed(1)}%"></div></div>
      <p class="kf-s"><b>${haupt.n} von ${MINDEST} Trades</b>, ab denen eine Aussage erlaubt ist. Im Backtest-Tempo wäre das etwa ${fertig}.</p>
      ${haupt.n ? kurveSvg(v3.kurve, v2.kurve) : ''}
      <p class="kf-s">${einordnung(haupt)}</p>
      <table class="kalk"><tr><th></th><td class="kopf">V3 (strenger)</td><td class="kopf">V2</td></tr>
        ${zeile('Trades', v3, v2, s => s.n)}
        ${zeile('im Plus', v3, v2, s => s.n ? `${s.gewinner} (${z(s.treffer * 100, 0)} %)` : '—')}
        ${zeile('Summe, Bybit-Kosten', v3, v2, s => s.n ? `<span class="${kl(s.summe)}">${rText(s.summe)}</span>` : '—')}
        ${zeile('Summe, Futures-Kosten', f3, f2, s => s.n ? `<span class="${kl(s.summe)}">${rText(s.summe)}</span>` : '—')}
        ${zeile('Schnitt je Trade', v3, v2, s => rText(s.mittel))}
        ${zeile('größter Rückgang', v3, v2, s => rText(s.rueckgang))}
        <tr><th>Backtest je Trade</th><td>+0,02 R</td><td>−0,06 R</td></tr></table>
      <p class="kf-f">1 R ist der Betrag, den ein Trade am Stop kostet. V3 nimmt nur starke Ausbruchskerzen in Richtung des Tagestrends. Echtgeld bleibt gesperrt, bis die Ergebnisse nach Kosten reichen und du ausdrücklich zustimmst.</p>
      ${alle.length ? `<h3>Kalender</h3><div data-kfkal>${kalenderHtml(alle, o.monat || tagKey(o.jetzt || Date.now()).slice(0, 7), start)}</div>
      <h3>Journal</h3>${alle.slice().reverse().map(t => tradeHtml(t, o)).join('')}
      <h3>Nach Coin und Richtung</h3>${gruppen(alle)}` : ''}</section>`;
  }

  function testHtml(KP, KP3) {
    if (!KP && !KP3) return '';
    const lagen = Object.keys(NAMEN).map(c => lageCoin(c, KP, KP3)).filter(Boolean), v = statistik((KP3 || KP).trades);
    return `<section class="kf"><div class="kf-t"><span class="kf-test">Test</span> <h2>Paper-Phase</h2></div>
      <p class="kf-satz">${kopfSatz(lagen)}</p>
      <p class="kf-s">${v.n ? `Bisher ${v.n} Test-Trades, zusammen ${rText(v.summe)} nach Bybit-Kosten.` : 'Bisher kein abgeschlossener Test-Trade.'} Keine Kaufempfehlung, kein echtes Geld.</p>
      <p class="kf-l"><button type="button" data-kftab="0">Lage mit Charts</button><button type="button" data-kftab="8">Bilanz und Journal</button></p></section>`;
  }

  return { lageHtml, coinHtml, bilanzHtml, testHtml, kalenderHtml, statistik, einordnung, tradeHtml, hoechstens, lageCoin, zusammen, kerzenSvg, wasPassiert, kopfSatz, tagKey };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Kurzfrist;
