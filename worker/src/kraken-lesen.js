/* Kraken, echtes Konto, NUR LESEN (27.12.2026).

   Der Worker kennt genau drei private Aufrufe: Rechte des Schluessels, Guthaben, offene Orders.
   Vor jeder Anzeige fragt er Kraken nach den Rechten. Steht dort irgendetwas, das nicht mit
   "query" oder "export" beginnt, verweigert er die Anzeige.

   Secrets: APP_TOKEN, KRAKEN_API_KEY, KRAKEN_API_SECRET. Variable: HERKUNFT. */
export const KRAKEN = 'https://api.kraken.com';
const PRIVAT = new Set(['GetApiKeyInfo', 'BalanceEx', 'OpenOrders']);

let letzteNonce = 0;
const naechsteNonce = () => String(letzteNonce = Math.max(letzteNonce + 1, Date.now() * 1000));

/* API-Sign = base64(HMAC-SHA512(base64-dekodiertes Secret, Pfad + SHA256(nonce + Parameter))) */
export async function apiSign(secret, pfad, nonce, daten) {
  const e = new TextEncoder(), hash = new Uint8Array(await crypto.subtle.digest('SHA-256', e.encode(nonce + daten)));
  const p = e.encode(pfad), text = new Uint8Array(p.length + hash.length); text.set(p); text.set(hash, p.length);
  const k = await crypto.subtle.importKey('raw', Uint8Array.from(atob(secret), c => c.charCodeAt(0)), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', k, text))));
}

export async function privat(env, name, fetcher = fetch) {
  if (!PRIVAT.has(name)) throw new Error(`nicht erlaubt: ${name}`);
  const pfad = '/0/private/' + name;
  for (let i = 1; ; i++) {
    const nonce = naechsteNonce(), daten = 'nonce=' + nonce;
    const r = await fetcher(KRAKEN + pfad, { method: 'POST', body: daten, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'API-Key': env.KRAKEN_API_KEY, 'API-Sign': await apiSign(env.KRAKEN_API_SECRET, pfad, nonce, daten) } });
    if (!r.ok) throw new Error(`Kraken HTTP ${r.status} bei ${name}`);
    const j = await r.json(), f = (j.error || []).join(', ');
    if (!f) return j.result;
    // Zwei Geraete gleichzeitig: Die Zaehlnummer kann sich ueberholen. Lesen darf man wiederholen.
    if (/Invalid nonce/.test(f) && i < 3) continue;
    throw new Error(`Kraken: ${f}`);
  }
}

export function pruefeRechte(info) {
  const rechte = Array.isArray(info.permissions) ? info.permissions.map(String) : [];
  const zuViel = rechte.filter(r => !/^(query|export)/i.test(r.trim()));
  const bis = Number(info.valid_until || 0);
  return { ok: rechte.length > 0 && !zuViel.length, rechte, zuViel, name: String(info.api_key_name || ''), restTage: bis > 0 ? Math.floor((bis * 1000 - Date.now()) / 864e5) : null };
}

/* XXBT -> BTC, ZEUR -> EUR, SOL.S -> SOL */
export function kuerzel(a) {
  const s = String(a).split('.')[0], k = /^[XZ][A-Z]{3}$/.test(s) ? s.slice(1) : s;
  return { XBT: 'BTC', XDG: 'DOGE' }[k] || k;
}

async function kurs(paar, fetcher) {
  const r = await fetcher(`${KRAKEN}/0/public/Ticker?pair=${encodeURIComponent(paar)}`).catch(() => null); if (!r || !r.ok) return null;
  const j = await r.json(), v = j.result && Object.values(j.result)[0]; return v && Number(v.c[0]) > 0 ? Number(v.c[0]) : null;
}

export async function krakenKonto(env, fetcher = fetch) {
  const schluessel = pruefeRechte(await privat(env, 'GetApiKeyInfo', fetcher));
  if (!schluessel.ok) return { ok: false, schluessel, fehler: [schluessel.rechte.length ? `Der Schlüssel darf mehr als lesen (${schluessel.zuViel.join(', ')}). Lösch ihn bei Kraken und erstell einen neuen, der nur abfragen darf.` : 'Der Schlüssel hat keine Rechte. Er braucht „Query Funds“.'] };
  const fehler = [], roh = await privat(env, 'BalanceEx', fetcher), summe = {};
  let offen = null;
  try { offen = (await privat(env, 'OpenOrders', fetcher)).open || {}; } catch (e) { fehler.push('Offene Orders: ' + e.message); }
  for (const [a, b] of Object.entries(roh)) {
    const c = kuerzel(a), q = summe[c] || (summe[c] = { coin: c, menge: 0, gesperrt: 0 });
    q.menge += Number(b.balance || 0); q.gesperrt += Number(b.hold_trade || 0);
  }
  const da = Object.values(summe).filter(q => q.menge > 0).slice(0, 30), eurusd = await kurs('EURUSD', fetcher);
  await Promise.all(da.map(async q => {
    const boerse = { BTC: 'XBT', DOGE: 'XDG' }[q.coin] || q.coin;
    let k = q.coin === 'EUR' ? 1 : q.coin === 'USD' ? (eurusd ? 1 / eurusd : null) : await kurs(boerse + 'EUR', fetcher);
    if (k == null && q.coin !== 'USD' && eurusd) { const u = await kurs(boerse + 'USD', fetcher); if (u) k = u / eurusd; }
    q.eur = k == null ? null : q.menge * k;
  }));
  return { ok: true, zeit: new Date().toISOString(), schluessel, eurusd,
    konto: { gesamtEur: da.reduce((s, q) => s + (q.eur || 0), 0), ohneKurs: da.filter(q => q.eur == null).map(q => q.coin), coins: da.sort((x, y) => (y.eur || 0) - (x.eur || 0)) },
    orders: offen && Object.values(offen).map(o => ({ text: String((o.descr || {}).order || ''), menge: Number(o.vol) })), fehler };
}

function gleichK(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0;
}

export default {
  async fetch(req, env) {
    const kopf = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': env.HERKUNFT || 'https://ozancanerd-ship-it.github.io',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, OPTIONS', Vary: 'Origin' };
    const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: kopf });
    if (req.method === 'OPTIONS') return new Response(null, { headers: kopf });
    if (req.method !== 'GET') return json({ ok: false, fehler: ['nur lesen'] }, 405);
    if (!env.APP_TOKEN || !gleichK((req.headers.get('Authorization') || '').replace(/^Bearer\s+/, ''), env.APP_TOKEN)) return json({ ok: false, fehler: ['Der Zugangscode stimmt nicht mit dem bei Cloudflare überein.'] }, 401);
    if (new URL(req.url).pathname !== '/konto') return json({ ok: false, fehler: ['unbekannter Pfad'] }, 404);
    if (!env.KRAKEN_API_KEY || !env.KRAKEN_API_SECRET) return json({ ok: false, fehler: ['Der Kraken-Schlüssel fehlt bei Cloudflare.'] }, 503);
    try { return json(await krakenKonto(env)); } catch (e) { return json({ ok: false, fehler: [String(e.message || e)] }, 502); }
  },
};
