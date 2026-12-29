/* Ausfuehrung (24.12.2026) — Stufe F: NUR TESTSERVER.

   Diese Datei kennt keine Live-Adresse von Bybit. Eine echte Order ist damit nicht durch
   eine Einstellung moeglich, sondern nur durch eine Codeaenderung, die Ozan ausdruecklich
   freigegeben hat. Der Test handel.test.mjs prueft das.

   Aufteilung: Die Kurzfrist-Engine (Python) entscheidet, Ozan gibt frei, diese Datei fuehrt
   aus. Sie erfindet weder Einstiege noch Stops.

   Reihenfolge beim Einstieg:
     pruefen -> Order mit fester Kennung -> Ausfuehrung abwarten -> Stop an die Boerse ->
     Stop bestaetigen. Kommt der Stop nicht zustande, wird die Position sofort geschlossen. */
import { mitGeduld, signiere } from './bybit.js';

export const TESTSERVER = Object.freeze({
  testnet: 'https://api-testnet.bybit.com',
  demo: 'https://api-demo.bybit.eu',   // Demo-Modus im Bybit-EU-Konto
});
export const COINS = Object.freeze({ BTC: 'BTCUSDT', ETH: 'ETHUSDT', SOL: 'SOLUSDT' });

/* Vorschlagswerte. Aendern heisst: hier aendern, testen, neu ausrollen. */
export const GRENZEN = Object.freeze({
  risikoPct: 0.5,          // je Trade; Monte-Carlo: 1 % ergab 28 % Rueckgang, 0,5 % rund 15 %
  maxRisikoPct: 1,
  maxOffen: 2,             // BTC/ETH/SOL laufen meist zusammen
  tagesverlustPct: 2,
  wochenverlustPct: 4,
  freigabeMin: 30,         // so lange nach dem Signal ist eine Freigabe gueltig
  maxAbweichungR: 0.25,    // Kurs darf hoechstens so weit weggelaufen sein
  maxHebel: 3,
  mindestUsd: 5,
  kostenSeitePct: 0.30,
});

const GEBUEHR = 0.0025;      // Bybit EU, je Seite

export function basis(env) {
  const b = Object.hasOwn(TESTSERVER, String(env.HANDEL_MODUS)) ? TESTSERVER[env.HANDEL_MODUS] : null;
  if (!b) throw new Error('Handel gesperrt: HANDEL_MODUS muss "testnet" oder "demo" sein');
  return b;
}

/* Dieselbe Kennung fuer denselben Trade — ein zweiter Versuch kann keine zweite Order werden. */
export const kennung = (s, art) => `kf-${s.coin}-${Number(s.einstieg_t).toString(36)}-${s.seite === 1 ? 'L' : 'S'}-${s.nk ? 'Z' : ''}${art}`;   // Z: Nachkauf, eigene Orders

export const abrunden = (menge, schritt) => {
  const st = Number(schritt), d = (String(schritt).split('.')[1] || '').length;
  return Number((Math.floor(menge / st + 1e-9) * st).toFixed(d));
};
const text = (v, schritt) => Number(v).toFixed((String(schritt).split('.')[1] || '').length);

