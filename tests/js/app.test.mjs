import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const A = req('../../site/app.js'), U = req('../../site/uebung.js');
const H4 = 4 * 3600e3, JETZT = Date.UTC(2026, 11, 26, 1);
const kerzen = Array.from({ length: 48 }, (_, i) => [JETZT - (48 - i) * H4, 100, 101, 99, 100.5]);
const st = o => Object.assign({ kurs: 100, richtung: 1, ausbruch_oben: 102, ausbruch_unten: 90, volumen_noetig: 150, volumen_letzte: 100, atr_4h: 2, stop_abstand: 4, tagestrend: 1, letzte_4h: '2026-12-25T20:00:00+00:00', kerzen }, o);
const paket = (mehr, status) => Object.assign({ start_ms: Date.UTC(2026, 11, 17), stand: new Date(JETZT - 10 * 60000).toISOString(), trades: [], offen: [], fehler: [], status: status || { BTC: st(), ETH: st({ richtung: 0 }), SOL: st({ richtung: -1, tagestrend: 1 }) } }, mehr);
const x = (o = {}) => { const KP3 = 'KP3' in o ? o.KP3 : paket(), ub = U.neu(311);
  return Object.assign({ jetzt: JETZT, live: { BTC: { p: 101, pct: 1 } }, KP: null, KP3, depot: null, todo: [], geladen: true, ohneStop: 0, ueb: { ...U.stand(ub, null, KP3, {}, JETZT), start: 311 },
    anstehend: U.anstehend(ub, null, KP3, { BTC: 101 }, JETZT), krit: {}, termine: [], alt: '', coin: 'BTC', raum: '1M', tf: '4h', ebenen: [], ebenenFehler: '', ebenenLaedt: false, typ: 'linie', teil: 'signale', vteil: 'uebersicht', monat: null, by: {}, risiko: 1, kerzenDa: true, push: false, hell: false, nur: null }, o); };
const pos = o => Object.assign({ key: 'NVDA|tr', name: 'NVIDIA', basis: 'NVDA', konto: 'TR', menge: 2, einstieg: 80, eur: 200, gv: 40, gvPct: 25, w: 'EUR', kurs: 100, stop: 90, scan: 'NVDA', stopWeg: 10 }, o);
const depot = l => ({ pos: l, wert: l.reduce((a, p) => a + (p.eur || 0), 0), gv: 40, gvPct: 25, verlauf: null });
const alle = z => ['start', 'coin', 'depot', 'position', 'verlauf', 'mehr'].map(n => A[n](z)).concat(['signale', 'uebung', 'testnetz', 'echt'].map(teil => A.handeln({ ...z, teil })), ['kalender', 'trades'].map(vteil => A.verlauf({ ...z, vteil })));

