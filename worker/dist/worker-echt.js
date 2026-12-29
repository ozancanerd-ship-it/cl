/* trading-kraken-echt Worker — ECHTES GELD, gesperrt bis ECHTGELD=JA.
   Erzeugt aus worker/src (Pruefsumme 2d54891d95a4cd30). Nicht hier aendern. */
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

async function signiere(secret, ts, key, recv, payload) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(ts + key + recv + payload)));
}

/* Cloudflare-Adressen teilen sich viele Nutzer. Bybit weist deshalb einzelne Aufrufe ab, obwohl
   mit dem Schluessel alles stimmt (gesehen 26.12.2026: 10009 "IP has been banned" bei einem von
   sechs gleichzeitigen Aufrufen). Eine solche Abweisung kommt vor der Verarbeitung und darf
   nach kurzer Pause wiederholt werden. Andere Fehler werden NIE wiederholt. */
const VORUEBERGEHEND = new Set([10006, 10009, 10018, 'apiLimitExceeded']);
async function mitGeduld(tun, { versuche = 4, schlaf = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  for (let i = 1; ; i++) {
    try { return await tun(); } catch (e) {
      if (i >= versuche || !VORUEBERGEHEND.has(e.code)) throw e;
      await schlaf(250 * 2 ** (i - 1) + Math.random() * 150);
    }
  }
}


/* Ausfuehrung (24.12.2026) — Stufe F: NUR TESTSERVER.

   Diese Datei kennt keine Live-Adresse von Bybit. Eine echte Order ist damit nicht durch
   eine Einstellung moeglich, sondern nur durch eine Codeaenderung, die Ozan ausdruecklich
   freigegeben hat. Der Test handel.test.mjs prueft das.

   Aufteilung: Die Kurzfrist-Engine (Python) entscheidet, Ozan gibt frei, diese Datei fuehrt
   aus. Sie erfindet weder Einstiege noch Stops.

   Reihenfolge beim Einstieg:
     pruefen -> Order mit fester Kennung -> Ausfuehrung abwarten -> Stop an die Boerse ->
     Stop bestaetigen. Kommt der Stop nicht zustande, wird die Position sofort geschlossen. */

const TESTSERVER = Object.freeze({
  testnet: 'https://api-testnet.bybit.com',
  demo: 'https://api-demo.bybit.eu',   // Demo-Modus im Bybit-EU-Konto
});
const COINS = Object.freeze({ BTC: 'BTCUSDT', ETH: 'ETHUSDT', SOL: 'SOLUSDT' });

/* Vorschlagswerte. Aendern heisst: hier aendern, testen, neu ausrollen. */
const GRENZEN = Object.freeze({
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

function basis(env) {
  const b = Object.hasOwn(TESTSERVER, String(env.HANDEL_MODUS)) ? TESTSERVER[env.HANDEL_MODUS] : null;
  if (!b) throw new Error('Handel gesperrt: HANDEL_MODUS muss "testnet" oder "demo" sein');
  return b;
}

/* Dieselbe Kennung fuer denselben Trade — ein zweiter Versuch kann keine zweite Order werden. */
const kennung = (s, art) => `kf-${s.coin}-${Number(s.einstieg_t).toString(36)}-${s.seite === 1 ? 'L' : 'S'}-${s.nk ? 'Z' : ''}${art}`;   // Z: Nachkauf, eigene Orders

const abrunden = (menge, schritt) => {
  const st = Number(schritt), d = (String(schritt).split('.')[1] || '').length;
  return Number((Math.floor(menge / st + 1e-9) * st).toFixed(d));
};
const text = (v, schritt) => Number(v).toFixed((String(schritt).split('.')[1] || '').length);

/* Reine Pruefung ohne Netz: Darf dieser Trade raus, und wie gross? Alle Gruende auf einmal. */
function planen({ signal: s, kurs, kapital, regel, jetzt, zustand, risikoPct, grenzen }) {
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
function client(env, fetcher = fetch, opt) {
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
function demoClient(env, fetcher = fetch, opt) {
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

async function regeln(api, symbol) {
  const r = await api('GET', '/v5/market/instruments-info', { category: 'spot', symbol });
  const i = r.list && r.list[0]; if (!i) throw new Error(`${symbol} gibt es hier nicht`);
  return { mengenSchritt: i.lotSizeFilter.basePrecision, preisSchritt: i.priceFilter.tickSize, mindestUsd: Number(i.lotSizeFilter.minOrderAmt || 0),
    gebuehr: i.gebuehr ?? GEBUEHR, kostenSeitePct: i.kostenSeitePct ?? GRENZEN.kostenSeitePct };
}

async function sucheOrder(api, symbol, orderLinkId) {
  for (const pfad of ['/v5/order/realtime', '/v5/order/history']) {
    const r = await api('GET', pfad, { category: 'spot', symbol, orderLinkId });
    const o = (r.list || []).find(x => x.orderLinkId === orderLinkId); if (o) return o;
  }
  return null;
}

/* Eine Order hoechstens einmal. Die Antwort auf "create" ist nur eine Annahme-Bestaetigung,
   und bei einem Verbindungsfehler ist offen, ob sie ankam — deshalb wird immer nachgesehen,
   nie blind wiederholt. */
async function einmal(api, order) {
  const da = await sucheOrder(api, order.symbol, order.orderLinkId); if (da) return da;
  let fehler = null;
  try { await api('POST', '/v5/order/create', order); } catch (e) { fehler = e; }
  return { unklar: fehler };
}

async function warteAuf(api, symbol, id, fertig, { versuche = 8, pause = 500, schlaf = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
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
function verfuegbar(o, coin, seite, schritt) {
  const voll = Number(o.cumExecQty || 0);
  const detail = o.cumFeeDetail && Number(o.cumFeeDetail[coin]);
  const gebuehr = seite === 1 ? (detail || (o.feeCurrency === coin ? Number(o.cumExecFee || 0) : 0)) : 0;
  return abrunden(voll - gebuehr, schritt);
}

/* Rueckkauf eines Shorts: die Gebuehr geht vom gekauften Coin ab. Ohne Aufschlag bliebe ein
   Rest geliehen und wuerde weiter Zinsen kosten. */
const rueckMenge = (seite, menge, schritt, gebuehr = GEBUEHR) => {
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
async function einsteigen(api, signal, plan, regel, opt = {}) {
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
async function verwalten(api, pos, soll, regel, jetzt, opt = {}) {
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
function abgleich(positionen, coins) {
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

/* Kraken-Futures-Demo (26.12.2026) — Uebersetzer zwischen handel.js und Krakens Schnittstelle.

   handel.js kennt nur Aufrufe in Bybit-Form. Diese Datei nimmt genau diese Aufrufe an und
   uebersetzt sie. So gilt dieselbe gepruefte Ablauflogik (eine Order je Kennung, Stop sofort an
   die Boerse, Abgleich) fuer beide Boersen. Es gibt nur die Demo-Adresse, keine Live-Adresse.

   Quelle: docs.kraken.com/openapi/futures-rest.yaml und /exchange/guides/futures/rest.md.
   Noch NICHT gegen die echte Demo gelaufen: Aus der Arbeitsumgebung antwortet sie mit 403. */

const KRAKEN_DEMO = 'https://demo-futures.kraken.com';
const PF = Object.freeze({ BTCUSDT: 'PF_XBTUSD', ETHUSDT: 'PF_ETHUSD', SOLUSDT: 'PF_SOLUSD' });
const COIN = Object.freeze({ PF_XBTUSD: 'BTC', PF_ETHUSD: 'ETH', PF_SOLUSD: 'SOL' });
/* Taker 0,05 % + 0,05 % angenommene Slippage je Seite, wie in der Studie V5. */
const KRAKEN_KOSTEN_PCT = 0.10;

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const ausB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/* Authent = base64(HMAC-SHA512(base64-dekodiertes Secret, SHA256(Parameter + Pfad ohne /derivatives))).
   Die Nonce ist freiwillig; ohne sie koennen sich gleichzeitige Aufrufe nicht gegenseitig sperren. */
async function authent(secret, parameter, pfad) {
  const text = new TextEncoder().encode(parameter + pfad);
  const k = await crypto.subtle.importKey('raw', ausB64(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', k, await crypto.subtle.digest('SHA-256', text)));
}

/* Die Order, wie Kraken sie bekommt. Demo und Trockenlauf bauen sie hier gemeinsam.
   Alles ausser dem Einstieg darf nur verkleinern: So kann ein Ausstieg nie eine Gegenposition eroeffnen. */
/* Einstieg oder Nachkauf (Z). Alles andere darf eine Position nur verkleinern. */
const istEinstieg = id => /-Z?E$/.test(String(id));
const auftrag = (d, sym) => ({ orderType: d.orderFilter === 'StopOrder' ? 'stp' : 'mkt', symbol: sym, side: d.side.toLowerCase(), size: d.qty, cliOrdId: d.orderLinkId,
  ...(d.orderFilter === 'StopOrder' ? { stopPrice: d.triggerPrice, triggerSignal: 'mark' } : {}), reduceOnly: istEinstieg(d.orderLinkId) ? 'false' : 'true' });

/* ``ziel`` nennt Boerse und Schluessel. Ohne Angabe immer die Demo; das echte Ziel kennt nur echt.js. */
function krakenClient(env, fetcher = fetch, opt, ziel = { url: KRAKEN_DEMO, key: env.TEST_API_KEY, secret: env.TEST_API_SECRET }) {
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

/* Trockenlauf Kraken-Futures (27.12.2026) — der ganze Ablauf mit echten Kursen, OHNE Order.

   Kraken bietet aus Deutschland keine Uebungsboerse. Deshalb spielt diese Datei die Boerse:
   Sie nimmt dieselben Aufrufe an wie kraken.js, baut dieselbe Order (auftrag()), sendet sie aber
   nicht. Ausgefuehrt wird gegen das echte Orderbuch von PF_XBTUSD, PF_ETHUSD, PF_SOLUSD.

   Es gibt hier keinen Schluessel und keine Signatur. hole() kann nur oeffentliche GET-Abfragen
   aus einer festen Liste. Damit kann aus dieser Datei keine Order entstehen.

   Was der Trockenlauf NICHT zeigt: ob Kraken die Order dieses Kontos annimmt. */

const KRAKEN_KURSE = 'https://futures.kraken.com';
const OEFFENTLICH = [/^derivatives\/api\/v3\/(tickers\/PF_\w+|instruments|orderbook)$/, /^api\/charts\/v1\/mark\/PF_\w+\/1m$/];
const HEBEL_MAX = 10;          // Kraken, Privatkunden im EWR
const RUTSCH = 0.0005;         // angenommene Abweichung beim Stop, je Seite
const MINUTE = 60000;

function trockenClient(env, sp, fetcher = fetch, { uhr = Date.now, ...opt } = {}) {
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
function aboOk(a) {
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
async function verschluessle(text, keys, fest) {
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
async function schluesselpaar(sp) {
  let s = await sp.lese('push-schluessel');
  if (!s) {
    const p = await crypto.subtle.generateKey(SIG, true, ['sign', 'verify']);
    await sp.neu('push-schluessel', { privat: await crypto.subtle.exportKey('jwk', p.privateKey), oeffentlich: pushZuB64(await crypto.subtle.exportKey('raw', p.publicKey)) });
    s = await sp.lese('push-schluessel');       // liefen zwei Anfragen gleichzeitig, gilt das zuerst gespeicherte
  }
  return s;
}

async function ausweis(s, endpoint, jetzt) {
  const teil = o => pushZuB64(pushText.encode(JSON.stringify(o))), roh = `${teil({ typ: 'JWT', alg: 'ES256' })}.${teil({ aud: new URL(endpoint).origin, exp: Math.floor(jetzt / 1000) + 12 * 3600, sub: ABSENDER })}`;
  const k = await crypto.subtle.importKey('jwk', s.privat, SIG, false, ['sign']);
  return `vapid t=${roh}.${pushZuB64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, pushText.encode(roh)))}, k=${s.oeffentlich}`;
}

const aboId = async a => 'push-abo:' + pushZuB64(await crypto.subtle.digest('SHA-256', pushText.encode(a.endpoint))).slice(0, 24);

/* An alle Geraete. Abgemeldete (404/410) fliegen raus. */
async function sende(sp, d, { fetcher, jetzt }) {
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

async function anmelden(sp, abo, abh) {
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
async function meldeSignale(sp, { fetcher, jetzt }) {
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

/* Testnetz-Worker (25.12.2026) — fuehrt freigegebene Test-Trades aus. EIGENER Worker, getrennt
   vom Lese-Worker: eigener Schluessel, eigenes Token. Kennt nur Testserver (handel.js).

   Die App schickt nur, WELCHES Signal freigegeben wird. Kurse, Stop und Richtung holt der
   Worker selbst aus der veroeffentlichten Paper-Datei — eine manipulierte Anfrage kann
   also keinen anderen Trade ausloesen als den, den die Engine gemeldet hat.

   Secrets: TEST_API_KEY, TEST_API_SECRET, HANDEL_TOKEN. Variablen: HANDEL_MODUS
   (testnet|demo|kraken-demo|kraken-trocken), KAPITAL_USD. Bindung: DB (D1). Zeitplan: jede Minute. */

/* Kerzenende von der Seite; Sofort-Signal direkt aus dem Repo, weil es dort Minuten frueher steht. */
const PAPER = ['https://ozancanerd-ship-it.github.io/cl/kurzfrist_paper_v3.json', 'https://raw.githubusercontent.com/ozancanerd-ship-it/cl/main/data/repository_real/live/kurzfrist_paper_v8.json'];
const APP = 'https://ozancanerd-ship-it.github.io';
const TAG = 864e5;
const ECHTE_KURSE = new Set(['demo', 'kraken-trocken', 'kraken-echt']);
/* Welche Testboerse? HANDEL_MODUS: testnet (Bybit) | demo (Bybit EU) | kraken-demo.
   kraken-trocken braucht keinen Schluessel: echte Kurse, simulierte Ausfuehrung (trocken.js). */
const boerse = (env, sp, fetcher) => env.HANDEL_MODUS === 'kraken-trocken' ? trockenClient(env, sp, fetcher) : env.HANDEL_MODUS === 'kraken-demo' ? krakenClient(env, fetcher) : env.HANDEL_MODUS === 'demo' ? demoClient(env, fetcher) : client(env, fetcher);

/* Probe-Trade: prueft den ganzen Weg (Kauf, Stop, Stop nachziehen, Verkauf), ohne auf ein Signal
   zu warten. Nur auf Testservern, sehr klein, endet von selbst. Sagt nichts ueber die Strategie. */
const PROBE = Object.freeze({ risikoPct: 0.1, stopPct: 1, engerPct: 0.5, engerNachMs: 2 * 60000, dauerMs: 5 * 60000 });

/* D1 statt KV: KV liefert bis zu einer Minute alte Werte, ein Not-Aus muss aber sofort gelten.
   Jede Position hat ihre eigene Zeile, damit Freigabe und Zeitplan sich nicht ueberschreiben. */
function speicher(db) {
  let da = null;
  const bereit = () => (da ||= db.prepare('CREATE TABLE IF NOT EXISTS eintraege (k TEXT PRIMARY KEY, v TEXT NOT NULL)').run());
  return {
    async lese(k) { await bereit(); const r = await db.prepare('SELECT v FROM eintraege WHERE k = ?').bind(k).first(); return r ? JSON.parse(r.v) : null; },
    async schreibe(k, v) { await bereit(); await db.prepare('INSERT INTO eintraege (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2').bind(k, JSON.stringify(v)).run(); },
    async neu(k, v) { await bereit(); const r = await db.prepare('INSERT OR IGNORE INTO eintraege (k, v) VALUES (?1, ?2)').bind(k, JSON.stringify(v)).run(); return r.meta.changes === 1; },
    async loesche(k) { await bereit(); await db.prepare('DELETE FROM eintraege WHERE k = ?').bind(k).run(); },
    async liste(p) { await bereit(); const r = await db.prepare('SELECT v FROM eintraege WHERE k >= ?1 AND k < ?2 ORDER BY k').bind(p, p + '~').all(); return r.results.map(x => JSON.parse(x.v)); },
  };
}

/* Nachkauf im Gewinn (V11/V12): bei +1 R dieselbe Menge noch einmal, Stop fuer beide am ersten Einstieg.
   Nur im Trockenlauf und nur, wenn Ozan ihn bei DIESER Freigabe erlaubt hat. Zu weit weggelaufen
   (mehr als 1,25 R) heisst: kein Nachkauf, der Verlust am Stop waere groesser als zugesagt. */
const NACHKAUF = Object.freeze({ modus: 'kraken-trocken', abR: 1, bisR: 1.25 });
const nachkaufFrei = env => env.HANDEL_MODUS === NACHKAUF.modus;

const schluessel = s => `${s.coin}:${s.einstieg_t}:${s.seite}`;
const kursVon = async (api, symbol) => { const r = await api('GET', '/v5/market/tickers', { category: 'spot', symbol }); return Number(r.list && r.list[0] && r.list[0].lastPrice); };
const wallet = async api => { const r = await api('GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' }); return (r.list && r.list[0]) || {}; };

async function paper(fetcher) {
  // Fehlt eine der beiden Dateien, gilt der ganze Abruf als fehlgeschlagen: Sonst saehe eine offene
  // Position ohne ihre Quelle so aus, als gaebe es fuer sie nichts mehr zu tun.
  const l = await Promise.all(PAPER.map(async u => { const r = await fetcher(u + '?t=' + Date.now()); if (!r.ok) throw new Error(`Paper-Daten HTTP ${r.status}`); return r.json(); }));
  const m = new Map(); for (const d of l) for (const o of d.offen || []) if (!m.has(schluessel(o))) m.set(schluessel(o), o);
  return { offen: [...m.values()], trades: l.flatMap(d => d.trades || []) };
}

/* Ein frisches Sofort-Signal steht zuerst in seiner eigenen Datei. Die Sammeldatei oben kann bei
   GitHub bis zu fuenf Minuten alt sein. */
async function einzeln(fetcher, key) {
  const t = key.split(':')[1]; if (!/^\d{13}$/.test(t || '')) return null;
  const r = await fetcher(PAPER[1].replace('kurzfrist_paper_v8.json', `signale/${t}.json`)); if (!r.ok) return null;
  return ((await r.json()).offen || []).find(o => schluessel(o) === key) || null;
}

async function zustand(sp, jetzt) {
  const [notaus, sperre, offen, fertig] = await Promise.all([sp.lese('notaus'), sp.lese('abweichung'), sp.liste('pos:'), sp.liste('zu:')]);
  const summe = ab => fertig.filter(t => !t.probe && t.zuT >= jetzt - ab).reduce((a, t) => a + (t.pct || 0), 0);
  return { notaus: !!(notaus && notaus.an), abweichung: !!(sperre && sperre.an), grund: sperre && sperre.an ? sperre.fehler : [], offen, fertig, tagPct: summe(TAG), wochePct: summe(7 * TAG) };
}

async function freigeben(env, body, { sp, api, fetcher, jetzt = Date.now(), opt }) {
  if (body.nachkauf && !nachkaufFrei(env)) return { ok: false, gruende: ['Nachkauf geht nur im Probelauf'] };
  const key = String(body.key), s0 = await einzeln(fetcher, key).catch(() => null) || ((await paper(fetcher)).offen || []).find(o => schluessel(o) === key);
  if (!s0) return { ok: false, gruende: ['Dieses Signal gibt es nicht (mehr)'] };
  if (!COINS[s0.coin]) return { ok: false, gruende: ['Coin nicht erlaubt'] };
  const symbol = COINS[s0.coin], [kurs, regel, w] = await Promise.all([kursVon(api, symbol), regeln(api, symbol), wallet(api)]);
  // Im Testnetz stehen Fantasiekurse. Dort werden die Marken im Verhaeltnis uebertragen;
  // Demo und Trockenlauf haben echte Kurse, da bleibt alles wie gemeldet.
  const faktor = !ECHTE_KURSE.has(env.HANDEL_MODUS) ? kurs / s0.einstieg : 1;
  const s = { coin: s0.coin, seite: s0.seite, einstieg_t: s0.einstieg_t, einstieg: s0.einstieg * faktor, stop: s0.stop * faktor };
  return ausfuehren(env, s, { kurs, regel, w, faktor, risikoPct: body.risikoPct, mehr: body.nachkauf === true ? { nachkauf: 'erlaubt', marke: { einstieg: s.einstieg, stop: s.stop } } : undefined }, { sp, api, jetzt, opt });
}

async function probe(env, body, { sp, api, jetzt = Date.now(), opt, probeUsd }) {
  const coin = String(body.coin), seite = body.seite === -1 ? -1 : 1;
  if (!Object.hasOwn(COINS, coin)) return { ok: false, gruende: ['Coin nicht erlaubt'] };
  const [kurs, regel, w] = await Promise.all([kursVon(api, COINS[coin]), regeln(api, COINS[coin]), wallet(api)]);
  const s = { coin, seite, einstieg_t: jetzt, einstieg: kurs, stop: kurs * (1 - seite * PROBE.stopPct / 100) };
  return ausfuehren(env, s, { kurs, regel, w, faktor: 1, risikoPct: probeUsd ? probeUsd * (PROBE.stopPct + 2 * regel.kostenSeitePct) / Math.min(Number(w.totalEquity) || 0, Number(env.KAPITAL_USD) || 330) : PROBE.risikoPct, mehr: { probe: true } }, { sp, api, jetzt, opt });
}

async function ausfuehren(env, s, { kurs, regel, w, faktor, risikoPct, mehr }, { sp, api, jetzt, opt }) {
  const key = schluessel(s), symbol = COINS[s.coin];
  const kapital = Math.min(Number(w.totalEquity) || 0, Number(env.KAPITAL_USD) || 330);
  const plan = planen({ signal: s, kurs, kapital, regel, jetzt, zustand: await zustand(sp, jetzt), risikoPct,
    grenzen: mehr && mehr.nachkauf ? { maxHebel: GRENZEN.maxHebel / 2 } : undefined });   // Platz fuer die zweite Haelfte
  if (!plan.ok) return { ok: false, gruende: plan.gruende };
  // Vormerken, bevor etwas gesendet wird: Bricht der Worker mitten im Einstieg ab, findet der
  // Zeitplan den Trade und raeumt auf. Ein zweiter Klick scheitert hier.
  const k = 'pos:' + key;
  if (!await sp.neu(k, { ...s, ...mehr, symbol, key, faktor, regel, kapital, status: 'beginnt', seit: jetzt })) return { ok: false, gruende: ['Schon freigegeben'] };
  return eintragen(k, s, await einsteigen(api, s, plan, regel, opt), { ...mehr, key, faktor, regel, kapital }, { sp, jetzt });
}

async function eintragen(k, s, e, mehr, { sp, jetzt }) {
  await sp.schreibe('log:' + jetzt + ':' + s.coin + (s.nk ? ':Z' : ''), { key: mehr.key, status: e.status, protokoll: e.protokoll });
  if (e.position) await sp.schreibe(k, { ...e.position, ...mehr, status: e.status });
  else if (e.status === 'unklar') await sp.schreibe('abweichung', { an: true, fehler: [`${s.coin}: Einstieg ungeklaert`] });
  else await sp.loesche(k);
  if (e.status === 'gefahr') await sp.schreibe('abweichung', { an: true, fehler: [`${s.coin}: Position ohne bestaetigten Stop`] });
  return { ok: e.status === 'offen', status: e.status, protokoll: e.protokoll };
}

async function nachkaufen(env, pos, z, { sp, api, jetzt, opt }) {
  if (pos.nachkauf !== 'erlaubt' || !nachkaufFrei(env) || z.notaus || z.abweichung || z.tagPct <= -GRENZEN.tagesverlustPct || z.wochePct <= -GRENZEN.wochenverlustPct) return null;
  const m = pos.marke, einheit = Math.abs(m.einstieg - m.stop), kurs = await kursVon(api, pos.symbol), r = pos.seite * (kurs - m.einstieg) / einheit;
  if (!(r >= NACHKAUF.abR)) return null;
  const k = 'pos:' + pos.key, merke = async (nachkauf, mehr) => { const p = await sp.lese(k); if (p) await sp.schreibe(k, { ...p, ...mehr, nachkauf }); };
  if (r > NACHKAUF.bisR) { await merke('verpasst'); return null; }
  // Zuerst den ersten Teil absichern, dann nachkaufen. Umgekehrt laege kurz das doppelte Risiko offen.
  const v = await verwalten(api, pos, { stop: m.einstieg }, pos.regel, jetzt, opt);
  if (v.status !== 'offen') return null;                          // Stop gerade ausgeloest, die naechste Runde bucht ihn
  // Vor dem Senden vermerken: Es gibt hoechstens einen Versuch, auch nach einem Abbruch.
  await merke('versucht', { stop: v.position.stop });
  const s = { coin: pos.coin, seite: pos.seite, einstieg_t: pos.einstieg_t, einstieg: kurs, stop: m.einstieg, nk: true };
  const plan = { ok: true, symbol: pos.symbol, seite: pos.seite, menge: pos.menge, leihen: pos.leihen, risikoPct: 0 };
  const mehr = { key: pos.key + ':Z', basisKey: pos.key, faktor: pos.faktor, regel: pos.regel, kapital: pos.kapital, nk: true };
  if (!await sp.neu('pos:' + mehr.key, { ...s, ...mehr, symbol: pos.symbol, plan, status: 'beginnt', seit: jetzt })) return null;
  return eintragen('pos:' + mehr.key, s, await einsteigen(api, s, plan, pos.regel, opt), mehr, { sp, jetzt });
}

/* Abbruch mitten im Nachkauf. Kam die Order an, wird der Stop nachgeholt; kam sie nicht an, wird sie
   nicht mehr gesendet. */
async function nachkaufRetten(pos, { sp, api, jetzt, opt }) {
  const k = 'pos:' + pos.key, s = { coin: pos.coin, seite: pos.seite, einstieg_t: pos.einstieg_t, einstieg: pos.einstieg, stop: pos.stop, nk: true };
  if (!await sucheOrder(api, pos.symbol, kennung(s, 'E'))) { await sp.loesche(k); return { status: 'nicht_ausgefuehrt' }; }
  return eintragen(k, s, await einsteigen(api, s, pos.plan, pos.regel, opt), { key: pos.key, basisKey: pos.basisKey, faktor: pos.faktor, regel: pos.regel, kapital: pos.kapital, nk: true }, { sp, jetzt });
}

/* Jede Minute: Positionen an die Engine angleichen und den Bestand pruefen. */
async function runde(env, { sp, api, fetcher, jetzt = Date.now(), opt }) {
  const z = await zustand(sp, jetzt), fehler = [];
  if (!z.offen.length) return { offen: 0, fehler };
  // Fehlen die Paper-Daten, wird nichts geschlossen: Der Stop liegt an der Boerse.
  const p = z.offen.every(x => x.probe) ? null : await paper(fetcher).catch(e => { fehler.push(e.message); return null; });
  for (const pos of z.offen) {
    const k = 'pos:' + pos.key;
    try {
      if (pos.status === 'beginnt') {
        if (jetzt - pos.seit < 3 * 60000) continue;               // die Freigabe laeuft vielleicht noch
        if (pos.nk) { const n = await nachkaufRetten(pos, { sp, api, jetzt, opt }); if (n.status === 'gefahr' || n.status === 'unklar') fehler.push(`${pos.coin}: Nachkauf ungeklaert`); continue; }
        fehler.push(`${pos.coin}: Einstieg wurde unterbrochen, bitte an der Boerse nachsehen`); continue;
      }
      const sk = pos.basisKey || pos.key, o = p && (p.offen || []).find(x => schluessel(x) === sk), t = p && (p.trades || []).find(x => schluessel(x) === sk);
      const alter = jetzt - pos.einstieg_t;
      const soll = pos.probe ? { beendet: alter >= PROBE.dauerMs, stop: alter >= PROBE.engerNachMs ? pos.einstieg * (1 - pos.seite * PROBE.engerPct / 100) : null }
        : { beendet: !!t, stop: o ? o.stop * pos.faktor : null };
      const v = await verwalten(api, pos, { ...soll, notaus: z.notaus }, pos.regel, jetzt, opt);
      if (v.status === 'geschlossen') {
        const kosten = (pos.regel.kostenSeitePct ?? GRENZEN.kostenSeitePct) / 100 * (1 + (v.kurs || pos.stop) / pos.einstieg);
        const usd = pos.menge * pos.einstieg * (pos.seite * ((v.kurs || pos.stop) - pos.einstieg) / pos.einstieg - kosten);
        await sp.schreibe('zu:' + pos.key, { ...pos, zuT: jetzt, zuKurs: v.kurs, grund: v.grund, usd, pct: usd / pos.kapital * 100 });
        await sp.loesche(k);
      } else {
        if (v.status === 'gefahr') fehler.push(`${pos.coin}: liess sich nicht schliessen (${v.grund})`);
        const neu = { ...(v.position || pos), status: v.status, hinweis: v.hinweis };
        await sp.schreibe(k, neu);
        if (neu.nachkauf === 'erlaubt' && v.status === 'offen' && !soll.beendet) { const n = await nachkaufen(env, neu, z, { sp, api, jetzt, opt }); if (n && (n.status === 'gefahr' || n.status === 'unklar')) fehler.push(`${pos.coin}: Nachkauf ungeklaert`); }
      }
    } catch (e) { fehler.push(`${pos.coin}: ${e.message}`); }
  }
  try { fehler.push(...abgleich((await sp.liste('pos:')).filter(x => x.menge), (await wallet(api)).coin).fehler); }
  catch (e) { fehler.push('Bestand nicht lesbar: ' + e.message); }
  await sp.schreibe('abweichung', { an: fehler.length > 0, fehler, t: jetzt });
  return { offen: z.offen.length, fehler };
}

/* Ein Mensch hat an der Boerse nachgesehen. Loest nur ungeklaerte Eintraege; eine normal
   offene Position bleibt unberuehrt, ihr Stop darf nicht verwaisen. */
async function geklaert(sp, jetzt) {
  const weg = (await sp.liste('pos:')).filter(p => p.status === 'beginnt' || p.status === 'gefahr');
  for (const p of weg) { await sp.schreibe('log:' + jetzt + ':geklaert:' + p.coin, { key: p.key, status: p.status }); await sp.loesche('pos:' + p.key); }
  await sp.schreibe('abweichung', { an: false, fehler: [], t: jetzt });
  return { ok: true, geloest: weg.length };
}

const gleich = (a, b) => { if (typeof a !== 'string' || typeof b !== 'string' || !b || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; };

async function anfrage(req, env, abh = {}) {
  const kopf = { 'Access-Control-Allow-Origin': APP, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' };
  const antwort = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: kopf });
  if (req.method === 'OPTIONS') return new Response(null, { headers: kopf });
  if (!gleich((req.headers.get('Authorization') || '').replace(/^Bearer\s+/, ''), env.HANDEL_TOKEN)) return antwort({ ok: false, gruende: ['nicht berechtigt'] }, 401);
  const pfad = new URL(req.url).pathname, jetzt = Date.now();
  if (abh.antwort) return antwort(abh.antwort);      // vorgeschaltete Sperre von echt.js, erst nach der Token-Pruefung
  try {
    const sp = abh.sp || speicher(env.DB), fetcher = abh.fetcher || ((...a) => fetch(...a));
    if (req.method === 'GET' && pfad === '/stand') { const z = await zustand(sp, jetzt); return antwort({ ok: true, modus: env.HANDEL_MODUS, ...z }); }
    if (req.method === 'GET' && pfad === '/push') return antwort({ ok: true, schluessel: (await schluesselpaar(sp)).oeffentlich, geraete: (await sp.liste('push-abo:')).length });
    if (req.method !== 'POST') return antwort({ ok: false, gruende: ['unbekannter Pfad'] }, 404);
    const body = await req.json().catch(() => ({}));
    // Not-Aus zuerst und ohne Boerse: Er muss auch gehen, wenn sonst nichts geht.
    if (pfad === '/notaus') { await sp.schreibe('notaus', { an: body.an !== false, t: jetzt }); return antwort({ ok: true, an: body.an !== false }); }
    if (pfad === '/geklaert') { if (body.geprueft !== true) return antwort({ ok: false, gruende: ['Bestätigung fehlt'] }, 400); return antwort(await geklaert(sp, jetzt)); }
    if (pfad === '/push' || pfad === '/push-test') {
      if (pfad === '/push') { const a = await anmelden(sp, body.abo || {}); if (!a.ok) return antwort(a, 400); }
      const g = await sende(sp, { titel: 'Meldungen sind an', text: 'So kommt ein Signal künftig bei dir an, auch wenn die App zu ist.', dedup: 'push-test', ziel: './#15' }, { fetcher, jetzt });
      return antwort({ ok: g.gesendet > 0, ...g, gruende: g.gesendet ? [] : g.fehler.length ? g.fehler : ['Kein Gerät angemeldet'] }, g.gesendet ? 200 : 502);
    }
    if (pfad === '/freigabe') return antwort(await freigeben(env, body, { sp, api: abh.api || boerse(env, sp), fetcher, opt: abh.opt }));
    if (pfad === '/probe') return antwort(await probe(env, body, { sp, api: abh.api || boerse(env, sp), opt: abh.opt, probeUsd: abh.probeUsd }));
    return antwort({ ok: false, gruende: ['unbekannter Pfad'] }, 404);
  } catch (e) { return antwort({ ok: false, gruende: [String(e.message || e)] }, 502); }
}

/* Echte Orders bei Kraken-Futures (28.12.2026) — GEBAUT, ABER GESPERRT.

   Eigener Worker, eigener Schluessel, eigenes Token, eigene Datenbank. Die Test-Worker enthalten
   diese Datei nicht. Ablauf und Pruefungen sind dieselben wie im Probelauf (handel.js); hier kommen
   die Sperren dazu. Ein neuer Trade geht nur raus, wenn ALLES davon stimmt:

     1. Ozan hat bei Cloudflare ECHTGELD umgestellt: TEST erlaubt nur den kleinsten Technik-Test,
        JA auch Signale. Fehlt die Einstellung oder steht dort etwas anderes, ist zu.
     2. Die App schickt zu genau diesem Trade die Bestaetigung ``echt: true`` mit.
     3. Der Schluessel darf handeln, aber NICHTS ueberweisen. Kraken wird vor jedem Kauf gefragt.
     4. Die Order ist hoechstens MAX_ORDER_USD gross (Vorgabe 10 $, nie ueber 50 $).
     5. Im selben Markt liegt keine Position, die Ozan selbst eroeffnet hat.

   Stop, Nachziehen und Verkauf gehen immer, auch bei ECHTGELD=NEIN: Wer zumacht, darf nie an einer
   Sperre haengen bleiben.

   Secrets: HANDEL_TOKEN, KRAKEN_FUTURES_KEY, KRAKEN_FUTURES_SECRET.
   Variablen: ECHTGELD (NEIN|TEST|JA), MAX_ORDER_USD, KAPITAL_USD. */

const KRAKEN_ECHT = 'https://futures.kraken.com';
const HART_MAX_USD = 50;
const PROBE_USD = 8;      // kleinster Betrag, bei dem ETH und SOL nach dem Abrunden noch ueber 5 $ liegen
const RECHTE = '/api/auth/v1/api-keys/v3/check';

const scharf = env => env.ECHTGELD === 'JA' || env.ECHTGELD === 'TEST';
const maxUsd = env => { const v = Number(env.MAX_ORDER_USD); return Math.min(v > 0 ? v : 10, HART_MAX_USD); };

async function schluesselRechte(env, fetcher) {
  if (!env.KRAKEN_FUTURES_KEY || !env.KRAKEN_FUTURES_SECRET) return { ok: false, grund: 'Der Kraken-Futures-Schlüssel fehlt bei Cloudflare' };
  const r = await fetcher(KRAKEN_ECHT + RECHTE, { method: 'GET', headers: { APIKey: env.KRAKEN_FUTURES_KEY, Authent: await authent(env.KRAKEN_FUTURES_SECRET, '', RECHTE) } });
  if (r.status === 401) return { ok: false, grund: 'Kraken erkennt den Schlüssel nicht' };
  if (!r.ok) return { ok: false, grund: `Kraken HTTP ${r.status} bei der Rechte-Prüfung` };
  const p = (await r.json()).permissions || {};
  if (p.transfer !== 'NO_ACCESS') return { ok: false, grund: 'Der Schlüssel darf Geld überweisen. Lösch ihn und erstell einen ohne dieses Recht' };
  if (p.general !== 'FULL_ACCESS') return { ok: false, grund: 'Der Schlüssel darf nicht handeln', lesen: p.general === 'READ_ONLY' };
  return { ok: true };
}

function echtClient(env, fetcher = fetch, opt) {
  const api = krakenClient(env, fetcher, opt, { url: KRAKEN_ECHT, key: env.KRAKEN_FUTURES_KEY, secret: env.KRAKEN_FUTURES_SECRET });
  return async (methode, pfad, d = {}) => {
    if (pfad === '/v5/order/create' && istEinstieg(d.orderLinkId)) {
      if (/-ZE$/.test(d.orderLinkId)) throw new Error('Nachkauf ist mit echtem Geld gesperrt');
      if (!scharf(env)) throw new Error('Echtgeld ist ausgeschaltet');
      const kurs = Number((await api('GET', '/v5/market/tickers', { symbol: d.symbol })).list[0].lastPrice), wert = Number(d.qty) * kurs;
      if (!(wert > 0 && wert <= maxUsd(env))) throw new Error(`Order über ${maxUsd(env)} $ ist gesperrt`);
      const re = await schluesselRechte(env, fetcher); if (!re.ok) throw new Error(re.grund);
      const da = (await api('GET', '/v5/account/wallet-balance')).list[0].coin.find(c => COINS[c.coin] === d.symbol && Number(c.walletBalance) + Number(c.borrowAmount) > 0);
      if (da) throw new Error(`In ${da.coin} ist bei Kraken schon eine Position offen`);
    }
    return api(methode, pfad, d);
  };
}

/* Alles nachsehen, nichts senden. Damit zeigt die App vor dem ersten Trade, was noch fehlt. */
async function pruefung(env, { fetcher, sp, opt }) {
  const l = [], sag = (was, ok, text) => l.push({ was, ok, text });
  const re = await schluesselRechte(env, fetcher).catch(e => ({ ok: false, grund: e.message }));
  sag('Schlüssel', re.ok, re.ok ? 'Darf handeln, darf kein Geld überweisen' : re.grund);
  if (re.ok || re.lesen) {
    const api = echtClient(env, fetcher, opt);
    try {
      const w = (await api('GET', '/v5/account/wallet-balance')).list[0], v = Number(w.totalEquity);
      sag('Futures-Konto', v >= 5, v >= 5 ? `${v.toFixed(2).replace('.', ',')} $ vorhanden` : 'Leer. Geld muss vom normalen Konto ins Futures-Konto');
      const eigene = new Set((await sp.liste('pos:')).map(p => p.coin)), fremd = w.coin.map(c => c.coin).filter(c => !eigene.has(c));
      sag('Fremde Positionen', !fremd.length, fremd.length ? `Offen bei Kraken, nicht von der App: ${fremd.join(', ')}` : 'Keine');
      await Promise.all(Object.keys(PF).map(s => api('GET', '/v5/market/instruments-info', { symbol: s }).then(r => { if (!r.list.length) throw new Error(s + ' fehlt'); })));
      sag('Märkte', true, 'Bitcoin, Ethereum und Solana erreichbar');
    } catch (e) { sag('Verbindung', false, String(e.message || e)); }
  }
  sag('Echtgeld-Schalter', scharf(env), scharf(env) ? `${env.ECHTGELD === 'JA' ? 'An' : 'Nur Technik-Test'}, höchstens ${maxUsd(env)} $ je Order` : 'Aus. Es kann nichts gekauft werden');
  return { ok: true, bereit: l.every(x => x.ok), schalter: scharf(env) ? env.ECHTGELD : 'NEIN', maxUsd: maxUsd(env), schritte: l };
}

async function anfrageEcht(req, env0, abh = {}) {
  const env = { ...env0, HANDEL_MODUS: 'kraken-echt' }, fetcher = abh.fetcher || ((...a) => fetch(...a)), pfad = new URL(req.url).pathname;
  const sp = abh.sp || speicher(env.DB), extra = { ...abh, sp, fetcher, api: abh.api || echtClient(env, fetcher, abh.opt), probeUsd: PROBE_USD };
  const token = gleich((req.headers.get('Authorization') || '').replace(/^Bearer\s+/, ''), env.HANDEL_TOKEN);
  if (token && req.method === 'GET' && pfad === '/pruefung') extra.antwort = await pruefung(env, { fetcher, sp, opt: abh.opt });
  if (token && req.method === 'POST' && (pfad === '/freigabe' || pfad === '/probe')) {
    const b = await req.clone().json().catch(() => ({}));
    if (b.echt !== true) extra.antwort = { ok: false, gruende: ['Die Bestätigung für echtes Geld fehlt'] };
    else if (!scharf(env)) extra.antwort = { ok: false, gruende: ['Echtgeld ist ausgeschaltet'] };
    else if (pfad === '/freigabe' && env.ECHTGELD !== 'JA') extra.antwort = { ok: false, gruende: ['Freigeschaltet ist nur der Technik-Test, noch keine Signale'] };
    else if (pfad === '/probe' && b.coin === 'BTC') extra.antwort = { ok: false, gruende: ['Der kleinste Test geht nur mit Ethereum oder Solana'] };
  }
  return anfrage(req, env, extra);
}

export default {
  fetch: (req, env) => anfrageEcht(req, env),
  scheduled: (ev, env, ctx) => {
    if (!env.KRAKEN_FUTURES_KEY) return;
    const e = { ...env, HANDEL_MODUS: 'kraken-echt' }, f = (...a) => fetch(...a);
    ctx.waitUntil(runde(e, { sp: speicher(env.DB), api: echtClient(e, f), fetcher: f }));
  },
};
