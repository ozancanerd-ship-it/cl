import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { anfrage, freigeben, runde, speicher, zustand } from '../src/handel-index.js';

/* Echte SQLite-Datenbank hinter der D1-Schnittstelle: So werden auch die Abfragen geprueft. */
function d1() {
  const db = new DatabaseSync(':memory:');
  const st = (sql, a = []) => ({ bind: (...b) => st(sql, b), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }),
    first: async () => db.prepare(sql).get(...a) || null, all: async () => ({ results: db.prepare(sql).all(...a) }) });
  return { prepare: st };
}
const T = Date.now() - 5 * 60000, KEY = `BTC:${T}:1`, OPT = { schlaf: async () => {}, versuche: 2 };
const signal = o => ({ coin: 'BTC', einstieg_t: T, seite: 1, einstieg: 50000, stop_start: 48000, stop: 48000, ...o });
const env = { HANDEL_MODUS: 'demo', HANDEL_TOKEN: 'geheim', KAPITAL_USD: '330' };

function welt({ kurs = 50000, equity = 100000 } = {}) {
  const w = { kurs, orders: new Map(), n: 0, paper: { offen: [signal()], trades: [] }, btc: 0, paperTot: false };
  w.api = async (m, pfad, d) => {
    if (pfad.endsWith('tickers')) return { list: [{ lastPrice: String(w.kurs) }] };
    if (pfad.endsWith('instruments-info')) return { list: [{ lotSizeFilter: { basePrecision: '0.000001', minOrderAmt: '5' }, priceFilter: { tickSize: '0.01' } }] };
    if (pfad.endsWith('wallet-balance')) return { list: [{ totalEquity: String(equity), coin: [{ coin: 'BTC', walletBalance: String(w.btc) }] }] };
    if (m === 'GET') { const o = w.orders.get(d.orderLinkId); return { list: o ? [o] : [] }; }
    const o = w.orders.get(d.orderLinkId);
    if (pfad.endsWith('create')) { w.n++; const stop = d.orderFilter === 'StopOrder'; if (!stop) w.btc += (d.side === 'Buy' ? 1 : -1) * Number(d.qty);
      w.orders.set(d.orderLinkId, { ...d, orderStatus: stop ? 'Untriggered' : 'Filled', cumExecQty: d.qty, avgPrice: String(w.kurs) }); }
    if (pfad.endsWith('amend')) o.triggerPrice = d.triggerPrice;
    if (pfad.endsWith('cancel')) o.orderStatus = 'Cancelled';
    return {};
  };
  w.fetcher = async () => ({ ok: !w.paperTot, status: w.paperTot ? 500 : 200, json: async () => w.paper });
  w.sp = speicher(d1()); w.abh = { sp: w.sp, api: w.api, fetcher: w.fetcher, opt: OPT };
  return w;
}
const post = (pfad, body, tok = 'geheim') => new Request('https://x' + pfad, { method: 'POST', body: JSON.stringify(body), headers: { Authorization: 'Bearer ' + tok } });

test('ohne Token geht nichts, auch nicht bei leerem Token im Worker', async () => {
  const w = welt();
  assert.equal((await anfrage(post('/freigabe', { key: KEY }, 'falsch'), env, w.abh)).status, 401);
  assert.equal((await anfrage(post('/notaus', {}, ''), { ...env, HANDEL_TOKEN: '' }, w.abh)).status, 401);
  assert.equal(w.n, 0);
});

test('ganzer Lauf: Freigabe, Stop nachziehen, Ausstieg nach Engine, Abrechnung', async () => {
  const w = welt(), r = await (await anfrage(post('/freigabe', { key: KEY, risikoPct: 0.5 }), env, w.abh)).json();
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(w.n, 2);
  w.paper.offen[0].stop = 50000;
  let x = await runde(env, w.abh); assert.deepEqual(x.fehler, []);
  assert.equal((await zustand(w.sp, Date.now())).offen[0].stop, 50000);
  w.kurs = 53000; w.paper = { offen: [], trades: [signal()] };
  x = await runde(env, w.abh); assert.deepEqual(x.fehler, []);
  const z = await zustand(w.sp, Date.now());
  assert.equal(z.offen.length, 0); assert.equal(z.fertig.length, 1); assert.ok(z.tagPct > 0); assert.ok(Math.abs(w.btc) < 1e-9);
});

test('gleiches Signal zweimal, auch gleichzeitig: eine Position', async () => {
  const w = welt();
  const r = await Promise.all([1, 2, 3].map(() => freigeben(env, { key: KEY }, w.abh)));
  assert.equal(r.filter(x => x.ok).length, 1); assert.equal(w.n, 2);
});

