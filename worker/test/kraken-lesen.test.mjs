import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import w, { apiSign, krakenKonto, kuerzel, privat, pruefeRechte } from '../src/kraken-lesen.js';
const S = Buffer.from('kein-echtes').toString('base64'), ENV = { APP_TOKEN: 'geheim', KRAKEN_API_KEY: 'k', KRAKEN_API_SECRET: S };
function boerse(o = {}) {
  const f = async (url, r = {}) => {
    const u = new URL(url), n = u.pathname.split('/').at(-1), ok = result => ({ ok: true, json: async () => ({ error: [], result }) }), err = e => ({ ok: true, json: async () => ({ error: [e] }) });
    f.rufe.push(n);
    if (u.pathname.includes('/private/')) {
      const nonce = new URLSearchParams(r.body).get('nonce');
      assert.equal(r.headers['API-Sign'], createHmac('sha512', Buffer.from(S, 'base64')).update(u.pathname).update(createHash('sha256').update(nonce + r.body).digest()).digest('base64'));
      if (o.nonce && o.nonce-- > 0) return err('EAPI:Invalid nonce');
      if (n === 'GetApiKeyInfo') return ok({ api_key_name: 'app', permissions: o.rechte || ['query-funds', 'query-open-trades'], valid_until: '0' });
      if (n === 'BalanceEx') return ok({ XXBT: { balance: '0.01', hold_trade: '0.001' }, 'XBT.F': { balance: '0.01' }, ZEUR: { balance: '50' }, SOL: { balance: '2' }, NIX: { balance: '3' }, ADA: { balance: '0' } });
      if (n === 'OpenOrders') return o.keineOrders ? err('EGeneral:Permission denied') : ok({ open: { A: { vol: '1', descr: { order: 'sell 1 SOLEUR' } } } });
    }
    const k = { XBTEUR: 40000, EURUSD: 1.1, SOLUSD: 110 }[u.searchParams.get('pair')]; return k ? ok({ X: { c: [String(k)] } }) : err('EQuery:Unknown asset pair');
  };
  f.rufe = []; return f;
}
test('Unterschrift wie das Beispiel in Krakens Doku', async () => assert.equal(await apiSign('kQH5HW/8p1uGOVjbgWA7FunAmGO8lsSUXNsu3eow76sz84Q18fWxnyRzBHCd3pd5nE9qa99HAZtuZuj6F1huXg==', '/0/private/AddOrder', '1616492376594',
  'nonce=1616492376594&ordertype=limit&pair=XBTUSD&price=37500&type=buy&volume=1.25'), '4/dpxb3iT4tp/ZCVEwSnEsLxx0bqyhLpdfOpc6fn7OR8+UClSV5n9E6aSS8MPtnRfp32bAb0nmbRn6H8ndwLUQ=='));
test('Konto: Coins zusammengefasst und bewertet, Unbekanntes ohne Kurs statt mit null Euro', async () => {
  const k = await krakenKonto(ENV, boerse()), c = Object.fromEntries(k.konto.coins.map(q => [q.coin, q]));
  assert.equal(k.ok, true); assert.ok(Math.abs(c.BTC.eur - 800) < 1e-6); assert.ok(Math.abs(c.SOL.eur - 200) < 1e-6); assert.equal(c.NIX.eur, null); assert.equal(c.ADA, undefined);
  assert.ok(Math.abs(k.konto.gesamtEur - 1050) < 1e-6); assert.deepEqual(k.konto.ohneKurs, ['NIX']); assert.equal(k.orders.length, 1); assert.doesNotMatch(JSON.stringify(k), new RegExp(S));
});
test('Schluessel mit Handel oder Auszahlung: keine Daten, Guthaben wird gar nicht erst abgefragt', async () => {
  for (const r of ['modify-trades', 'close-trades', 'withdraw-funds', 'add-funds', 'etwas-neues']) { const f = boerse({ rechte: ['query-funds', r] }), k = await krakenKonto(ENV, f); assert.equal(k.ok, false); assert.match(k.fehler[0], new RegExp(r)); assert.deepEqual(f.rufe, ['GetApiKeyInfo']); }
  assert.equal(pruefeRechte({}).ok, false);
});
test('fehlendes Order-Recht stoert nicht; ueberholte Nonce wird wiederholt; Handel ist nicht aufrufbar', async () => {
  const k = await krakenKonto(ENV, boerse({ keineOrders: true, nonce: 2 })); assert.equal(k.ok, true); assert.equal(k.orders, null); assert.match(k.fehler[0], /Permission denied/);
  for (const n of ['AddOrder', 'Withdraw', 'CancelAll']) await assert.rejects(() => privat(ENV, n, boerse()), /nicht erlaubt/);
  assert.deepEqual(['XXBT', 'XBT.F', 'ZEUR', 'SOL.S', 'XXDG', 'USDT', 'USDC'].map(kuerzel), ['BTC', 'BTC', 'EUR', 'SOL', 'DOGE', 'USDT', 'USDC']);
});
test('ohne richtigen Code nichts, kein POST; ausgelieferte Datei ohne Handelsaufruf', async () => {
  const r = (h, m = 'GET') => w.fetch(new Request('https://x/konto', { method: m, headers: h }), ENV);
  assert.equal((await r({})).status, 401); assert.equal((await r({ Authorization: 'Bearer falsch' })).status, 401); assert.equal((await r({ Authorization: 'Bearer geheim' }, 'POST')).status, 405);
  const q = readFileSync(new URL('../einrichten/kraken-lesen/src/worker.js', import.meta.url), 'utf8');
  assert.doesNotMatch(q, /AddOrder|Withdraw|CancelOrder|EditOrder|WalletTransfer/); assert.deepEqual([...new Set([...q.matchAll(/https:\/\/([\w.-]+)/g)].map(m => m[1]))].sort(), ['api.kraken.com', 'ozancanerd-ship-it.github.io']);
});
