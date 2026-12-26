/* Zeitebenen-Analyse (26.12.2026): eine Lesung je Ebene, von 1 Minute bis 1 Monat.

   Reine Rechnung aus Kerzen [{t, o, h, l, c, v}]. Beurteilt werden nur abgeschlossene Kerzen;
   die laufende zaehlt nicht, sonst aendert sich das Urteil mitten in der Kerze. Trend-Regel
   wie in scripts/zeitebenen_studie.py, Indikatoren wie in kurzfrist/engine.py. */
const Zeitebenen = (() => {
  const TF = [['1m', 1, '1 Min.'], ['5m', 5, '5 Min.'], ['15m', 15, '15 Min.'], ['30m', 30, '30 Min.'], ['1h', 60, '1 Std.'], ['4h', 240, '4 Std.'], ['1T', 1440, '1 Tag'], ['1W', 10080, '1 Woche'], ['1M', 43200, '1 Monat']];
  const GRUPPEN = [['Sehr kurz', ['1m', '5m', '15m']], ['Kurz', ['30m', '1h', '4h']], ['Groß', ['1T', '1W', '1M']]];
  const ema = (x, n) => { const a = 2 / (n + 1), y = [x[0]]; for (let i = 1; i < x.length; i++) y.push(a * x[i] + (1 - a) * y[i - 1]); return y; };
  const wilder = (x, n) => { const y = [x[0]]; for (let i = 1; i < x.length; i++) y.push(y[i - 1] + (x[i] - y[i - 1]) / n); return y; };
  function rsi(c, n = 14) {
    const auf = [0], ab = [0]; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1]; auf.push(Math.max(d, 0)); ab.push(Math.max(-d, 0)); }
    const a = wilder(auf, n), b = wilder(ab, n); return a.map((v, i) => v + b[i] > 0 ? 100 * v / (v + b[i]) : 50);
  }
  const atr = (k, n = 14) => wilder(k.map((q, i) => i ? Math.max(q.h - q.l, Math.abs(q.h - k[i - 1].c), Math.abs(q.l - k[i - 1].c)) : q.h - q.l), n);

  /* Wendepunkte: hoechste/tiefste Kerze unter je drei Nachbarn auf beiden Seiten. */
  function wenden(k, w = 3) {
    const hoch = [], tief = [];
    for (let i = w; i < k.length - w; i++) { const u = k.slice(i - w, i + w + 1); if (k[i].h === Math.max(...u.map(q => q.h)) && k[i].h !== k[i - 1].h) hoch.push(k[i].h); if (k[i].l === Math.min(...u.map(q => q.l)) && k[i].l !== k[i - 1].l) tief.push(k[i].l); }
    return { hoch, tief };
  }
  /* Monatskerzen aus Tageskerzen (UTC); Kraken liefert keine. Ein angeschnittener erster Monat faellt weg. */
  function monate(tage) {
    const m = []; let key = null;
    for (const q of tage) { const d = new Date(q.t), k = d.getUTCFullYear() * 12 + d.getUTCMonth(); if (k !== key) { key = k; m.push({ ...q, tag: d.getUTCDate() }); } else { const x = m[m.length - 1]; x.h = Math.max(x.h, q.h); x.l = Math.min(x.l, q.l); x.c = q.c; x.v += q.v; } }
    return m.length && m[0].tag !== 1 ? m.slice(1) : m;
  }
  const ende = (id, t) => { if (id === '1M') { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); } return t + TF.find(x => x[0] === id)[1] * 60000; };

  function ebene(id, alle, jetzt) {
    const k = (alle || []).filter(q => ende(id, q.t) <= jetzt), n = k.length, mon = id === '1M', brauch = mon ? 12 : 60;
    if (n < brauch) return null;
    const c = k.map(q => q.c), s = ema(c, mon ? 5 : 20), l = ema(c, mon ? 10 : 50), a = atr(k), r = rsi(c)[n - 1], z = c[n - 1], w = wenden(k.slice(-150), mon ? 1 : 3);
    const richtung = z > s[n - 1] && s[n - 1] > l[n - 1] ? 1 : z < s[n - 1] && s[n - 1] < l[n - 1] ? -1 : 0;
    const h2 = w.hoch.slice(-2), t2 = w.tief.slice(-2), hh = h2.length > 1 && h2[1] > h2[0], ht = t2.length > 1 && t2[1] > t2[0], lh = h2.length > 1 && h2[1] < h2[0], lt = t2.length > 1 && t2[1] < t2[0];
    const struktur = hh && ht ? 1 : lh && lt ? -1 : 0, vol = k.slice(-21, -1).reduce((x, q) => x + q.v, 0) / Math.min(20, n - 1);
    return { id, name: TF.find(x => x[0] === id)[2], n, schluss: z, bis: ende(id, k[n - 1].t), richtung, struktur, rsi: mon ? null : r, atrPct: a[n - 1] / z * 100, vol: vol > 0 ? k[n - 1].v / vol : null,
      kurz: s[n - 1], lang: l[n - 1], oben: w.hoch.filter(v => v > z).sort((x, y) => x - y)[0] || null, unten: w.tief.filter(v => v < z).sort((x, y) => y - x)[0] || null, hochs: w.hoch, tiefs: w.tief };
  }
  function gesamt(ebenen) {
    const da = ebenen.filter(Boolean), g = GRUPPEN.map(([name, ids]) => { const l = da.filter(e => ids.includes(e.id)), s = l.reduce((a, e) => a + e.richtung, 0); return { name, n: l.length, richtung: l.length && Math.abs(s) >= 2 ? Math.sign(s) : 0 }; });
    return { auf: da.filter(e => e.richtung === 1).length, ab: da.filter(e => e.richtung === -1).length, n: da.length, gruppen: g };
  }
  /* Naechste Marken aus den Ebenen, auf denen unsere Trades laufen. Nah beieinander zaehlt als eine. */
  function marken(ebenen, kurs) {
    const e = ebenen.filter(x => x && ['1h', '4h', '1T', '1W'].includes(x.id)), art = f => e.flatMap(x => (f === 'oben' ? x.hochs : x.tiefs).map(p => ({ p, von: x.name }))).filter(m => f === 'oben' ? m.p > kurs : m.p < kurs).sort((a, b) => Math.abs(a.p - kurs) - Math.abs(b.p - kurs));
    const einzeln = l => l.reduce((g, m) => g.some(q => Math.abs(q.p / m.p - 1) < 0.01) ? g : [...g, m], []).slice(0, 3);
    return { oben: einzeln(art('oben')), unten: einzeln(art('unten')) };
  }
  return { TF, GRUPPEN, ema, rsi, atr, monate, ebene, gesamt, marken, ende };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Zeitebenen;
