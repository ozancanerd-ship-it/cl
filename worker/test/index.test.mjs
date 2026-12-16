import { test } from 'node:test';
import assert from 'node:assert/strict';
import w from '../src/index.js';

const env = { APP_TOKEN: 'a'.repeat(64), HERKUNFT: 'https://ozancanerd-ship-it.github.io' };
const req = (pfad, opt = {}) => new Request('https://w.example' + pfad, opt);

test('ohne Token: 401, keine Daten', async () => {
  const r = await w.fetch(req('/konto'), env);
  assert.equal(r.status, 401);
});

test('falsches Token: 401', async () => {
  const r = await w.fetch(req('/konto', { headers: { Authorization: 'Bearer ' + 'b'.repeat(64) } }), env);
  assert.equal(r.status, 401);
});

test('kein APP_TOKEN gesetzt: alles gesperrt', async () => {
  const r = await w.fetch(req('/konto', { headers: { Authorization: 'Bearer ' } }), {});
  assert.equal(r.status, 401);
});

test('nur GET: POST wird abgewiesen', async () => {
  const r = await w.fetch(req('/konto', { method: 'POST', headers: { Authorization: 'Bearer ' + env.APP_TOKEN } }), env);
  assert.equal(r.status, 405);
});

test('Token ok, aber kein Bybit-Schluessel: 503 ohne Bybit-Aufruf', async () => {
  let aufrufe = 0;
  const alt = globalThis.fetch; globalThis.fetch = async () => { aufrufe++; return new Response('{}'); };
  try {
    const r = await w.fetch(req('/konto', { headers: { Authorization: 'Bearer ' + env.APP_TOKEN } }), env);
    assert.equal(r.status, 503);
    assert.equal(aufrufe, 0);
  } finally { globalThis.fetch = alt; }
});

test('/pruefung ruft nur die oeffentliche Zeit ab und gibt keinen Schluessel preis', async () => {
  const urls = [];
  const alt = globalThis.fetch;
  globalThis.fetch = async (u, o) => { urls.push([String(u), o]); return new Response('{"retCode":0}', { status: 200 }); };
  try {
    const r = await w.fetch(req('/pruefung'), { ...env, BYBIT_API_KEY: 'GEHEIM', BYBIT_API_SECRET: 'GEHEIM2' });
    const j = await r.json();
    assert.equal(j.bybit_eu, 200);
    assert.deepEqual(urls.map(x => x[0]), ['https://api.bybit.eu/v5/market/time']);
    assert.equal(urls[0][1], undefined); // keine Kopfzeilen, kein Schluessel
    assert.ok(!JSON.stringify(j).includes('GEHEIM'));
  } finally { globalThis.fetch = alt; }
});

test('CORS nur fuer die App-Adresse, keine Zwischenspeicherung', async () => {
  const r = await w.fetch(req('/konto'), env);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://ozancanerd-ship-it.github.io');
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
});

test('Antwort enthaelt nie den Schluessel, auch nicht im Fehlerfall', async () => {
  const alt = globalThis.fetch;
  globalThis.fetch = async () => new Response('nope', { status: 403 });
  try {
    const r = await w.fetch(req('/konto', { headers: { Authorization: 'Bearer ' + env.APP_TOKEN } }),
      { ...env, BYBIT_API_KEY: 'KEY-GEHEIM', BYBIT_API_SECRET: 'SECRET-GEHEIM' });
    const t = await r.text();
    assert.equal(r.status, 502);
    assert.ok(!t.includes('GEHEIM'));
  } finally { globalThis.fetch = alt; }
});
