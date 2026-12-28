import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const K = createRequire(import.meta.url)('../../site/kalkulator.js');
const ohneKosten = { gebuehrPct: 0, slippagePct: 0, zinsPctTag: 0 };

test('Beispiel aus dem Auftrag: 2 % Bewegung auf 1.000 € = 20 €', () => {
  // 2 % Stop, 20 € Risiko -> 1.000 € Position; Ziel +2 % -> 20 € brutto
  const k = K.rechne({ kapital: 200, risikoPct: 10, einstieg: 100, stop: 98, ziele: [102], annahmen: ohneKosten });
  assert.equal(k.positionEur, 1000);
  assert.equal(k.hebel, 5);
  assert.equal(k.ziele[0].bruttoEur, 20);
  assert.equal(k.verlustStopEur, 20);
});

test('311 € bei 1 %: Position aus dem Stop, kein Leihen noetig', () => {
  const k = K.rechne({ kapital: 311, risikoPct: 1, einstieg: 100, stop: 98, ziele: [104, 106] });
  assert.ok(k.positionEur < 311);
  assert.equal(k.geliehenEur, 0);
  assert.equal(k.art, 'Spot ohne Leihen');
  assert.equal(k.liquidationKurs, null);
  // Verlust am Stop inklusive Kosten = das gewaehlte Risiko
  assert.ok(Math.abs(k.verlustStopEur - 3.11) < 0.02, String(k.verlustStopEur));
});

test('Hebel folgt aus der Groesse: enger Stop -> mehr Hebel, gleiches Risiko', () => {
  const weit = K.rechne({ kapital: 311, risikoPct: 2, einstieg: 100, stop: 96, ziele: [108] });
  const eng = K.rechne({ kapital: 311, risikoPct: 2, einstieg: 100, stop: 99.5, ziele: [101] });
  assert.ok(eng.hebel > weit.hebel);
  assert.ok(Math.abs(eng.verlustStopEur - weit.verlustStopEur) < 0.5);
  assert.ok(eng.kostenAnteilR > weit.kostenAnteilR, 'enger Stop -> Kosten fressen mehr vom Risiko');
});

test('Short heisst Coin leihen; Liquidation liegt oberhalb', () => {
  const k = K.rechne({ kapital: 311, risikoPct: 2, einstieg: 100, stop: 103, ziele: [94] });
  assert.equal(k.richtung, 'short');
  assert.equal(k.geliehenEur, k.positionEur);
  assert.ok(k.liquidationKurs > 103);
  assert.ok(k.ziele[0].nettoEur > 0);
});

test('Liquidation vor dem Stop wird abgelehnt', () => {
  const k = K.rechne({ kapital: 100, risikoPct: 40, einstieg: 100, stop: 95, ziele: [130],
    annahmen: { maxHebel: 10 } });
  assert.equal(k.ok, false);
  assert.equal(k.liquidationUrteil, 'vor_stop');
});

test('Stop auf falscher Seite -> Fehler statt Zahl', () => {
  const k = K.rechne({ kapital: 311, risikoPct: 1, einstieg: 100, stop: 101, richtung: 'long', ziele: [] });
  assert.equal(k.ok, false);
});

test('Kein Teilverkauf, wenn die Haelfte unter der Schwelle bleibt', () => {
  const k = K.rechne({ kapital: 311, risikoPct: 1, einstieg: 100, stop: 98, ziele: [102, 104] });
  assert.equal(k.teilverkauf.ja, false);
  const g = K.rechne({ kapital: 5000, risikoPct: 1, einstieg: 100, stop: 98, ziele: [104, 106] });
  assert.equal(g.teilverkauf.ja, true);
});

test('Vorschlag: aggressiv nur mit gemessenem Vorteil', () => {
  assert.equal(K.vorschlag({ note: 'A+', n: 10, mittelR: 1, bewaehrt: true }).id, 'normal');
  assert.equal(K.vorschlag({ note: 'A+', n: 40, mittelR: 0.3, bewaehrt: true }).id, 'aggressiv');
  assert.equal(K.vorschlag({ note: 'B', bewaehrt: true }).id, 'vorsichtig');
});

test('Ohne bestandenen Langzeittest: immer vorsichtig', () => {
  assert.equal(K.vorschlag({ note: 'A+', n: 40, mittelR: 0.5, bewaehrt: true, validiert: false }).id, 'vorsichtig');
});

test('Kraken-Futures: nichts geliehen beim Short, Verlust am Stop bleibt im Risiko, Finanzierung auf die ganze Position', async () => {
  const { createRequire } = await import('node:module');
  const Q = createRequire(import.meta.url)('../../site/kalkulator.js');
  for (const [richtung, stop] of [['long', 48000], ['short', 52000]]) {
    const r = Q.rechne({ kapital: 311, risikoPct: 1, einstieg: 50000, stop, richtung, annahmen: Q.KRAKEN });
    assert.equal(r.ok, true, r.fehler.join()); assert.equal(r.geliehenEur, 0); assert.match(r.art, /Futures/);
    assert.ok(Math.abs(r.verlustStopEur - 3.11) < 0.06, String(r.verlustStopEur)); assert.ok(Math.abs(r.zinsEur - r.positionEur * 0.0006) < 0.01);
  }
});

test('Stufen: hoechstens 2 %, wie im Uebungskonto', () => assert.deepEqual(K.STUFEN.map(s => s.risikoPct), [0.5, 1, 2]));
test('1.000 € mit Kraken-Kosten: 1 % Risiko sind 10 € am Stop', () => {
  const k = K.rechne({ kapital: 1000, risikoPct: 1, einstieg: 1600, stop: 1536, ziele: [1700], annahmen: K.KRAKEN });
  assert.ok(k.ok); assert.ok(Math.abs(k.verlustStopEur - 10) < 0.3, String(k.verlustStopEur)); assert.equal(k.geliehenEur, 0); assert.ok(k.hebel < 1);
});
