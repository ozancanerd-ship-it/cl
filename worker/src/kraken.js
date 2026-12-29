/* Kraken-Futures-Demo (26.12.2026) — Uebersetzer zwischen handel.js und Krakens Schnittstelle.

   handel.js kennt nur Aufrufe in Bybit-Form. Diese Datei nimmt genau diese Aufrufe an und
   uebersetzt sie. So gilt dieselbe gepruefte Ablauflogik (eine Order je Kennung, Stop sofort an
   die Boerse, Abgleich) fuer beide Boersen. Es gibt nur die Demo-Adresse, keine Live-Adresse.

   Quelle: docs.kraken.com/openapi/futures-rest.yaml und /exchange/guides/futures/rest.md.
   Noch NICHT gegen die echte Demo gelaufen: Aus der Arbeitsumgebung antwortet sie mit 403. */
import { mitGeduld } from './bybit.js';

export const KRAKEN_DEMO = 'https://demo-futures.kraken.com';
export const PF = Object.freeze({ BTCUSDT: 'PF_XBTUSD', ETHUSDT: 'PF_ETHUSD', SOLUSDT: 'PF_SOLUSD' });
export const COIN = Object.freeze({ PF_XBTUSD: 'BTC', PF_ETHUSD: 'ETH', PF_SOLUSD: 'SOL' });
/* Taker 0,05 % + 0,05 % angenommene Slippage je Seite, wie in der Studie V5. */
export const KRAKEN_KOSTEN_PCT = 0.10;

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const ausB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/* Authent = base64(HMAC-SHA512(base64-dekodiertes Secret, SHA256(Parameter + Pfad ohne /derivatives))).
   Die Nonce ist freiwillig; ohne sie koennen sich gleichzeitige Aufrufe nicht gegenseitig sperren. */
