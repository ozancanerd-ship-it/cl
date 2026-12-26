#!/usr/bin/env python3
"""Studie nach docs/PRAEREGISTRIERUNG-NEUE-WEGE-2026-12.md. Nach dem ersten Lauf nicht anpassen.

    python3 scripts/neue_wege.py --daten /home/claude/daten --out docs/NEUE-WEGE-2026-12-ERGEBNIS.json
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "scripts"))
from kurzfrist_v6 import ACHT, ENDE, GROSS, NEU, OOS, START  # noqa: E402

from trading_agent.kurzfrist.engine import H4, Reihe, atr, roll_vor  # noqa: E402

TAG = 86_400_000
SEITE = 0.0010


def signale(d: Path, coin: str) -> dict:
    p = d / "tak" / f"{coin}_4h.npz"
    r, z = Reihe.aus_npz(p), np.load(p)
    f = np.load(d / "fund" / f"{coin}.npz")
    a, n = atr(r), len(r.t)
    vor = np.concatenate([[np.nan], a[:-1]])
    w1 = np.where((r.o - r.c > 3 * vor) & (r.v >= 3 * roll_vor(r.v, 20, np.mean)), 1, 0)
    csf = np.concatenate([[0.0], np.cumsum(f["f"] * 8 / f["std"])])
    k = np.searchsorted(f["t"], r.t + H4, side="right")
    m = np.where(k >= 9, (csf[k] - csf[np.maximum(k - 9, 0)]) / 9, np.nan)
    w2 = np.where(m < -0.0001, 1, np.where(m > 0.0005, -1, 0))
    cq, ct = (np.concatenate([[0.0], np.cumsum(z[x])]) for x in ("q", "tq"))
    w3 = np.zeros(n, int)
    i = np.arange(6, n)
    ant = (ct[i + 1] - ct[i - 5]) / (cq[i + 1] - cq[i - 5])
    ren = r.c[i] / r.c[i - 6] - 1
    w3[i] = np.where((ren < 0) & (ant > 0.51), 1, np.where((ren > 0) & (ant < 0.47), -1, 0))
    return {"r": r, "atr": a, "ft": f["t"], "fc": np.concatenate([[0.0], np.cumsum(f["f"])]),
            "W1": w1, "W2": w2, "W3": w3}


def trades(s: dict, w: str, von: int, bis: int) -> list[tuple[int, int, float]]:
    r, a, out, frei = s["r"], s["atr"], [], 0
    for i in np.nonzero(s[w])[0]:
        t0 = int(r.t[i] + H4)
        if not von <= t0 < bis or t0 < frei or i + 1 >= len(r.t) or r.t[i + 1] != t0 or not np.isfinite(a[i]):
            continue
        seite, ein = int(s[w][i]), r.o[i + 1]
        dist = 2 * a[i]
        stop = ein - seite * dist
        raus = None
        for j in range(i + 1, len(r.t)):
            if r.t[j] >= t0 + 72 * 3_600_000:
                raus, zt = r.o[j], int(r.t[j])
                break
            if (seite == 1 and r.l[j] <= stop) or (seite == -1 and r.h[j] >= stop):
                raus, zt = (min(r.o[j], stop) if seite == 1 else max(r.o[j], stop)), int(r.t[j])
                break
        if raus is None:
            break
        fk = np.searchsorted(s["ft"], [t0, zt], side="right")
        fund = s["fc"][fk[1]] - s["fc"][fk[0]]  # Long zahlt, Short bekommt
        netto = seite * (raus - ein) / ein - SEITE * (1 + raus / ein) - seite * fund
        out.append((t0, seite, float(netto / (dist / ein))))
        frei = t0 + 72 * 3_600_000 if w == "W2" else zt + H4
    return out


def auswertung(tr: list[tuple[int, int, float]], alpha: float, n: int = 10000) -> dict:
    if not tr:
        return {"n": 0}
    tag = np.array([t[0] // TAG for t in tr])
    x = np.array([t[2] for t in tr])
    _, inv = np.unique(tag, return_inverse=True)
    summe, anz = np.bincount(inv, x), np.bincount(inv)
    rng = np.random.default_rng(7)
    m = []
    for _ in range(n // 500):
        w = rng.integers(0, len(anz), (500, len(anz)))
        m.append(summe[w].sum(1) / anz[w].sum(1))
    g = np.concatenate(m)
    return {"n": len(x), "tage": len(anz), "mittel_r": round(float(x.mean()), 3),
            "unten": round(float(np.quantile(g, alpha / 2)), 3), "oben": round(float(np.quantile(g, 1 - alpha / 2)), 3),
            "treffer": round(float((x > 0).mean()), 3),
            "long": round(float(x[[t[1] == 1 for t in tr]].mean()), 3) if any(t[1] == 1 for t in tr) else None,
            "short": round(float(x[[t[1] == -1 for t in tr]].mean()), 3) if any(t[1] == -1 for t in tr) else None}


def carry(d: Path, regel: str) -> dict:
    """Ertrag je Jahr in % des Kapitals (1,5 x Positionswert), Mittel ueber BTC/ETH/SOL."""
    jahre = {j: 0.0 for j in range(2021, 2027)}
    runden, drin_zeit, alle = 0, 0, 0
    for coin in GROSS:
        f = np.load(d / "fund" / f"{coin}.npz")
        t, x, je_tag = f["t"], f["f"], 24 / f["std"]
        drin = False
        for i in range(21, len(t)):
            j = datetime.fromtimestamp(t[i] / 1000, UTC).year
            if not START <= t[i] < ENDE:
                continue
            # Entscheidung nur mit Zahlungen VOR i; Zahlung i wird erst danach kassiert
            schnitt = float((x[i - 21 : i] * je_tag[i - 21 : i]).mean() * 365)
            soll = True if regel == "W4a" else (schnitt >= 0 if drin else schnitt > 0.10)
            if soll != drin:
                jahre[j] -= 0.004
                runden += soll
                drin = soll
            alle += 1
            if drin:
                jahre[j] += float(x[i])
                drin_zeit += 1
    y = {j: round(v / 3 / 1.5 * 100, 2) for j, v in jahre.items()}
    pruef = [y[2024], y[2025], y[2026]]
    pa = sum(pruef) / (2 + 11 / 12)
    return {"pro_jahr_pct_kapital": y, "pruefung_pa_pct": round(pa, 2), "einstiege": runden,
            "zeit_investiert": round(drin_zeit / alle, 2), "bestanden": bool(pa > 3 and min(pruef) > 0)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    d = Path(a.daten)
    s = {c: signale(d, c) for c in GROSS + ACHT + NEU}
    sammle = lambda w, cs, von, bis: [t for c in cs for t in trades(s[c], w, von, bis)]  # noqa: E731
    out: dict = {"erzeugt": datetime.now(UTC).isoformat(),
                 "registrierung": "docs/PRAEREGISTRIERUNG-NEUE-WEGE-2026-12.md", "trades": {}, "carry": {}}
    for w in ("W1", "W2", "W3"):
        e = auswertung(sammle(w, GROSS + ACHT, START, OOS), 0.05 / 3)
        ok = e["n"] >= 60 and e["unten"] > 0
        x: dict = {"entwicklung": e, "weiter": bool(ok), "bestanden": False}
        if ok:
            ta, tb = sammle(w, GROSS, OOS, ENDE), sammle(w, NEU, OOS, ENDE)
            x["A"], x["B"], x["AB"] = auswertung(ta, 0.05), auswertung(tb, 0.05), auswertung(ta + tb, 0.05)
            x["bestanden"] = bool(x["A"].get("mittel_r", -1) > 0 and x["B"].get("mittel_r", -1) > 0 and x["AB"]["unten"] > 0)
        out["trades"][w] = x
        print(w, x, flush=True)
    for v in ("W4a", "W4b"):
        out["carry"][v] = carry(d, v)
        print(v, out["carry"][v])
    Path(a.out).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
