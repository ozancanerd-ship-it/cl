/* Trockenlauf Kraken-Futures (27.12.2026) — der ganze Ablauf mit echten Kursen, OHNE Order.

   Kraken bietet aus Deutschland keine Uebungsboerse. Deshalb spielt diese Datei die Boerse:
   Sie nimmt dieselben Aufrufe an wie kraken.js, baut dieselbe Order (auftrag()), sendet sie aber
   nicht. Ausgefuehrt wird gegen das echte Orderbuch von PF_XBTUSD, PF_ETHUSD, PF_SOLUSD.

   Es gibt hier keinen Schluessel und keine Signatur. hole() kann nur oeffentliche GET-Abfragen
   aus einer festen Liste. Damit kann aus dieser Datei keine Order entstehen.

   Was der Trockenlauf NICHT zeigt: ob Kraken die Order dieses Kontos annimmt. */
import { mitGeduld } from './bybit.js';
import { COIN, KRAKEN_KOSTEN_PCT, PF, auftrag } from './kraken.js';

export const KRAKEN_KURSE = 'https://futures.kraken.com';
const OEFFENTLICH = [/^derivatives\/api\/v3\/(tickers\/PF_\w+|instruments|orderbook)$/, /^api\/charts\/v1\/mark\/PF_\w+\/1m$/];
const HEBEL_MAX = 10;          // Kraken, Privatkunden im EWR
const RUTSCH = 0.0005;         // angenommene Abweichung beim Stop, je Seite
const MINUTE = 60000;