export async function authent(secret, parameter, pfad) {
  const text = new TextEncoder().encode(parameter + pfad);
  const k = await crypto.subtle.importKey('raw', ausB64(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', k, await crypto.subtle.digest('SHA-256', text)));
}

/* Die Order, wie Kraken sie bekommt. Demo und Trockenlauf bauen sie hier gemeinsam.
   Alles ausser dem Einstieg darf nur verkleinern: So kann ein Ausstieg nie eine Gegenposition eroeffnen. */
/* Einstieg oder Nachkauf (Z). Alles andere darf eine Position nur verkleinern. */
export const istEinstieg = id => /-Z?E$/.test(String(id));
export const auftrag = (d, sym) => ({ orderType: d.orderFilter === 'StopOrder' ? 'stp' : 'mkt', symbol: sym, side: d.side.toLowerCase(), size: d.qty, cliOrdId: d.orderLinkId,
  ...(d.orderFilter === 'StopOrder' ? { stopPrice: d.triggerPrice, triggerSignal: 'mark' } : {}), reduceOnly: istEinstieg(d.orderLinkId) ? 'false' : 'true' });

/* ``ziel`` nennt Boerse und Schluessel. Ohne Angabe immer die Demo; das echte Ziel kennt nur echt.js. */
export function krakenClient(env, fetcher = fetch, opt, ziel = { url: KRAKEN_DEMO, key: env.TEST_API_KEY, secret: env.TEST_API_SECRET }) {
  const merk = new Map();   // Kennung -> Orderstand aus dieser Runde (Kraken zeigt Beendetes nur 5 Sekunden)
  const rufe = (methode, pfad, daten = {}) => mitGeduld(async () => {
    const p = new URLSearchParams(daten).toString(), kurz = '/api/v3/' + pfad, post = methode === 'POST';
    const r = await fetcher(`${ziel.url}/derivatives${kurz}${!post && p ? '?' + p : ''}`, {
      method: methode, body: post ? p : undefined,
      headers: { ...(post ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), APIKey: ziel.key, Authent: await authent(ziel.secret, p, kurz) },
    });
    if (!r.ok) throw new Error(`Kraken HTTP ${r.status} bei ${pfad}`);
    const j = await r.json();
    if (j.result !== 'success') { const f = j.error || (j.errors || []).join(', '); throw Object.assign(new Error(`Kraken: ${f}`), { code: f }); }
    return j;
  }, opt);

  const symbol = s => { if (!Object.hasOwn(PF, s)) throw new Error(`${s} gibt es hier nicht`); return PF[s]; };
  const position = async sym => (await rufe('GET', 'openpositions')).openPositions.find(x => x.symbol === sym && Number(x.size) > 0);

  async function ausFills(id, sym) {
    const f = (await rufe('GET', 'fills')).fills.filter(x => x.symbol === sym && (!id || x.cliOrdId === id));
    const menge = f.reduce((a, x) => a + Number(x.size), 0);
    return menge > 0 ? { menge, kurs: f.reduce((a, x) => a + Number(x.size) * Number(x.price), 0) / menge } : null;
  }
  const beendet = (id, menge, kurs) => ({ orderLinkId: id, orderStatus: 'Filled', cumExecQty: String(menge), avgPrice: String(kurs) });

  async function status(id, sym) {
    if (merk.has(id)) return merk.get(id);
    const o = ((await rufe('POST', 'orders/status', { cliOrdIds: id })).orders || []).find(x => x.order && x.order.cliOrdId === id);
    if (o && o.status === 'FULLY_EXECUTED') { const f = await ausFills(id, sym); if (f) return beendet(id, f.menge, f.kurs); }
    if (o) return { orderLinkId: id, cumExecQty: String(o.order.filled || 0),
      orderStatus: { ENTERED_BOOK: 'New', TRIGGER_PLACED: 'Untriggered', FULLY_EXECUTED: 'Triggered', REJECTED: 'Rejected', TRIGGER_ACTIVATION_FAILURE: 'Rejected', CANCELLED: 'Cancelled' }[o.status] || 'New' };
    return null;
  }

  async function order(d) {
    const sym = symbol(d.symbol), id = d.orderLinkId, stop = d.orderFilter === 'StopOrder', einstieg = istEinstieg(id);
    const j = await rufe('POST', 'sendorder', auftrag(d, sym));
    const s = j.sendStatus || {};
    if (['placed', 'partiallyFilled', 'filled'].includes(s.status)) {
      if (stop) return;
      const ex = (s.orderEvents || []).filter(e => e.type === 'EXECUTION'), menge = ex.reduce((a, e) => a + Number(e.amount), 0);
      if (menge > 0) merk.set(id, { ...beendet(id, menge, ex.reduce((a, e) => a + Number(e.amount) * Number(e.price), 0) / menge),
        orderStatus: menge >= Number(d.qty) * 0.999999 ? 'Filled' : 'PartiallyFilledCanceled' });
      return;
    }
    // Ausstieg abgewiesen, weil nichts mehr da ist: Der Stop hat vorher ausgeloest. Nur glauben, wenn die Boerse es bestaetigt.
    if (!einstieg && !stop && s.status === 'wouldNotReducePosition' && !await position(sym)) {
      const f = (await rufe('GET', 'fills')).fills.filter(x => x.symbol === sym && x.side === d.side.toLowerCase()).sort((a, b) => Date.parse(b.fillTime) - Date.parse(a.fillTime))[0];
      if (f) { merk.set(id, beendet(id, d.qty, f.price)); return; }
    }
    throw Object.assign(new Error(`Kraken: ${s.status || 'keine Antwort'}`), { code: s.status });
  }

  return async (methode, pfad, d = {}) => {
    switch (pfad) {
      case '/v5/market/tickers': return { list: [{ lastPrice: String((await rufe('GET', 'tickers/' + symbol(d.symbol))).ticker.markPrice) }] };
      case '/v5/market/instruments-info': {
        const i = (await rufe('GET', 'instruments')).instruments.find(x => x.symbol === symbol(d.symbol)); if (!i) return { list: [] };
        return { list: [{ lotSizeFilter: { basePrecision: (10 ** -i.contractValueTradePrecision).toFixed(Math.max(0, i.contractValueTradePrecision)), minOrderAmt: '1' },
          priceFilter: { tickSize: String(i.tickSize) }, gebuehr: 0, kostenSeitePct: KRAKEN_KOSTEN_PCT }] };
      }
      case '/v5/account/wallet-balance': {
        const [a, p] = await Promise.all([rufe('GET', 'accounts'), rufe('GET', 'openpositions')]);
        return { list: [{ totalEquity: String((a.accounts.flex || {}).portfolioValue || 0), coin: p.openPositions.filter(x => COIN[x.symbol]).map(x => ({ coin: COIN[x.symbol],
          walletBalance: String(x.side === 'long' ? x.size : 0), borrowAmount: String(x.side === 'short' ? x.size : 0) })) }] };
      }
      case '/v5/order/realtime': { const o = await status(d.orderLinkId, symbol(d.symbol)); return { list: o ? [o] : [] }; }
      case '/v5/order/history': { const f = await ausFills(d.orderLinkId, symbol(d.symbol)); return { list: f ? [beendet(d.orderLinkId, f.menge, f.kurs)] : [] }; }
      case '/v5/order/create': await order(d); return {};
      case '/v5/order/amend': {
        const s = ((await rufe('POST', 'editorder', { cliOrdId: d.orderLinkId, stopPrice: d.triggerPrice })).editStatus || {}).status;
        if (s !== 'edited') throw new Error('Kraken: Stop nicht geaendert (' + s + ')'); return {};
      }
      case '/v5/order/cancel': {
        const s = ((await rufe('POST', 'cancelorder', { cliOrdId: d.orderLinkId })).cancelStatus || {}).status;
        if (s === 'cancelled') merk.set(d.orderLinkId, { orderLinkId: d.orderLinkId, orderStatus: 'Cancelled', cumExecQty: '0' }); return {};
      }
      default: throw new Error(`Pfad nicht erlaubt: ${pfad}`);
    }
  };
}
