import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const F = req('../../site/kurzfrist.js'), K = req('../../site/kalkulator.js');
const H4 = 4 * 3600e3, T0 = Date.UTC(2026, 11, 20);
const kerzen = Array.from({ length: 48 }, (_, i) => [T0 + i * H4, 100 + i / 10, 101 + i / 10, 99 + i / 10, 100.5 + i / 10]);
const st = (o) => Object.assign({ kurs: 100, richtung: 1, ausbruch_oben: 102, ausbruch_unten: 90, volumen_noetig: 150, volumen_letzte: 100,
  atr_4h: 2, stop_abstand: 4, tagestrend: 1, letzte_4h: '2026-12-24T16:00:00+00:00', kerzen }, o);
const paket = (status, mehr) => Object.assign({ start_ms: Date.UTC(2026, 11, 17), stand: '2026-12-24T16:30:00Z', trades: [], offen: [], fehler: [], status }, mehr);
const trade = (o) => Object.assign({ coin: 'ETH', einstieg_t: T0 + 4 * H4, ausstieg_t: T0 + 10 * H4, seite: 1, einstieg: 100, stop: 95, ausstieg: 95,
  grund: 'stop', r: -1.12, r_futures: -1.04, brutto_pct: -5, risiko_pct: 5, stunden: 24, mfe_r: 0.1, mae_r: -1, kerzen }, o);

test('Abstand und Stop fuer Long und Short', () => {
  const l = F.lageCoin('BTC', null, paket({ BTC: st() }));
  assert.equal(l.abstand, 2); assert.equal(l.stop, 98);
  const s = F.lageCoin('BTC', null, paket({ BTC: st({ richtung: -1, tagestrend: 1 }) }));
  assert.equal(s.abstand, 10); assert.equal(s.stop, 94); assert.equal(s.tag, false);
});

test('Live-Kurs ueber der Marke ist noch kein Einstieg', () => {
  const p = paket({ BTC: st() });
  const h = F.coinHtml('BTC', null, p, { live: { BTC: 103 }, kapital: 311, rechne: K.rechne, jetzt: Date.parse(p.stand) });
  assert.match(h, /erst der 4-Stunden-Schluss um 21:00 Uhr/);
});

test('ohne Richtung kein Ausloeser, kein Plan', () => {
  const h = F.coinHtml('SOL', null, paket({ SOL: st({ richtung: 0 }) }), { kapital: 311, rechne: K.rechne });
  assert.match(h, /Kein Test-Einstieg möglich/); assert.doesNotMatch(h, /Wie der Test-Trade/);
});

test('offene Short-Position: Stand in R mit richtigem Vorzeichen', () => {
  const offen = [{ coin: 'BTC', seite: -1, einstieg: 100, stop_start: 105, stop: 100, einstand: true, spaetestens_t: T0 }];
  const h = F.coinHtml('BTC', null, paket({ BTC: st() }, { offen }), { live: { BTC: 95 } });
  assert.match(h, /Test-Short offen/); assert.match(h, /\+1,00 R/);
});

test('Statistik: Summe, Profitfaktor, Rueckgang', () => {
  const s = F.statistik([{ r: 2 }, { r: -1 }, { r: -1.5 }, { r: 1 }]);
  assert.equal(s.summe, 0.5); assert.equal(s.pf, 1.2); assert.equal(s.rueckgang, -2.5); assert.equal(s.treffer, 0.5);
  assert.equal(F.statistik([]).mittel, null);
});

test('Binomial: 0 von 2 bei 31 % = 0,69²; alles moegliche = 1', () => {
  assert.ok(Math.abs(F.hoechstens(0, 2, 0.31) - 0.4761) < 1e-9);
  assert.ok(Math.abs(F.hoechstens(5, 5, 0.31) - 1) < 1e-9);
});

test('gleicher Trade in V2 und V3 steht einmal im Journal', () => {
  const a = paket({ ETH: st() }, { trades: [trade()] }), b = paket({ ETH: st() }, { trades: [trade(), trade({ einstieg_t: T0 })] });
  const z = F.zusammen(a, b); assert.equal(z.length, 2);
  assert.deepEqual(z.map(t => t.varianten.length).sort(), [1, 2]);
  const h = z.map(t => F.tradeHtml(t, { kapital: 311 })).join('');
  assert.match(h, /Fehlausbruch/); assert.match(h, /−3,48 €/);
  assert.doesNotMatch(h, /NaN|undefined/);
});

test('Kalender: Tag nach Berliner Zeit, Monat ohne Trades', () => {
  const t = trade({ ausstieg_t: Date.UTC(2026, 11, 31, 23, 30) });   // 00:30 am 1. Januar in Berlin
  assert.match(F.kalenderHtml([t], '2027-01', T0), /data-kfoeffne="2027-01-01"/);
  assert.match(F.kalenderHtml([t], '2026-12', T0), /kein Test-Trade beendet/);
});

test('ohne Daten bleibt der Coin leer', () => { assert.equal(F.lageCoin('BTC', null, null), null); assert.equal(F.coinHtml('BTC', null, null, {}), ''); });

test('Test-Position: V3 vor V8, die alte V2 nur ohne V3', () => {
  const o = (einstieg) => ({ coin: 'BTC', seite: 1, einstieg, stop_start: 90, stop: 90, einstieg_t: T0 }), s = { BTC: st() };
  const alt = paket(s, { offen: [o(1)] }), v3 = paket(s, { offen: [o(3)] }), v8 = paket(s, { offen: [o(8)] }), leer = paket(s);
  assert.equal(F.lageCoin('BTC', alt, leer, 100, leer).offen, null);
  assert.equal(F.lageCoin('BTC', alt, leer, 100, v8).offen.v, 'V8');
  assert.equal(F.lageCoin('BTC', alt, v3, 100, v8).offen.v, 'V3');
  assert.equal(F.lageCoin('BTC', alt, null, 100).offen.v, 'V2');
});
