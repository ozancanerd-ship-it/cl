import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const H = createRequire(import.meta.url)('../../site/testhandel.js');
const T = Date.UTC(2026, 11, 25, 12), o = { coin: 'BTC', einstieg_t: T, seite: 1, einstieg: 50000, stop: 48000 };
const st = x => ({ ok: true, notaus: false, abweichung: false, grund: [], offen: [], fertig: [], ...x });
const h = (x, p = { offen: [o] }, t = T + 60000) => H.html({ url: 'https://x', token: 'a', ...x }, p, t);

test('ohne Einrichtung kein Ausfuehren-Knopf', () => { const a = H.html({ stand: st() }, { offen: [o] }, T); assert.doesNotMatch(a, /data-th="frei"/); assert.match(a, /testnet\.bybit\.com/); });
test('frisches Signal: Knopf; nach 30 Minuten, schon offen oder gesperrt: keiner', () => {
  assert.match(h({ stand: st() }), /data-th="frei" data-key="BTC:\d+:1"/);
  assert.doesNotMatch(h({ stand: st() }, undefined, T + 31 * 60000), /data-th="frei"/);
  assert.doesNotMatch(h({ stand: st({ offen: [{ ...o, key: H.key(o), status: 'offen' }] }) }), /data-th="frei"/);
  assert.doesNotMatch(h({ stand: st({ notaus: true }) }), /data-th="frei"/);
  assert.doesNotMatch(h({ stand: st({ abweichung: true }) }), /data-th="frei"/);
});
test('Not-Aus ist auch ohne geladenen Stand erreichbar', () => assert.match(h({ stand: null }), /data-th="notaus"/));
test('nur sauber beendete Trades zaehlen', () => assert.equal(H.sauber(st({ fertig: [{ grund: 'stop', zuKurs: 1 }, { grund: 'stop fehlte', zuKurs: 1 }, { grund: 'notaus', zuKurs: 1 }, { grund: 'engine', zuKurs: null }] })), 1));
test('Text vom Worker wird maskiert, nichts Undefiniertes', () => {
  const a = h({ stand: st({ abweichung: true, grund: ['<img>'], offen: [{ key: 'x', coin: 'ETH', seite: -1, status: 'beginnt' }], fertig: [{ ...o, zuT: 1, usd: -2, grund: 'stop', zuKurs: 1 }] }), fehler: '<b>' });
  assert.doesNotMatch(a, /<img>|undefined|NaN/); assert.match(a, /data-th="geklaert"/);
});
