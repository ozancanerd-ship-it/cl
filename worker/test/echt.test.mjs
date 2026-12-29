import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { anfrageEcht, echtClient, maxUsd } from '../src/echt.js';
import { runde } from '../src/handel-index.js';

const SECRET = Buffer.from('kein-echtes-geheimnis').toString('base64');
const ENV = { ECHTGELD: 'JA', HANDEL_TOKEN: 'geheim', KRAKEN_FUTURES_KEY: 'k', KRAKEN_FUTURES_SECRET: SECRET, MAX_ORDER_USD: '10', KAPITAL_USD: '330' };
const OPT = { schlaf: async () => {}, versuche: 3 };
const speicher = () => { const m = new Map(), c = v => JSON.parse(JSON.stringify(v)); return { m, lese: async k => (m.has(k) ? c(m.get(k)) : null), schreibe: async (k, v) => { m.set(k, c(v)); }, neu: async (k, v) => (m.has(k) ? false : (m.set(k, c(v)), true)), loesche: async k => { m.delete(k); }, liste: async p => [...m].filter(([k]) => k.startsWith(p)).map(([, v]) => c(v)) }; };

/* Nachgebautes Kraken-Futures mit Rechte-Abfrage. ``orders`` zaehlt alles, was dort wirklich ankaeme. */
function kraken({ rechte = { general: 'FULL_ACCESS', transfer: 'NO_ACCESS' }, konto = 48, kurs = 1600, fremd = 0, signal } = {}) {
  const w = { pos: fremd, stops: new Map(), fills: [], orders: [], kurs, sp: speicher() };
  w.f = async (url, o = {}) => {
    const u = new URL(url), ok = y => ({ ok: true, status: 200, json: async () => ({ result: 'success', ...y }) });
    if (u.host !== 'futures.kraken.com') { if (u.pathname.includes('/signale/')) return { ok: !!signal, json: async () => ({ offen: [signal] }) }; return { ok: true, json: async () => ({ offen: signal ? [signal] : [], trades: w.zu || [] }) }; }
    const p = o.method === 'POST' ? o.body : u.search.slice(1), pfad = u.pathname.replace('/derivatives', '');
    assert.equal(o.headers.Authent, createHmac('sha512', Buffer.from(SECRET, 'base64')).update(createHash('sha256').update((p || '') + pfad).digest()).digest('base64'));
    if (pfad.endsWith('/v3/check')) return rechte ? { ok: true, status: 200, json: async () => ({ permissions: rechte }) } : { ok: false, status: 401 };
    const d = Object.fromEntries(new URLSearchParams(p)), n = pfad.replace('/api/v3/', '');
    if (n.startsWith('tickers/')) return ok({ ticker: { markPrice: w.kurs } });
    if (n === 'instruments') return ok({ instruments: [['PF_XBTUSD', 4], ['PF_ETHUSD', 3], ['PF_SOLUSD', 2]].map(([symbol, g]) => ({ symbol, tickSize: 0.1, contractValueTradePrecision: g })) });
    if (n === 'accounts') return ok({ accounts: { flex: { portfolioValue: konto } } });
    if (n === 'openpositions') return ok({ openPositions: w.pos ? [{ symbol: 'PF_ETHUSD', side: w.pos > 0 ? 'long' : 'short', size: Math.abs(w.pos) }] : [] });
    if (n === 'fills') return ok({ fills: w.fills });
    if (n === 'orders/status') { const q = w.stops.get(d.cliOrdIds); return ok({ orders: q ? [{ order: { cliOrdId: d.cliOrdIds, filled: 0 }, status: 'TRIGGER_PLACED' }] : [] }); }
    if (n === 'editorder') { w.stops.get(d.cliOrdId).stopPrice = d.stopPrice; return ok({ editStatus: { status: 'edited' } }); }
    if (n === 'cancelorder') return ok({ cancelStatus: { status: w.stops.delete(d.cliOrdId) ? 'cancelled' : 'notFound' } });
    if (n === 'sendorder') {
      w.orders.push(d);
      if (d.orderType === 'stp') { w.stops.set(d.cliOrdId, d); return ok({ sendStatus: { status: 'placed' } }); }
      w.pos = +(w.pos + (d.side === 'buy' ? 1 : -1) * d.size).toFixed(8);
      w.fills.push({ cliOrdId: d.cliOrdId, symbol: d.symbol, side: d.side, size: +d.size, price: w.kurs, fillTime: new Date().toISOString() });
      return ok({ sendStatus: { status: 'placed', orderEvents: [{ type: 'EXECUTION', price: w.kurs, amount: +d.size }] } });
    }
    throw new Error('unbekannt ' + n);
  };
  return w;
}
const frag = async (w, pfad, body, env = {}, tok = 'geheim') => (await anfrageEcht(new Request('https://x' + pfad, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { Authorization: 'Bearer ' + tok } }), { ...ENV, ...env }, { sp: w.sp, fetcher: w.f, opt: OPT })).json();
const sig = () => ({ coin: 'ETH', einstieg_t: Date.now() - 60000, seite: 1, einstieg: 1600, stop: 1536 });
const KEY = s => `${s.coin}:${s.einstieg_t}:${s.seite}`;

