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
import { COINS } from './handel.js';
import { PF, authent, istEinstieg, krakenClient } from './kraken.js';
import { anfrage, gleich, runde, speicher } from './handel-index.js';

export const KRAKEN_ECHT = 'https://futures.kraken.com';
export const HART_MAX_USD = 50;
export const PROBE_USD = 8;      // kleinster Betrag, bei dem ETH und SOL nach dem Abrunden noch ueber 5 $ liegen
const RECHTE = '/api/auth/v1/api-keys/v3/check';

export const scharf = env => env.ECHTGELD === 'JA' || env.ECHTGELD === 'TEST';
export const maxUsd = env => { const v = Number(env.MAX_ORDER_USD); return Math.min(v > 0 ? v : 10, HART_MAX_USD); };

export async function schluesselRechte(env, fetcher) {
  if (!env.KRAKEN_FUTURES_KEY || !env.KRAKEN_FUTURES_SECRET) return { ok: false, grund: 'Der Kraken-Futures-Schlüssel fehlt bei Cloudflare' };
  const r = await fetcher(KRAKEN_ECHT + RECHTE, { method: 'GET', headers: { APIKey: env.KRAKEN_FUTURES_KEY, Authent: await authent(env.KRAKEN_FUTURES_SECRET, '', RECHTE) } });
  if (r.status === 401) return { ok: false, grund: 'Kraken erkennt den Schlüssel nicht' };
  if (!r.ok) return { ok: false, grund: `Kraken HTTP ${r.status} bei der Rechte-Prüfung` };
  const p = (await r.json()).permissions || {};
  if (p.transfer !== 'NO_ACCESS') return { ok: false, grund: 'Der Schlüssel darf Geld überweisen. Lösch ihn und erstell einen ohne dieses Recht' };
  if (p.general !== 'FULL_ACCESS') return { ok: false, grund: 'Der Schlüssel darf nicht handeln', lesen: p.general === 'READ_ONLY' };
  return { ok: true };
}

export function echtClient(env, fetcher = fetch, opt) {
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
export async function pruefung(env, { fetcher, sp, opt }) {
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

export async function anfrageEcht(req, env0, abh = {}) {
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
