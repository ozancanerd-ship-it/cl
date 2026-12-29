/* Testnetz-Worker (25.12.2026) — fuehrt freigegebene Test-Trades aus. EIGENER Worker, getrennt
   vom Lese-Worker: eigener Schluessel, eigenes Token. Kennt nur Testserver (handel.js).

   Die App schickt nur, WELCHES Signal freigegeben wird. Kurse, Stop und Richtung holt der
   Worker selbst aus der veroeffentlichten Paper-Datei — eine manipulierte Anfrage kann
   also keinen anderen Trade ausloesen als den, den die Engine gemeldet hat.

   Secrets: TEST_API_KEY, TEST_API_SECRET, HANDEL_TOKEN. Variablen: HANDEL_MODUS
   (testnet|demo|kraken-demo|kraken-trocken), KAPITAL_USD. Bindung: DB (D1). Zeitplan: jede Minute. */
import { COINS, GRENZEN, abgleich, client, demoClient, einsteigen, kennung, planen, regeln, sucheOrder, verwalten } from './handel.js';
import { krakenClient } from './kraken.js';
import { trockenClient } from './trocken.js';
import { anmelden, meldeSignale, schluesselpaar, sende } from './push.js';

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
export const PROBE = Object.freeze({ risikoPct: 0.1, stopPct: 1, engerPct: 0.5, engerNachMs: 2 * 60000, dauerMs: 5 * 60000 });

/* D1 statt KV: KV liefert bis zu einer Minute alte Werte, ein Not-Aus muss aber sofort gelten.
   Jede Position hat ihre eigene Zeile, damit Freigabe und Zeitplan sich nicht ueberschreiben. */
export function speicher(db) {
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
export const NACHKAUF = Object.freeze({ modus: 'kraken-trocken', abR: 1, bisR: 1.25 });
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

export async function zustand(sp, jetzt) {
  const [notaus, sperre, offen, fertig] = await Promise.all([sp.lese('notaus'), sp.lese('abweichung'), sp.liste('pos:'), sp.liste('zu:')]);
  const summe = ab => fertig.filter(t => !t.probe && t.zuT >= jetzt - ab).reduce((a, t) => a + (t.pct || 0), 0);
  return { notaus: !!(notaus && notaus.an), abweichung: !!(sperre && sperre.an), grund: sperre && sperre.an ? sperre.fehler : [], offen, fertig, tagPct: summe(TAG), wochePct: summe(7 * TAG) };
}

export async function freigeben(env, body, { sp, api, fetcher, jetzt = Date.now(), opt }) {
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

export async function probe(env, body, { sp, api, jetzt = Date.now(), opt, probeUsd }) {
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
export async function runde(env, { sp, api, fetcher, jetzt = Date.now(), opt }) {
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
export async function geklaert(sp, jetzt) {
  const weg = (await sp.liste('pos:')).filter(p => p.status === 'beginnt' || p.status === 'gefahr');
  for (const p of weg) { await sp.schreibe('log:' + jetzt + ':geklaert:' + p.coin, { key: p.key, status: p.status }); await sp.loesche('pos:' + p.key); }
  await sp.schreibe('abweichung', { an: false, fehler: [], t: jetzt });
  return { ok: true, geloest: weg.length };
}

export const gleich = (a, b) => { if (typeof a !== 'string' || typeof b !== 'string' || !b || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; };

export async function anfrage(req, env, abh = {}) {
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

export default {
  fetch: (req, env) => anfrage(req, env),
  scheduled: (ev, env, ctx) => { const sp = speicher(env.DB); ctx.waitUntil(runde(env, { sp, api: boerse(env, sp), fetcher: (...a) => fetch(...a) }));
    // Getrennt von den Positionen: Ein Fehler hier darf dort nichts aufhalten, und umgekehrt.
    ctx.waitUntil(meldeSignale(sp, { fetcher: (...a) => fetch(...a), jetzt: Date.now() }).catch(e => console.error('Push:', String(e.message || e)))); },
};