test('Sperren: ohne Schalter, ohne Bestaetigung, mit falschem Schluessel oder Token geht keine Order raus', async () => {
  const s = sig(), nein = async (opt, body, env, tok) => { const w = kraken({ signal: s, ...opt }), r = await frag(w, '/freigabe', { key: KEY(s), risikoPct: 0.5, ...body }, env, tok); assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(w.orders.length, 0); return JSON.stringify(r); };
  assert.match(await nein({}, {}), /Bestätigung/);
  for (const v of ['NEIN', '', undefined, 'ja', 'true']) assert.match(await nein({}, { echt: true }, { ECHTGELD: v }), /ausgeschaltet/);
  assert.match(await nein({}, { echt: true }, {}, 'falsch'), /nicht berechtigt/);
  assert.match(await nein({ rechte: { general: 'FULL_ACCESS', transfer: 'FULL_ACCESS' } }, { echt: true }), /überweisen/);
  await nein({ rechte: { general: 'READ_ONLY', transfer: 'NO_ACCESS' } }, { echt: true });
  await nein({ rechte: { general: 'FULL_ACCESS' } }, { echt: true });
  await nein({ rechte: null }, { echt: true });
  await nein({ fremd: 0.5 }, { echt: true });
  await nein({}, { echt: true }, { MAX_ORDER_USD: '3' });
  await nein({ konto: 0 }, { echt: true });
});
test('Obergrenze laesst sich nicht ueber 50 $ stellen', () => { assert.equal(maxUsd({ MAX_ORDER_USD: '9999' }), 50); assert.equal(maxUsd({}), 10); assert.equal(maxUsd({ MAX_ORDER_USD: 'x' }), 10); });
test('Schalter fehlt: auch direkt am Client vorbei an der App kein Einstieg, Ausstieg bleibt frei', async () => {
  const w = kraken({ fremd: 0.01 }), api = echtClient({ ...ENV, ECHTGELD: 'NEIN' }, w.f, OPT), o = { symbol: 'ETHUSDT', side: 'Buy', qty: '0.005' };
  await assert.rejects(() => api('POST', '/v5/order/create', { ...o, orderLinkId: 'kf-ETH-1-L-E' }), /ausgeschaltet/); assert.equal(w.orders.length, 0);
  await api('POST', '/v5/order/create', { ...o, side: 'Sell', orderLinkId: 'kf-ETH-1-L-A0' }); assert.equal(w.orders[0].reduceOnly, 'true');
});
test('nach dem Ja: Kauf, Stop, Nachziehen, Verkauf, auch wenn der Schalter inzwischen aus ist', async () => {
  const s = sig(), w = kraken({ signal: s }), r = await frag(w, '/freigabe', { key: KEY(s), risikoPct: 0.5, echt: true }); assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(w.orders.map(o => [o.orderType, o.side, o.reduceOnly]), [['mkt', 'buy', 'false'], ['stp', 'sell', 'true']]); assert.ok(w.orders[0].size * 1600 <= 10);
  assert.equal((await frag(w, '/freigabe', { key: KEY(s), risikoPct: 0.5, echt: true })).ok, false); assert.equal(w.orders.length, 2);
  const env = { ...ENV, ECHTGELD: 'NEIN', HANDEL_MODUS: 'kraken-echt' }, lauf = () => runde(env, { sp: w.sp, api: echtClient(env, w.f, OPT), fetcher: w.f, opt: OPT });
  s.stop = 1590; await lauf(); assert.equal([...w.stops.values()][0].stopPrice, '1590.0');
  w.zu = [{ ...s }]; w.kurs = 1700; await lauf(); assert.equal(w.pos, 0); assert.equal(w.stops.size, 0); assert.equal((await w.sp.liste('zu:'))[0].grund, 'engine');
});
test('Stufe TEST: Technik-Test ja, Signal nein', async () => {
  const s = sig(), w = kraken({ signal: s }), env = { ECHTGELD: 'TEST' }; assert.match(JSON.stringify(await frag(w, '/freigabe', { key: KEY(s), risikoPct: 0.5, echt: true }, env)), /Technik-Test/); assert.equal(w.orders.length, 0);
  assert.equal((await frag(w, '/probe', { coin: 'ETH', echt: true }, env)).ok, true);
});
test('kleinster Test: rund 8 $, nur mit Bestaetigung, nicht mit Bitcoin', async () => {
  const w = kraken(); assert.equal((await frag(w, '/probe', { coin: 'ETH' })).ok, false); assert.equal((await frag(w, '/probe', { coin: 'BTC', echt: true })).ok, false); assert.equal(w.orders.length, 0);
  assert.equal((await frag(w, '/probe', { coin: 'ETH', echt: true })).ok, true); const usd = w.orders[0].size * 1600; assert.ok(usd > 5 && usd <= 8, usd);
});
test('kleines Konto: 48 $ und 4 % Stop ergeben eine erlaubte Order statt einer Ablehnung', async () => {
  const s = sig(), w = kraken({ signal: s }); assert.equal((await frag(w, '/freigabe', { key: KEY(s), risikoPct: 0.5, echt: true })).ok, true); assert.equal(+w.orders[0].size, 0.003);
});
test('Pruefung sendet nichts und nennt, was fehlt', async () => {
  const w = kraken({ konto: 0 }), r = await frag(w, '/pruefung', null, { ECHTGELD: 'NEIN' }); assert.equal(r.bereit, false); assert.deepEqual(r.schritte.filter(x => !x.ok).map(x => x.was), ['Futures-Konto', 'Echtgeld-Schalter']); assert.equal(w.orders.length, 0);
  assert.equal((await frag(kraken(), '/pruefung')).bereit, true); assert.equal((await frag(kraken(), '/pruefung', null, { KRAKEN_FUTURES_KEY: '' })).bereit, false);
});
test('Auslieferung: laedt, Schalter steht auf NEIN, Test-Worker kennen den echten Teil nicht', async () => {
  const q = n => readFileSync(new URL('../' + n, import.meta.url), 'utf8');
  const m = await import('../dist/worker-echt.js'); assert.equal(typeof m.default.fetch, 'function'); assert.equal(typeof m.default.scheduled, 'function');
  assert.equal((await m.default.fetch(new Request('https://x/stand'), ENV)).status, 401);
  assert.equal(JSON.parse(q('einrichten/kraken-echt/wrangler.json')).vars.ECHTGELD, 'NEIN');
  assert.doesNotMatch(q('dist/worker-test.js'), /KRAKEN_ECHT|KRAKEN_FUTURES_KEY/); assert.doesNotMatch(q('dist/worker-echt.js'), /withdrawal|\/transfer/i);
});

test('Nachkauf ist mit echtem Geld gesperrt: am Client und an der Freigabe', async () => {
  const w = kraken(), api = echtClient(ENV, w.f, OPT); await assert.rejects(() => api('POST', '/v5/order/create', { symbol: 'ETHUSDT', side: 'Buy', qty: '0.005', orderLinkId: 'kf-ETH-1-L-ZE' }), /Nachkauf/);
  const s = sig(), w2 = kraken({ signal: s }); assert.equal((await frag(w2, '/freigabe', { key: KEY(s), risikoPct: 0.5, echt: true, nachkauf: true })).ok, false); assert.equal(w.orders.length + w2.orders.length, 0);
});
