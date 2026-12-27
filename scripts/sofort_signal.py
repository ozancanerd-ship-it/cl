#!/usr/bin/env python3
"""V8: dieselbe Regel auf der laufenden 4H-Kerze (docs/PRAEREGISTRIERUNG-V8-SOFORT-2026-12.md).

    python3 scripts/sofort_signal.py --daten /home/claude/daten --out docs/V8-SOFORT-2026-12-ERGEBNIS.json
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]
from regime_studie import kennzahlen  # noqa: E402

from trading_agent.kurzfrist.engine import H4, M15, H, Reihe, atr, ema, richtung_4h, roll_vor  # noqa: E402

TAG = 86_400_000


def ms(j: int, m: int) -> int:
    return int(datetime(j, m, 1, tzinfo=UTC).timestamp() * 1000)


def signale(r15: Reihe, r4: Reihe, rd: Reihe, takt: int) -> list[tuple[int, int, float]]:
    """(Index der Einstiegskerze in r15, Seite, Stop). ``takt`` = Pruefabstand in ms.
    takt = 4H entspricht der heutigen Regel."""
    a, e50, ri = atr(r4), ema(r4.c, 50), richtung_4h(r4)
    hoch, tief, vs = roll_vor(r4.h, 12, np.max), roll_vor(r4.l, 12, np.min), roll_vor(r4.v, 20, np.mean)
    ed = ema(rd.c, 20)
    tri = np.where(rd.c > ed, 1, np.where(rd.c < ed, -1, 0))
    i15 = np.searchsorted(r15.t, r4.t)
    out = []
    for j in range(60, len(r4.t)):
        i0 = i15[j]
        if i0 + 16 >= len(r15.t) or r15.t[i0] != r4.t[j] or r15.t[i0 + 16] != r4.t[j] + H4 or np.isnan(vs[j]):
            continue
        o = r15.o[i0]
        hi, lo, vol = -np.inf, np.inf, 0.0
        for k in range(16):
            i = i0 + k
            hi, lo, vol = max(hi, r15.h[i]), min(lo, r15.l[i]), vol + r15.v[i]
            schluss = int(r15.t[i]) + M15
            if schluss % takt:
                continue
            c = r15.c[i]
            if k == 15:   # fertige Kerze: exakt die Werte der heutigen Regel
                o, hi, lo, c, vol = r4.o[j], r4.h[j], r4.l[j], r4.c[j], r4.v[j]
                atr_j, richt = a[j], ri[j]
            else:
                tr = max(hi - lo, abs(hi - r4.c[j - 1]), abs(lo - r4.c[j - 1]))
                atr_j = (a[j - 1] * 13 + tr) / 14
                e = 2 / 51 * c + 49 / 51 * e50[j - 1]
                richt = 1 if c > e and e > e50[j - 6] else -1 if c < e and e < e50[j - 6] else 0
            spanne = hi - lo
            if not (vol > 1.5 * vs[j]) or not (abs(c - o) > 0.5 * atr_j) or spanne <= 0:
                continue
            jd = int(np.searchsorted(rd.t, schluss - TAG, side="right")) - 1
            tag = tri[jd] if jd >= 0 else 0
            s = 0
            if c > hoch[j] and richt == 1 and tag == 1 and (hi - c) / spanne <= 0.3:
                s = 1
            elif c < tief[j] and richt == -1 and tag == -1 and (c - lo) / spanne <= 0.3:
                s = -1
            if s:
                out.append((i + 1, s, c - s * 2.0 * atr_j))
    return out


def handle(sig: list, r15: Reihe, r4: Reihe, von: int, bis: int) -> list[float]:
    """Verwaltung X2 wie engine.simuliere: Stop zuerst, Einstand ab 1 R, danach Chandelier 3 ATR,
    Schluss auf der falschen Seite der EMA50, spaetestens nach 96 Stunden."""
    a, e50 = atr(r4), ema(r4.c, 50)
    erg, frei = [], 0
    n = len(r15.t)
    for k, s, st in sig:
        start = int(r15.t[k])
        if start < von or start >= bis or start < frei:
            continue
        ein = float(r15.o[k])
        if s * (ein - st) <= 0:
            continue
        einheit, stop, einstand, best, ende = abs(ein - st), st, False, ein, start + 96 * H
        raus, t_raus, j = None, 0, k
        while j < n:
            t, o, hi, lo = int(r15.t[j]), r15.o[j], r15.h[j], r15.l[j]
            if t >= ende:
                raus, t_raus = o, t
                break
            if (s == 1 and lo <= stop) or (s == -1 and hi >= stop):
                raus, t_raus = (o if s * (o - stop) < 0 else stop), t
                break
            if not einstand and ((s == 1 and hi >= ein + einheit) or (s == -1 and lo <= ein - einheit)):
                einstand, stop = True, max(stop, ein) if s == 1 else min(stop, ein)
            zu = t + M15
            if zu % H4 == 0:
                q = int(np.searchsorted(r4.t, zu - H4))
                if q < len(r4.t) and r4.t[q] == zu - H4:
                    best = max(best, r4.c[q]) if s == 1 else min(best, r4.c[q])
                    if einstand and np.isfinite(a[q]):
                        ch = best - s * 3.0 * a[q]
                        stop = max(stop, ch) if s == 1 else min(stop, ch)
                    if s * (r4.c[q] - e50[q]) < 0:
                        if j + 1 < n:
                            raus, t_raus = r15.o[j + 1], int(r15.t[j + 1])
                        break
            j += 1
        if raus is None:
            continue
        stunden = (t_raus - start) / H
        netto = s * (raus - ein) / ein * 100 - 0.10 * (1 + raus / ein) - 0.03 * stunden / 24
        erg.append(float(netto / (einheit / ein * 100)))
        # Kein zweiter Einstieg im selben 4H-Fenster
        frei = t_raus if t_raus % H4 == 0 else (t_raus // H4 + 1) * H4
        if TAKT_IST_4H:
            frei = t_raus + H4   # wie engine.simuliere: frei_ab = raus_t + tf
    return erg


TAKT_IST_4H = False


def main() -> int:
    global TAKT_IST_4H
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    x = ap.parse_args()
    d = Path(x.daten) / "npz"
    zeit = {"entwicklung_2021_2023": (ms(2021, 1), ms(2024, 1)), "pruefung_2024_2026": (ms(2024, 1), ms(2026, 12))}
    erg: dict = {z: {} for z in zeit}
    for name, takt in {"T4": H4, "S": M15, "S1": H}.items():
        TAKT_IST_4H = takt == H4
        je = {}
        for c in ("BTC", "ETH", "SOL"):
            r15, r4, rd = (Reihe.aus_npz(d / f"{c}_{tf}.npz") for tf in ("15m", "4h", "1d"))
            sig = signale(r15, r4, rd, takt)
            je[c] = {z: handle(sig, r15, r4, *w) for z, w in zeit.items()}
        for z in zeit:
            erg[z][name] = {**kennzahlen([r for c in je for r in je[c][z]]), "coins": {c: round(float(np.mean(je[c][z])), 3) for c in je}}
    e, p = erg["entwicklung_2021_2023"], erg["pruefung_2024_2026"]
    erg["reproduziert"] = p["T4"]["n"] == 360 and abs(p["T4"]["mittel_r"] - 0.139) < 0.006
    erg["urteil"] = {n: {"haupt": all(q[n]["mittel_r"] >= q["T4"]["mittel_r"] and q[n]["summe_r"] >= q["T4"]["summe_r"] for q in (e, p)),
                         "zweite_spur": e[n]["mittel_r"] > 0 and p[n]["mittel_r"] > 0} for n in ("S", "S1")}
    text = json.dumps(erg, ensure_ascii=False, indent=1, default=lambda v: v.item())
    Path(x.out).write_text(text, encoding="utf-8")
    for z in zeit:
        for n, q in erg[z].items():
            print(z, n, {k: q[k] for k in ("n", "mittel_r", "ci95", "summe_r", "pf", "treffer", "max_dd_r", "coins")})
    print(erg["reproduziert"], erg["urteil"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
