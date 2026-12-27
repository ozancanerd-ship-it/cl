import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const E = createRequire(import.meta.url)('../../site/echthandel.js');
const T = 1.8e12, o = { coin: 'ETH', einstieg_t: T - 6e4, seite: 1, einstieg: 1600, stop: 1550 }, P = { offen: [o, o] };
const x = (p, s) => ({ url: 'https://a.workers.dev', token: 't', reif: false, pruefung: { bereit: true, schalter: 'JA', maxUsd: 10, schritte: [{ was: 'Schlüssel', ok: true, text: 'gut' }], ...p }, stand: { notaus: false, abweichung: false, offen: [], fertig: [], ...s } });
const kauf = h => [(h.match(/data-eh="frei"/g) || []).length, (h.match(/data-eh="probe"/g) || []).length];
test('nicht verbunden: Anleitung, kein Kaufknopf', () => { for (const q of [{}, { url: 'u', token: 't' }]) { const h = E.html(q, P, T); assert.deepEqual(kauf(h), [0, 0]); assert.match(h, /Withdrawal API: No Access/); } });
test('Kaufknopf nur wenn der Worker bereit ist und JA steht', () => {
  assert.deepEqual(kauf(E.html(x(), P, T)), [1, 2]);
  assert.deepEqual(kauf(E.html(x({ schalter: 'TEST' }), P, T)), [0, 2]);
  for (const q of [x({ bereit: false }), x({}, { notaus: true }), x({}, { abweichung: true }), { ...x(), stand: null }]) assert.deepEqual(kauf(E.html(q, P, T)), [0, 0]);
  assert.deepEqual(kauf(E.html(x(), P, T + 31 * 6e4)), [0, 2]); assert.deepEqual(kauf(E.html(x({}, { offen: [{ ...o, status: 'offen' }] }), P, T)), [0, 0]);
});
test('warnt, solange die Startpunkte fehlen; Fremdtext wird entschaerft', () => {
  assert.match(E.html(x(), P, T), /nicht belegt/); assert.doesNotMatch(E.html({ ...x(), reif: true }, P, T), /nicht belegt/);
  assert.doesNotMatch(E.html({ ...x(), fehler: '<img src=x>' }, P, T), /<img/);
});
