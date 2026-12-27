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
