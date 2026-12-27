import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const U = createRequire(import.meta.url)('../../site/uebung.js');
const T = Date.UTC(2026, 11, 25, 16), MIN = 60000;
const o = (x) => Object.assign({ coin: 'BTC', seite: 1, einstieg_t: T, einstieg: 50000, stop_start: 48000, stop: 48000 }, x);
const p = (offen, trades) => ({ offen: offen || [], trades: trades || [], status: {} });
const nimm = (st, KP3, kurs, r = 1, t = T + 10 * MIN) => U.entscheide(st, U.anstehend(st, null, KP3, { BTC: kurs, ETH: kurs }, t)[0], true, r, st.start, t);

test('Freigabe nur frisch, mit Live-Kurs und nahe am Signal', () => {
  const st = U.neu(311), a = (live, t) => U.anstehend(st, null, p([o()]), live, t)[0];
  assert.equal(a({ BTC: 50100 }, T + 10 * MIN).zu, null);
  assert.match(a({ BTC: 50100 }, T + 121 * MIN).zu, /zwei Stunden/);
  assert.match(a({}, T + MIN).zu, /Live-Kurs/);
  assert.match(a({ BTC: 50600 }, T + MIN).zu, /zu weit/);
  assert.match(a({ BTC: 47900 }, T + MIN).zu, /am Stop/);
  assert.equal(U.anstehend(st, null, p([o()]), { BTC: 50000 }, T - MIN).length, 0);
});

test('gesperrtes Signal laesst sich nicht freigeben, doppelt entscheiden geht nicht', () => {
  const st = U.neu(311), s = U.anstehend(st, null, p([o()]), { BTC: 50600 }, T + MIN)[0];
  assert.equal(U.entscheide(st, s, true, 1, 311, T).wahl.length, 0);
  const a = nimm(st, p([o()]), 50000), s2 = { ...s, zu: null };
  assert.equal(U.entscheide(a, s2, false, null, 311, T).wahl.length, 1);
});

test('Verlust am Stop entspricht dem gewaehlten Risiko', () => {
  const st = nimm(U.neu(311), p([o()]), 50000);
  const s = U.stand(st, null, p([], [o({ ausstieg: 48000, ausstieg_t: T + 5 * 3600e3, grund: 'stop', r: -1.1 })]), {}, T + 6 * 3600e3);
  assert.ok(Math.abs(s.konto - (311 - 3.11)) < 0.02, String(s.konto));
});

test('eigener Einstiegskurs zaehlt, nicht der der Engine', () => {
  const aus = [o({ ausstieg: 53000, ausstieg_t: T + 864e5, grund: 'stop', r: 1.4 })];
  const frueh = U.stand(nimm(U.neu(311), p([o()]), 50000), null, p([], aus), {}, T + 864e5).konto;
  const spaet = U.stand(nimm(U.neu(311), p([o()]), 50400), null, p([], aus), {}, T + 864e5).konto;
  assert.ok(frueh > spaet && spaet > 311);
});

test('Short: Gewinn bei fallendem Kurs, Leihzins abgezogen', () => {
  const k = o({ coin: 'ETH', seite: -1, einstieg: 1500, stop_start: 1560, stop: 1560 });
  const st = nimm(U.neu(311), p([k]), 1500), aus = t => p([], [{ ...k, ausstieg: 1400, ausstieg_t: t, grund: 'stop', r: 1 }]);
  const kurz = U.stand(st, null, aus(T + 3600e3), {}, T).konto, lang = U.stand(st, null, aus(T + 4 * 864e5), {}, T).konto;
  assert.ok(kurz > lang && lang > 311);
});

test('abgelehnt kostet nichts, verpasst wird gezaehlt', () => {
  const s = U.anstehend(U.neu(311), null, p([o()]), { BTC: 50000 }, T + MIN)[0], st = U.entscheide(U.neu(311), s, false, null, 311, T + MIN);
  const r = U.stand(st, null, p([], [o({ ausstieg: 48000, ausstieg_t: T + 1e7, r: -1.1 }), o({ einstieg_t: T + 864e5, ausstieg: 1, ausstieg_t: T + 9e7, r: 1 })]), {}, T + 1e8);
  assert.equal(r.konto, 311); assert.equal(r.verpasst, 1); assert.equal(r.zeilen[0].r, -1.1);
});

test('Kriterien: gute Zahlen vor 30 Trades zaehlen nicht, und nichts schaltet sich selbst frei', () => {
  const tr = n => p([], Array.from({ length: n }, (_, i) => ({ r: i % 2 ? 2 : -1 })));
  assert.deepEqual(U.kriterien(tr(10), {}).filter(k => k.ok).map(k => k.t), ['Plattform entschieden']);
  const l = U.kriterien(tr(40), { verbunden: true });
  assert.equal(l.slice(0, 5).every(k => k.ok), true); assert.equal(l[5].ok, false); assert.equal(l.at(-1).ok, false); assert.match(l.at(-1).t, /Freigabe/);
});

test('Signalkarte ohne NaN, Long und Short', () => {
  const st = U.neu(311);
  for (const x of [o(), o({ seite: -1, stop: 52000, stop_start: 52000 })]) { const KP3 = p([x]); assert.doesNotMatch(U.signalKarte(U.anstehend(st, null, KP3, { BTC: 50000 }, T + MIN)[0], 311, KP3), /NaN|undefined|null/); }
});

test('Uebungskonto rechnet wie die Engine mit Kraken-Kosten (echte Paper-Trades)', () => {
  const F = createRequire(import.meta.url)('../../site/kurzfrist.js');
  const d = JSON.parse(readFileSync(new URL('../../data/repository_real/live/kurzfrist_paper_v3.json', import.meta.url), 'utf8')), roh = d.trades.filter(t => Number.isFinite(t.r_futures));
  assert.ok(roh.length >= 2);
  for (const t of roh) {
    const w = { seite: t.seite, kurs: t.einstieg, t: t.einstieg_t, position: 1000 };
    const r = U.ergebnis(w, t.ausstieg, t.ausstieg_t) / (1000 * t.risiko_pct / 100); assert.ok(Math.abs(r - t.r_futures) < 0.002, `${r} statt ${t.r_futures}`);
  }
  const k = F.mitKraken(d), n = F.mitKraken(k); assert.deepEqual(k, n);                       // zweimal anwenden aendert nichts
  assert.equal(k.trades[0].r, d.trades[0].r_futures); assert.equal(k.trades[0].r_bybit, d.trades[0].r); assert.equal(F.mitKraken(null), null);
});