export function trockenClient(env, sp, fetcher = fetch, { uhr = Date.now, ...opt } = {}) {
  const hole = (pfad, daten) => mitGeduld(async () => {
    if (!OEFFENTLICH.some(r => r.test(pfad))) throw new Error(`Pfad nicht erlaubt: ${pfad}`);
    const r = await fetcher(`${KRAKEN_KURSE}/${pfad}${daten ? '?' + new URLSearchParams(daten) : ''}`);
    if (!r.ok) throw new Error(`Kraken HTTP ${r.status} bei ${pfad}`);
    const j = await r.json();
    if (j.result && j.result !== 'success') throw Object.assign(new Error(`Kraken: ${j.error}`), { code: j.error });
    return j;
  }, opt);
  const v3 = (p, d) => hole('derivatives/api/v3/' + p, d);
  const symbol = s => { if (!Object.hasOwn(PF, s)) throw new Error(`${s} gibt es hier nicht`); return PF[s]; };
  const mark = async sym => Number((await v3('tickers/' + sym)).ticker.markPrice);
  const instrument = async sym => (await v3('instruments')).instruments.find(x => x.symbol === sym);
  const bestand = async sym => Number((await sp.lese('sim-pos:' + sym)) || 0);        // + long, - short
  const buche = async (sym, delta) => { const n = Number((await bestand(sym) + delta).toFixed(8)); await sp.schreibe('sim-pos:' + sym, n); };
  const sichere = o => sp.schreibe('sim-order:' + o.orderLinkId, o);
  const richtung = o => (o.side === 'buy' ? 1 : -1);

  /* Marktorder: laeuft das echte Orderbuch hoch oder runter, bis die Menge voll ist. */
  async function fuelle(sym, seite, menge) {
    const b = (await v3('orderbook', { symbol: sym })).orderBook;
    const stufen = (seite === 1 ? b.asks : b.bids).slice().sort((x, y) => seite * (x[0] - y[0]));
    let rest = menge, wert = 0;
    for (const [kurs, da] of stufen) { const n = Math.min(rest, da); wert += n * kurs; rest -= n; if (rest <= 1e-12) break; }
    const voll = menge - Math.max(0, rest);
    if (!(voll > 0)) throw new Error('Orderbuch ist leer');
    return { menge: Number(voll.toFixed(8)), kurs: wert / voll };
  }

  /* Hat der Stop seit der letzten Pruefung ausgeloest? Massgeblich ist wie bei Kraken der
     Mark-Kurs. Die angebrochene Minute, in der der Stop gelegt wurde, zaehlt nicht aus den
     Kerzen (ihr Tief kann aelter sein als der Stop), nur ueber den aktuellen Kurs. */
  async function pruefeStop(o) {
    if (o.orderStatus !== 'Untriggered') return o;
    const seite = richtung(o), jetzt = uhr(), ab = Math.ceil(o.geprueft / MINUTE) * MINUTE;
    const riss = k => (seite === -1 ? k <= o.stop : k >= o.stop);
    let kurs = null;
    if (ab <= jetzt) {
      const k = (await hole(`api/charts/v1/mark/${o.symbol}/1m`, { from: Math.floor(ab / 1000), to: Math.floor(jetzt / 1000) })).candles || [];
      const t = k.filter(x => x.time >= ab).sort((x, y) => x.time - y.time).find(x => riss(Number(seite === -1 ? x.low : x.high)));
      // Sprang der Kurs ueber den Stop, gilt der schlechtere Eroeffnungskurs.
      if (t) kurs = seite === -1 ? Math.min(o.stop, Number(t.open)) : Math.max(o.stop, Number(t.open));
    }
    if (kurs == null) { const m = await mark(o.symbol); if (riss(m)) kurs = m; }
    if (kurs == null) {
      // Die laufende Minute beim naechsten Mal noch einmal ansehen.
      o.geprueft = Math.max(o.geprueft, Math.floor(jetzt / MINUTE) * MINUTE); await sichere(o); return o;
    }
    const pos = await bestand(o.symbol), menge = Math.min(Number(o.qty), Math.max(0, -seite * pos));
    if (!(menge > 0)) { o.orderStatus = 'Cancelled'; await sichere(o); return o; }
    Object.assign(o, { orderStatus: 'Filled', cumExecQty: String(menge), avgPrice: String(kurs * (1 + seite * RUTSCH)) });
    await buche(o.symbol, seite * menge); await sichere(o); return o;
  }
  const finde = async id => { const o = await sp.lese('sim-order:' + id); return o ? pruefeStop(o) : null; };

  async function order(d) {
    const sym = symbol(d.symbol), a = auftrag(d, sym), id = a.cliOrdId, seite = a.side === 'buy' ? 1 : -1, menge = Number(a.size);
    if (await sp.lese('sim-order:' + id)) throw Object.assign(new Error('Kraken: clientOrderIdAlreadyExist'), { code: 'clientOrderIdAlreadyExist' });
    const i = await instrument(sym); if (!i || !i.tradeable) throw new Error('Kraken: marketSuspended');
    const schritte = menge * 10 ** i.contractValueTradePrecision;
    if (!(menge > 0) || Math.abs(schritte - Math.round(schritte)) > 1e-6) throw new Error('Kraken: invalidSize');
    const o = { orderLinkId: id, symbol: sym, side: a.side, qty: a.size, cumExecQty: '0', avgPrice: '', t: uhr(), auftrag: a };
    const pos = await bestand(sym);
    if (a.orderType === 'stp') {
      const stop = Number(a.stopPrice), teile = stop / i.tickSize, m = await mark(sym);
      if (!(stop > 0) || Math.abs(teile - Math.round(teile)) > 1e-6) throw new Error('Kraken: invalidPrice');
      if (-seite * pos <= 0) throw new Error('Kraken: wouldNotReducePosition');
      if (seite === -1 ? m <= stop : m >= stop) throw new Error('Kraken: Stop liegt schon hinter dem Kurs');
      await sichere({ ...o, orderStatus: 'Untriggered', stop, geprueft: uhr() }); return;
    }
    let will = menge;
    if (a.reduceOnly === 'true') { will = Math.min(menge, Math.max(0, -seite * pos)); if (!(will > 0)) throw new Error('Kraken: wouldNotReducePosition'); }
    else if (menge * await mark(sym) / HEBEL_MAX > (Number(env.KAPITAL_USD) || 330)) throw new Error('Kraken: insufficientAvailableFunds');
    const f = await fuelle(sym, seite, will);
    await buche(sym, seite * f.menge);
    await sichere({ ...o, orderStatus: f.menge >= menge * 0.999999 ? 'Filled' : 'PartiallyFilledCanceled', cumExecQty: String(f.menge), avgPrice: String(f.kurs) });
  }

  return async (methode, pfad, d = {}) => {
    switch (pfad) {
      case '/v5/market/tickers': return { list: [{ lastPrice: String(await mark(symbol(d.symbol))) }] };
      case '/v5/market/instruments-info': {
        const i = await instrument(symbol(d.symbol)); if (!i) return { list: [] };
        return { list: [{ lotSizeFilter: { basePrecision: (10 ** -i.contractValueTradePrecision).toFixed(Math.max(0, i.contractValueTradePrecision)), minOrderAmt: '1' },
          priceFilter: { tickSize: String(i.tickSize) }, gebuehr: 0, kostenSeitePct: KRAKEN_KOSTEN_PCT }] };
      }
      case '/v5/account/wallet-balance': {
        const coin = [];
        for (const s of Object.values(PF)) { const p = await bestand(s); if (p) coin.push({ coin: COIN[s], walletBalance: String(Math.max(0, p)), borrowAmount: String(Math.max(0, -p)) }); }
        return { list: [{ totalEquity: String(Number(env.KAPITAL_USD) || 330), coin }] };
      }
      case '/v5/order/realtime': { const o = await finde(d.orderLinkId); return { list: o ? [o] : [] }; }
      case '/v5/order/history': return { list: [] };                     // realtime kennt hier alle Orders
      case '/v5/order/create': await order(d); return {};
      case '/v5/order/amend': {
        const o = await finde(d.orderLinkId); if (!o || o.orderStatus !== 'Untriggered') throw new Error('Kraken: Stop nicht geaendert');
        await sichere({ ...o, stop: Number(d.triggerPrice), geprueft: uhr() }); return {};
      }
      case '/v5/order/cancel': {
        const o = await finde(d.orderLinkId); if (o && o.orderStatus === 'Untriggered') await sichere({ ...o, orderStatus: 'Cancelled' }); return {};
      }
      default: throw new Error(`Pfad nicht erlaubt: ${pfad}`);
    }
  };
}