test('kein Bildschirm zeigt kaputte Werte', () => {
  const faelle = [x(), x({ KP3: null }), x({ live: {} }), x({ depot: depot([pos(), pos({ key: 'b', eur: null, gv: null, gvPct: null, kurs: null, stop: null, stopWeg: null })]), nur: pos() }), x({ KP3: paket({}, {}) }),
    x({ KP3: paket({ trades: [{ coin: 'ETH', einstieg_t: JETZT - 9 * H4, ausstieg_t: JETZT - 5 * H4, seite: 1, einstieg: 100, stop: 95, ausstieg: 95, grund: 'stop', r: -1.1, r_futures: -1, brutto_pct: -5, risiko_pct: 5, stunden: 16 }] }) })];
  for (const f of faelle) for (const h of alle(f)) assert.doesNotMatch(h, /undefined|NaN|\[object|null|Infinity/);
});
test('ohne Bewertung steht nie 0 Euro als Vermoegen', () => {
  const d = depot([pos({ eur: null })]); d.wert = null; d.gv = null; d.gvPct = null;
  assert.doesNotMatch(A.start(x({ depot: d })), /Vermögen<\/small><strong>0/); assert.doesNotMatch(A.depot(x({ depot: d })), /Depotwert<\/small><strong>0/);
});
test('Entwarnung nur mit frischer Analyse und vollstaendigen Stops', () => {
  const d = depot([pos()]);
  assert.match(A.depot(x({ depot: d })), /Nichts zu tun/);
  assert.doesNotMatch(A.depot(x({ depot: d, geladen: false })), /Nichts zu tun/);
  const o = A.depot(x({ depot: d, ohneStop: 1 })); assert.doesNotMatch(o, /Nichts zu tun/); assert.match(o, /keinen Stop/);
});
test('alte, fehlende und fehlerhafte Signaldaten fallen auf', () => {
  const alt = paket({ stand: new Date(JETZT - 3 * 3600e3).toISOString() });
  for (const f of ['start', 'handeln', 'coin']) assert.match(A[f](x({ KP3: alt })), /3 Std\. 0 Min\. alt/);
  assert.match(A.start(x({ KP3: null })), /nicht erreichbar/); assert.match(A.start(x({ KP3: paket({ fehler: ['BTC <b>'] }) })), /fehlten Daten: BTC &lt;b&gt;/);
  assert.doesNotMatch(A.start(x()), /class="hin"/); assert.doesNotMatch(A.start(x({ KP3: null, wartet: true })), /nicht erreichbar/);
});
test('ein Ausbruch im laufenden Kurs gilt noch nicht als erfuellt', () => {
  const h = A.coin(x({ live: { BTC: { p: 103, pct: 3 } } })); assert.match(h, /2\/4/); assert.match(h, /Schluss .* zählt/);
});
test('Echtgeld bleibt sichtbar gesperrt', () => assert.match(A.handeln(x({ teil: 'echt', krit: { verbunden: true, testnetz: 10 } })), /Bis zum ersten echten Trade[\s\S]*ein Gewinn nicht sicher/));
test('wartendes Signal steht auf Start und laesst sich entscheiden', () => {
  const KP3 = paket({ offen: [{ coin: 'BTC', seite: 1, einstieg_t: JETZT - 600e3, einstieg: 101, stop: 97, stop_start: 97 }] });
  assert.match(A.start(x({ KP3 })), /Neues Übungssignal/); const h = A.handeln(x({ KP3 })); assert.match(h, /data-ue="ja"/); assert.match(h, /data-ue="nein"/);
  assert.match(A.coin(x({ KP3 })), /Test-Position/);
});
test('Verlauf endet beim heutigen Wert, Werte ohne Kurse bleiben konstant', () => {
  const v = A.depotVerlauf([pos({ eur: 200 }), pos({ scan: null, eur: 50 })], { NVDA: [50, 100] });
  assert.deepEqual(v, { reihe: [150, 250], ohne: 1 }); assert.equal(A.depotVerlauf([pos({ scan: null })], {}), null);
});
test('Namen werden nie als HTML ausgefuehrt', () => {
  const b = '<img src=x onerror=1>', q = pos({ name: b, konto: b, key: b }); for (const h of alle(x({ depot: depot([q]), nur: q, todo: [{ key: b, sym: b, name: b, text: b }] }))) assert.doesNotMatch(h, /<img/);
});
test('Marktliste: suchen, filtern, nichts erfinden', () => {
  const o = (name, m) => ({ sym: name, basis: name, name, klasse: 'aktien', depot: false, reihe: [], kurs: 10, w: ' €', monat: null, ...m });
  const z = { suche: '', klasse: 'alle', markt: [o('NVIDIA', { depot: true, reihe: [1, 2], monat: 5 }), o('<b>X', { klasse: 'krypto', kurs: null })] };
  const h = A.markt(z); assert.match(h, /NVIDIA/); assert.doesNotMatch(h, /<b>X|NaN|undefined|null/);
  assert.doesNotMatch(A.marktListe({ ...z, klasse: 'depot' }), /&lt;b&gt;X/); assert.match(A.marktListe({ ...z, suche: 'nvi' }), /NVIDIA/); assert.match(A.marktListe({ ...z, suche: 'zzz' }), /Nichts gefunden/);
});
test('Chart waechst beim Nachzeichnen nicht (iPhone, 3-fache Aufloesung)', () => {
  const g = new Proxy({}, { get: (o, k) => k in o ? o[k] : k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}, set: (o, k, v) => (o[k] = v, true) });
  const cv = { clientWidth: 393, dataset: { h: '300' }, style: {}, width: 300, height: 150, getContext: () => g, getAttribute: () => String(cv.height) };
  globalThis.devicePixelRatio = 3; globalThis.document = { documentElement: {} }; globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#fff' });
  for (let i = 0; i < 5; i++) A.zeichneChart(cv, [{ t: 1, c: 1 }, { t: 2, c: 2 }], { typ: 'linie', linien: [{ p: 1.5, t: 'x', f: '--a' }] });
  assert.equal(cv.height, 900); assert.equal(cv.width, 1179);
});
test('Bybit verbinden: Schluessel erst nach bestandenem Test, nie Eingabe in der App', () => {
  const v = by => A.verbinden(x({ by: { url: '', token: '', test: null, konto: null, laedt: false, fehler: '', ...by } }));
  const T = 'geheim123', U1 = 'https://a.b.workers.dev';
  assert.match(v({}), /Schritt 1 von 4/); assert.match(v({ token: T }), /einrichten\/lesen"/); assert.doesNotMatch(v({ token: T }), /BYBIT&#95;API/);
  const zu = v({ token: T, url: U1, test: { ok: false, bybit_eu: 403, ort: 'FRA' } }); assert.match(zu, /keinen Bybit-Schlüssel ein/); assert.doesNotMatch(zu, /BYBIT&#95;API/);
  const auf = v({ token: T, url: U1, test: { ok: true, ort: 'FRA' } }); assert.match(auf, /BYBIT&#95;API&#95;KEY/); assert.match(auf, /Nur lesen/);
  assert.match(v({ token: T, url: U1, test: { ok: true }, konto: { ok: true } }), /Bybit ist verbunden/);
  for (const h of [zu, auf]) { assert.doesNotMatch(h, new RegExp(T)); assert.doesNotMatch(h, /undefined|NaN/); assert.equal((h.match(/<input/g) || []).length, h === zu ? 1 : 0); }
});
test('Zeitebenen: jede Ebene sichtbar, Erklaerung nur zur gewaehlten, keine kaputten Werte', () => {
  const Z = req('../../site/analyse.js'), e = Z.TF.map(([id, , name], i) => ({ id, name, n: 100, schluss: 100, richtung: i % 3 - 1, struktur: 0, rsi: id === '1M' ? null : 50, atrPct: 1, vol: i ? 1 : null, oben: i ? 110 : null, unten: i ? null : 90, hochs: [110, 120], tiefs: i ? [90] : [] }));
  for (const [id] of Z.TF) { const h = A.coin(x({ ebenen: e, tf: id })); assert.doesNotMatch(h, /undefined|NaN|\[object|null|Infinity/); assert.equal((h.match(/class="ze/g) || []).length, 9); assert.equal((h.match(/class="zt2"/g) || []).length, 1); }
  const l = A.coin(x({ ebenen: e.map((q, i) => i > 6 ? null : q) })); assert.match(l, /zu wenig Daten/); assert.doesNotMatch(l, /Münzwurf/);
});
test('kein Fazit, solange Zeitebenen fehlen', () => {
  const h = A.coin(x({ ebenen: [{ id: '1m', name: '1 Min.', richtung: 1, struktur: 1, rsi: 50, atrPct: 1, vol: 1, oben: null, unten: null, hochs: [], tiefs: [] }], ebenenLaedt: true })); assert.match(h, /Das Fazit kommt/); assert.doesNotMatch(h, /klare Richtung|einheitlich/);
});
test('Stops ohne Broker-Order verhindern die Entwarnung', () => {
  const h = A.depot(x({ depot: depot([pos()]), stopOffen: 2 })); assert.match(h, /2 Stops liegen noch nicht beim Broker/); assert.doesNotMatch(h, /Nichts zu tun/);
});
test('Tagesschluss nennt die richtige Seite, fuer Long und Short', () => {
  const w = (richtung, tagestrend) => A.schritte(req('../../site/kurzfrist.js').lageCoin('BTC', null, paket({}, { BTC: st({ richtung, tagestrend }) }), 100))[1];
  assert.deepEqual([w(1, 1), w(1, -1), w(-1, -1), w(-1, 1)].map(s => [s.ok, s.w]), [[true, 'über Schnitt 20'], [false, 'unter Schnitt 20'], [true, 'unter Schnitt 20'], [false, 'über Schnitt 20']]);
});
test('Signal-Check auf der laufenden Kerze: fuenf Punkte, alte Kerze zaehlt nicht', () => {
  const lf = m => ({ start_t: JETZT - 3600e3, bis_t: JETZT - 15 * 60000, vol_faktor: 1.7, koerper_atr: 0.8, abstand_hoch: 0.1, abstand_tief: 0.9, ...m }), KPS = m => paket({}, { BTC: { laufend: lf(m) } });
  const voll = A.coin(x({ live: { BTC: { p: 103, pct: 1 } }, KPS: KPS() })); assert.match(voll, /class="zahl">5\/5</); assert.match(voll, /laufende 4-Stunden-Kerze/);
  assert.match(A.coin(x({ KPS: KPS({ abstand_hoch: 0.6 }) })), /lief zurück/); assert.match(A.coin(x({ KPS: KPS({ koerper_atr: 0.2 }) })), /noch zu klein/);
  assert.match(A.coin(x({ KPS: KPS({ start_t: JETZT - 9 * 3600e3 }) })), /class="zahl">2\/4</);
  for (const h of alle(x({ KPS: KPS() }))) assert.doesNotMatch(h, /undefined|NaN|null/);
});
const BY = (coins, mehr) => ({ konto: { ok: true, zeit: new Date(JETZT - 6e4).toISOString(), konto: { gesamtUsd: 320, verfuegbarUsd: 250, coins }, ...mehr } });
const USDC = { coin: 'USDC', menge: 236.66, usd: 236.6, geliehen: 0, gesperrt: 0 }, SOLC = { coin: 'SOL', menge: 0.79, usd: 47.6, geliehen: 0, gesperrt: 0 };
test('Bybit-Konto: Wert, Coins und Zettel kommen aus dem echten Konto; ohne Verbindung steht nichts davon', () => {
  const v = x({ by: BY([USDC, SOLC, { coin: 'JUP', menge: 1e-6, usd: 0 }]), eurusd: 1.0675, depot: depot([pos()]) });
  assert.match(A.start(v), /Bybit-Konto<\/small><b>299,77 €/); assert.match(A.start(v), /236,66 USDC frei/);
  const d = A.depot(v); assert.match(d, /Solana/); assert.doesNotMatch(d, /JUP/); assert.match(d, /Direkt von Bybit/);
  for (const h of alle(v)) assert.doesNotMatch(h, /undefined|NaN|\[object|null|Infinity/);
  for (const h of alle(x({ depot: depot([pos()]) }))) assert.doesNotMatch(h, /Bybit-Konto</);
  for (const h of alle(x({ by: { konto: { ok: false, fehler: ['x'] } } }))) assert.doesNotMatch(h, /Mit deinem Bybit-Konto/);
});
test('Bybit-Zettel: Betrag, Deckel und Short', () => {
  const zettel = h => h.slice(h.indexOf('Mit deinem Bybit-Konto')), kauf = h => +zettel(h).match(/Kaufen für<\/dt><dd>([\d,]+)/)[1].replace(',', '.');
  assert.ok(Math.abs(kauf(A.coin(x({ by: BY([USDC]), eurusd: 1 }))) - 1.6 / (4 / 102 + 0.006)) < 0.01);
  const wenig = A.coin(x({ by: BY([{ ...USDC, menge: 20 }]), eurusd: 1 })); assert.equal(kauf(wenig), 20); assert.match(wenig, /begrenzt durch dein freies USDC/);
  assert.match(A.coin(x({ by: BY([{ ...USDC, menge: 2 }]), eurusd: 1 })), /reicht dein freies Guthaben nicht/);
  const kurz = paket({}, { BTC: st({ richtung: -1, tagestrend: -1, kurs: 91 }), ETH: st(), SOL: st() });
  assert.match(A.coin(x({ KP3: kurz, live: { BTC: { p: 91, pct: 0 } }, by: BY([USDC]), eurusd: 1 })), /Hier würdest du aussetzen/);
});
const KR = eur => ({ kr: { url: 'https://k.b.workers.dev', token: 't', fehler: '', laedt: false, konto: { ok: true, zeit: new Date(JETZT - 6e4).toISOString(), konto: { gesamtEur: eur, coins: [] } } } });
test('Kraken-Zettel: geht vor Bybit, rundet ab, sagt bei zu wenig Geld was noetig ist', () => {
  const h = A.coin(x({ ...KR(1000), by: BY([USDC]), eurusd: 1 })); assert.match(h, /Mit deinem Kraken-Konto/); assert.doesNotMatch(h, /Mit deinem Bybit-Konto/);
  const menge = +h.match(/<dt>Kaufen<\/dt><dd>([\d.,]+) BTC/)[1].replace('.', '').replace(',', '.'), verlust = +h.match(/Verlust am Stop<\/dt><dd class="minus">−([\d,]+)/g).at(-1).match(/−([\d,]+)/)[1].replace(',', '.');
  assert.ok(menge * 102 * (4 / 102 + 0.002) <= 5.0001 && menge > 1); assert.ok(verlust <= 5.0);
  const teuer = paket({}, { BTC: st({ kurs: 50000, ausbruch_oben: 51000, ausbruch_unten: 45000, stop_abstand: 2000 }), ETH: st(), SOL: st() });
  const w = A.coin(x({ KP3: teuer, live: { BTC: { p: 50500, pct: 1 } }, ...KR(20), eurusd: 1 })); assert.match(w, /geht dieser Trade nicht/); assert.match(w, /etwa 43 €/);
  for (const t of [h, w]) assert.doesNotMatch(t, /undefined|NaN|null|Infinity/);
});
test('Kraken verbinden: vier Schritte, Code nie sichtbar, Konto erst bei nur lesendem Schluessel', () => {
  const v = kr => A.verbinden(x({ kr: { url: '', token: '', konto: null, fehler: '', laedt: false, schritt: 2, ...kr } })), T = 'geheim123', U1 = 'https://k.b.workers.dev';
  assert.match(v({}), /Kraken verbinden, nur lesen<\/small><strong>Schritt 1 von 4/); assert.match(v({ token: T }), /Query Funds/); assert.match(v({ token: T, schritt: 3 }), /einrichten\/kraken-lesen"/);
  assert.match(v({ token: T, url: U1 }), /Schritt 4 von 4/); assert.match(v({ token: T, url: U1, konto: { ok: false, fehler: ['Der Schlüssel darf mehr als lesen (modify-trades).'] } }), /darf mehr als lesen/);
  const K = { ok: true, zeit: new Date(JETZT).toISOString(), schluessel: {}, konto: { gesamtEur: 1050, ohneKurs: ['NIX'], coins: [{ coin: 'BTC', menge: 0.02, eur: 800 }, { coin: 'NIX', menge: 3, eur: null }] }, orders: [], fehler: [] };
  assert.match(v({ token: T, url: U1, konto: K }), /Kraken ist verbunden/);
  for (const h of [v({ token: T }), v({ token: T, schritt: 3 }), v({ token: T, url: U1 }), v({ token: T, url: U1, konto: K })]) { assert.doesNotMatch(h, new RegExp(T)); assert.doesNotMatch(h, /undefined|NaN|\[object/); }
  assert.match(v({}), /data-kr="uebernehmen"/); assert.match(v({ token: T, url: U1, konto: K }), /data-kr="geraet"/);
  const m = x({ kr: { konto: K }, depot: depot([pos()]) }); assert.match(A.start(m), /Kraken-Konto<\/small><b>1\.050,00 €/); assert.match(A.depot(m), /ohne Kurs/);
  for (const h of alle(m)) assert.doesNotMatch(h, /undefined|NaN|\[object|null|Infinity/);
});

test('Startseite: Hinweis auf Meldungen nur, solange sie auf diesem Geraet fehlen', () => {
  assert.match(A.start(x({ pushFehlt: true })), /data-seite="15"[\s\S]*Meldungen einschalten/); assert.doesNotMatch(A.start(x({ pushFehlt: false })), /Meldungen einschalten/);
});
