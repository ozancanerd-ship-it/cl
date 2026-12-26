import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from '../src/handel.js';

const T = Date.UTC(2026, 11, 24, 16), REGEL = { mengenSchritt: '0.000001', preisSchritt: '0.01', mindestUsd: 5 };
const LANG = { coin: 'BTC', seite: 1, einstieg_t: T, einstieg: 50000, stop: 48000 };
const KURZ = { coin: 'ETH', seite: -1, einstieg_t: T, einstieg: 1500, stop: 1560 };
const plan = (s, o = {}) => H.planen({ signal: s, kurs: s.einstieg, kapital: 330, regel: REGEL, jetzt: T + 5 * 60000, ...o });
const OPT = { schlaf: async () => {}, versuche: 3 };

/* Nachgebaute Boerse mit den Eigenheiten, die zaehlen: Annahme ohne Ausfuehrung, doppelte
   Kennung wird abgelehnt, Gebuehr geht beim Kauf vom Coin ab. */
function boerse(stoer = {}) {
  const orders = new Map(), gesendet = [];
  const api = async (m, pfad, d) => {
    if (m === 'GET') { const o = orders.get(d.orderLinkId); return { list: o ? [o] : [] }; }
    gesendet.push({ pfad, ...d });
    if (pfad === '/v5/order/create') {
      const art = d.orderLinkId.split('-').at(-1);
      if (stoer.nichtAngekommen === art) throw new Error('Verbindung weg');
      if (orders.has(d.orderLinkId)) throw Object.assign(new Error('duplicate'), { code: 170141 });
      const kauf = d.side === 'Buy', stop = d.orderFilter === 'StopOrder', q = Number(d.qty);
      const st = (stoer.ablehnen || []).some(a => a === art || (a === 'N*' && art[0] === 'N')) ? 'Rejected' : stop ? 'Untriggered' : 'Filled';
      orders.set(d.orderLinkId, { orderLinkId: d.orderLinkId, orderStatus: st, cumExecQty: st === 'Filled' ? d.qty : '0', avgPrice: '50010',
        cumFeeDetail: kauf && !stop ? { BTC: String(q * 0.0025) } : {}, triggerPrice: d.triggerPrice });
      if (stoer.antwortWeg === art) throw new Error('Timeout');
      return {};
    }
    const o = orders.get(d.orderLinkId);
    if (pfad.endsWith('amend')) o.triggerPrice = d.triggerPrice;
    if (pfad.endsWith('cancel') && !stoer.stopLoestAus) o.orderStatus = 'Cancelled';
    if (pfad.endsWith('cancel') && stoer.stopLoestAus) o.orderStatus = 'Filled';
    return {};
  };
  return { api, orders, gesendet, neu: () => gesendet.filter(x => x.pfad === '/v5/order/create') };
}

test('kein Weg zu einem Live-Server', () => {
  const q = readFileSync(new URL('../src/handel.js', import.meta.url), 'utf8');
  const hosts = [...q.matchAll(/https:\/\/([\w.-]+)/g)].map(m => m[1]);
  assert.deepEqual(hosts.sort(), ['api-demo.bybit.com', 'api-testnet.bybit.com']);
  for (const m of [undefined, '', 'live', 'mainnet', 'constructor', '__proto__']) {
    let b = null; try { b = H.basis({ HANDEL_MODUS: m }); } catch { continue; }
    assert.fail(`Modus ${m} ergab ${b}`);
  }
});

test('Groesse: Verlust am Stop inklusive Kosten bleibt im Risiko', () => {
  for (const s of [LANG, KURZ]) { const p = plan(s); assert.ok(p.ok, p.gruende.join()); assert.ok(p.verlustAmStop <= 330 * 0.005 + 1e-9 && p.verlustAmStop > 330 * 0.0049); }
  assert.equal(plan(LANG).leihen, false); assert.equal(plan(KURZ).leihen, true);
});

