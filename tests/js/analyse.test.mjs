import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url), Z = req('../../site/analyse.js'), R = req('./zeitebenen_referenz.json');
const K = R.k.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v })), H = 3600e3, EN = K[K.length - 1].t + H;
const nah = (a, b) => assert.ok(Math.abs(a / b - 1) < 1e-9, `${a} statt ${b}`);
const reihe = (f, n = 200, dt = H) => Array.from({ length: n }, (_, i) => { const c = f(i), o = f(i - 1); return { t: i * dt, o, c, h: Math.max(o, c) + 0.1, l: Math.min(o, c) - 0.1, v: 1 }; });

test('EMA, RSI und ATR stimmen mit der Python-Engine ueberein', () => {
  const c = K.map(q => q.c); nah(Z.ema(c, 20).at(-1), R.ema20); nah(Z.ema(c, 50).at(-1), R.ema50); nah(Z.rsi(c).at(-1), R.rsi); nah(Z.atr(K).at(-1), R.atr);
});
test('die laufende Kerze aendert das Urteil nicht', () => {
  const a = Z.ebene('1h', K, EN), b = Z.ebene('1h', [...K, { t: EN, o: 1, h: 9e9, l: 1, c: 1, v: 9e9 }], EN + H / 2); assert.deepEqual(a, b);
});
test('Trend auf, ab und unklar; zu wenig Daten geben kein Urteil', () => {
  assert.equal(Z.ebene('1h', reihe(i => 100 + i), 1e12).richtung, 1); assert.equal(Z.ebene('1h', reihe(i => 1000 - i), 1e12).richtung, -1);
  assert.equal(Z.ebene('1h', reihe(() => 100), 1e12).richtung, 0);
  assert.equal(Z.ebene('1h', reihe(i => 100 + i, 40), 1e12), null); assert.equal(Z.ebene('1h', null, 1), null);
});
test('Struktur: steigende Hochs und Tiefs', () => {
  const f = s => i => 100 + s * i * 0.2 + 5 * Math.sin(i / 5); assert.equal(Z.ebene('1h', reihe(f(1)), 1e12).struktur, 1); assert.equal(Z.ebene('1h', reihe(f(-1)), 1e12).struktur, -1);
});
test('Marken liegen auf der richtigen Seite und sind sortiert', () => {
  const e = ['1h', '4h', '1T'].map((id, i) => ({ id, name: id, hochs: [110 + i * 5, 80], tiefs: [90 - i * 5, 130] })), m = Z.marken(e, 100);
  assert.deepEqual(m.oben.map(x => x.p), [110, 115, 120]); assert.deepEqual(m.unten.map(x => x.p), [90, 85, 80]); assert.equal(Z.marken(e, 112).oben[0].p, 115);
});
test('Monate: richtig zusammengefasst, angeschnittener Anfang faellt weg', () => {
  const t = Array.from({ length: 50 }, (_, i) => ({ t: Date.UTC(2026, 0, 15 + i), o: i, h: i + 2, l: i - 2, c: i + 1, v: 1 })), m = Z.monate(t);
  assert.equal(m.length, 2); assert.equal(new Date(m[0].t).getUTCMonth(), 1); assert.equal(m[0].v, 28); assert.equal(m[0].o, 17); assert.equal(m[0].c, 45); assert.equal(m[0].h, 46);
});
test('Gesamtbild zaehlt jede Ebene einmal', () => {
  const e = Z.TF.map(([id], i) => ({ id, richtung: i < 6 ? 1 : -1 })), g = Z.gesamt([...e, null]); assert.equal(g.auf, 6); assert.equal(g.ab, 3); assert.deepEqual(g.gruppen.map(x => x.richtung), [1, 1, -1]);
});