test('nur gemeldete Signale; Werte aus der Anfrage zaehlen nicht', async () => {
  const w = welt();
  assert.equal((await freigeben(env, { key: 'BTC:1:1' }, w.abh)).ok, false);
  await freigeben(env, { key: KEY, stop: 1, menge: 99, coin: 'DOGE' }, w.abh);
  assert.equal([...w.orders.values()].find(o => o.orderFilter).triggerPrice, '48000.00');
});

test('Kapital gedeckelt: grosses Testguthaben macht keine grosse Position', async () => {
  const w = welt({ equity: 1e6 }); await freigeben(env, { key: KEY }, w.abh);
  assert.ok(w.btc * 50000 < 330);
});

test('Not-Aus sperrt Freigaben und schliesst Offenes', async () => {
  const w = welt(); await freigeben(env, { key: KEY }, w.abh);
  await anfrage(post('/notaus', {}), env, w.abh); await runde(env, w.abh);
  assert.equal((await zustand(w.sp, Date.now())).offen.length, 0); assert.ok(Math.abs(w.btc) < 1e-9);
  assert.match((await freigeben(env, { key: KEY }, w.abh)).gruende.join(), /Not-Aus/);
});

test('Paper-Daten weg: Position bleibt mit Stop bestehen', async () => {
  const w = welt(); await freigeben(env, { key: KEY }, w.abh); w.paperTot = true;
  const r = await runde(env, w.abh); assert.match(r.fehler.join(), /HTTP 500/);
  assert.equal((await zustand(w.sp, Date.now())).offen.length, 1);
});

test('Bestand fehlt: neue Freigaben gesperrt, bis es wieder stimmt', async () => {
  const w = welt(); await freigeben(env, { key: KEY }, w.abh); const b = w.btc; w.btc = 0;
  await runde(env, w.abh); assert.equal((await zustand(w.sp, Date.now())).abweichung, true);
  w.btc = b; await runde(env, w.abh); assert.equal((await zustand(w.sp, Date.now())).abweichung, false);
});

test('Testnetz mit Fantasiekurs: Stop im gleichen Verhaeltnis', async () => {
  const w = welt({ kurs: 100000 }); const r = await freigeben({ ...env, HANDEL_MODUS: 'testnet' }, { key: KEY }, w.abh);
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal([...w.orders.values()].find(o => o.orderFilter).triggerPrice, '96000.00');
});

test('Tagesverlust sperrt', async () => {
  const w = welt(); await w.sp.schreibe('zu:x', { zuT: Date.now() - 1000, pct: -2.1 });
  assert.match((await freigeben(env, { key: KEY }, w.abh)).gruende.join(), /Tageslimit/);
});

test('ausgelieferte Einzeldatei laedt und kennt keine Live-Adresse', async () => {
  const { readFileSync } = await import('node:fs');
  const u = new URL('../dist/worker-test.js', import.meta.url), q = readFileSync(u, 'utf8');
  const hosts = new Set([...q.matchAll(/https:\/\/([\w.-]+)/g)].map(m => m[1]));
  assert.deepEqual([...hosts].sort(), ['api-demo.bybit.com', 'api-testnet.bybit.com', 'ozancanerd-ship-it.github.io']);
  const m = await import(u); assert.equal(typeof m.default.fetch, 'function'); assert.equal(typeof m.default.scheduled, 'function');
  assert.equal((await m.default.fetch(new Request('https://x/stand'), env)).status, 401);
  const lese = readFileSync(new URL('../dist/worker.js', import.meta.url), 'utf8');
  assert.doesNotMatch(lese, /order\/create/);
});

test('Sperre loesen: nur mit Bestaetigung und nur Ungeklaertes', async () => {
  const w = welt(); await freigeben(env, { key: KEY }, w.abh);
  await w.sp.schreibe('pos:ETH:1:1', { key: 'ETH:1:1', coin: 'ETH', status: 'beginnt', seit: 0 }); await runde(env, w.abh);
  assert.equal((await zustand(w.sp, Date.now())).abweichung, true);
  assert.equal((await anfrage(post('/geklaert', {}), env, w.abh)).status, 400);
  assert.equal((await (await anfrage(post('/geklaert', { geprueft: true }), env, w.abh)).json()).geloest, 1);
  const z = await zustand(w.sp, Date.now()); assert.equal(z.abweichung, false); assert.deepEqual(z.offen.map(p => p.coin), ['BTC']);
});
