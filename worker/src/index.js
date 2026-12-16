/* Ausfuehrungs-Worker (Cloudflare, Gratis-Tarif) — Stufe B: nur lesend.

   Warum ein Worker: GitHub-Laeufer stehen in den USA, Bybit EU sperrt sie (HTTP 403,
   geprueft 16.12.2026). Aufrufe aus der App laufen ueber das Cloudflare-Rechenzentrum in
   Ozans Naehe. Ob Bybit EU diesen Weg annimmt, zeigt /pruefung — vor allem anderen.

   Secrets (wrangler secret put …, nie im Repo): BYBIT_API_KEY, BYBIT_API_SECRET, APP_TOKEN.
   Variablen: HERKUNFT (die eine erlaubte App-Adresse fuer CORS). */
import { BASIS, konto } from './bybit.js';

function cors(env) {
  return {
    'Access-Control-Allow-Origin': env.HERKUNFT || 'https://ozancanerd-ship-it.github.io',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Vary': 'Origin',
  };
}
const json = (env, daten, status = 200) => new Response(JSON.stringify(daten), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(env) },
});

/* Zeitkonstanter Vergleich, damit das Token nicht ueber die Antwortzeit erraten wird. */
function gleich(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(env) });
    if (req.method !== 'GET') return json(env, { ok: false, fehler: ['nur GET in Stufe B'] }, 405);

    if (url.pathname === '/pruefung') {
      // Oeffentlich, ohne Schluessel: erreicht dieser Weg Bybit EU?
      const r = await fetch(`${BASIS}/v5/market/time`).catch(e => ({ ok: false, status: 0, fehler: String(e) }));
      return json(env, { bybit_eu: r.status, ok: !!r.ok, ort: (req.cf && req.cf.colo) || null, land: (req.cf && req.cf.country) || null });
    }

    const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/, '');
    if (!env.APP_TOKEN || !gleich(auth, env.APP_TOKEN)) return json(env, { ok: false, fehler: ['nicht berechtigt'] }, 401);

    if (url.pathname === '/konto') {
      if (!env.BYBIT_API_KEY || !env.BYBIT_API_SECRET) return json(env, { ok: false, fehler: ['Bybit-Schlüssel fehlt im Worker'] }, 503);
      try { return json(env, await konto(env)); }
      catch (e) { return json(env, { ok: false, fehler: [String(e.message || e)] }, 502); }
    }
    return json(env, { ok: false, fehler: ['unbekannter Pfad'] }, 404);
  },
};