/* Reine Pruefung ohne Netz: Darf dieser Trade raus, und wie gross? Alle Gruende auf einmal. */
export function planen({ signal: s, kurs, kapital, regel, jetzt, zustand, risikoPct, grenzen }) {
  const G = { ...GRENZEN, ...(grenzen || {}) }, z = zustand || {}, nein = [];
  if (!s || !COINS[s.coin]) return { ok: false, gruende: ['Coin nicht erlaubt'] };
  if (s.seite !== 1 && s.seite !== -1) nein.push('Richtung fehlt');
  if (z.notaus) nein.push('Not-Aus ist aktiv');
  if (z.abweichung) nein.push('Bestand und Boerse stimmen nicht ueberein');
  const alter = (jetzt - s.einstieg_t) / 60000;
  if (!(alter >= 0 && alter <= G.freigabeMin)) nein.push(`Signal abgelaufen (${Math.round(alter)} Min.)`);
  const abstand = Math.abs(s.einstieg - s.stop);
  if (!(kurs > 0) || !(kapital > 0) || !(abstand > 0)) return { ok: false, gruende: [...nein, 'Kurs, Kapital oder Stop fehlt'] };
  if (s.seite * (kurs - s.stop) <= 0) nein.push('Kurs ist schon hinter dem Stop');
  if (Math.abs(kurs - s.einstieg) / abstand > G.maxAbweichungR) nein.push('Kurs ist zu weit vom Signal weggelaufen');
  const offen = z.offen || [];
  if (offen.some(o => o.coin === s.coin)) nein.push(`${s.coin} ist schon offen`);
  const haupt = offen.filter(o => !o.nk).length;                // ein Nachkauf gehoert zu seinem Trade
  if (haupt >= G.maxOffen) nein.push(`Schon ${haupt} Positionen offen`);
  if ((z.tagPct || 0) <= -G.tagesverlustPct) nein.push('Tageslimit erreicht');
  if ((z.wochePct || 0) <= -G.wochenverlustPct) nein.push('Wochenlimit erreicht');
  const r = risikoPct == null ? G.risikoPct : Number(risikoPct);
  if (!(r > 0 && r <= G.maxRisikoPct)) nein.push(`Risiko muss zwischen 0 und ${G.maxRisikoPct} % liegen`);
  const stopAnteil = Math.abs(kurs - s.stop) / kurs;
  const kosten = 2 * (regel.kostenSeitePct ?? G.kostenSeitePct) / 100;
  let wert = kapital * r / 100 / (stopAnteil + kosten);
  wert = Math.min(wert, kapital * G.maxHebel);
  const menge = abrunden(wert / kurs, regel.mengenSchritt);
  if (!(menge > 0) || menge * kurs < (regel.mindestUsd || G.mindestUsd)) nein.push('Position waere unter der Mindestgroesse');
  return { ok: nein.length === 0, gruende: nein, symbol: COINS[s.coin], seite: s.seite, menge, wert: menge * kurs,
    risikoPct: r, verlustAmStop: menge * kurs * (stopAnteil + kosten),
    leihen: s.seite === -1 || menge * kurs > kapital };
}

