/* Bybit-EU-Client fuer den Worker (16.12.2026) — Stufe B: NUR LESEN.

   Signatur Bybit v5: hex(HMAC-SHA256(secret, timestamp + apiKey + recvWindow + payload)),
   payload = Query-String (GET). Identisch zu src/trading_agent/data/providers/bybit_account.py
   (sign_v5); der Test prueft beide gegen denselben Vektor.

   Nur die hier gelisteten Pfade sind erlaubt. Ein Pfad, der Orders setzt, steht bewusst
   NICHT in der Liste — Handeln kommt erst in Stufe F, mit eigener Freigabe. */
export const BASIS = 'https://api.bybit.eu';
export const ERLAUBT = new Set([
  '/v5/user/query-api',
  '/v5/account/wallet-balance',
  '/v5/account/fee-rate',
  '/v5/order/realtime',
  '/v5/order/history',
  '/v5/execution/list',
  '/v5/spot-margin-trade/state',
]);
const RECV = '5000';

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export async function signiere(secret, ts, key, recv, payload) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(ts + key + recv + payload)));
}

/* Cloudflare-Adressen teilen sich viele Nutzer. Bybit weist deshalb einzelne Aufrufe ab, obwohl
   mit dem Schluessel alles stimmt (gesehen 26.12.2026: 10009 "IP has been banned" bei einem von
   sechs gleichzeitigen Aufrufen). Eine solche Abweisung kommt vor der Verarbeitung und darf
   nach kurzer Pause wiederholt werden. Andere Fehler werden NIE wiederholt. */
const VORUEBERGEHEND = new Set([10006, 10009, 10018, 'apiLimitExceeded']);
export async function mitGeduld(tun, { versuche = 4, schlaf = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  for (let i = 1; ; i++) {
    try { return await tun(); } catch (e) {
      if (i >= versuche || !VORUEBERGEHEND.has(e.code)) throw e;
      await schlaf(250 * 2 ** (i - 1) + Math.random() * 150);
    }
  }
}

export async function lese(env, pfad, params = {}, fetcher = fetch, opt) {
  if (!ERLAUBT.has(pfad)) throw new Error(`Pfad nicht erlaubt: ${pfad}`);
  return mitGeduld(() => leseEinmal(env, pfad, params, fetcher), opt);
}

async function leseEinmal(env, pfad, params, fetcher) {
  const qs = new URLSearchParams(params).toString();
  const ts = String(Date.now());
  const sign = await signiere(env.BYBIT_API_SECRET, ts, env.BYBIT_API_KEY, RECV, qs);
  const r = await fetcher(`${BASIS}${pfad}${qs ? '?' + qs : ''}`, {
    headers: {
      'X-BAPI-API-KEY': env.BYBIT_API_KEY, 'X-BAPI-TIMESTAMP': ts, 'X-BAPI-RECV-WINDOW': RECV,
      'X-BAPI-SIGN': sign, 'X-BAPI-SIGN-TYPE': '2',
    },
  });
  if (!r.ok) throw new Error(`Bybit HTTP ${r.status} bei ${pfad}`);
  const j = await r.json();
  if (j.retCode !== 0) throw Object.assign(new Error(`Bybit retCode ${j.retCode} bei ${pfad}: ${j.retMsg}`), { code: j.retCode });
  return j.result;
}

/* Stufe B verlangt einen Schluessel ohne Handel und ohne Auszahlung. */
export function pruefeLeseSchluessel(info) {
  const ro = String(info.readOnly) === '1';
  const wallet = (info.permissions && info.permissions.Wallet) || [];
  const auszahlung = wallet.some(p => /ithdraw/.test(p));
  return {
    ok: ro && !auszahlung,
    nurLesen: ro,
    auszahlung,
    ipGebunden: (info.ips || []).filter(i => i && i !== '*').length > 0,
    ablauf: info.expiredAt || null,
    restTage: info.deadlineDay ?? null,
  };
}

/* Alles, was die App fuer die Kontoansicht braucht — in einem Aufruf. Fehler einzelner
   Teile werden gemeldet, nicht verschluckt und nicht durch Ersatzwerte ersetzt. */
export async function konto(env, fetcher = fetch) {
  const info = await lese(env, '/v5/user/query-api', {}, fetcher);
  const schluessel = pruefeLeseSchluessel(info);
  if (!schluessel.ok) {
    return { ok: false, schluessel, fehler: ['Schlüssel ist nicht rein lesend oder hat Auszahlungsrechte — in dieser Stufe nicht erlaubt.'] };
  }
  const fehler = [];
  const teil = async (name, pfad, params) => {
    try { return await lese(env, pfad, params, fetcher); }
    catch (e) { fehler.push(`${name}: ${e.message}`); return null; }
  };
  const [wallet, gebuehr, offen, fills, margin] = await Promise.all([
    teil('Konto', '/v5/account/wallet-balance', { accountType: 'UNIFIED' }),
    teil('Gebühr', '/v5/account/fee-rate', { category: 'spot', symbol: 'BTCUSDC' }),   // Bybit EU: USDC statt USDT
    teil('Offene Orders', '/v5/order/realtime', { category: 'spot', limit: '50' }),
    teil('Ausführungen', '/v5/execution/list', { category: 'spot', limit: '100' }),
    teil('Margin', '/v5/spot-margin-trade/state', {}),
  ]);
  const a = wallet && wallet.list && wallet.list[0];
  return {
    ok: true,
    zeit: new Date().toISOString(),
    schluessel,
    konto: a ? {
      gesamtUsd: +a.totalEquity || 0,
      verfuegbarUsd: +(a.totalAvailableBalance || 0),
      coins: (a.coin || []).filter(c => +c.walletBalance || +c.borrowAmount).map(c => ({
        coin: c.coin, menge: +c.walletBalance, usd: +c.usdValue, geliehen: +(c.borrowAmount || 0),
        gesperrt: +(c.locked || 0),
      })),
    } : null,
    gebuehr: gebuehr && gebuehr.list && gebuehr.list[0]
      ? { symbol: gebuehr.list[0].symbol, maker: +gebuehr.list[0].makerFeeRate, taker: +gebuehr.list[0].takerFeeRate } : null,
    orders: offen ? (offen.list || []).map(o => ({
      symbol: o.symbol, seite: o.side, art: o.orderType, menge: +o.qty, preis: +o.price,
      ausloeser: +(o.triggerPrice || 0) || null, status: o.orderStatus, filter: o.orderFilter,
    })) : null,
    ausfuehrungen: fills ? (fills.list || []).map(f => ({
      zeit: new Date(+f.execTime).toISOString(), symbol: f.symbol, seite: f.side,
      menge: +f.execQty, preis: +f.execPrice, gebuehr: +f.execFee, gebuehrCoin: f.feeCurrency || null,
    })) : null,
    margin: margin || null,
    fehler,
  };
}
