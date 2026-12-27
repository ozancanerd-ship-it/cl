/* Meldungen aufs Handy (27.12.2026) — Web Push direkt aus dem Worker.

   Vorher sollte GitHub senden. Dafuer fehlte dort der geheime Schluessel, also kam nie etwas an.
   Der Worker erzeugt sein Schluesselpaar selbst und behaelt den geheimen Teil in seiner Datenbank.
   Ozan muss nichts kopieren, nur in der App „Meldungen einschalten“ antippen.

   Verschluesselung: RFC 8291 (aes128gcm), Absender: RFC 8292 (VAPID). */
const pushText = new TextEncoder();
const pushZuB64 = u => btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const pushVonB64 = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const kette = (...t) => { const l = t.map(x => (typeof x === 'string' ? pushText.encode(x) : new Uint8Array(x))), o = new Uint8Array(l.reduce((a, x) => a + x.length, 0)); let i = 0; for (const x of l) { o.set(x, i); i += x.length; } return o; };
const EC = { name: 'ECDH', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', namedCurve: 'P-256' };
const ABSENDER = 'https://ozancanerd-ship-it.github.io/cl/';

/* Nur die Zustelldienste der Browser. Sonst koennte ein fremdes Abo den Worker irgendwohin schicken. */
const DIENSTE = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
export function aboOk(a) {
  try {
    const u = new URL(a.endpoint);
    return u.protocol === 'https:' && !u.port && DIENSTE.some(d => d.test(u.hostname)) && pushVonB64(a.keys.p256dh).length === 65 && pushVonB64(a.keys.auth).length === 16;
  } catch (e) { return false; }
}

async function hkdf(salz, ikm, info, n) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salz, info }, k, n * 8));
}

/* ``fest`` nur fuer den Test gegen das Beispiel im Standard. */
export async function verschluessle(text, keys, fest) {
  const ua = pushVonB64(keys.p256dh), geheim = pushVonB64(keys.auth);
  const paar = fest ? fest.paar : await crypto.subtle.generateKey(EC, true, ['deriveBits']), salz = fest ? fest.salz : crypto.getRandomValues(new Uint8Array(16));
  const ich = new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey));
  const du = await crypto.subtle.importKey('raw', ua, EC, false, []);
  const gemeinsam = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: du }, paar.privateKey, 256));
  const ikm = await hkdf(geheim, gemeinsam, kette('WebPush: info\0', ua, ich), 32);
  const cek = await hkdf(salz, ikm, pushText.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salz, ikm, pushText.encode('Content-Encoding: nonce\0'), 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const zu = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, kette(text, new Uint8Array([2])));
  return kette(salz, new Uint8Array([0, 0, 16, 0, ich.length]), ich, zu);
}

/* Ein Schluesselpaar je Worker, beim ersten Gebrauch erzeugt. Der geheime Teil verlaesst ihn nie. */
export async function schluesselpaar(sp) {
  let s = await sp.lese('push-schluessel');
  if (!s) {
    const p = await crypto.subtle.generateKey(SIG, true, ['sign', 'verify']);
    await sp.neu('push-schluessel', { privat: await crypto.subtle.exportKey('jwk', p.privateKey), oeffentlich: pushZuB64(await crypto.subtle.exportKey('raw', p.publicKey)) });
    s = await sp.lese('push-schluessel');       // liefen zwei Anfragen gleichzeitig, gilt das zuerst gespeicherte
  }
  return s;
}

export async function ausweis(s, endpoint, jetzt) {
  const teil = o => pushZuB64(pushText.encode(JSON.stringify(o))), roh = `${teil({ typ: 'JWT', alg: 'ES256' })}.${teil({ aud: new URL(endpoint).origin, exp: Math.floor(jetzt / 1000) + 12 * 3600, sub: ABSENDER })}`;
  const k = await crypto.subtle.importKey('jwk', s.privat, SIG, false, ['sign']);
  return `vapid t=${roh}.${pushZuB64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, pushText.encode(roh)))}, k=${s.oeffentlich}`;
}

const aboId = async a => 'push-abo:' + pushZuB64(await crypto.subtle.digest('SHA-256', pushText.encode(a.endpoint))).slice(0, 24);

