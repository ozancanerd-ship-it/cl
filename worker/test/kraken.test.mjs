import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { authent, krakenClient } from '../src/kraken.js';
import * as H from '../src/handel.js';

const SECRET = Buffer.from('kein-echtes-geheimnis').toString('base64'), ENV = { HANDEL_MODUS: 'kraken-demo', TEST_API_KEY: 'k', TEST_API_SECRET: SECRET };
const OPT = { schlaf: async () => {}, versuche: 3 }, T = Date.UTC(2026, 11, 26, 16);

/* Nachgebaute Demo nach Krakens OpenAPI-Beschreibung: beendete Orders verschwinden sofort aus
   orders/status, Verkleinern ohne Position wird abgewiesen, jede Unterschrift wird nachgerechnet. */
function demo(x = {}) {
  const w = { kurs: 50000, pos: {}, orders: new Map(), fills: [], rufe: [], stoer: x };
  const fill = (id, sym, side, size) => { const v = (side === 'buy' ? 1 : -1) * size; w.pos[sym] = +((w.pos[sym] || 0) + v).toFixed(8);
    w.fills.push({ cliOrdId: id, symbol: sym, side, size, price: w.kurs, fillTime: new Date(T + w.fills.length * 1000).toISOString() }); };
  w.stopAus = () => { for (const [id, o] of w.orders) if (o.orderType === 'stp') { w.orders.delete(id); fill(x.stopOhneKennung ? null : id, o.symbol, o.side, +o.size); } };
  w.f = async (url, o) => {
    const u = new URL(url), pfad = u.pathname.replace('/derivatives', ''), p = o.method === 'POST' ? o.body : u.search.slice(1), d = Object.fromEntries(new URLSearchParams(p));
    assert.equal(u.host, 'demo-futures.kraken.com');
    assert.equal(o.headers.Authent, createHmac('sha512', Buffer.from(SECRET, 'base64')).update(createHash('sha256').update(p + pfad).digest()).digest('base64'));
    const name = pfad.replace('/api/v3/', ''); w.rufe.push({ name, ...d });
    const ok = y => ({ ok: true, json: async () => ({ result: 'success', ...y }) });
    if (x.limit && x.limit-- > 0) return { ok: true, json: async () => ({ result: 'error', error: 'apiLimitExceeded' }) };
    if (name.startsWith('tickers/')) return ok({ ticker: { markPrice: w.kurs } });
    if (name === 'instruments') return ok({ instruments: [{ symbol: 'PF_XBTUSD', tickSize: 1, contractValueTradePrecision: 4 }] });
    if (name === 'accounts') return ok({ accounts: { flex: { portfolioValue: 5000 } } });
    if (name === 'openpositions') return ok({ openPositions: Object.entries(w.pos).filter(([, v]) => v).map(([symbol, v]) => ({ symbol, side: v > 0 ? 'long' : 'short', size: Math.abs(v) })) });
    if (name === 'fills') return ok({ fills: w.fills });
    if (name === 'orders/status') { const q = w.orders.get(d.cliOrdIds); return ok({ orders: q ? [{ order: { cliOrdId: d.cliOrdIds, filled: 0 }, status: 'TRIGGER_PLACED' }] : [] }); }
    if (name === 'editorder') { const q = w.orders.get(d.cliOrdId); if (q) q.stopPrice = d.stopPrice; return ok({ editStatus: { status: q ? 'edited' : 'orderForEditNotFound' } }); }
    if (name === 'cancelorder') return ok({ cancelStatus: { status: w.orders.delete(d.cliOrdId) ? 'cancelled' : 'notFound' } });
    if (name === 'sendorder') {
      const art = d.cliOrdId.split('-').at(-1); if (x.ablehnen === art[0]) return ok({ sendStatus: { status: 'invalidSize' } });
      if (d.orderType === 'stp') { w.orders.set(d.cliOrdId, d); return ok({ sendStatus: { status: 'placed' } }); }
      const v = w.pos[d.symbol] || 0, s = d.side === 'buy' ? 1 : -1;
      if (d.reduceOnly === 'true' && v * s >= 0) return ok({ sendStatus: { status: 'wouldNotReducePosition' } });
      fill(d.cliOrdId, d.symbol, d.side, +d.size);
      return ok({ sendStatus: { status: 'placed', orderEvents: [{ type: 'EXECUTION', price: w.kurs, amount: +d.size }] } });
    }
    throw new Error('unbekannt ' + name);
  };
  return w;
}
async function rein(w, seite = 1) {
  const api = krakenClient(ENV, w.f, OPT), regel = await H.regeln(api, 'BTCUSDT'), s = { coin: 'BTC', seite, einstieg_t: T, einstieg: 50000, stop: seite === 1 ? 49000 : 51000 };
  const plan = H.planen({ signal: s, kurs: 50000, kapital: 330, regel, jetzt: T + 60000 }); assert.ok(plan.ok, plan.gruende.join());
  return { regel, s, plan, e: await H.einsteigen(api, s, plan, regel, OPT) };
}
const dann = w => krakenClient(ENV, w.f, OPT);   // jede Runde ist ein neuer Aufruf ohne Gedaechtnis

