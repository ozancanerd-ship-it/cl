import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aboOk, anmelden, ausweis, meldeSignale, schluesselpaar, sende, verschluessle } from '../src/push.js';
const u = s => new Uint8Array(Buffer.from(s, 'base64url')), b = x => Buffer.from(x).toString('base64url');
const UA = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
const abo = (host = 'web.push.apple.com', n = 1) => ({ endpoint: `https://${host}/geraet${n}`, keys: UA });
const speicher = () => { const m = new Map(), c = v => JSON.parse(JSON.stringify(v)); return { m, lese: async k => (m.has(k) ? c(m.get(k)) : null), schreibe: async (k, v) => { m.set(k, c(v)); }, neu: async (k, v) => (m.has(k) ? false : (m.set(k, c(v)), true)), loesche: async k => { m.delete(k); }, liste: async p => [...m].filter(([k]) => k.startsWith(p)).map(([, v]) => c(v)) }; };
const T = Date.UTC(2026, 11, 28, 9);

test('Verschluesselung stimmt mit dem Beispiel aus RFC 8291 ueberein', async () => {
  const pub = u('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'), x = b(pub.slice(1, 33)), y = b(pub.slice(33));
  const EC = { name: 'ECDH', namedCurve: 'P-256' }, jwk = { kty: 'EC', crv: 'P-256', x, y, ext: true };
  const paar = { publicKey: await crypto.subtle.importKey('raw', pub, EC, true, []), privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, EC, false, ['deriveBits']) };
  const r = await verschluessle('When I grow up, I want to be a watermelon', UA, { paar, salz: u('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(b(r), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
test('Ausweis: gueltige Signatur fuer genau diesen Zustelldienst, Schluessel bleibt derselbe', async () => {
  const sp = speicher(), s = await schluesselpaar(sp); assert.deepEqual(await schluesselpaar(sp), s); assert.equal(u(s.oeffentlich).length, 65);
  const a = await ausweis(s, abo().endpoint, T), [, k, d, sig, pub] = a.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/); assert.equal(pub, s.oeffentlich);
  const j = JSON.parse(Buffer.from(d, 'base64url')); assert.equal(j.aud, 'https://web.push.apple.com'); assert.ok(j.exp - T / 1000 <= 86400); assert.match(j.sub, /^https:/);
  const key = await crypto.subtle.importKey('raw', u(pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, u(sig), new TextEncoder().encode(`${k}.${d}`)), true);
});
test('nur echte Zustelldienste', async () => {
  for (const h of ['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com']) assert.equal(aboOk(abo(h)), true, h);
  for (const h of ['evil.com', 'push.apple.com.evil.com', '127.0.0.1', 'xpush.apple.com']) assert.equal(aboOk(abo(h)), false, h);
  assert.equal(aboOk({}), false); assert.equal(aboOk({ ...abo(), keys: { p256dh: 'AA', auth: 'AA' } }), false);
  assert.equal((await anmelden(speicher(), abo('evil.com'))).ok, false);
});
test('Signal: genau einmal gemeldet, bei Fehler noch einmal versucht, abgemeldete Geraete fliegen raus', async () => {
  const sp = speicher(), s = { coin: 'ETH', einstieg_t: T, seite: 1, einstieg: 1606.4, stop: 1580 }, sent = []; let status = 500;
  const fetcher = async (url, o) => { if (url.includes('githubusercontent')) return { ok: url.endsWith(`/signale/${T}.json`), json: async () => ({ offen: [s] }) }; sent.push([url, o]); return { ok: status < 300, status }; };
  const lauf = m => meldeSignale(sp, { fetcher, jetzt: T + m * 60000 });
  assert.deepEqual(await lauf(1), []);                                                  // ohne Geraet passiert nichts
  await anmelden(sp, abo()); await anmelden(sp, abo()); assert.equal((await sp.liste('push-abo:')).length, 1);
  await lauf(0); assert.equal(sent.length, 0); await lauf(1); assert.equal(sent.length, 1);
  status = 201; await lauf(2); await lauf(3); await lauf(4); assert.equal(sent.length, 2);
  assert.equal(sent[1][1].headers.TTL, '1500'); assert.ok(!Buffer.from(sent[1][1].body).toString('latin1').includes('Ethereum'));
  status = 410; await sende(sp, { titel: 'x' }, { fetcher, jetzt: T }); assert.equal((await sp.liste('push-abo:')).length, 0);
});
test('Signal zum Kerzenende: gemeldet, aber nicht doppelt zum Sofort-Signal', async () => {
  const T4 = Date.UTC(2026, 11, 28, 8), o = { coin: 'BTC', einstieg_t: T4, seite: -1, einstieg: 50000, stop: 50500 }; let sofort = [], n = 0;
  const fetcher = async url => { if (url.includes('githubusercontent')) return { ok: true, json: async () => ({ offen: sofort }) }; if (url.includes('github.io')) return { ok: true, json: async () => ({ offen: [o, { ...o, coin: 'ETH', einstieg_t: T4 - 4 * 3600e3 }] }) }; n++; return { ok: true, status: 201 }; };
  for (const [v, soll] of [[[], 1], [[o], 1]]) { const sp = speicher(); await anmelden(sp, abo()); sofort = v; n = 0; for (let m = 0; m < 45; m++) await meldeSignale(sp, { fetcher, jetzt: T4 + m * 60000 }); assert.equal(n, soll); }
  const sp = speicher(); await anmelden(sp, abo()); n = 0; sofort = [{ ...o, einstieg_t: T4 - 3600e3 }];
  await meldeSignale(sp, { fetcher, jetzt: T4 - 3600e3 + 60000 }); sofort = []; for (let m = 0; m < 30; m++) await meldeSignale(sp, { fetcher, jetzt: T4 + m * 60000 }); assert.equal(n, 1);
});
