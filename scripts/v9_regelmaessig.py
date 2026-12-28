#!/usr/bin/env python3
"""V9: Ausstiege fuer mehr 2-Wochen-Abschnitte im Plus (docs/PRAEREGISTRIERUNG-V9-REGELMAESSIG-2026-12.md).

    python3 scripts/v9_regelmaessig.py --daten /home/claude/daten --out docs/V9-REGELMAESSIG-2026-12-ERGEBNIS.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]
from sofort_signal import FUT, ms  # noqa: E402

from trading_agent.kurzfrist.engine import H4, M15, H, Reihe, atr, ema  # noqa: E402
from trading_agent.kurzfrist.sofort import naechstes_fenster, signale, verwalte  # noqa: E402

W2 = 14 * 24 * H
VAR = {"S1": (None, 0, True), **{f"Z{z:g}": (z, 1.0, True) for z in (1, 1.5, 2, 3)}, **{f"H{z:g}": (z, 0.5, True) for z in (1, 1.5, 2)},
       "N1": (1, 1.0, False), "N2": (2, 1.0, False), "L": (None, 0, True)}


def laufen(sig, r15, r4, von, bis, ziel, teil, einstand_an):
    """Wie sofort.verwalte, zusaetzlich Ziel: ``teil`` der Position bei ``ziel`` R verkaufen."""
    a, e50 = atr(r4), ema(r4.c, 50)
    out, frei, n = [], 0, len(r15.t)
    for k, s, st in sig:
        if k >= n:
            continue
        start = int(r15.t[k])
        if start != int(r15.t[k - 1]) + M15 or start < von or start >= bis or start < frei:
            continue
        ein = float(r15.o[k])
        if s * (ein - st) <= 0:
            continue
        einheit, stop, einstand, best, ende = abs(ein - st), st, False, ein, start + 96 * H
        zp = ein + s * ziel * einheit if ziel else None
        rest, stuecke, raus, t_raus = 1.0, [], None, 0
        for j in range(k, n):
            t, o, hi, lo = int(r15.t[j]), float(r15.o[j]), r15.h[j], r15.l[j]
            if t >= ende:
                raus, t_raus = o, t
                break
            if (s == 1 and lo <= stop) or (s == -1 and hi >= stop):
                raus, t_raus = (o if s * (o - stop) < 0 else stop), t
                break
            if zp and rest == 1.0 and ((s == 1 and hi >= zp) or (s == -1 and lo <= zp)):
                stuecke.append((teil, zp, t))
                rest -= teil
                if rest <= 0:
                    t_raus = t
                    break
            if einstand_an and not einstand and ((s == 1 and hi >= ein + einheit) or (s == -1 and lo <= ein - einheit)):
                einstand, stop = True, max(stop, ein) if s == 1 else min(stop, ein)
            zu = t + M15
            if zu % H4 == 0:
                q = int(np.searchsorted(r4.t, zu - H4))
                if q < len(r4.t) and r4.t[q] == zu - H4:
                    best = max(best, float(r4.c[q])) if s == 1 else min(best, float(r4.c[q]))
                    if einstand and np.isfinite(a[q]):
                        ch = float(best - s * 3.0 * a[q])
                        stop = max(stop, ch) if s == 1 else min(stop, ch)
                    if s * (r4.c[q] - e50[q]) < 0:
                        if j + 1 < n:
                            raus, t_raus = float(r15.o[j + 1]), int(r15.t[j + 1])
                        break
        if rest > 0:
            if raus is None:
                break
            stuecke.append((rest, raus, t_raus))
        netto = sum(g * (s * (p - ein) / ein * 100 - FUT.seite_pct * (1 + p / ein) - FUT.funding_pct_tag * (tt - start) / H / 24) for g, p, tt in stuecke)
        out.append((t_raus, float(netto / (einheit / ein * 100))))
        frei = naechstes_fenster(t_raus)
    return out


def zahlen(tr, von, bis):
    r = np.array([x[1] for x in tr])
    k = np.array([(x[0] - von) // W2 for x in tr])
    s = np.array([r[k == i].sum() for i in range(int((bis - von) // W2))])
    return {"n": len(r), "mittel_r": round(float(r.mean()), 3), "summe_r": round(float(r.sum()), 1), "treffer": round(float((r > 0).mean()), 3),
            "abschnitte": len(s), "im_plus": round(float((s > 0).mean()), 3), "ab_5r": round(float((s >= 5).mean()), 3), "median_r": round(float(np.median(s)), 2)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    x = ap.parse_args()
    d = Path(x.daten) / "npz"
    ent, pru = (ms(2021, 1), ms(2024, 1)), (ms(2024, 1), ms(2026, 12))
    roh = {}
    for c in ("BTC", "ETH", "SOL"):
        r15, r4, rd = (Reihe.aus_npz(d / f"{c}_{tf}.npz") for tf in ("15m", "4h", "1d"))
        roh[c] = (signale(r15, r4, rd, H), r15, r4)

    def lauf(name, w):
        z, teil, ea = VAR[name]
        tr = []
        for sig, r15, r4 in roh.values():
            tr += laufen([q for q in sig if q[1] == 1] if name == "L" else sig, r15, r4, *w, z, teil, ea)
        return zahlen(tr, *w)

    probe = sum(len(verwalte(c, sig, r15, r4, FUT, *ent)) for c, (sig, r15, r4) in roh.items())
    e = {n: lauf(n, ent) for n in VAR}
    assert probe == e["S1"]["n"], "S1 stimmt nicht mit der Engine ueberein"
    for n, q in e.items():
        print("Entwicklung", n, q)
    gut = [n for n in VAR if n != "S1" and e[n]["mittel_r"] > 0 and e[n]["mittel_r"] >= e["S1"]["mittel_r"] - 0.03]
    wahl = max(gut, key=lambda n: e[n]["im_plus"]) if gut else None
    if wahl and e[wahl]["im_plus"] <= e["S1"]["im_plus"]:
        wahl = None
    p = {n: lauf(n, pru) for n in ("S1", wahl) if n}
    ok = bool(wahl and p[wahl]["im_plus"] >= p["S1"]["im_plus"] + 0.05 and p[wahl]["mittel_r"] >= p["S1"]["mittel_r"] - 0.03)
    for n, q in p.items():
        print("Pruefung", n, q)
    print("zugelassen", gut, "gewaehlt", wahl, "bestanden", ok)
    Path(x.out).write_text(json.dumps({"entwicklung": e, "zugelassen": gut, "gewaehlt": wahl, "pruefung": p, "bestanden": ok}, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
