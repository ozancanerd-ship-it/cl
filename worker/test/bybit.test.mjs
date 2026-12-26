import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signiere, pruefeLeseSchluessel, konto, lese } from '../src/bybit.js';

test('Signatur stimmt mit der Python-Implementierung ueberein', async () => {
  const s = await signiere('geheim', '1700000000000', 'KEY', '5000', 'accountType=UNIFIED');
  assert.equal(s, process.env.PY_SIGN);
});

test('Lese-Schluessel: readOnly und ohne Auszahlung', () => {
  assert.equal(pruefeLeseSchluessel({ readOnly: 1, permissions: { Wallet: [] }, ips: [] }).ok, true);
  assert.equal(pruefeLeseSchluessel({ readOnly: 0, permissions: { Spot: ['SpotTrade'] } }).ok, false);
  assert.equal(pruefeLeseSchluessel({ readOnly: 1, permissions: { Wallet: ['Withdraw'] } }).ok, false);
});

test('Order-Pfade sind gesperrt', async () => {
  await assert.rejects(() => lese({}, '/v5/order/create', {}), /nicht erlaubt/);
});

test('Konto mit Handels-Schluessel liefert keine Daten', async () => {
  const fake = async () => ({ ok: true, json: async () => ({ retCode: 0, result: { readOnly: 0, permissions: { Spot: ['SpotTrade'] } } }) });
  const k = await konto({ BYBIT_API_KEY: 'k', BYBIT_API_SECRET: 's' }, fake);
  assert.equal(k.ok, false);
  assert.equal(k.konto, undefined);
});

test('Konto liest Wallet, Gebuehr, Orders', async () => {
  const antworten = {
    '/v5/user/query-api': { readOnly: 1, permissions: { Wallet: [] }, ips: [], deadlineDay: 88 },
    '/v5/account/wallet-balance': { list: [{ totalEquity: '334.5', totalAvailableBalance: '300', coin: [{ coin: 'USDT', walletBalance: '300', usdValue: '300' }, { coin: 'SOL', walletBalance: '0.6', usdValue: '34.5' }] }] },
    '/v5/account/fee-rate': { list: [{ symbol: 'BTCUSDC', makerFeeRate: '0.001', takerFeeRate: '0.001' }] },
    '/v5/order/realtime': { list: [] },
    '/v5/execution/list': { list: [] },
    '/v5/spot-margin-trade/state': { spotLeverage: '', spotMarginMode: '0' },
  };
  const fake = async url => {
    const pfad = new URL(url).pathname;
    return { ok: true, json: async () => ({ retCode: 0, result: antworten[pfad] }) };
  };
  const k = await konto({ BYBIT_API_KEY: 'k', BYBIT_API_SECRET: 's' }, fake);
  assert.equal(k.ok, true);
  assert.equal(k.konto.gesamtUsd, 334.5);
  assert.equal(k.konto.coins.length, 2);
  assert.equal(k.gebuehr.taker, 0.001);
  assert.equal(k.schluessel.restTage, 88);
  assert.deepEqual(k.fehler, []);
});

const ohnePause = { schlaf: async () => {} };
const kette = codes => { let n = 0; const f = async () => ({ ok: true, json: async () => ({ retCode: codes[Math.min(n++, codes.length - 1)], retMsg: 'x', result: { da: true } }) }); f.anzahl = () => n; return f; };
const E = { BYBIT_API_KEY: 'k', BYBIT_API_SECRET: 's' };
test('Voruebergehende Abweisung (10009) wird wiederholt, andere Fehler nicht', async () => {
  const a = kette([10009, 10006, 0]);
  assert.deepEqual(await lese(E, '/v5/account/fee-rate', {}, a, ohnePause), { da: true });
  assert.equal(a.anzahl(), 3);
  const b = kette([10003]);
  await assert.rejects(() => lese(E, '/v5/account/fee-rate', {}, b, ohnePause), /10003/);
  assert.equal(b.anzahl(), 1);
  const c = kette([10009]);
  await assert.rejects(() => lese(E, '/v5/account/fee-rate', {}, c, ohnePause), /10009/);
  assert.equal(c.anzahl(), 4);
});