/* An alle Geraete. Abgemeldete (404/410) fliegen raus. */
export async function sende(sp, d, { fetcher, jetzt }) {
  const abos = await sp.liste('push-abo:'), s = abos.length ? await schluesselpaar(sp) : null, aus = { gesendet: 0, fehler: [] };
  for (const a of abos) {
    try {
      const r = await fetcher(a.endpoint, { method: 'POST', body: await verschluessle(JSON.stringify(d), a.keys),
        headers: { Authorization: await ausweis(s, a.endpoint, jetzt), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '1500', Urgency: 'high' } });
      if (r.ok) aus.gesendet++;
      else { if (r.status === 404 || r.status === 410) await sp.loesche(await aboId(a)); aus.fehler.push(`HTTP ${r.status}`); }
    } catch (e) { aus.fehler.push(String(e.message || e).slice(0, 120)); }
  }
  return aus;
}

export async function anmelden(sp, abo, abh) {
  if (!aboOk(abo)) return { ok: false, gruende: ['Dieses Gerät lässt sich so nicht anmelden'] };
  if ((await sp.liste('push-abo:')).length >= 10) return { ok: false, gruende: ['Schon zehn GeräpushText angemeldet'] };
  await sp.schreibe(await aboId(abo), { endpoint: abo.endpoint, keys: { p256dh: abo.keys.p256dh, auth: abo.keys.auth } });
  return { ok: true };
}

const PUSH_NAMEN = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' };
const pushUsd = v => v.toLocaleString('de-DE', { minimumFractionDigits: v < 10000 ? 2 : 0, maximumFractionDigits: v < 10000 ? 2 : 0 }) + ' $';
const pushUhr = t => new Date(t).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });

/* Jede Minute: Gibt es zur vollen Stunde ein neues Signal? Ab Minute 1, dann ist die Datei da.
   GitHub merkt sich auch „gibt es nicht“ eine Weile, deshalb wechselt der Weg zur selben Datei. */
const WEGE = ['main', 'refs/heads/main', 'HEAD'], PUSH_FRIST = 30 * 60000;
const V3 = 'https://ozancanerd-ship-it.github.io/cl/kurzfrist_paper_v3.json';
export async function meldeSignale(sp, { fetcher, jetzt }) {
  const stunde = Math.floor(jetzt / 3600e3) * 3600e3, m = Math.floor((jetzt - stunde) / 60000);
  if (m < 1 || m >= 30 || !(await sp.liste('push-abo:')).length) return [];
  const hole = async u => { const r = await fetcher(u); return r.ok ? (await r.json()).offen || [] : []; };
  const sofort = m > 20 ? [] : await hole(`https://raw.githubusercontent.com/ozancanerd-ship-it/cl/${WEGE[m % 3]}/data/repository_real/live/signale/${stunde}.json`);
  // Das Signal zum Kerzenende steht erst nach dem Seitenbau bereit, deshalb seltener nachsehen.
  const ende = new Date(jetzt).getUTCHours() % 4 === 0 && m % 3 === 0 ? await hole(`${V3}?t=${jetzt}`) : [];
  const aus = [];
  for (const [o, spaet] of [...sofort.map(o => [o, false]), ...ende.map(o => [o, true])]) {
    if (!PUSH_NAMEN[o.coin] || Math.abs(o.seite) !== 1 || !(o.einstieg > 0) || !(o.stop > 0) || !(jetzt >= o.einstieg_t && jetzt - o.einstieg_t < PUSH_FRIST)) continue;
    // Derselbe Ausbruch kommt oft als Sofort-Signal und noch einmal zum Kerzenende: nur einmal melden.
    const zuletzt = `push-zuletzt:${o.coin}:${o.seite}`, z = await sp.lese(zuletzt);
    if (spaet && z && jetzt - z.t < 4.5 * 3600e3) continue;
    const k = `push-sig:${o.coin}:${o.einstieg_t}:${o.seite}`;
    if (!(await sp.neu(k, { t: jetzt }))) continue;
    const g = await sende(sp, { titel: `TEST: ${PUSH_NAMEN[o.coin]} ${o.seite === 1 ? 'Long' : 'Short'}`, dringend: true, dedup: k, ziel: './#6',
      text: `Signal bei ${pushUsd(o.einstieg)}, Stop ${pushUsd(o.stop)}. Im Probelauf entscheiden bis ${pushUhr(o.einstieg_t + PUSH_FRIST)} Uhr. Kein echtes Geld.` }, { fetcher, jetzt });
    if (g.gesendet) await sp.schreibe(zuletzt, { t: jetzt }); else await sp.loesche(k);        // naechste Minute noch einmal
    aus.push({ k, ...g });
  }
  return aus;
}
