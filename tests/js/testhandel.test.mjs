import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const H = createRequire(import.meta.url)('../../site/testhandel.js');
const T = Date.UTC(2026, 11, 25, 12), o = { coin: 'BTC', einstieg_t: T, seite: 1, einstieg: 50000, stop: 48000 };
const st = x => ({ ok: true, notaus: false, abweichung: false, grund: [], offen: [], fertig: [], ...x });
const h = (x, p = { offen: [o] }, t = T + 60000) => H.html({ url: 'https://x', token: 'a', ...x }, p, t);

test('ohne Einrichtung kein Ausfuehren-Knopf', () => { const a = H.html({ stand: st() }, { offen: [o] }, T); assert.doesNotMatch(a, /data-th="frei"/); assert.match(a, /nie eine Order/); assert.match(a, /einrichten\/kraken-trocken/); assert.match(a, /data-th="uebernehmen"/); });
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
test('Probe-Trade: Knopf ohne Signal da, bei Sperre oder offener Position nicht; zaehlt nicht fuer das Startkriterium', () => {
  const p = { ...o, probe: true, grund: 'engine', zuKurs: 1, zuT: 1, usd: -0.1 };
  assert.match(h({ stand: st() }, { offen: [] }), /data-th="probe" data-coin="SOL"/);
  assert.doesNotMatch(h({ stand: st({ notaus: true }) }, { offen: [] }), /data-th="probe"/);
  assert.doesNotMatch(h({ stand: st({ offen: [{ ...p, key: 'x', status: 'offen' }] }) }, { offen: [] }), /data-th="probe"/);
  assert.equal(H.sauber(st({ fertig: [p] })), 0); assert.equal(H.proben(st({ fertig: [p] })), 1);
  assert.match(h({ stand: st({ fertig: [p] }) }, { offen: [] }), /planmäßig/);
});

test('Position ohne Signal: Hinweis nur, wenn die Daten geladen sind, sie aelter als 90 Minuten ist und keine Probe', () => {
  const pos = { ...o, key: H.key(o), status: 'offen' }, t = T + 2 * 3600e3, da = p => h({ stand: st({ offen: [pos] }) }, { geladen: true, offen: [], trades: [], ...p }, t);
  assert.match(da({}), /kein laufendes Signal mehr/); assert.doesNotMatch(da({ offen: [o] }), /Signal weg/); assert.doesNotMatch(da({ trades: [o] }), /Signal weg/); assert.doesNotMatch(da({ geladen: false }), /Signal weg/);
  assert.doesNotMatch(h({ stand: st({ offen: [pos] }) }, { geladen: true, offen: [], trades: [] }, T + 3600e3), /Signal weg/);
  assert.doesNotMatch(h({ stand: st({ offen: [{ ...pos, probe: true }] }) }, { geladen: true, offen: [], trades: [] }, t), /Signal weg/);
});

test('Nachkauf: Schalter nur im Probelauf, aus ist Vorgabe, zaehlt nicht als eigener Trade', async () => {
  const { createRequire } = await import('node:module'), V = createRequire(import.meta.url)('../../site/testhandel.js');
  const t = 1.8e12, o = { coin: 'ETH', einstieg_t: t - 6e4, seite: 1, einstieg: 1600, stop: 1550 }, p = { geladen: true, offen: [o], trades: [] };
  const h = (modus, nachkauf, offen = [], fertig = []) => V.html({ url: 'u', token: 't', nachkauf, stand: { ok: true, modus, offen, fertig } }, p, t);
  assert.match(h('kraken-trocken'), /aria-pressed="false">Nachkauf erlauben/); assert.match(h('kraken-trocken', true), /1,4-mal/); assert.doesNotMatch(h('testnet', true), /data-th="nachkauf"/);
  const f = { ...o, grund: 'stop', zuKurs: 1610, zuT: t, usd: 1 }; assert.equal(V.sauber({ fertig: [f, { ...f, nk: true }] }), 1);
  const alt = { ...o, einstieg_t: t - 9e6 }, nk = { ...alt, nk: true, status: 'offen', key: V.key(alt) + ':Z', basisKey: V.key(alt) };
  assert.doesNotMatch(V.html({ url: 'u', token: 't', stand: { ok: true, modus: 'kraken-trocken', offen: [nk], fertig: [] } }, { geladen: true, offen: [alt], trades: [] }, t), /Signal weg/);
});