test('nur die Demo-Adresse im Code', () => {
  const q = readFileSync(new URL('../src/kraken.js', import.meta.url), 'utf8');
  assert.deepEqual([...new Set([...q.matchAll(/https:\/\/([\w.-]+)/g)].map(m => m[1]))], ['demo-futures.kraken.com']);
});
test('Unterschrift: gleiches Ergebnis wie node:crypto', async () => assert.equal(await authent(SECRET, 'a=1', '/api/v3/x'),
  createHmac('sha512', Buffer.from(SECRET, 'base64')).update(createHash('sha256').update('a=1/api/v3/x').digest()).digest('base64')));

for (const seite of [1, -1]) test(`ganzer Lauf ${seite === 1 ? 'Long' : 'Short'}: rein, Stop, nachziehen, raus, nichts bleibt uebrig`, async () => {
  const w = demo(), { regel, e } = await rein(w, seite); assert.equal(e.status, 'offen', JSON.stringify(e.protokoll));
  const st = w.rufe.find(r => r.orderType === 'stp'); assert.equal(st.reduceOnly, 'true'); assert.equal(+st.size, Math.abs(w.pos.PF_XBTUSD));
  assert.ok(H.abgleich([e.position], (await dann(w)('GET', '/v5/account/wallet-balance')).list[0].coin).ok);
  const v = await H.verwalten(dann(w), e.position, { stop: 50000 }, regel, T + 6e4, OPT); assert.equal(v.hinweis, 'Stop nachgezogen');
  const z = await H.verwalten(dann(w), v.position, { beendet: true }, regel, T + 12e4, OPT);
  assert.deepEqual([z.status, z.grund, z.kurs], ['geschlossen', 'engine', 50000]); assert.equal(w.pos.PF_XBTUSD, 0); assert.equal(w.orders.size, 0);
});
test('Stop hat ausgeloest: erkannt, nichts doppelt verkauft', async () => {
  const w = demo(), { regel, e } = await rein(w); w.kurs = 48990; w.stopAus(); const n = w.fills.length;
  const z = await H.verwalten(dann(w), e.position, {}, regel, T + 6e4, OPT);
  assert.deepEqual([z.status, z.grund, z.kurs], ['geschlossen', 'stop', 48990]); assert.equal(w.fills.length, n);
});
test('Stop hat ausgeloest, Kraken nennt aber keine Kennung: keine Gegenposition, Kurs stimmt', async () => {
  const w = demo({ stopOhneKennung: true }), { regel, e } = await rein(w); w.kurs = 48990; w.stopAus();
  const z = await H.verwalten(dann(w), e.position, {}, regel, T + 6e4, OPT);
  assert.equal(z.status, 'geschlossen'); assert.equal(z.kurs, 48990); assert.equal(w.pos.PF_XBTUSD, 0);
});
test('Stop wird abgelehnt: Position sofort wieder zu', async () => {
  const w = demo({ ablehnen: 'S' }), { e } = await rein(w); assert.equal(e.status, 'notgeschlossen'); assert.equal(w.pos.PF_XBTUSD, 0);
});
test('Einstieg abgelehnt: kein Trade; zweiter Versuch mit derselben Kennung kauft nicht doppelt', async () => {
  const a = demo({ ablehnen: 'E' }); assert.equal((await rein(a)).e.status, 'nicht_ausgefuehrt'); assert.equal(a.fills.length, 0);
  const w = demo(), { regel, s, plan } = await rein(w), menge = w.pos.PF_XBTUSD; await H.einsteigen(dann(w), s, plan, regel, OPT); assert.equal(w.pos.PF_XBTUSD, menge);
});
test('Anfragegrenze wird abgewartet; unbekannte Pfade gehen nicht raus', async () => {
  const w = demo({ limit: 2 }); assert.equal((await rein(w)).e.status, 'offen');
  await assert.rejects(() => dann(w)('POST', '/v5/asset/withdraw/create', {}), /nicht erlaubt/);
});
