import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trockenClient } from '../src/trocken.js';
import { freigeben, probe, runde, zustand } from '../src/handel-index.js';

const ENV = { HANDEL_MODUS: 'kraken-trocken', KAPITAL_USD: '330' }, M = 60000, T0 = Date.UTC(2026, 11, 27, 15);
function welt() {
  const m = new Map(), kopie = v => JSON.parse(JSON.stringify(v));
  const sp = { lese: async k => (m.has(k) ? kopie(m.get(k)) : null), schreibe: async (k, v) => { m.set(k, kopie(v)); }, neu: async (k, v) => (m.has(k) ? false : (m.set(k, kopie(v)), true)),
    loesche: async k => { m.delete(k); }, liste: async p => [...m.entries()].filter(([k]) => k.startsWith(p)).sort().map(([, v]) => kopie(v)) };
  const w = { sp, m, jetzt: T0, mark: 50000, kerzen: [], tief: 10, aufrufe: [], paper: { offen: [], trades: [] } };
  w.fetcher = async (url, o) => {
    const u = new URL(url); w.aufrufe.push([u.host, u.pathname, o && o.method, o && o.headers]);
    const j = u.host !== 'futures.kraken.com' ? w.paper : u.pathname.includes('/tickers/') ? { result: 'success', ticker: { markPrice: w.mark } }
      : u.pathname.endsWith('/instruments') ? { result: 'success', instruments: [{ symbol: 'PF_XBTUSD', tradeable: true, contractValueTradePrecision: 4, tickSize: 1 }] }
      : u.pathname.endsWith('/orderbook') ? { result: 'success', orderBook: { bids: [[1, 9], [w.mark - 40, 5], [w.mark - 5, w.tief]], asks: [[w.mark + 5, w.tief], [w.mark + 40, 5]] } }
      : { candles: w.kerzen.filter(k => k.time >= Number(u.searchParams.get('from')) * 1000) };
    return { ok: true, status: 200, json: async () => j };
  };
  w.opt = { schlaf: async () => {}, versuche: 2 };
  w.api = trockenClient(ENV, sp, w.fetcher, { uhr: () => w.jetzt });
  w.abh = () => ({ sp, api: w.api, fetcher: w.fetcher, jetzt: w.jetzt, opt: w.opt });
  return w;
}
const kerze = (time, low, high = 50100, open = 50000) => ({ time, open: String(open), low: String(low), high: String(high) });