test('jede Sperre greift einzeln', () => {
  const nein = (s, o, re) => { const p = plan(s, o); assert.equal(p.ok, false); assert.match(p.gruende.join('|'), re); };
  nein({ ...LANG, coin: 'DOGE' }, {}, /nicht erlaubt/);
  nein(LANG, { jetzt: T + 31 * 60000 }, /abgelaufen/);
  nein(LANG, { jetzt: T - 60000 }, /abgelaufen/);
  nein(LANG, { kurs: 50600 }, /weggelaufen/);
  nein(LANG, { kurs: 47000 }, /hinter dem Stop/);
  nein(LANG, { zustand: { notaus: true } }, /Not-Aus/);
  nein(LANG, { zustand: { abweichung: true } }, /stimmen nicht/);
  nein(LANG, { zustand: { offen: [{ coin: 'BTC' }] } }, /schon offen/);
  nein(LANG, { zustand: { offen: [{ coin: 'ETH' }, { coin: 'SOL' }] } }, /Schon 2/);
  nein(LANG, { zustand: { tagPct: -2 } }, /Tageslimit/);
  nein(LANG, { zustand: { wochePct: -4 } }, /Wochenlimit/);
  nein(LANG, { risikoPct: 5 }, /Risiko/);
  nein(LANG, { risikoPct: 'x' }, /Risiko/);
  nein(LANG, { kapital: 5 }, /Mindestgroesse/);
});

test('Einstieg: Stop deckt genau die Menge nach Gebuehr', async () => {
  const b = boerse(), e = await H.einsteigen(b.api, LANG, plan(LANG), REGEL, OPT);
  assert.equal(e.status, 'offen');
  const [k, s] = b.neu();
  assert.equal(k.side, 'Buy'); assert.equal(s.side, 'Sell'); assert.equal(s.orderFilter, 'StopOrder'); assert.equal(s.triggerPrice, '48000.00');
  assert.ok(Number(s.qty) < Number(k.qty)); assert.equal(Number(s.qty), e.position.menge);
});

test('zweimal freigegeben ergibt eine Position', async () => {
  const b = boerse();
  await H.einsteigen(b.api, LANG, plan(LANG), REGEL, OPT); await H.einsteigen(b.api, LANG, plan(LANG), REGEL, OPT);
  assert.equal(b.neu().length, 2);   // ein Einstieg, ein Stop
});

test('Antwort verloren, Order aber da: wird gefunden, nicht wiederholt', async () => {
  const b = boerse({ antwortWeg: 'E' }), e = await H.einsteigen(b.api, LANG, plan(LANG), REGEL, OPT);
  assert.equal(e.status, 'offen'); assert.equal(b.neu().length, 2);
});

test('Order nie angekommen: keine Position, kein Stop', async () => {
  const b = boerse({ nichtAngekommen: 'E' }), e = await H.einsteigen(b.api, LANG, plan(LANG), REGEL, OPT);
  assert.equal(e.status, 'nicht_ausgefuehrt'); assert.equal(b.neu().length, 1);
});

test('Stop scheitert einmal: zweiter Versuch; zweimal: sofort raus', async () => {
  const a = boerse({ ablehnen: ['S0'] }), e = await H.einsteigen(a.api, LANG, plan(LANG), REGEL, OPT);
  assert.equal(e.status, 'offen'); assert.match(e.position.stopId, /S1$/);
  const b = boerse({ ablehnen: ['S0', 'S1'] }), f = await H.einsteigen(b.api, LANG, plan(LANG), REGEL, OPT);
  assert.equal(f.status, 'notgeschlossen'); assert.equal(b.neu().at(-1).side, 'Sell');
});

test('weder Stop noch Schliessen: wird als Gefahr gemeldet, nicht als Erfolg', async () => {
  const b = boerse({ ablehnen: ['S0', 'S1', 'N*'] });
  const e = await H.einsteigen(b.api, LANG, plan(LANG), REGEL, OPT);
  assert.equal(e.status, 'gefahr'); assert.ok(e.position);
});

test('abgelehnter Plan sendet nichts', async () => {
  const b = boerse(); await H.einsteigen(b.api, LANG, plan(LANG, { zustand: { notaus: true } }), REGEL, OPT);
  assert.equal(b.gesendet.length, 0);
});

const auf = async (st, s = LANG) => { const b = boerse(st); return { b, pos: (await H.einsteigen(b.api, s, plan(s), REGEL, OPT)).position }; };

test('Stop wandert nur in Gewinnrichtung', async () => {
  const { b, pos } = await auf();
  let v = await H.verwalten(b.api, pos, { stop: 47000 }, REGEL, T + 3600e3, OPT); assert.equal(v.position.stop, 48000);
  v = await H.verwalten(b.api, pos, { stop: 50000 }, REGEL, T + 3600e3, OPT); assert.equal(v.position.stop, 50000);
  const k = await auf({}, KURZ);
  v = await H.verwalten(k.b.api, k.pos, { stop: 1570 }, REGEL, T, OPT); assert.equal(v.position.stop, 1560);
  v = await H.verwalten(k.b.api, k.pos, { stop: 1500 }, REGEL, T, OPT); assert.equal(v.position.stop, 1500);
});

