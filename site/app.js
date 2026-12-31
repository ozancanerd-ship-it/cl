/* App-Oberflaeche (26.12.2026): Start, Handeln, Depot, Verlauf, Mehr und die Coin-Seite.

   Reine Funktionen: ein Zustand x rein, HTML raus. Rechnen tun Kurzfrist, Uebung und
   Kalkulator; hier wird nur gezeigt. Verdrahtet wird im Template (App-Rahmen). */
const App = (() => {
  const F = typeof Kurzfrist !== 'undefined' ? Kurzfrist : require('./kurzfrist.js');
  const U = typeof Uebung !== 'undefined' ? Uebung : require('./uebung.js');
  const K = typeof Kalkulator !== 'undefined' ? Kalkulator : require('./kalkulator.js');
  const Z = typeof Zeitebenen !== 'undefined' ? Zeitebenen : require('./analyse.js');
  const COINS = { BTC: ['Bitcoin', '₿', '#F7931A'], ETH: ['Ethereum', 'Ξ', '#7C8FF0'], SOL: ['Solana', 'S', '#19C39A'] };
  const H4 = 4 * 3600e3;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ok = v => typeof v === 'number' && isFinite(v);
  const z = (v, d) => ok(v) ? v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
  const preis = v => !ok(v) ? '—' : z(v, Math.abs(v) >= 10000 ? 0 : Math.abs(v) >= 1 ? 2 : 4);
  const usd = v => preis(v) + ' $';
  const eur = (v, d) => ok(v) ? z(v, d == null ? 2 : d) + ' €' : '—';
  const mit = (v, d, e) => ok(v) ? (v > 0 ? '+' : v < 0 ? '−' : '') + z(Math.abs(v), d) + e : '—';
  const proz = v => mit(v, 2, ' %');
  const farbe = v => v > 0 ? 'plus' : v < 0 ? 'minus' : '';
  const uhr = t => new Date(t).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
  const naechste = jetzt => (Math.floor(jetzt / H4) + 1) * H4;
  const dauer = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} Std. ${m % 60} Min.` : `${m} Min.`; };

  const I = {   // Strich-Symbole, 24er Raster
    rechts: 'M9 5l7 7-7 7', zurueck: 'M15 5l-7 7 7 7', glocke: 'M6 16v-5a6 6 0 1 1 12 0v5l2 2H4zM10 21h4', plus: 'M12 5v14M5 12h14', schild: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.500-1-8-4-8-9V6z',
    kerzen: 'M7 4v16M4 8h6v7H4zM17 3v18M14 7h6v6h-6z', chart: 'M4 20V4M4 20h16M8 15l4-5 3 3 5-7', lupe: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM16.500 16.500L21 21', buch: 'M4 5c3-1.500 6-1 8 1 2-2 5-2.500 8-1v14c-3-1.500-6-1-8 1-2-2-5-2.500-8-1zM12 6v14',
    news: 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 13h7', chat: 'M4 5h16v11H9l-5 4z', sync: 'M4 12a8 8 0 0 1 14-5l2 2M20 5v4h-4M20 12a8 8 0 0 1-14 5l-2-2M4 19v-4h4',
    system: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4.500v5M6 14.500v5', liste: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', archiv: 'M4 5h16v4H4zM6 9v10h12V9M10 13h4', depot: 'M4 8h16v11H4zM9 8V5h6v3', ok: 'M5 12.500l4.500 4.500L19 7' };
  const icon = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`;
  function marke(sym, name) {
    const c = COINS[sym]; if (c) return `<span class="mk" style="--m:${c[2]}" aria-hidden="true">${c[1]}</span>`;
    let h = 0; for (const b of String(sym)) h = (h * 31 + b.charCodeAt(0)) % 360;
    return `<span class="mk" style="--m:hsl(${h} 45% 52%)" aria-hidden="true">${esc(String(name || sym).slice(0, 1).toUpperCase())}</span>`;
  }

  function funke(werte, b, h) {
    const w = (werte || []).filter(ok); if (w.length < 2) return '<span></span>';
    const lo = Math.min(...w), sp = Math.max(...w) - lo || 1;
    const p = w.map((v, i) => `${(i / (w.length - 1) * b).toFixed(1)} ${(h - 2 - (v - lo) / sp * (h - 4)).toFixed(1)}`);
    return `<svg class="funke ${w[w.length - 1] >= w[0] ? 'plus' : 'minus'}" viewBox="0 0 ${b} ${h}" aria-hidden="true"><path d="M${p.join('L')}"/></svg>`;
  }

  /* Wert der HEUTIGEN Positionen ueber die letzten 90 Tage. Werte ohne Verlauf gehen mit dem
     heutigen Wert ein. Das ist kein Kontoverlauf: Kaeufe und Verkaeufe kennt die App nicht. */
  function depotVerlauf(pos, verlauf) {
    const n = Math.max(0, ...pos.map(p => (verlauf[p.scan] || []).length)); if (n < 2) return null;
    const mitV = pos.filter(p => (verlauf[p.scan] || []).length === n && p.eur > 0), rest = pos.filter(p => !mitV.includes(p)).reduce((a, p) => a + (p.eur || 0), 0);
    if (!mitV.length) return null;
    const reihe = []; for (let i = 0; i < n; i++) reihe.push(rest + mitV.reduce((a, p) => { const k = verlauf[p.scan]; return a + p.eur * k[i] / k[n - 1]; }, 0));
    return { reihe, ohne: pos.length - mitV.length };
  }

  /* Die Bedingungen eines Signals, einmal fuer alle Bildschirme. ``lf``: die laufende Kerze,
     so wie das Sofort-Signal sie sieht. Ohne sie bleibt es bei der letzten fertigen Kerze. */
  function schritte(l, lf) {
    if (!l) return [];
    const x = l.x, vol = x.volumen_noetig > 0 ? x.volumen_letzte / x.volumen_noetig * 1.5 : null, auf = l.s === 1;
    if (!l.s) return [{ ok: false, t: '4-Stunden-Schnitt 50', w: 'unklar' }, { ok: false, t: 'Tagesschluss', w: '—' }, { ok: false, t: 'Ausbruch', w: '—' }, { ok: false, t: 'Volumen', w: '—' }];
    return [{ ok: true, t: '4-Stunden-Schnitt 50', w: auf ? 'steigt' : 'fällt' }, { ok: l.tag === true, t: 'Tagesschluss', w: l.tag == null ? '—' : l.tag === auf ? 'über Schnitt 20' : 'unter Schnitt 20' },
      { ok: !!lf && l.ueber, t: 'Ausbruch', w: l.ueber ? (lf ? `${auf ? 'über' : 'unter'} der Marke` : `Schluss ${l.schluss ? uhr(l.schluss) : ''} zählt`) : `noch ${z(l.abstand, 1)} %` },
      { ok: !!lf && lf.vol_faktor > 1.5, t: 'Volumen', w: lf ? `${z(lf.vol_faktor, 1)} von 1,5` : vol == null ? '—' : `${z(vol, 1)} von 1,5` },
      ...(lf ? [{ ok: lf.koerper_atr > 0.5 && (auf ? lf.abstand_hoch : lf.abstand_tief) <= 0.3, t: 'Kräftige Kerze', w: lf.koerper_atr <= 0.5 ? 'noch zu klein' : (auf ? lf.abstand_hoch : lf.abstand_tief) <= 0.3 ? 'ja' : 'lief zurück' }] : [])];
  }
  const laufend = (x, c) => { const q = (((x.KPS || {}).status || {})[c] || {}).laufend; return q && x.jetzt >= q.start_t && x.jetzt < q.start_t + 4 * 3600e3 + 20 * 60000 ? q : null; };
  const lage = (x, c) => F.lageCoin(c, x.KP, x.KP3, (x.live[c] || {}).p, x.KPS);

  function coinZeile(x, c) {
    const l = lage(x, c); if (!l) return '';
    const pct = (x.live[c] || {}).pct, unter = l.offen ? 'Test-Position offen' : !l.s ? 'keine klare Richtung' : l.ueber ? 'am Auslöser' : `${z(l.abstand, 1)} % bis ${l.s === 1 ? 'Long' : 'Short'}`;
    return `<button type="button" class="zl" data-coin-auf="${c}">${marke(c)}<span class="zl-n"><b>${COINS[c][0]}</b><small>${unter}</small></span>${funke((l.x.kerzen || []).map(k => k[4]), 64, 30)}<span class="zl-w"><b>${usd(l.kurs)}</b><small class="${farbe(pct)}">${proz(pct)}</small></span></button>`;
  }

  /* Alte oder fehlende Signaldaten muessen auffallen: sonst sieht Stillstand wie Ruhe aus. */
  function warnung(x) {
    const q = x.KP3 || x.KP, l = [];
    if (!q) l.push('Die Signaldaten sind gerade nicht erreichbar.');
    else {
      const alt = x.jetzt - Date.parse(q.stand);
      if (!(alt < 90 * 60000)) l.push(isFinite(alt) ? `Die Signale sind ${dauer(alt)} alt. Bis neue da sind, zählt hier nichts.` : 'Der Stand der Signale ist unbekannt.');
      if ((q.fehler || []).length) l.push('Beim letzten Signal-Lauf fehlten Daten: ' + q.fehler.join(', '));
    }
    if (x.alt) l.push(x.alt);
    return l.map(t => `<p class="hin">${esc(t)}</p>`).join('');
  }

  function signalKarte(x) {
    const an = x.anstehend.filter(s => !s.zu);
    if (an.length) return `<button type="button" class="hk an" data-seite="6" data-teil="signale"><small>Neues Übungssignal</small><b>${COINS[an[0].coin][0]} ${an[0].seite === 1 ? 'Long' : 'Short'}</b><span>Ansehen und entscheiden</span>${icon('rechts')}</button>`;
    const ls = Object.keys(COINS).map(c => lage(x, c)).filter(Boolean), auf = ls.filter(l => l.offen);
    if (auf.length) return auf.map(l => { const o = l.offen, r = o.seite * (l.kurs - o.einstieg) / Math.abs(o.einstieg - o.stop_start);
      return `<button type="button" class="hk" data-coin-auf="${l.coin}"><small>Test-Position läuft</small><b>${l.name} ${o.seite === 1 ? 'Long' : 'Short'} <em class="${farbe(r)}">${mit(r, 2, ' R')}</em></b><span>Stop bei ${usd(o.stop)}${o.einstand ? ', auf Einstieg' : ''}</span>${icon('rechts')}</button>`; }).join('');
    const n = ls.filter(l => l.abstand != null).sort((a, b) => a.abstand - b.abstand)[0];
    if (!n) return `<div class="hk"><small>Nächstes Signal</small><b>Gerade keins in Sicht</b><span>Kein Coin hat eine klare Richtung.</span></div>`;
    const weg = Math.max(4, Math.min(100, 100 - n.abstand / (n.stopPct || 5) * 100));
    return `<button type="button" class="hk" data-coin-auf="${n.coin}"><small>Nächstes mögliches Signal</small><b>${n.name} ${n.s === 1 ? 'Long' : 'Short'}</b>
      <span class="balken"><i style="width:${n.ueber ? 100 : weg.toFixed(0)}%"></i></span><span>${n.ueber ? 'Am Auslöser' : `Noch ${z(n.abstand, 1)} %`}<u>Prüfung jede volle Stunde</u></span>${icon('rechts')}</button>`;
  }

  const kopfWert = (titel, wert, zusatz) => `<div class="gw"><small>${titel}</small><strong>${wert}</strong>${zusatz}</div>`;
  const abschnitt = (t, inhalt, link) => `<section class="ab"><header><h2>${t}</h2>${link || ''}</header>${inhalt}</section>`;
  const segment = (gruppe, wahl, teile) => `<div class="seg" role="tablist">${teile.map(([k, t]) => `<button type="button" role="tab" aria-selected="${k === wahl}" data-seg="${gruppe}:${k}">${t}</button>`).join('')}</div>`;

  function vermoegen(x) {
    const d = x.depot;
    if (!d || !d.pos.length) return `<div class="leerk"><b>Trag dein Depot ein</b><p>Dann siehst du hier dein Vermögen, den Verlauf und Warnungen zu jedem Wert.</p><button type="button" class="kn" data-seite="17" data-eingabe="1">Positionen eintragen</button></div>`;
    const seit = { '1W': '1 Woche', '1M': '1 Monat', '3M': '3 Monaten' }[x.raum], v = d.verlauf, r = v ? v.reihe.slice(-({ '1W': 8, '1M': 31, '3M': 90 }[x.raum] || 31)) : null, diff = r ? d.wert - r[0] : null;
    return `${kopfWert('Vermögen', eur(d.wert), `<span class="${farbe(diff)}">${diff == null ? '' : `${mit(diff, 2, ' €')} (${mit(diff / r[0] * 100, 1, ' %')}) in ${seit}`}</span>`)}
      ${r ? `<canvas class="gch" data-chart="depot" data-h="150" style="height:150px" aria-label="Verlauf der heutigen Positionen"></canvas>${raumWahl('depot', x.raum, ['1W', '1M', '3M'])}` : ''}`;
  }
  const raumWahl = (g, wahl, l) => `<div class="rw">${l.map(r => `<button type="button" aria-pressed="${r === wahl}" data-raum="${g}:${r}">${r}</button>`).join('')}</div>`;

  function start(x) {
    const s = F.statistik((x.KP3 || {}).trades), u = x.ueb, by = bybit(x), kr = krakenKonto(x);
    return `<div class="sp"><div class="haupt">${vermoegen(x)}</div><div class="neben">
      ${x.wartet ? '' : warnung(x)}${signalKarte(x)}
      ${x.pushFehlt ? '<button type="button" class="ka2 breit" data-seite="15"><small>Auf diesem Gerät noch aus</small><b>Meldungen einschalten</b><span>Ein Signal gilt nur 30 Minuten. So verpasst du keins.</span></button>' : ''}
      ${abschnitt('Coins', `<div class="li">${Object.keys(COINS).map(c => coinZeile(x, c)).join('')}</div>`)}
      <div class="zwei"><button type="button" class="ka2" data-seite="6" data-teil="uebung"><small>Übungskonto</small><b>${eur(u.konto)}</b><span class="${farbe(u.konto - u.start)}">${u.konto === u.start ? 'Startkapital' : mit(u.konto - u.start, 2, ' €')}</span></button>
        <button type="button" class="ka2" data-seite="8"><small>Teststrategie</small><b class="${farbe(s.summe)}">${s.n ? mit(s.summe, 2, ' R') : '—'}</b><span>${s.n} von 30 Trades</span></button></div>
      ${by ? `<button type="button" class="ka2 breit" data-seite="3"><small>Bybit-Konto</small><b>${by.eur ? eur(by.eur) : usd(by.usd)}</b><span>${z(by.frei, 2)} USDC frei, Stand ${uhr(by.zeit)} Uhr</span></button>` : ''}
      ${kr ? `<button type="button" class="ka2 breit" data-seite="3"><small>Kraken-Konto</small><b>${eur(kr.eur)}</b><span>Stand ${uhr(kr.zeit)} Uhr</span></button>` : ''}
      ${x.todo.length ? abschnitt('Zu tun im Depot', `<div class="li">${x.todo.slice(0, 3).map(t => `<button type="button" class="zl" data-pos="${esc(t.key)}">${marke(t.sym, t.name)}<span class="zl-n"><b>${esc(t.name)}</b><small>${esc(t.text)}</small></span>${icon('rechts')}</button>`).join('')}</div>`) : ''}
      ${x.termine.length ? abschnitt('Wichtige Termine', `<div class="li">${x.termine.slice(0, 3).map(t => `<div class="zl"><span class="tm">${esc(t.wann)}</span><span class="zl-n"><b>${esc(t.titel)}</b><small>${esc(t.land)}</small></span></div>`).join('')}</div>`) : ''}
      </div></div>`;
  }

  /* Gemessen in docs/ZEITEBENEN-2026-12-ERGEBNIS.json (ab 2024, vier Tage voraus, ohne Kosten). */
  const MESSUNG = { alle_auf: [325, 52, 0.75], eher_auf: [1098, 46, 0.05], gemischt: [426, 49, -0.06], eher_ab: [1134, 52, 0.33], alle_ab: [200, 52, -0.52] };
  const messLage = es => { const s = ['1h', '4h', '1T', '1W'].map(id => (es.find(e => e && e.id === id) || {}).richtung); if (s.some(v => v == null)) return null; const n = s.reduce((a, b) => a + b, 0); return n === 4 ? 'alle_auf' : n === -4 ? 'alle_ab' : n > 0 ? 'eher_auf' : n < 0 ? 'eher_ab' : 'gemischt'; };
  const TREND = r => r === 1 ? 'aufwärts' : r === -1 ? 'abwärts' : 'unklar', TK = r => r === 1 ? 'plus' : r === -1 ? 'minus' : '';
  function lesung(e, kurs) {
    const t = [];
    t.push(e.richtung ? `Der Schlusskurs liegt ${e.richtung === 1 ? 'über' : 'unter'} beiden Durchschnitten, und der schnelle liegt ${e.richtung === 1 ? 'über' : 'unter'} dem langsamen.` : 'Kurs und Durchschnitte sind sich nicht einig. Ein klarer Trend fehlt.');
    t.push(e.struktur === 1 ? 'Hochs und Tiefs steigen.' : e.struktur === -1 ? 'Hochs und Tiefs fallen.' : 'Hochs und Tiefs zeigen keine einheitliche Folge.');
    if (e.richtung && e.struktur === -e.richtung) t.push('Das passt nicht zum Trend.');
    if (e.rsi != null) t.push(e.rsi >= 70 ? `RSI ${z(e.rsi, 0)}: stark gelaufen.` : e.rsi <= 30 ? `RSI ${z(e.rsi, 0)}: stark gefallen.` : `RSI ${z(e.rsi, 0)}: im mittleren Bereich.`);
    if (e.vol != null) t.push(e.vol >= 1.5 ? `Viel Volumen, ${z(e.vol, 1)}-mal so viel wie üblich.` : e.vol < 0.6 ? `Wenig Volumen, nur ${z(e.vol, 1)}-mal so viel wie üblich.` : 'Volumen im üblichen Rahmen.');
    return `<p>${t.join(' ')}</p><dl><dt>Widerstand darüber</dt><dd>${e.oben ? `${usd(e.oben)} (${mit((e.oben / kurs - 1) * 100, 1, ' %')})` : 'keiner in Sicht'}</dd><dt>Unterstützung darunter</dt><dd>${e.unten ? `${usd(e.unten)} (${mit((e.unten / kurs - 1) * 100, 1, ' %')})` : 'keine in Sicht'}</dd><dt>Übliche Schwankung je Kerze</dt><dd>${z(e.atrPct, 2)} %</dd></dl>`;
  }
  function analyse(x, l) {
    const es = x.ebenen || [], da = es.filter(Boolean);
    if (!da.length) return `<div class="ka3"><h2>Analyse aller Zeitebenen</h2><p class="kl">${x.ebenenFehler ? esc(x.ebenenFehler) : 'Kerzen werden geladen …'}</p></div>`;
    const g = Z.gesamt(es), m = Z.marken(es, l.kurs), [, ku, gr] = g.gruppen, ml = messLage(es), me = ml && MESSUNG[ml];
    const halb = x.ebenenLaedt && da.length < Z.TF.length;
    const bild = halb ? 'Die Zeitebenen werden geladen. Das Fazit kommt, wenn alle da sind.' : gr.richtung && ku.richtung === gr.richtung ? `Kurze und große Ebenen zeigen beide ${TREND(gr.richtung)}. Das Bild ist einheitlich.`
      : gr.richtung && ku.richtung === -gr.richtung ? `Kurz geht es ${TREND(ku.richtung)}, im großen Bild ${TREND(gr.richtung)}. Ein Trade in die kurze Richtung läuft also gegen das große Bild.`
      : gr.richtung ? `Das große Bild zeigt ${TREND(gr.richtung)}, die kurzen Ebenen sind gemischt.` : ku.richtung ? `Kurz geht es ${TREND(ku.richtung)}, im großen Bild fehlt eine klare Richtung.` : 'Weder kurz noch groß gibt es eine klare Richtung. Abwarten ist hier normal.';
    const zeile = e => { const auf = x.tf === e.id; return `<button type="button" class="ze${auf ? ' offen' : ''}" data-tf="${e.id}" aria-expanded="${auf}"><b>${e.name}</b><span class="${TK(e.richtung)}">${TREND(e.richtung)}</span><span class="zr"><i style="left:${e.rsi == null ? 50 : z(Math.max(2, Math.min(98, e.rsi)), 0)}%"${e.rsi == null ? ' hidden' : ''}></i></span><em>${e.rsi == null ? '—' : z(e.rsi, 0)}</em></button>${auf ? `<div class="zt2">${lesung(e, l.kurs)}</div>` : ''}`; };
    const mk = (t, li, k) => `<div><small>${t}</small>${li.length ? li.map(q => `<span><b class="${k}">${usd(q.p)}</b><small>${mit((q.p / l.kurs - 1) * 100, 1, ' %')}, ${q.von}</small></span>`).join('') : '<span>keine in Sicht</span>'}</div>`;
    return `<div class="ka3"><header><h2>Analyse aller Zeitebenen</h2></header>
      <div class="zg">${g.gruppen.map(q => `<div><small>${q.name}</small><b class="${halb ? '' : TK(q.richtung)}">${q.n && !halb ? (q.richtung ? TREND(q.richtung) : 'gemischt') : '—'}</b></div>`).join('')}</div>
      <p class="zb">${bild}</p>
      <div class="zk"><span>Ebene</span><span>Trend</span><span>RSI 0 bis 100</span></div>${Z.TF.map(([id, , n]) => { const e = da.find(q => q.id === id); return e ? zeile(e) : `<div class="ze leer2"><b>${n}</b><span>${x.ebenenLaedt ? 'lädt' : 'zu wenig Daten'}</span></div>`; }).join('')}
      <p class="kl">Hier zählt ein Trend erst, wenn auch die Durchschnitte 20 und 50 geordnet sind. Das ist strenger als der Signal-Check. Tippe auf eine Ebene für Chart und Erklärung. ${g.auf} zeigen aufwärts, ${g.ab} abwärts, ${g.n - g.auf - g.ab} unklar.</p></div>
      <div class="ka3"><h2>Wichtige Marken</h2><div class="zm">${mk('Darüber', m.oben, 'minus')}${mk('Darunter', m.unten, 'plus')}</div>
        <p class="kl">Marken sind frühere Hochs und Tiefs, an denen der Kurs schon gedreht hat. ${m.oben[1] ? `Über ${usd(m.oben[0].p)} liegt die nächste bei ${usd(m.oben[1].p)}. ` : ''}${m.unten[1] ? `Unter ${usd(m.unten[0].p)} liegt die nächste bei ${usd(m.unten[1].p)}.` : ''}</p></div>
      ${me ? `<div class="ka3"><h2>Wie viel ist das wert?</h2><p class="zb">Seit 2024 gab es ${z(me[0], 0)} ähnliche Lagen bei Bitcoin, Ethereum und Solana. Vier Tage später stand der Kurs in <b>${me[1]} %</b> davon höher, im Schnitt ${mit(me[2], 2, ' %')} vor Kosten.</p><p class="kl">Das ist fast ein Münzwurf. Die Zeitebenen zeigen dir, wo du stehst. Ein Signal entsteht nur, wenn der Signal-Check oben alle Punkte erfüllt.</p></div>` : ''}`;
  }

  function coin(x) {
    const c = x.coin, l = lage(x, c); if (!l) return `${warnung(x)}<div class="leerk"><b>Keine Daten</b><p>Die Kurse für diesen Coin sind gerade nicht erreichbar.</p></div>`;
    const pct = (x.live[c] || {}).pct, lf = laufend(x, c), st = schritte(l, lf), n = st.filter(s => s.ok).length, o = l.offen, wort = l.s === 1 ? 'Long' : 'Short';
    const g = l.marke && !o ? K.rechne({ kapital: x.ueb.konto, risikoPct: x.risiko, einstieg: l.marke, stop: l.stop, richtung: l.s === 1 ? 'long' : 'short', annahmen: K.KRAKEN }) : null;
    return `<div class="sp"><div class="haupt"><div class="ck">${marke(c)}<div class="gw"><small>Live-Kurs</small><strong>${usd(l.kurs)}</strong><span class="${farbe(pct)}">${proz(pct)} in 24 Std.</span></div>
        <button type="button" class="rund" data-typ aria-label="${x.typ === 'kerzen' ? 'Als Linie zeigen' : 'Als Kerzen zeigen'}">${icon(x.typ === 'kerzen' ? 'chart' : 'kerzen')}</button></div>
      ${x.kerzenDa ? '<canvas class="gch gross" data-chart="coin" data-h="300" style="height:300px"></canvas>' : `<div class="gch gross laedt">${x.ebenenFehler ? 'Kerzen gerade nicht erreichbar' : 'Chart lädt'}</div>`}
      <div class="rw tfs">${Z.TF.map(([id, , n]) => `<button type="button" aria-pressed="${id === x.tf}" aria-label="${n}" data-tf="${id}">${id === '1M' ? '1Mo' : id}</button>`).join('')}</div>
      ${x.typ === 'kerzen' ? '<p class="kl leg"><i style="background:var(--g3)"></i>Durchschnitt 20 <i style="background:var(--g4)"></i>Durchschnitt 50</p>' : ''}</div>
      <div class="neben">${warnung(x)}${o ? `<div class="ka3"><h2>Test-Position</h2><dl><dt>Einstieg</dt><dd>${usd(o.einstieg)}</dd><dt>Stop</dt><dd>${usd(o.stop)}</dd><dt>Stand</dt><dd class="${farbe(o.seite * (l.kurs - o.einstieg))}">${mit(o.seite * (l.kurs - o.einstieg) / Math.abs(o.einstieg - o.stop_start), 2, ' R')}</dd></dl></div>` : ''}
      <div class="ka3"><header><h2>Signal-Check</h2><b class="zahl">${n}/${st.length}</b></header><ol class="st">${st.map(s => `<li class="${s.ok ? 'an' : ''}"><i>${s.ok ? icon('ok') : ''}</i><span>${s.t}</span><b>${s.w}</b></li>`).join('')}</ol>
        <p class="kl">${l.s ? `${lf ? 'Erst wenn alle fünf stimmen, entsteht ein Test-Signal.' : 'Erst wenn alles stimmt und die Kerze kräftig ist, entsteht ein Test-Signal.'} Geprüft wird zu jeder vollen Stunde.${lf ? ` Volumen und Kerze: laufende 4-Stunden-Kerze, Stand ${uhr(lf.bis_t)} Uhr.` : ''}` : 'Kurs und Trend sind sich nicht einig. Gerade ist kein Signal möglich.'}</p></div>
      ${analyse(x, l)}
      ${g ? `<div class="ka3"><header><h2>So sähe der Trade aus</h2><span class="ri ${l.s === 1 ? 'plus' : 'minus'}">${wort}</span></header>
        <div class="dr"><div><small>Auslöser</small><b>${usd(l.marke)}</b></div><div><small>Stop</small><b class="minus">${usd(l.stop)}</b></div><div><small>Abstand</small><b>${z(l.stopPct, 1)} %</b></div></div>
        <label class="rg">Risiko <output data-r="risiko">${z(x.risiko, 1)} %</output><input type="range" min="0.5" max="2" step="0.5" value="${x.risiko}" data-risiko aria-label="Risiko je Trade in Prozent"></label>
        <dl data-r="rechnung">${rechnung(g)}</dl><p class="kl">Gerechnet mit ${eur(x.ueb.konto, 0)} Spielgeld und den Gebühren von Kraken-Futures. Kein Kaufrat.</p></div>` : ''}
      ${l.marke && !o ? kontoZettel(x, c, l.s, l.marke, l.stop, false) : ''}
      <button type="button" class="kn zweit" data-profi="${c}">Profi-Chart mit Zonen</button></div></div>`;
  }
  const rechnung = g => `<dt>Einsatz</dt><dd>${eur(g.positionEur, 0)}</dd><dt>Verlust am Stop</dt><dd class="minus">−${eur(g.verlustStopEur)}</dd><dt>davon Gebühren</dt><dd>${eur(g.verlustStopEur * g.kostenAnteilR)}</dd><dt>Hebel</dt><dd>${g.geliehenEur > 0 ? z(g.hebel, 1) + 'x' : 'keiner'}</dd>`;

  /* Bybit-Konto (nur lesend). Alle Betraege kommen aus dem Konto, nie aus dem Uebungskonto. */
  function bybit(x) {
    const k = x.by && x.by.konto && x.by.konto.ok && x.by.konto.konto; if (!k || !(k.gesamtUsd > 0)) return null;
    const e = x.eurusd > 0 ? x.eurusd : null, coins = (k.coins || []).filter(c => c.usd >= 1).sort((a, b) => b.usd - a.usd);
    const usdc = (k.coins || []).find(c => c.coin === 'USDC');
    return { usd: k.gesamtUsd, eur: e ? k.gesamtUsd / e : null, coins, frei: usdc ? Math.max(0, usdc.menge - (usdc.gesperrt || 0)) : 0, zeit: Date.parse(x.by.konto.zeit), e };
  }
  const bybitListe = b => abschnitt('Bybit-Konto', `<div class="li">${b.coins.map(c => `<div class="zl">${marke(c.coin)}<span class="zl-n"><b>${esc((COINS[c.coin] || [c.coin])[0])}</b><small>${c.menge.toLocaleString('de-DE', { maximumFractionDigits: 6 })}</small></span><span class="zl-w"><b>${b.e ? eur(c.usd / b.e) : usd(c.usd)}</b><small>${z(c.usd / b.usd * 100, 0)} %</small></span></div>`).join('')}</div>
      <p class="kl">Direkt von Bybit gelesen, Stand ${uhr(b.zeit)} Uhr. Zusammen ${b.eur ? eur(b.eur) : usd(b.usd)}. Im Depotwert oben zählt nur, was du dort selbst eingetragen hast.</p>`);
  /* Was ein Trade mit dem echten Konto hiesse. Nur Kauf ohne Leihen: hoechstens das freie USDC. */
  const BYBIT_RISIKO = 0.5;
  function bybitPlan(b, einstieg, stop) {
    const ab = (einstieg - stop) / einstieg; if (!(ab > 0) || !(b.usd > 0)) return null;
    const kosten = 2 * 0.003, soll = b.usd * BYBIT_RISIKO / 100 / (ab + kosten), geld = Math.min(soll, b.frei);
    return { geld, menge: geld / einstieg, verlust: geld * (ab + kosten), gebuehr: geld * 0.005, knapp: geld < soll - 0.01, zuKlein: geld < 5 };
  }
  function bybitZettel(x, c, seite, einstieg, stop, signal) {
    const b = bybit(x); if (!b) return '';
    const kopf = `<div class="ka3"><h2>Mit deinem Bybit-Konto</h2>`;
    if (seite !== 1) return `${kopf}<p class="zb">Bei fallenden Kursen müsstest du dir bei Bybit EU Coins leihen. Das lohnte sich im Rückblick nicht. Hier würdest du aussetzen.</p></div>`;
    const p = bybitPlan(b, einstieg, stop); if (!p) return '';
    if (p.zuKlein) return `${kopf}<p class="zb">Dafür reicht dein freies Guthaben nicht: ${usd(b.frei)} in USDC, mindestens 5 $ sind nötig.</p></div>`;
    return `${kopf}<dl><dt>Kaufen für</dt><dd>${z(p.geld, 2)} USDC</dd><dt>Menge</dt><dd>${p.menge.toLocaleString('de-DE', { maximumFractionDigits: 6 })} ${c}</dd><dt>Stop</dt><dd>${usd(stop)}</dd><dt>Verlust am Stop</dt><dd class="minus">−${b.e ? eur(p.verlust / b.e) : usd(p.verlust)}</dd><dt>davon Gebühren</dt><dd>${b.e ? eur(p.gebuehr / b.e) : usd(p.gebuehr)}</dd></dl>
      <p class="kl">Gerechnet mit ${z(BYBIT_RISIKO, 1)} % Risiko und deinem echten Guthaben${p.knapp ? ', begrenzt durch dein freies USDC' : ''}. ${signal ? '' : 'Es gibt gerade kein Signal, das ist nur ein Beispiel. '}Mit Bybit-Gebühren blieb im Rückblick praktisch kein Gewinn übrig (+0,02 R je Trade). Die App führt nichts aus.</p></div>`;
  }

  /* Kraken-Futures: Menge aus dem echten Kontowert, gerundet auf Krakens kleinste Schritte.
     Kosten wie in der Studie: 0,10 % je Seite (Gebuehr und Abweichung). */
  const KRAKEN_SCHRITT = { BTC: 0.0001, ETH: 0.001, SOL: 0.01 }, KRAKEN_KOSTEN = 0.002, KRAKEN_HEBEL = 3;
  function krakenPlan(usdWert, c, einstieg, stop) {
    const ab = Math.abs(einstieg - stop) / einstieg, st = KRAKEN_SCHRITT[c]; if (!(ab > 0) || !(usdWert > 0) || !st) return null;
    const jeSchritt = st * einstieg, wert = Math.min(usdWert * BYBIT_RISIKO / 100 / (ab + KRAKEN_KOSTEN), usdWert * KRAKEN_HEBEL), n = Math.floor(wert / jeSchritt + 1e-9);
    return { menge: n * st, wert: n * jeSchritt, verlust: n * jeSchritt * (ab + KRAKEN_KOSTEN), noetig: jeSchritt * (ab + KRAKEN_KOSTEN) / (BYBIT_RISIKO / 100) };
  }
  function krakenZettel(x, c, seite, einstieg, stop, signal) {
    const k = krakenKonto(x), e = x.eurusd; if (!k || !(e > 0)) return '';
    const p = krakenPlan(k.eur * e, c, einstieg, stop); if (!p) return '';
    const kopf = '<div class="ka3"><h2>Mit deinem Kraken-Konto</h2>', hin = signal ? '' : 'Es gibt gerade kein Signal, das ist nur ein Beispiel. ';
    if (!(p.menge > 0)) return `${kopf}<p class="zb">Mit ${eur(k.eur)} geht dieser Trade nicht. Für die kleinste Menge bei ${z(BYBIT_RISIKO, 1)} % Risiko bräuchtest du etwa ${eur(Math.ceil(p.noetig / e), 0)}.</p><p class="kl">${hin}Die App führt nichts aus.</p></div>`;
    return `${kopf}<dl><dt>${seite === 1 ? 'Kaufen' : 'Verkaufen (Short)'}</dt><dd>${p.menge.toLocaleString('de-DE', { maximumFractionDigits: 4 })} ${c}</dd><dt>Wert</dt><dd>${eur(p.wert / e)}</dd><dt>Stop</dt><dd>${usd(stop)}</dd><dt>Verlust am Stop</dt><dd class="minus">−${eur(p.verlust / e)}</dd></dl>
      <p class="kl">${hin}Gerechnet mit ${z(BYBIT_RISIKO, 1)} % Risiko, deinem Kontowert von ${eur(k.eur)} und Kraken-Futures. Das Geld müsste dafür im Futures-Konto liegen. Die App führt nichts aus.</p></div>`;
  }
  /* Kraken geht vor: dort sind die Gebuehren rund ein Fuenftel. */
  const kontoZettel = (...a) => krakenZettel(...a) || bybitZettel(...a);

  function handeln(x) {
    const teil = x.teil, seg = segment('handeln', teil, [['signale', 'Signale'], ['uebung', 'Übung'], ['testnetz', 'Probelauf'], ['echt', 'Echtgeld']]);
    let h = '';
    if (teil === 'signale') {
      const an = x.anstehend; h = an.map(s => U.signalKarte(s, x.ueb.konto, x.KP3) + (s.zu ? '' : kontoZettel(x, s.coin, s.seite, s.kurs || s.einstieg, s.stop, true))).join('');
      const so = (x.KPS && x.KPS.offen) || [];
      h += so.map(o => { const jung = x.jetzt - o.einstieg_t <= 30 * 60000;
        return `<div class="kf-c ue-s"><small>${jung ? 'Neues Sofort-Signal' : 'Sofort-Signal läuft'}, Test</small><div class="kf-k"><b>${COINS[o.coin][0]} ${o.seite === 1 ? 'Long' : 'Short'}</b><span class="mono kf-kurs">${usd(o.einstieg)}</span></div>
          <p class="kf-s">Stop ${usd(o.stop)}, seit ${uhr(o.einstieg_t)} Uhr.</p>${jung ? '<p class="kf-l"><button type="button" data-seg="handeln:testnetz">Im Probelauf entscheiden</button></p>' : ''}</div>${jung ? kontoZettel(x, o.coin, o.seite, o.einstieg, o.stop, true) : ''}`; }).join('');
      const stunde = (Math.floor(x.jetzt / 3600e3) + 1) * 3600e3;
      if (!an.length && !so.length) h += `<div class="uh"><small>Nächste Prüfung</small><strong>${dauer(stunde - x.jetzt)}</strong><span>jede volle Stunde, wieder um ${uhr(stunde)} Uhr</span></div>`;
      h += `<details class="mehr"><summary>Wie oft prüft die App?</summary><p class="kf-s">Die Kurse laufen ständig mit. Zu jeder vollen Stunde prüft die App auf der laufenden 4-Stunden-Kerze, ob alles passt. Dann kommt das Signal sofort und nicht erst am Ende der Kerze. Beides läuft als Test nebeneinander. So schnitt es 2024 bis November 2026 nach Kosten ab:</p>
        <table class="kalk"><tr><th>Prüfung</th><td class="kopf">Trades</td><td class="kopf">je 1 € Risiko</td></tr><tr><th>jede Stunde</th><td>414</td><td class="up">+15 Cent</td></tr><tr><th>alle 4 Stunden</th><td>360</td><td class="up">+14 Cent</td></tr><tr><th>alle 15 Minuten</th><td>454</td><td class="up">+12 Cent</td></tr><tr><th>15-Min.-Kerzen</th><td>1.177</td><td class="dn">−10 Cent</td></tr></table>
        <p class="kf-s">Die ersten drei liegen so nah beieinander, dass der Unterschied Zufall sein kann. Auch ein Gewinn ist damit noch nicht bewiesen.</p></details>`;
      h += `<div class="ti">${Object.keys(COINS).map(c => { const l = lage(x, c); if (!l) return ''; const st = schritte(l, laufend(x, c));
        return `<button type="button" class="tk" data-coin-auf="${c}"><header>${marke(c)}<b>${l.name}</b><span class="ri">${l.offen ? 'Position offen' : l.s ? `${st.filter(q => q.ok).length} von ${st.length} für ${l.s === 1 ? 'Long' : 'Short'}` : 'kein Trend'}</span></header>
          <div class="tk-b">${st.slice(0, 4).map(s => `<span class="${s.ok ? 'an' : ''}"><i></i><small>${s.t.replace('4-Stunden-Schnitt 50', '4 Stunden').replace('Tagesschluss', 'Tag')}</small><b>${s.w}</b></span>`).join('')}</div></button>`; }).join('')}</div>`;
    } else if (teil === 'uebung') {
      const u = x.ueb, d = u.konto - u.start;
      h = `${kopfWert('Übungskonto', eur(u.konto), `<span class="${farbe(d)}">${d ? `${mit(d, 2, ' €')} (${mit(d / u.start * 100, 1, ' %')})` : 'Startkapital, reines Spielgeld'}</span>`)}
        ${u.zeilen.length ? `<div class="li">${u.zeilen.slice().reverse().map(w => `<div class="zl">${marke(w.coin)}<span class="zl-n"><b>${COINS[w.coin][0]} ${w.seite === 1 ? 'Long' : 'Short'}</b><small>${w.art === 'nein' ? 'abgelehnt' : w.art === 'offen' ? `offen, ${z(w.risikoPct, 1)} % Risiko` : 'beendet'}</small></span><span class="zl-w"><b class="${farbe(w.art === 'nein' ? w.r : w.eur)}">${w.art === 'nein' ? (w.r == null ? 'läuft' : `wäre ${mit(w.r, 2, ' R')}`) : w.eur == null ? '—' : mit(w.eur, 2, ' €')}</b></span></div>`).join('')}</div><button type="button" class="kn text" data-ue="reset">Übungskonto neu starten</button>`
          : `<div class="leerk"><b>Noch keine Trades</b><p>Sobald ein Signal kommt, kannst du es hier mit Spielgeld annehmen oder ablehnen. Das Konto rechnet Gebühren und Finanzierung wie bei Kraken-Futures ab.</p><button type="button" class="kn" data-seg="handeln:signale">Zu den Signalen</button></div>`}`;
    } else if (teil === 'echt') {
      const l = U.kriterien(x.KP3, x.krit), n = l.filter(k => k.ok).length, fehlt = 30 - F.statistik((x.KP3 || {}).trades).n;
      h = `<div class="uh"><small>Bis zum ersten echten Trade</small><strong>${n} von ${l.length}</strong><span class="balken"><i style="width:${n / l.length * 100}%"></i></span></div>
        <ol class="st gr">${l.map(k => `<li class="${k.ok ? 'an' : ''}"><i>${k.ok ? icon('ok') : ''}</i><span>${k.t}</span><b>${k.w}</b></li>`).join('')}</ol>
        <button type="button" class="kn" data-eh="hin">Zum Kaufen mit echtem Geld</button>
        ${fehlt > 0 ? `<div class="ka3"><h2>Wann ist es so weit?</h2><p class="zb">Im Rückblick gab es rund 124 Trades im Jahr. Für die fehlenden ${fehlt} dauert es damit etwa bis <b>${new Date(x.jetzt + fehlt / 124 * 365.25 * 864e5).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', month: 'long', year: 'numeric' })}</b>.</p></div>` : ''}
        <p class="kl">Diese Punkte hast du vorher festgelegt, damit nicht das Bauchgefühl entscheidet. Auch wenn alle stehen, ist ein Gewinn nicht sicher.</p>`;
    }
    return seg + `<div class="teil" data-t="${teil}">${teil === 'signale' && !x.wartet ? warnung(x) : ''}${h}</div>`;
  }

  function depot(x) {
    const d = x.depot, by = bybit(x); if (!d || !d.pos.length) return vermoegen(x)  + (by ? `<div style="margin-top:28px">${bybitListe(by)}</div>` : '') + krakenListe(krakenKonto(x));
    const p = d.pos.slice().sort((a, b) => (b.eur || 0) - (a.eur || 0)), top = p.slice(0, 5), rest = p.slice(5).reduce((a, q) => a + (q.eur || 0), 0);
    const F5 = ['var(--g1)', 'var(--g2)', 'var(--g3)', 'var(--g4)', 'var(--g5)'];
    return `<div class="sp"><div class="haupt">${kopfWert('Depotwert', eur(d.wert), `<span class="${farbe(d.gv)}">${mit(d.gv, 2, ' €')} seit Kauf${ok(d.gvPct) ? ` (${mit(d.gvPct, 1, ' %')})` : ''}</span>`)}
      ${d.verlauf ? `<canvas class="gch" data-chart="depot" data-h="150" style="height:150px"></canvas>${raumWahl('depot', x.raum, ['1W', '1M', '3M'])}<p class="kl">Verlauf deiner heutigen Positionen, ohne frühere Käufe und Verkäufe.</p>` : ''}
      ${ok(d.wert) ? `<div class="vt">${top.map((q, i) => `<i style="width:${(q.eur / d.wert * 100).toFixed(2)}%;background:${F5[i]}"></i>`).join('')}${rest > 0 ? `<i style="width:${(rest / d.wert * 100).toFixed(2)}%;background:var(--g6)"></i>` : ''}</div>
      <ul class="vl">${top.map((q, i) => `<li><i style="background:${F5[i]}"></i>${esc(q.name)}<b>${z(q.eur / d.wert * 100, 0)} %</b></li>`).join('')}${rest > 0 ? `<li><i style="background:var(--g6)"></i>Rest<b>${z(rest / d.wert * 100, 0)} %</b></li>` : ''}</ul>` : ''}</div>
      <div class="neben">${x.todo.length ? abschnitt(`Zu tun`, `<div class="li">${x.todo.map(t => `<button type="button" class="zl" data-pos="${esc(t.key)}">${marke(t.sym, t.name)}<span class="zl-n"><b>${esc(t.name)}</b><small>${esc(t.text)}</small></span>${icon('rechts')}</button>`).join('')}</div>`) : !x.geladen ? '<div class="gut offen"><span><b>Prüfung läuft noch</b><small>Ohne frische Analyse gibt es keine Entwarnung.</small></span></div>'
        : !x.ohneStop && x.stopOffen ? `<button type="button" class="gut offen" data-seite="17">${icon('schild')}<span><b>${x.stopOffen === 1 ? 'Ein Stop liegt' : x.stopOffen + ' Stops liegen'} noch nicht beim Broker</b><small>Die App warnt nur. Verkauft wird erst mit einer Order.</small></span>${icon('rechts')}</button>`
        : `<div class="gut${x.ohneStop ? ' offen' : ''}">${x.ohneStop ? icon('schild') : icon('ok')}<span><b>${x.ohneStop ? `${x.ohneStop === 1 ? 'Eine Position hat' : x.ohneStop + ' Positionen haben'} keinen Stop` : 'Nichts zu tun'}</b><small>${x.ohneStop ? 'Dort kann die App dich nicht warnen, wenn es eng wird.' : 'Kein Stop gerissen, kein Ziel erreicht.'}</small></span></div>`}
      ${abschnitt('Positionen', `<div class="li">${p.map(q => `<button type="button" class="zl" data-pos="${esc(q.key)}">${marke(q.basis, q.name)}<span class="zl-n"><b>${esc(q.name)}</b><small>${esc(q.konto || 'ohne Konto')}, ${(x.todo.find(t => t.key === q.key) || {}).text ? 'siehe Zu tun' : q.stopWeg != null ? `Stop ${z(q.stopWeg, 1)} % weg` : 'kein Stop'}</small></span><span class="zl-w"><b>${eur(q.eur, q.eur < 100 ? 2 : 0)}</b><small class="${farbe(q.gvPct)}">${mit(q.gvPct, 1, ' %')}</small></span></button>`).join('')}</div>`, `<button type="button" class="rund" data-seite="17" data-eingabe="1" aria-label="Position hinzufügen">${icon('plus')}</button>`)}
      ${by ? bybitListe(by) : ''}${krakenListe(krakenKonto(x))}
      <button type="button" class="kn zweit" data-seite="17">Stops und Auswertungen</button></div></div>`;
  }

  function position(x) {
    const q = x.nur; if (!q) return '';
    const w = v => ok(v) ? preis(v) + (q.w === 'EUR' ? ' €' : q.w === 'USDT' ? ' USDT' : ' $') : '—';
    return `<div class="ck">${marke(q.basis, q.name)}<div class="gw"><small>${esc(q.name)}</small><strong>${eur(q.eur)}</strong><span class="${farbe(q.gv)}">${mit(q.gv, 2, ' €')}${ok(q.gvPct) ? ` (${mit(q.gvPct, 1, ' %')})` : ''} seit Kauf</span></div></div>
      ${q.scan ? '<canvas class="gch" data-chart="pos" data-h="170" style="height:170px" aria-label="Kursverlauf über drei Monate"></canvas><p class="kl">Kurs der letzten drei Monate</p>' : ''}
      <div class="ti4"><div><small>Kurs</small><b>${w(q.kurs)}</b></div><div><small>Kaufkurs</small><b>${w(q.einstieg)}</b></div><div><small>Menge</small><b>${ok(q.menge) ? q.menge.toLocaleString('de-DE', { maximumFractionDigits: 6 }) : '—'}</b></div><div><small>Stop</small><b>${q.stop != null ? w(q.stop) : 'keiner'}</b></div></div>`;
  }

  function verlauf(x) {
    const v3 = F.statistik((x.KP3 || {}).trades), b3 = F.statistik((x.KP3 || {}).trades, 'r_bybit'), alle = F.zusammen(x.KP, x.KP3), t = x.vteil, start = ((x.KP3 || x.KP || {}).start_ms) || x.jetzt;
    let h = '';
    if (t === 'uebersicht') h = `${kopfWert('Teststrategie seit 17. Dezember', v3.n ? mit(v3.summe, 2, ' R') : '—', `<span>Nach Kraken-Gebühren. 1 R ist der Verlust an einem Stop</span>`)}
      ${v3.n ? '<canvas class="gch" data-chart="paper" data-h="150" style="height:150px"></canvas>' : ''}
      <div class="ti4"><div><small>Trades</small><b>${v3.n}</b></div><div><small>Gewonnen</small><b>${v3.n ? z(v3.treffer * 100, 0) + ' %' : '—'}</b></div><div><small>Schnitt</small><b class="${farbe(v3.mittel)}">${v3.n ? mit(v3.mittel, 2, ' R') : '—'}</b></div><div><small>Rückgang</small><b>${v3.n ? z(Math.abs(v3.rueckgang), 1) + ' R' : '—'}</b></div></div>
      <div class="ka3"><header><h2>Aussagekraft</h2><b class="zahl">${v3.n}/30</b></header><span class="balken"><i style="width:${Math.min(100, v3.n / 30 * 100)}%"></i></span><p class="kl">${F.einordnung(v3)}</p></div>
      ${(() => { const q = F.statistik((x.KPS || {}).trades), of = ((x.KPS || {}).offen || []).length; return x.KPS ? `<div class="ka3"><header><h2>Sofort-Signal</h2><b class="zahl">${q.n}/30</b></header><dl><dt>Ergebnis, Kraken-Gebühren</dt><dd class="${farbe(q.summe)}">${q.n ? mit(q.summe, 2, ' R') : '—'}</dd><dt>Mit Nachkauf im Gewinn</dt><dd>${(() => { const n = ((x.KPS || {}).trades || []).map(t => t.r_nachkauf).filter(Number.isFinite); return n.length ? mit(n.reduce((a, b) => a + b, 0), 2, ' R') : '—'; })()}</dd><dt>Gerade offen</dt><dd>${of}</dd></dl><p class="kl">Nachkauf heißt: Liegt ein Trade so weit im Plus, wie er am Stop verloren hätte, wird dieselbe Menge noch einmal gekauft. Im Rückblick brachte das je Trade klar mehr, auch 2018 bis 2020 auf Kursen, die beim Entwickeln nie benutzt wurden. Die Rückgänge werden aber größer. Die App rechnet es nur mit.</p><p class="kl">Zweiter Test, seit 27. Dezember: dieselbe Regel, jede volle Stunde geprüft. Er zählt getrennt vom ersten.</p></div>` : ''; })()}
      <div class="ka3"><h2>Was die Gebühren ausmachen</h2><dl><dt>Kraken-Futures</dt><dd class="${farbe(v3.summe)}">${v3.n ? mit(v3.summe, 2, ' R') : '—'}</dd><dt>Bybit EU</dt><dd class="${farbe(b3.summe)}">${b3.n ? mit(b3.summe, 2, ' R') : '—'}</dd></dl><p class="kl">Dieselben Trades. Im Backtest lag der Schnitt je Trade bei +0,02 R mit Bybit und +0,14 R mit Futures.</p></div>
      <div class="ka3"><h2>Was realistisch ist</h2><dl><dt>Im Schnitt pro Jahr</dt><dd>rund +80 €</dd><dt>Möglicher Bereich</dt><dd>−37 bis +197 €</dd></dl><p class="kl">Bei 1.000 € Einsatz, 0,5 % Risiko je Trade (5 €) und Kraken-Gebühren, gerechnet mit Kraken-Kursen von 2024 bis November 2026. Keine Zusage: Es kann auch ein Minus werden, und einzelne Jahre schwanken stärker.</p></div>
      <div class="ka3"><h2>Was mehr Risiko bringt</h2><p class="kl">1.000 € nach einem Jahr, falls es so läuft wie im Rückblick:</p><table class="kalk"><tr><th>Risiko</th><td class="kopf">typisch</td><td class="kopf">Minus</td><td class="kopf">halbiert</td></tr>${[['0,5 %', '1.086 €', '27 %', '0 %'], ['1 %', '1.168 €', '28 %', '0 %'], ['2 %', '1.309 €', '30 %', '4 %'], ['5 %', '1.498 €', '37 %', '41 %'], ['10 %', '1.041 €', '49 %', '72 %'], ['20 %', '85 €', '72 %', '92 %']].map(q => `<tr><th>${q[0]}</th>${q.slice(1).map(w => `<td>${w}</td>`).join('')}</tr>`).join('')}</table><p class="kl">„Minus“: So oft endet das Jahr unter 1.000 €. „Halbiert“: So oft fällt das Konto zwischendurch unter 500 €.</p><p class="kl">Durchgespielt mit 414 Trades des Sofort-Signals von 2024 bis November 2026. Auf unberührten Kursen von 2018 bis 2020 hielt die Regel, seither ist ihr Vorteil aber kleiner geworden. Ob er bleibt, zeigt erst der Test auf neuen Kursen. Ohne Vorteil sieht jede Zeile schlechter aus. Gut die Hälfte aller 2-Wochen-Abschnitte war im Minus.</p></div>`;
    else if (t === 'kalender') h = `<div class="kf" data-kfkal>${F.kalenderHtml(alle, x.monat || F.tagKey(x.jetzt).slice(0, 7), start)}</div>`;
    else h = alle.length ? `<div class="kf">${alle.slice().reverse().map(q => F.tradeHtml(q, { kapital: x.ueb.start })).join('')}</div>` : '<div class="leerk"><b>Noch keine Trades</b><p>Beendete Test-Trades erscheinen hier mit Chart und Begründung.</p></div>';
    return segment('verlauf', t, [['uebersicht', 'Übersicht'], ['kalender', 'Kalender'], ['trades', 'Trades']]) + `<div class="teil">${h}</div><button type="button" class="kn zweit" data-seite="18">Archiv des alten Systems</button>`;
  }

  function mehr(x) {
    const g = [['Analyse', [[1, 'chart', 'Profi-Chart', 'Zonen, Swings, RSI'], [2, 'lupe', 'Analyse', 'Zeitebenen und Muster'], [16, 'liste', 'Marktbeobachtung', 'Alle gescannten Werte'], [7, 'news', 'Termine', 'Was den Markt bewegt']]],
      ['Lernen', [[12, 'buch', 'Lernen', 'Begriffe, Quiz, Übungen'], [9, 'chat', 'Chat', 'Fragen zur App']]],
      ['Einrichten', [[15, 'glocke', 'Meldungen', x.push ? 'Eingerichtet' : 'Auf diesem Gerät noch aus'], [17, 'depot', 'Depot-Details', 'Stops, Auswertungen, Eingabe'], [19, 'schild', 'Börsen verbinden', [x.krit.verbunden && 'Bybit', krakenKonto(x) && 'Kraken'].filter(Boolean).join(' und ') + (x.krit.verbunden || krakenKonto(x) ? ' verbunden, nur lesen' : 'Kraken und Bybit')], [4, 'sync', 'Geräte abgleichen', 'Depot auf iPhone und Mac'], [10, 'system', 'System', 'Läuft alles?'], [18, 'archiv', 'Archiv', 'Auswertung des alten Systems']]]];
    return g.map(([t, l]) => abschnitt(t, `<div class="li">${l.map(([i, ic, n, u]) => `<button type="button" class="zl" data-dock="${i}"><span class="mi">${icon(ic)}</span><span class="zl-n"><b>${n}</b><small>${u}</small></span>${icon('rechts')}</button>`).join('')}</div>`)).join('')
      + `<button type="button" class="kn zweit" data-hell>${x.hell ? 'Dunkles Design' : 'Helles Design'}</button><p class="kl">Testbetrieb. Die App führt keine echten Käufe oder Verkäufe aus.</p>`;
  }

  /* Gefuehrte Verbindung zu Bybit. Der Bybit-Schluessel kommt erst nach bestandenem Test
     dran und wird nie in der App eingegeben, sondern nur bei Cloudflare. */
  const ANLEGEN = 'https://deploy.workers.cloudflare.com/?url=https://github.com/ozancanerd-ship-it/cl/tree/main/worker/einrichten/';
  /* Kraken, echtes Konto, nur lesen. Zugangscode und Adresse bleiben auf dem Geraet. */
  function krakenVerbinden(x) {
    const k = x.kr || {}, fertig = !!(k.konto && k.konto.ok), dran = fertig ? 5 : !k.token ? 1 : !k.url ? (k.schritt || 2) : 4;
    const s = (n, titel, innen) => `<li class="vs ${n < dran ? 'an' : n === dran ? 'dran' : ''}"><i>${n < dran ? icon('ok') : n}</i><div><b>${titel}</b>${n === dran ? innen : ''}</div></li>`;
    const adresse = `<label class="vf">Adresse aus Cloudflare<input type="url" data-kr-url inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="trading-kraken.dein-name.workers.dev" value="${esc(k.url)}"></label><button type="button" class="kn" data-kr="laden"${k.laedt ? ' disabled' : ''}>${k.laedt ? 'Lädt …' : 'Speichern und Konto laden'}</button>`;
    const fehler = k.fehler || (k.konto && !k.konto.ok ? (k.konto.fehler || []).join(' ') : '');
    return `${fertig ? `<div class="gut">${icon('ok')}<span><b>Kraken ist verbunden</b><small>Nur lesen. Die App kann nichts kaufen, verkaufen oder auszahlen.</small></span></div>${krakenListe(krakenKonto(x))}`
      : `<div class="uh"><small>Kraken verbinden, nur lesen</small><strong>Schritt ${dran} von 4</strong><span>Dein echtes Konto. Kostet nichts.</span></div>`}
      ${fehler ? `<p class="hin">${esc(fehler)}</p>` : ''}
      ${fertig ? '<button type="button" class="kn zweit" data-kr="geraet">Für ein weiteres Gerät kopieren</button>' : `<ol class="vl2">${s(1, 'Zugangscode erzeugen', '<p>Damit dürfen nur deine Geräte dein Konto abfragen. Der Code hat nichts mit Kraken zu tun.</p><button type="button" class="kn" data-kr="token">Code erzeugen</button><button type="button" class="kn text" data-kr="uebernehmen">Schon auf einem anderen Gerät eingerichtet</button>')}
      ${s(2, 'Schlüssel bei Kraken erstellen', '<p>Öffne Kraken Pro im Browser: Männchen oben rechts, <b>Settings</b>, <b>API</b>, <b>Create API key</b>.</p><p>Nur diese zwei Haken: <b>Query Funds</b> und <b>Query Open Orders &amp; Trades</b>. Alles andere bleibt leer.</p><p>Lass die Seite mit den zwei Schlüsseln offen. Schick sie niemandem, auch nicht in den Chat.</p><a class="kn zweit" href="https://pro.kraken.com" target="_blank" rel="noopener">Kraken Pro öffnen</a><button type="button" class="kn" data-kr="weiter">Habe ich</button>')}
      ${s(3, 'Bei Cloudflare anlegen', `<p>Trag dort drei Dinge ein:</p><dl><dt>APP&#95;TOKEN</dt><dd>der Code</dd><dt>KRAKEN&#95;API&#95;KEY</dt><dd>API key</dd><dt>KRAKEN&#95;API&#95;SECRET</dt><dd>Private key</dd></dl><button type="button" class="kn zweit" data-kr="kopie">Code kopieren</button><a class="kn" href="${ANLEGEN}kraken-lesen" target="_blank" rel="noopener">Cloudflare öffnen</a><p>Danach die Adresse mit <b>workers.dev</b> hier eintragen.</p>${adresse}`)}
      ${s(4, 'Konto laden', adresse)}</ol>`}
      ${k.url || k.token ? '<button type="button" class="kn text" data-kr="neu">Kraken neu einrichten</button>' : ''}`;
  }
  function krakenKonto(x) {
    const k = x.kr && x.kr.konto && x.kr.konto.ok && x.kr.konto; if (!k || !k.konto) return null;
    return { eur: k.konto.gesamtEur, coins: k.konto.coins || [], ohneKurs: k.konto.ohneKurs || [], orders: k.orders, zeit: Date.parse(k.zeit), restTage: (k.schluessel || {}).restTage };
  }
  const krakenListe = k => k ? abschnitt('Kraken-Konto', `${k.coins.length ? `<div class="li">${k.coins.filter(c => c.eur == null || c.eur >= 1).map(c => `<div class="zl">${marke(c.coin)}<span class="zl-n"><b>${esc((COINS[c.coin] || [c.coin])[0])}</b><small>${c.menge.toLocaleString('de-DE', { maximumFractionDigits: 6 })}</small></span><span class="zl-w"><b>${c.eur == null ? 'ohne Kurs' : eur(c.eur)}</b></span></div>`).join('')}</div>` : '<p class="kl">Auf dem Konto liegt gerade nichts.</p>'}
      <p class="kl">Direkt von Kraken gelesen, Stand ${uhr(k.zeit)} Uhr. Zusammen ${eur(k.eur)}${k.ohneKurs.length ? `, ohne ${k.ohneKurs.map(esc).join(', ')}` : ''}.${k.orders ? ` Offene Orders: ${k.orders.length || 'keine'}.` : ''} Futures-Guthaben zählt hier nicht mit.</p>`) : '';

  function verbinden(x) { return `<h2 class="bt">Kraken</h2>${krakenVerbinden(x)}<h2 class="bt">Bybit</h2>${bybitVerbinden(x)}`; }
  function bybitVerbinden(x) {
    const b = x.by, fertig = !!(b.konto && b.konto.ok), dran = fertig ? 6 : !b.token ? 1 : !b.url ? 2 : !(b.test && b.test.ok) ? 3 : 4;
    const schritt = (n, titel, innen) => `<li class="vs ${n < dran ? 'an' : n === dran ? 'dran' : ''}"><i>${n < dran ? icon('ok') : n}</i><div><b>${titel}</b>${n === dran ? innen : ''}</div></li>`;
    const adresse = `<label class="vf">Adresse aus Cloudflare<input type="url" data-by-url inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="trading-bybit.dein-name.workers.dev" value="${esc(b.url)}"></label><button type="button" class="kn" data-by="test"${b.laedt ? ' disabled' : ''}>${b.laedt ? 'Testet …' : 'Speichern und testen'}</button>`;
    const gesperrt = b.test && !b.test.ok ? `<p class="hin">Bybit EU lehnt diesen Weg ab (Antwort ${esc(b.test.bybit_eu)}, Rechenzentrum ${esc(b.test.ort || 'unbekannt')}). Trag bitte keinen Bybit-Schlüssel ein. Schick Claude einen Screenshot davon.</p>` : '';
    return `${fertig ? `<div class="gut">${icon('ok')}<span><b>Bybit ist verbunden</b><small>Nur lesen. Die App kann nichts kaufen, verkaufen oder auszahlen.</small></span></div>` : `<div class="uh"><small>Bybit verbinden, nur lesen</small><strong>Schritt ${dran} von 4</strong><span>Dauert etwa zehn Minuten und kostet nichts.</span></div>`}
      ${b.fehler ? `<p class="hin">${esc(b.fehler)}</p>` : ''}
      <ol class="vl2">${schritt(1, 'Zugangscode erzeugen', `<p>Damit darf nur dieses Handy deinen Worker fragen. Der Code hat nichts mit Bybit zu tun.</p><button type="button" class="kn" data-by="token">Code erzeugen und kopieren</button>`)}
      ${schritt(2, 'Bei Cloudflare anlegen', `<p>Der Knopf öffnet Cloudflare. Melde dich dort an oder leg ein kostenloses Konto an, verbinde GitHub, füg den Code bei <b>APP&#95;TOKEN</b> ein und tippe auf „Deploy“.</p><button type="button" class="kn zweit" data-by="kopie">Code noch einmal kopieren</button><a class="kn" href="${ANLEGEN}lesen" target="_blank" rel="noopener">Cloudflare öffnen</a><p>Danach zeigt Cloudflare eine Adresse mit <b>workers.dev</b> am Ende.</p>${adresse}`)}
      ${schritt(3, 'Verbindung testen', `${gesperrt}${adresse}`)}
      ${schritt(4, 'Bybit-Schlüssel eintragen', `<p class="gutt">Test bestanden: Bybit EU antwortet über ${esc((b.test || {}).ort || 'Cloudflare')}.</p><p>1. Auf bybit.eu im Browser: Profil, API, neuer Schlüssel, „Systemgeneriert“, „API-Transaktion“, <b>Nur lesen</b>, „Keine IP-Beschränkung“. In der Tabelle nur „Trade“ (Abfrage von Orderinformationen) anhaken.</p><p>2. In Cloudflare beim Worker unter Settings, „Add variable“, zwei Einträge, bei beiden den Schalter <b>Secret</b> einschalten: <b>BYBIT&#95;API&#95;KEY</b> und <b>BYBIT&#95;API&#95;SECRET</b>.</p><p>Gib den Schlüssel nur dort ein, nie im Chat und nicht hier.</p><button type="button" class="kn" data-by="konto"${b.laedt ? ' disabled' : ''}>${b.laedt ? 'Lädt …' : 'Konto laden'}</button>`)}</ol>
      ${fertig ? '' : `<details class="mehr"><summary>Was der Worker darf und was nicht</summary><p>Er liest Kontostand, offene Orders, Ausführungen und Gebühr. Er enthält keine Funktion zum Kaufen, Verkaufen oder Auszahlen. Hat dein Schlüssel versehentlich mehr Rechte, zeigt die App eine Warnung statt der Daten. Ohne deinen Zugangscode antwortet er niemandem, und Protokolle sind aus. <a href="https://github.com/ozancanerd-ship-it/cl/blob/main/worker/einrichten/lesen/src/worker.js" target="_blank" rel="noopener">Code ansehen</a></p></details>`}
      ${b.url || b.token ? '<button type="button" class="kn text" data-by="neu">Einrichtung neu beginnen</button>' : ''}`;
  }

  const KLASSEN = [['alle', 'Alle'], ['depot', 'Depot'], ['krypto', 'Krypto'], ['aktien', 'Aktien']];
  function marktListe(x) {
    const q = String(x.suche || '').trim().toLowerCase();
    const l = x.markt.filter(o => (x.klasse === 'alle' || (x.klasse === 'depot' ? o.depot : o.klasse === x.klasse)) && (!q || (o.name + ' ' + o.sym).toLowerCase().includes(q)));
    if (!l.length) return `<p class="kl">${x.klasse === 'depot' && !q ? 'Aus deinem Depot ist kein Wert im Scan.' : 'Nichts gefunden.'}</p>`;
    return l.slice(0, 60).map(o => `<button type="button" class="zl" data-profi-sym="${esc(o.sym)}">${marke(o.basis, o.name)}<span class="zl-n"><b>${esc(o.name)}</b><small>${o.depot ? 'im Depot' : { krypto: 'Krypto', aktien: 'Aktie', gold: 'Gold', fx: 'Devisen' }[o.klasse] || ''}</small></span>${funke(o.reihe, 64, 30)}<span class="zl-w"><b>${preis(o.kurs)}${o.w}</b><small class="${farbe(o.monat)}">${mit(o.monat, 1, ' %')}</small></span></button>`).join('')
      + (l.length > 60 ? `<p class="kl">Die ersten 60 von ${l.length}. Such nach dem Namen, um den Rest zu finden.</p>` : '');
  }
  function markt(x) {
    return `<input type="search" class="su" data-suche placeholder="Name suchen, z. B. Nvidia" aria-label="Wert suchen" value="${esc(x.suche)}" autocomplete="off">${segment('markt', x.klasse, KLASSEN)}
      <p class="kl">Veränderung über einen Monat. Nur zur Beobachtung: Bei anderen Coins haben beide geprüften Regeln in den Tests Geld verloren, deshalb gibt es Signale nur für Bitcoin, Ethereum und Solana.</p><div class="li" data-liste>${marktListe(x)}</div>`;
  }

  /* ---- Chart: Flaeche oder Kerzen, mit Fadenkreuz beim Wischen. p = [{t, o, h, l, c}] ---- */
  function zeichneChart(cv, p, o) {
    if (!cv || !p || p.length < 2) return;
    const dpr = Math.min(3, globalThis.devicePixelRatio || 1), W = cv.clientWidth, H = Number(cv.dataset.h), g = cv.getContext('2d');
    if (!W) return;
    const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(document.documentElement), F1 = n => css.getPropertyValue(n).trim(), kerzen = o.typ === 'kerzen' && p[0].h != null;
    const linien = (o.linien || []).filter(l => l.p > 0); let lo = Infinity, hi = -Infinity;
    for (const q of p) { lo = Math.min(lo, kerzen ? q.l : q.c); hi = Math.max(hi, kerzen ? q.h : q.c); }
    const sp0 = hi - lo; for (const l of linien) if (l.p > lo - sp0 * 0.6 && l.p < hi + sp0 * 0.6) { lo = Math.min(lo, l.p); hi = Math.max(hi, l.p); }
    const oben = o.schmal ? 10 : 18, unten = 10, sp = hi - lo || 1, X = i => kerzen ? (i + 0.5) / p.length * W : i / (p.length - 1) * W, Y = v => oben + (hi - v) / sp * (H - oben - unten);
    const auf = p[p.length - 1].c >= p[0].c, f = F1(o.farbe || (auf ? '--long' : '--bad'));
    g.clearRect(0, 0, W, H);
    if (kerzen) { const b = Math.max(1, W / p.length * 0.62); p.forEach((q, i) => { g.fillStyle = g.strokeStyle = F1(q.c >= q.o ? '--long' : '--bad'); g.lineWidth = 1; g.beginPath(); g.moveTo(X(i), Y(q.h)); g.lineTo(X(i), Y(q.l)); g.stroke(); g.fillRect(X(i) - b / 2, Y(Math.max(q.o, q.c)), b, Math.max(1, Math.abs(Y(q.o) - Y(q.c)))); }); }
    else {
      g.beginPath(); p.forEach((q, i) => i ? g.lineTo(X(i), Y(q.c)) : g.moveTo(0, Y(q.c))); g.strokeStyle = f; g.lineWidth = 2.2; g.lineJoin = 'round'; g.stroke();
      g.lineTo(W, H); g.lineTo(0, H); g.closePath(); const v = g.createLinearGradient(0, oben, 0, H); v.addColorStop(0, f); v.addColorStop(1, 'transparent'); g.globalAlpha = 0.2; g.fillStyle = v; g.fill(); g.globalAlpha = 1;
    }
    for (const d of o.kurven || []) { g.beginPath(); let an = false; d.w.forEach((v, i) => { const y = Y(v); if (y < oben - 6 || y > H) { an = false; return; } if (an) g.lineTo(X(i), y); else g.moveTo(X(i), y); an = true; }); g.strokeStyle = F1(d.f); g.lineWidth = 1.5; g.stroke(); }
    g.font = '600 12px Figtree, sans-serif';
    const belegt = [];
    for (const l of linien) { if (l.p < lo || l.p > hi) continue; const y = Y(l.p); let ty = y; for (const b of belegt) if (Math.abs(b - ty) < 23) ty = b + (y >= b ? 23 : -23); ty = Math.max(11, Math.min(H - 11, ty)); belegt.push(ty); const c = F1(l.f); g.strokeStyle = c; g.setLineDash([5, 4]); g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); g.setLineDash([]);
      const w = g.measureText(l.t).width + 14; g.fillStyle = c; g.beginPath(); if (g.roundRect) g.roundRect(4, ty - 10, w, 20, 5); else g.rect(4, ty - 10, w, 20); g.fill(); g.fillStyle = F1('--bg'); g.textBaseline = 'middle'; g.fillText(l.t, 11, ty + 0.5); }
    if (o.finger != null) { const i = Math.max(0, Math.min(p.length - 1, Math.round(kerzen ? o.finger / W * p.length - 0.5 : o.finger / W * (p.length - 1)))), q = p[i];
      g.strokeStyle = F1('--ink-3'); g.lineWidth = 1; g.beginPath(); g.moveTo(X(i), 0); g.lineTo(X(i), H); g.stroke(); g.fillStyle = F1('--ink'); g.beginPath(); g.arc(X(i), Y(q.c), 5, 0, 7); g.fill(); return q; }
    if (!kerzen) { g.fillStyle = f; g.beginPath(); g.arc(W - 4, Y(p[p.length - 1].c), 4, 0, 7); g.fill(); }
  }
  /* Bringt el auf den Stand von html, ohne Gleiches auszutauschen: Finger, Scrollen, Charts und
     Eingaben bleiben ungestoert, wenn sich nur ein Kurs aendert. */
  function abgleich(el, html, text) {
    const v = document.createElement('template'); v.innerHTML = html;
    if (text) v.content.childNodes.forEach(text);
    const gleich = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName;
    (function kinder(alt, neu) {
      const a = [...alt.childNodes], b = [...neu.childNodes];
      b.forEach((n, i) => {
        const o = a[i];
        if (!o) { alt.appendChild(n); return; }
        if (!gleich(o, n)) { alt.replaceChild(n, o); return; }
        if (n.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return; }
        for (const { name } of [...o.attributes]) if (!n.hasAttribute(name) && !(name === 'open' || (o.nodeName === 'CANVAS' && (name === 'width' || name === 'height')))) o.removeAttribute(name);
        for (const { name, value } of [...n.attributes]) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
        if (o.nodeName === 'INPUT' && o !== document.activeElement && o.value !== n.value) o.value = n.value;
        kinder(o, n);
      });
      a.slice(b.length).forEach(o => o.remove());
    })(el, v.content);
  }

  return { COINS, start, coin, handeln, depot, position, verlauf, mehr, markt, marktListe, verbinden, ANLEGEN, rechnung, schritte, depotVerlauf, zeichneChart, abgleich, naechste, dauer, marke, usd, eur, icon };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = App;
