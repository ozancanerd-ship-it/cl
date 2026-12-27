import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { anfrage, freigeben, probe, runde, speicher, zustand } from '../src/handel-index.js';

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
  assert.deepEqual([...hosts].sort(), ['api-demo.bybit.eu', 'api-testnet.bybit.com', 'demo-futures.kraken.com', 'futures.kraken.com', 'ozancanerd-ship-it.github.io', 'raw.githubusercontent.com']);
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

test('Probe-Trade: Kauf, Stop nachgezogen, nach 5 Minuten zu; zaehlt nicht in die Verlustgrenzen', async () => {
  const w = welt(); w.paperTot = true;                       // braucht die Paper-Daten nicht
  const t0 = Date.now(), m = 60000, r = await probe(env, { coin: 'BTC' }, { ...w.abh, jetzt: t0 });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(w.btc * 50000 < 25);
  assert.equal((await probe(env, { coin: 'BTC' }, { ...w.abh, jetzt: t0 + 1 })).ok, false);   // schon offen
  assert.deepEqual((await runde(env, { ...w.abh, jetzt: t0 + m })).fehler, []);
  assert.equal((await zustand(w.sp, t0)).offen[0].stop, 49500);
  await runde(env, { ...w.abh, jetzt: t0 + 2 * m }); assert.equal((await zustand(w.sp, t0)).offen[0].stop, 49750);
  await runde(env, { ...w.abh, jetzt: t0 + 5 * m });
  const z = await zustand(w.sp, t0 + 5 * m);
  assert.equal(z.offen.length, 0); assert.equal(z.fertig[0].probe, true); assert.equal(z.fertig[0].grund, 'engine');
  assert.equal(z.tagPct, 0); assert.equal(z.abweichung, false); assert.ok(Math.abs(w.btc) < 1e-9);
});
test('Probe-Trade: fremder Coin, Not-Aus und Live-Modus werden abgelehnt', async () => {
  const w = welt();
  assert.equal((await probe(env, { coin: 'DOGE' }, w.abh)).ok, false);
  assert.equal((await probe(env, { coin: 'constructor' }, w.abh)).ok, false);
  await w.sp.schreibe('notaus', { an: true }); assert.match((await probe(env, { coin: 'BTC' }, w.abh)).gruende.join(), /Not-Aus/);
  const live = await (await anfrage(post('/probe', { coin: 'BTC' }), { ...env, HANDEL_MODUS: 'live' }, { ...w.abh, api: undefined })).json();
  assert.equal(live.ok, false); assert.match(live.gruende.join(), /gesperrt/); assert.equal(w.n, 0);
});

test('Demo-Modus von Bybit EU ohne Guthaben-Abfrage: ganzer Probe-Trade ueber die echte Aufrufkette', async () => {
  const { demoClient } = await import('../src/handel.js');
  const orders = new Map(), fills = [], symbole = new Set(); let wallet = 404;
  const f = async (url, o) => {
    const u = new URL(url), d = o.method === 'POST' ? JSON.parse(o.body) : Object.fromEntries(u.searchParams), ok = result => ({ ok: true, json: async () => ({ retCode: 0, result }) });
    assert.equal(u.host, 'api-demo.bybit.eu'); if (d.symbol) symbole.add(d.symbol);
    if (u.pathname.endsWith('wallet-balance')) return { ok: false, status: wallet };
    if (u.pathname.endsWith('tickers')) return ok({ list: [{ lastPrice: '50000' }] });
    if (u.pathname.endsWith('instruments-info')) return ok({ list: [{ lotSizeFilter: { basePrecision: '0.000001', minOrderAmt: '5' }, priceFilter: { tickSize: '0.01' } }] });
    if (u.pathname.endsWith('execution/list')) return ok({ list: fills.filter(x => x.symbol === d.symbol) });
    const da = orders.get(d.orderLinkId);
    if (o.method === 'GET') return ok({ list: da ? [da] : [] });
    if (u.pathname.endsWith('create')) { const stop = d.orderFilter === 'StopOrder', fee = d.side === 'Buy' ? { feeCurrency: 'BTC', execFee: String(d.qty * 0.0025) } : { feeCurrency: 'USDC', execFee: '0.05' };
      orders.set(d.orderLinkId, { ...d, orderStatus: stop ? 'Untriggered' : 'Filled', cumExecQty: d.qty, avgPrice: '50000', feeCurrency: fee.feeCurrency, cumExecFee: fee.execFee }); if (!stop) fills.push({ symbol: d.symbol, side: d.side, execQty: d.qty, ...fee }); }
    if (u.pathname.endsWith('amend')) da.triggerPrice = d.triggerPrice;
    if (u.pathname.endsWith('cancel')) da.orderStatus = 'Cancelled';
    return ok({});
  };
  const e = { HANDEL_MODUS: 'demo', KAPITAL_USD: '330', TEST_API_KEY: 'k', TEST_API_SECRET: 's' }, w = welt(), abh = { sp: w.sp, api: demoClient(e, f, OPT), opt: OPT }, t0 = Date.now(), m = 60000;
  assert.equal((await probe(e, { coin: 'BTC' }, { ...abh, jetzt: t0 })).ok, true);
  for (const i of [1, 2]) assert.deepEqual((await runde(e, { ...abh, jetzt: t0 + i * m })).fehler, []);
  assert.deepEqual((await runde(e, { ...abh, jetzt: t0 + 5 * m })).fehler, []);
  const z = await zustand(w.sp, t0 + 5 * m); assert.equal(z.offen.length, 0); assert.equal(z.fertig[0].grund, 'engine'); assert.deepEqual([...symbole], ['BTCUSDC', 'ETHUSDC', 'SOLUSDC'].filter(x => symbole.has(x)));
  // Andere Fehler der Guthaben-Abfrage werden nicht uebergangen
  wallet = 500; await assert.rejects(() => demoClient(e, f, OPT)('GET', '/v5/account/wallet-balance', {}), /HTTP 500/);
});

test('Sofort-Signal: Freigabe geht schon, wenn nur die Einzeldatei da ist', async () => {
  const w = welt(), t = Date.now() - 60000, s = { coin: 'BTC', seite: 1, einstieg_t: t, einstieg: 50000, stop: 48000 }, urls = [];
  const fetcher = async u => { urls.push(u); return u.includes(`/signale/${t}.json`) ? { ok: true, json: async () => ({ offen: [s] }) } : { ok: false, status: 404 }; };
  const r = await freigeben(env, { key: `BTC:${t}:1` }, { ...w.abh, fetcher }); assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(urls.length, 1);
  await assert.rejects(freigeben(env, { key: 'BTC:../../x:1' }, { ...w.abh, fetcher })); assert.ok(!urls.some(u => u.includes('..')));
});