test('Ausstieg nach Engine, nach 4 Tagen und per Not-Aus', async () => {
  for (const [soll, t, g] of [[{ beendet: true }, T, 'engine'], [{}, T + 96 * 3600e3, 'zeit'], [{ notaus: true }, T, 'notaus']]) {
    const { b, pos } = await auf(), v = await H.verwalten(b.api, pos, soll, REGEL, t, OPT);
    assert.equal(v.status, 'geschlossen'); assert.equal(v.grund, g);
    const i = b.gesendet.findIndex(x => x.pfad.endsWith('cancel')); assert.ok(i > 0 && i < b.gesendet.length - 1, 'erst Stop loeschen');
  }
});

test('Stop loest waehrend des Schliessens aus: kein zweiter Verkauf', async () => {
  const { b, pos } = await auf({ stopLoestAus: true }), n = b.neu().length;
  const v = await H.verwalten(b.api, pos, { beendet: true }, REGEL, T, OPT);
  assert.equal(v.grund, 'stop'); assert.equal(b.neu().length, n);
});

test('Stop an der Boerse verschwunden: Position wird geschlossen', async () => {
  const { b, pos } = await auf(); b.orders.get(pos.stopId).orderStatus = 'Cancelled';
  const v = await H.verwalten(b.api, pos, {}, REGEL, T, OPT); assert.equal(v.status, 'geschlossen'); assert.equal(v.grund, 'stop fehlte');
});

test('Abgleich erkennt fehlenden Bestand', () => {
  const p = [{ coin: 'BTC', seite: 1, menge: 0.01 }];
  assert.ok(H.abgleich(p, [{ coin: 'BTC', walletBalance: '0.01' }]).ok);
  assert.equal(H.abgleich(p, []).ok, false);
});

test('Kennung passt in Bybits Regeln (36 Zeichen)', () => assert.match(H.kennung(LANG, 'S1'), /^[\w-]{1,36}$/));
test('Kommazahlen: abrunden, nie aufrunden', () => { assert.equal(H.abrunden(0.29, '0.01'), 0.29); assert.equal(H.abrunden(1.9999, '0.01'), 1.99); });

test('abgelehnter Ausstieg wird wiederholt, aber nie doppelt ausgefuehrt', async () => {
  const { b, pos } = await auf({ ablehnen: ['A0'] });
  const v = await H.verwalten(b.api, pos, { beendet: true }, REGEL, T, OPT);
  assert.equal(v.status, 'geschlossen');
  const aus = b.neu().filter(x => /-A\d$/.test(x.orderLinkId)); assert.equal(aus.length, 2);
  assert.equal([...b.orders.values()].filter(o => /-A\d$/.test(o.orderLinkId) && o.orderStatus === 'Filled').length, 1);
});

test('Short-Rueckkauf deckt die Schuld trotz Gebuehr im Coin', async () => {
  const { b, pos } = await auf({}, KURZ);
  await H.verwalten(b.api, pos, { beendet: true }, REGEL, T, OPT);
  const k = b.neu().at(-1); assert.equal(k.side, 'Buy');
  assert.ok(Number(k.qty) * (1 - 0.0025) >= pos.menge - 1e-9);
  assert.ok(Number(k.qty) < pos.menge * 1.003);
});

test('Abgewiesene Order wird mit derselben Kennung wiederholt, ein echter Fehler nicht', async () => {
  const { client } = await import('../src/handel.js');
  const env = { HANDEL_MODUS: 'testnet', TEST_API_KEY: 'k', TEST_API_SECRET: 's' }, opt = { schlaf: async () => {} };
  const lauf = codes => { const gesendet = []; return { gesendet, f: async (u, o) => { gesendet.push(JSON.parse(o.body).orderLinkId); const c = codes[gesendet.length - 1]; return { ok: true, json: async () => ({ retCode: c, retMsg: 'x', result: {} }) }; } }; };
  const a = lauf([10009, 0]); await client(env, a.f, opt)('POST', '/v5/order/create', { orderLinkId: 'A' });
  assert.deepEqual(a.gesendet, ['A', 'A']);
  const b = lauf([170131]); await assert.rejects(() => client(env, b.f, opt)('POST', '/v5/order/create', { orderLinkId: 'B' }), /170131/);
  assert.equal(b.gesendet.length, 1);
  let n = 0; await assert.rejects(() => client(env, async () => { n++; throw new Error('Netz weg'); }, opt)('POST', '/v5/order/create', {}), /Netz weg/);
  assert.equal(n, 1);
});