test('Quelle: nur Lesen, kein Schluessel, kein Sendeweg', () => {
  const q = readFileSync(new URL('../src/trocken.js', import.meta.url), 'utf8');
  assert.doesNotMatch(q, /API_KEY|API_SECRET|authent\(|method:|sendorder|headers/i);
});
test('ganzer Probelauf: Kauf am echten Orderbuch, Stop enger, nach 5 Minuten zu', async () => {
  const w = welt(), r = await probe(ENV, { coin: 'BTC' }, w.abh()); assert.equal(r.ok, true, JSON.stringify(r));
  let z = await zustand(w.sp, w.jetzt); assert.equal(z.offen[0].einstieg, 50005); assert.equal(z.offen[0].stop, 49500);
  for (const n of [1, 2]) { w.jetzt = T0 + n * M; assert.deepEqual((await runde(ENV, w.abh())).fehler, []); }
  z = await zustand(w.sp, w.jetzt); assert.equal(Math.round(z.offen[0].stop), 49755);
  w.jetzt = T0 + 5 * M; await runde(ENV, w.abh()); z = await zustand(w.sp, w.jetzt);
  assert.equal(z.offen.length, 0); assert.equal(z.fertig[0].grund, 'engine'); assert.equal(z.fertig[0].zuKurs, 49995); assert.equal(z.abweichung, false);
  assert.equal(await w.sp.lese('sim-pos:PF_XBTUSD'), 0);
  assert.ok(w.aufrufe.every(a => a[0] === 'futures.kraken.com' && !a[2] && !a[3]));
});
test('Stop: loest zwischen zwei Pruefungen aus, Kurssprung gibt den schlechteren Kurs', async () => {
  for (const [k, soll] of [[kerze(T0 + 2 * M, 49400), 49500], [kerze(T0 + 2 * M, 49000, 49300, 49200), 49200]]) {
    const w = welt(); await probe(ENV, { coin: 'BTC' }, w.abh()); w.kerzen = [k]; w.jetzt = T0 + 3 * M; await runde(ENV, w.abh());
    const z = await zustand(w.sp, w.jetzt); assert.equal(z.fertig[0].grund, 'stop'); assert.ok(Math.abs(z.fertig[0].zuKurs - soll * 0.9995) < 1e-6);
    assert.equal(await w.sp.lese('sim-pos:PF_XBTUSD'), 0);
  }
});
test('Tief VOR dem Stop loest nicht aus', async () => {
  const w = welt(); w.jetzt = T0 + 30000; await probe(ENV, { coin: 'BTC' }, w.abh()); w.kerzen = [kerze(T0, 49000)]; w.jetzt = T0 + M; await runde(ENV, w.abh());
  assert.equal((await zustand(w.sp, w.jetzt)).offen.length, 1);
});
test('Short: Stop liegt oben und loest oben aus', async () => {
  const w = welt(); assert.equal((await probe(ENV, { coin: 'BTC', seite: -1 }, w.abh())).ok, true);
  w.kerzen = [kerze(T0 + M, 49900, 50600)]; w.jetzt = T0 + M; await runde(ENV, w.abh());
  const z = await zustand(w.sp, w.jetzt); assert.equal(z.fertig[0].grund, 'stop'); assert.ok(z.fertig[0].zuKurs > 50500 && z.fertig[0].usd < 0);
});
test('Regeln der Boerse: doppelte Kennung, falsche Menge, Ausstieg ohne Position, zu grosser Hebel', async () => {
  const w = welt(), o = { category: 'spot', symbol: 'BTCUSDT', side: 'Buy', orderType: 'Market', qty: '0.0010', orderLinkId: 'kf-BTC-a-L-E' }, c = x => w.api('POST', '/v5/order/create', { ...o, ...x });
  await assert.rejects(c({ qty: '0.00005' }), /invalidSize/); await assert.rejects(c({ side: 'Sell', orderLinkId: 'kf-BTC-a-L-A0' }), /wouldNotReduce/);
  await assert.rejects(c({ qty: '0.1000' }), /insufficient/); await c(); await assert.rejects(c(), /AlreadyExist/);
  await c({ side: 'Sell', qty: '0.0050', orderLinkId: 'kf-BTC-a-L-A0' }); assert.equal(await w.sp.lese('sim-pos:PF_XBTUSD'), 0);   // dreht nie ins Minus
});
test('Freigabe eines echten Signals: Marken bleiben unveraendert, ohne Signal kein Trade', async () => {
  const w = welt(), s = { coin: 'BTC', seite: 1, einstieg_t: T0 - 5 * M, einstieg: 50020, stop: 49000 }; w.paper.offen = [s];
  assert.equal((await freigeben(ENV, { key: 'BTC:1:1' }, w.abh())).ok, false);
  assert.equal((await freigeben(ENV, { key: `BTC:${s.einstieg_t}:1` }, w.abh())).ok, true);
  assert.equal((await zustand(w.sp, w.jetzt)).offen[0].stop, 49000);
});

/* ---- Nachkauf im Gewinn (29.12.2026) ---- */
const NK = { coin: 'BTC', seite: 1, einstieg_t: T0 - 2 * M, einstieg: 50000, stop: 49000 }, NKEY = `BTC:${NK.einstieg_t}:1`;
async function mitNachkauf(body = {}, s = NK) {
  const w = welt(); w.paper.offen = [{ ...s }];
  const r = await freigeben(ENV, { key: `BTC:${s.einstieg_t}:${s.seite}`, risikoPct: 0.5, nachkauf: true, ...body }, w.abh()); assert.equal(r.ok, true, JSON.stringify(r));
  w.lauf = async (min, mark) => { w.jetzt = T0 + min * M; if (mark) w.mark = mark; return runde(ENV, w.abh()); };
  w.z = () => zustand(w.sp, w.jetzt); w.netto = () => w.sp.lese('sim-pos:PF_XBTUSD');
  w.kaeufe = () => [...w.m].filter(([k, o]) => k.startsWith('sim-order:') && o.auftrag.reduceOnly !== 'true').length;
  return w;
}
test('Nachkauf: erst ab +1 R, gleiche Menge, beide Stops am Einstieg, genau einmal', async () => {
  const w = await mitNachkauf(), menge = await w.netto(); await w.lauf(1, 50990); assert.equal(w.kaeufe(), 1);
  assert.deepEqual((await w.lauf(2, 51010)).fehler, []); assert.equal(w.kaeufe(), 2); assert.equal(await w.netto(), Number((menge * 2).toFixed(8)));
  const z = await w.z(); assert.deepEqual(z.offen.map(p => [p.key, p.stop, !!p.nk]), [[NKEY, 50000, false], [NKEY + ':Z', 50000, true]]); assert.equal(z.abweichung, false);
  for (const n of [3, 4, 5]) assert.deepEqual((await w.lauf(n, 51100)).fehler, []); assert.equal(w.kaeufe(), 2);
  w.paper.offen[0].stop = 50600; await w.lauf(6); assert.deepEqual((await w.z()).offen.map(p => p.stop), [50600, 50600]);
  w.paper = { offen: [], trades: [NK] }; await w.lauf(7, 53000); const f = await w.z(); assert.equal(f.offen.length, 0); assert.equal(f.fertig.length, 2); assert.ok(f.fertig.every(t => t.usd > 0)); assert.equal(await w.netto(), 0);
});
test('Nachkauf: Rueckfall auf den Einstieg kostet hoechstens rund 1,4-mal das Risiko', async () => {
  const w = await mitNachkauf(); await w.lauf(1, 51200); w.kerzen = [kerze(T0 + 2 * M, 49900, 51200, 51100)]; await w.lauf(3, 49900);
  const z = await w.z(); assert.equal(z.offen.length, 0); assert.equal(await w.netto(), 0); const s = z.fertig.reduce((a, t) => a + t.pct, 0); assert.ok(s < 0 && s > -0.7, String(s));
});
test('Nachkauf: ohne ausdrueckliches Ja, bei Not-Aus oder nach zu weitem Lauf passiert nichts', async () => {
  for (const nachkauf of [undefined, false, 'true', 1]) { const w = await mitNachkauf({ nachkauf }); await w.lauf(1, 51010); assert.equal(w.kaeufe(), 1); }
  const a = await mitNachkauf(); await a.sp.schreibe('notaus', { an: true }); await a.lauf(1, 51010); assert.equal(a.kaeufe(), 1);
  const b = await mitNachkauf(); await b.lauf(1, 51400); await b.lauf(2, 51010); assert.equal(b.kaeufe(), 1); assert.equal((await b.z()).offen[0].nachkauf, 'verpasst');
});
test('Nachkauf: in jedem anderen Modus abgelehnt, bevor etwas passiert', async () => {
  for (const HANDEL_MODUS of ['kraken-echt', 'testnet', 'demo', 'kraken-demo']) { const w = welt(); w.paper.offen = [{ ...NK }]; const r = await freigeben({ ...ENV, HANDEL_MODUS }, { key: NKEY, nachkauf: true }, w.abh()); assert.match(r.gruende[0], /nur im Probelauf/); assert.equal(w.aufrufe.length, 0); }
});
test('Nachkauf: Abbruch vor oder nach der Order fuehrt nie zu zwei Kaeufen und nie zu einer Position ohne Stop', async () => {
  for (const art of ['vor', 'nach']) {
    const w = await mitNachkauf(), echt = w.api; let tot = false;
    w.api = async (m, p, d) => { if (tot) throw new Error('Worker weg'); if (p === '/v5/order/create' && /-ZE$/.test(d.orderLinkId)) { tot = true; if (art === 'nach') await echt(m, p, d); throw new Error('Worker weg'); } return echt(m, p, d); };
    await w.lauf(1, 51010); w.api = echt; await w.sp.schreibe('abweichung', { an: false });
    // Harter Abbruch: Der Eintrag steht noch auf „beginnt“.
    const k = `pos:${NKEY}:Z`; if (!await w.sp.lese(k)) await w.sp.schreibe(k, { ...NK, einstieg: 51010, stop: 50000, nk: true, key: NKEY + ':Z', basisKey: NKEY, faktor: 1, regel: (await w.z()).offen[0].regel, kapital: 330, symbol: 'BTCUSDT', plan: { ok: true, symbol: 'BTCUSDT', seite: 1, menge: (await w.z()).offen[0].menge }, status: 'beginnt', seit: T0 + M });
    for (const n of [5, 6, 7]) await w.lauf(n, 51020);
    const z = await w.z(); assert.equal(w.kaeufe(), art === 'nach' ? 2 : 1, art); assert.equal(z.offen.length, art === 'nach' ? 2 : 1, art); assert.equal(z.abweichung, false, JSON.stringify(z.grund));
    for (const p of z.offen) assert.equal((await w.sp.lese('sim-order:' + p.stopId)).orderStatus, 'Untriggered');
  }
});
test('Nachkauf beim Short: gespiegelt, und er belegt keinen zweiten Platz', async () => {
  const s = { ...NK, seite: -1, stop: 51000 }, w = await mitNachkauf({}, s); assert.equal((await w.lauf(1, 48990)).fehler.length, 0); assert.ok(await w.netto() < 0); assert.equal(w.kaeufe(), 2);
  const { planen } = await import('../src/handel.js'), z = await w.z();
  assert.equal(planen({ signal: { coin: 'ETH', seite: 1, einstieg_t: w.jetzt, einstieg: 1600, stop: 1550 }, kurs: 1600, kapital: 330, regel: { mengenSchritt: '0.001', kostenSeitePct: 0.1 }, jetzt: w.jetzt, zustand: z }).ok, true);
});