/* Signierter Aufruf. GET signiert den Query-String, POST den Body — genau so, wie gesendet. */
export function client(env, fetcher = fetch, opt) {
  const url = basis(env);
  // Wiederholt wird nur, was Bybit vor der Verarbeitung abgewiesen hat. Eine Order traegt dabei
  // immer dieselbe orderLinkId, kann also auch dann nicht doppelt entstehen.
  return (methode, pfad, daten = {}) => mitGeduld(() => rufe(methode, pfad, daten), opt);
  async function rufe(methode, pfad, daten) {
    const post = methode === 'POST', nutz = post ? JSON.stringify(daten) : new URLSearchParams(daten).toString();
    const ts = String(Date.now());
    const r = await fetcher(url + pfad + (!post && nutz ? '?' + nutz : ''), {
      method: methode, body: post ? nutz : undefined,
      headers: { 'Content-Type': 'application/json', 'X-BAPI-API-KEY': env.TEST_API_KEY, 'X-BAPI-TIMESTAMP': ts, 'X-BAPI-RECV-WINDOW': '5000',
        'X-BAPI-SIGN': await signiere(env.TEST_API_SECRET, ts, env.TEST_API_KEY, '5000', nutz), 'X-BAPI-SIGN-TYPE': '2' },
    });
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} bei ${pfad}`), { http: r.status });
    const j = await r.json();
    if (j.retCode !== 0) throw Object.assign(new Error(`Bybit ${j.retCode}: ${j.retMsg}`), { code: j.retCode });
    return j.result;
  }
}

/* Demo-Modus von Bybit EU (27.12.2026). Zwei Unterschiede zum Testnetz: Es gibt nur USDC-Paare,
   und die Guthaben-Abfrage fehlt dort (404, laut anderen Entwicklern). Dann gilt das Kapital aus
   den Einstellungen, und der Bestand wird aus den Ausfuehrungen gerechnet: Kaeufe minus Verkaeufe
   minus Gebuehr im Coin. Jeder andere Fehler der Guthaben-Abfrage bleibt ein Fehler. */
export function demoClient(env, fetcher = fetch, opt) {
  const api = client(env, fetcher, opt), usdc = d => (d.symbol ? { ...d, symbol: String(d.symbol).replace(/USDT$/, 'USDC') } : d);
  return async (methode, pfad, daten = {}) => {
    try { return await api(methode, pfad, usdc(daten)); }
    catch (e) { if (pfad !== '/v5/account/wallet-balance' || e.http !== 404) throw e; }
    const coin = [];
    for (const c of Object.keys(COINS)) {
      const l = (await api('GET', '/v5/execution/list', { category: 'spot', symbol: c + 'USDC', limit: '100' })).list || [];
      const menge = l.reduce((a, f) => a + (f.side === 'Buy' ? 1 : -1) * Number(f.execQty) - (f.feeCurrency === c ? Number(f.execFee || 0) : 0), 0);
      coin.push({ coin: c, walletBalance: String(Math.max(0, menge)), borrowAmount: '0' });
    }
    return { list: [{ totalEquity: String(Number(env.KAPITAL_USD) || 330), coin }] };
  };
}

export async function regeln(api, symbol) {
  const r = await api('GET', '/v5/market/instruments-info', { category: 'spot', symbol });
  const i = r.list && r.list[0]; if (!i) throw new Error(`${symbol} gibt es hier nicht`);
  return { mengenSchritt: i.lotSizeFilter.basePrecision, preisSchritt: i.priceFilter.tickSize, mindestUsd: Number(i.lotSizeFilter.minOrderAmt || 0),
    gebuehr: i.gebuehr ?? GEBUEHR, kostenSeitePct: i.kostenSeitePct ?? GRENZEN.kostenSeitePct };
}

export async function sucheOrder(api, symbol, orderLinkId) {
  for (const pfad of ['/v5/order/realtime', '/v5/order/history']) {
    const r = await api('GET', pfad, { category: 'spot', symbol, orderLinkId });
    const o = (r.list || []).find(x => x.orderLinkId === orderLinkId); if (o) return o;
  }
  return null;
}

/* Eine Order hoechstens einmal. Die Antwort auf "create" ist nur eine Annahme-Bestaetigung,
   und bei einem Verbindungsfehler ist offen, ob sie ankam — deshalb wird immer nachgesehen,
   nie blind wiederholt. */
export async function einmal(api, order) {
  const da = await sucheOrder(api, order.symbol, order.orderLinkId); if (da) return da;
  let fehler = null;
  try { await api('POST', '/v5/order/create', order); } catch (e) { fehler = e; }
  return { unklar: fehler };
}

export async function warteAuf(api, symbol, id, fertig, { versuche = 8, pause = 500, schlaf = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let o = null;
  for (let i = 0; i < versuche; i++) {
    o = await sucheOrder(api, symbol, id).catch(() => o);
    if (o && fertig(o)) return o;
    await schlaf(pause);
  }
  return o;
}
const ENDE = new Set(['Filled', 'PartiallyFilledCanceled', 'Cancelled', 'Rejected', 'Deactivated']);

/* Beim Spot-Kauf zieht Bybit die Gebuehr vom gekauften Coin ab. Verkaufbar ist nur der Rest. */
export function verfuegbar(o, coin, seite, schritt) {
  const voll = Number(o.cumExecQty || 0);
  const detail = o.cumFeeDetail && Number(o.cumFeeDetail[coin]);
  const gebuehr = seite === 1 ? (detail || (o.feeCurrency === coin ? Number(o.cumExecFee || 0) : 0)) : 0;
  return abrunden(voll - gebuehr, schritt);
}

/* Rueckkauf eines Shorts: die Gebuehr geht vom gekauften Coin ab. Ohne Aufschlag bliebe ein
   Rest geliehen und wuerde weiter Zinsen kosten. */
export const rueckMenge = (seite, menge, schritt, gebuehr = GEBUEHR) => {
  if (seite === 1) return menge;
  const st = Number(schritt), d = (String(schritt).split('.')[1] || '').length;
  return Number((Math.ceil(menge / (1 - gebuehr) / st - 1e-9) * st).toFixed(d));
};

const stopOrder = (p, menge, stop, regel, id, leihen) => ({
  category: 'spot', symbol: p.symbol, side: p.seite === 1 ? 'Sell' : 'Buy', orderType: 'Market', marketUnit: 'baseCoin',
  qty: text(rueckMenge(p.seite, menge, regel.mengenSchritt, regel.gebuehr), regel.mengenSchritt), triggerPrice: text(stop, regel.preisSchritt), orderFilter: 'StopOrder',
  isLeverage: leihen ? 1 : 0, orderLinkId: id });

/* Schliessen darf nicht an einer abgelehnten Order haengen bleiben: jeder Versuch hat eine
   eigene Nummer, und ein neuer beginnt erst, wenn der vorige sicher beendet ist. */
async function schliesse(api, pos, regel, art, opt) {
  let rest = rueckMenge(pos.seite, pos.menge, regel.mengenSchritt, regel.gebuehr), o = null;
  for (let i = 0; i < 5 && rest > 0; i++) {
    const id = kennung(pos, art + i);
    await einmal(api, { category: 'spot', symbol: pos.symbol, side: pos.seite === 1 ? 'Sell' : 'Buy', orderType: 'Market',
      marketUnit: 'baseCoin', qty: text(rest, regel.mengenSchritt), isLeverage: pos.leihen ? 1 : 0, orderLinkId: id });
    const n = await warteAuf(api, pos.symbol, id, x => ENDE.has(x.orderStatus), opt);
    if (n && !ENDE.has(n.orderStatus)) return { zu: false, order: n };   // laeuft noch: nichts doppelt senden
    if (n) { o = n; rest = abrunden(rest - Number(n.cumExecQty || 0), regel.mengenSchritt); }
  }
  return { zu: rest <= 0, order: o };
}

/* Einstieg nach Freigabe. Ergebnis: {status, position?, protokoll}. */
export async function einsteigen(api, signal, plan, regel, opt = {}) {
  const log = [], sag = (was, mehr) => log.push({ t: new Date().toISOString(), was, ...mehr });
  if (!plan.ok) { sag('abgelehnt', { gruende: plan.gruende }); return { status: 'abgelehnt', protokoll: log }; }
  const id = kennung(signal, 'E');
  const e = await einmal(api, { category: 'spot', symbol: plan.symbol, side: plan.seite === 1 ? 'Buy' : 'Sell', orderType: 'Market',
    marketUnit: 'baseCoin', qty: text(plan.menge, regel.mengenSchritt), isLeverage: plan.leihen ? 1 : 0, orderLinkId: id });
  sag(e.orderLinkId ? 'Order gab es schon' : 'Order gesendet', { id, unklar: e.unklar ? e.unklar.message : undefined });
  const o = await warteAuf(api, plan.symbol, id, x => ENDE.has(x.orderStatus), opt);
  if (!o) { sag('Order nicht auffindbar'); return { status: e.unklar ? 'nicht_ausgefuehrt' : 'unklar', protokoll: log }; }
  const menge = verfuegbar(o, signal.coin, plan.seite, regel.mengenSchritt);
  if (!(menge > 0)) { sag('nicht ausgefuehrt', { orderStatus: o.orderStatus }); return { status: ENDE.has(o.orderStatus) ? 'nicht_ausgefuehrt' : 'unklar', protokoll: log }; }
  const pos = { coin: signal.coin, symbol: plan.symbol, seite: plan.seite, einstieg_t: signal.einstieg_t, einstieg: Number(o.avgPrice),
    menge, stop: signal.stop, stopNr: 0, leihen: plan.leihen, risikoPct: plan.risikoPct, ...(signal.nk ? { nk: true } : {}) };
  sag('ausgefuehrt', { menge, kurs: pos.einstieg });
  for (let i = 0; i < 2; i++) {
    const sid = kennung(signal, 'S' + i);
    const s = await einmal(api, stopOrder(plan, menge, signal.stop, regel, sid, plan.leihen));
    const da = await warteAuf(api, plan.symbol, sid, x => ['Untriggered', 'Triggered', 'New', 'Filled', 'Rejected', 'Deactivated'].includes(x.orderStatus), opt);
    if (da && !['Rejected', 'Deactivated'].includes(da.orderStatus)) { pos.stopId = sid; pos.stopNr = i; sag('Stop liegt an der Boerse', { stop: signal.stop }); return { status: 'offen', position: pos, protokoll: log }; }
    sag('Stop nicht bestaetigt', { versuch: i + 1, fehler: s.unklar ? s.unklar.message : undefined });
  }
  const c = await schliesse(api, pos, regel, 'N', opt);
  sag(c.zu ? 'ohne Stop geschlossen' : 'ACHTUNG: ohne Stop und nicht geschlossen');
  return { status: c.zu ? 'notgeschlossen' : 'gefahr', position: c.zu ? undefined : pos, protokoll: log };
}

/* Laufende Position an die Engine angleichen. Der Stop wandert nur in Gewinnrichtung. */
export async function verwalten(api, pos, soll, regel, jetzt, opt = {}) {
  const st = await sucheOrder(api, pos.symbol, pos.stopId);
  if (st && st.orderStatus === 'Filled') return { status: 'geschlossen', grund: 'stop', kurs: Number(st.avgPrice) };
  if (!st || ['Cancelled', 'Rejected', 'Deactivated'].includes(st.orderStatus)) {
    const c = await schliesse(api, pos, regel, 'V', opt);
    return { status: c.zu ? 'geschlossen' : 'gefahr', grund: 'stop fehlte', kurs: c.order ? Number(c.order.avgPrice) : null };
  }
  const raus = soll.notaus ? 'notaus' : soll.beendet ? 'engine' : jetzt >= pos.einstieg_t + 96 * 3600e3 ? 'zeit' : null;
  if (raus) {
    // Erst den Stop weg, dann schliessen: sonst koennte beides ausgefuehrt werden.
    try { await api('POST', '/v5/order/cancel', { category: 'spot', symbol: pos.symbol, orderLinkId: pos.stopId, orderFilter: 'StopOrder' }); } catch (e) { /* unten geprueft */ }
    const n = await warteAuf(api, pos.symbol, pos.stopId, x => ENDE.has(x.orderStatus), opt);
    if (n && n.orderStatus === 'Filled') return { status: 'geschlossen', grund: 'stop', kurs: Number(n.avgPrice) };
    if (!n || !ENDE.has(n.orderStatus)) return { status: 'offen', position: pos, hinweis: 'Stop liess sich nicht loeschen, naechster Versuch folgt' };
    const c = await schliesse(api, pos, regel, 'A', opt);
    return { status: c.zu ? 'geschlossen' : 'gefahr', grund: raus, kurs: c.order ? Number(c.order.avgPrice) : null };
  }
  if (soll.stop > 0 && pos.seite * (soll.stop - pos.stop) > 0) {
    const neu = text(soll.stop, regel.preisSchritt);
    if (Number(neu) !== Number(text(pos.stop, regel.preisSchritt))) {
      await api('POST', '/v5/order/amend', { category: 'spot', symbol: pos.symbol, orderLinkId: pos.stopId, triggerPrice: neu });
      return { status: 'offen', position: { ...pos, stop: Number(neu) }, hinweis: 'Stop nachgezogen' };
    }
  }
  return { status: 'offen', position: pos };
}

/* Haelt die Boerse, was wir glauben? Fehlt Bestand, gibt es keine neuen Orders. */
export function abgleich(positionen, coins) {
  const fehler = [];
  const soll = new Map();                                       // Trade und Nachkauf zusammen
  for (const p of positionen) { const k = `${p.coin}:${p.seite}`, q = soll.get(k) || { coin: p.coin, seite: p.seite, menge: 0 }; q.menge += p.menge; soll.set(k, q); }
  for (const p of soll.values()) {
    const c = (coins || []).find(x => x.coin === p.coin) || {};
    const ist = p.seite === 1 ? Number(c.walletBalance || 0) : Number(c.borrowAmount || 0);
    if (ist < p.menge * 0.99) fehler.push(`${p.coin}: erwartet ${Number(p.menge.toFixed(8))}, an der Boerse ${ist}`);
  }
  return { ok: fehler.length === 0, fehler };
}
