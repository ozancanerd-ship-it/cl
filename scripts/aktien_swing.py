#!/usr/bin/env python3
"""Studie nach docs/PRAEREGISTRIERUNG-AKTIEN-SWING-2026-12.md. Nach dem ersten Lauf nicht anpassen.

    python3 scripts/aktien_swing.py --daten /home/claude/daten/yahoo_1d --out docs/AKTIEN-SWING-2026-12-ERGEBNIS.json
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from trading_agent.kurzfrist.engine import Reihe, atr, roll_vor, rsi  # noqa: E402

LISTE = ("AAPL MSFT NVDA AMZN GOOGL META TSLA AVGO AMD INTC MU QCOM TXN MRVL ORCL CRM ADBE CSCO IBM NFLX "
         "JPM BAC WFC GS MS C AXP V MA BLK JNJ PFE MRK ABBV LLY UNH ABT TMO AMGN GILD "
         "WMT COST HD LOW MCD NKE SBUX PG KO PEP XOM CVX COP CAT DE BA GE HON DIS T").split()
SEITE, TAG = 0.0015, 86400


def lade(sym: str, ordner: Path) -> Reihe:
    p = ordner / f"{sym}.npz"
    if not p.exists():
        von = int(datetime(2003, 6, 1, tzinfo=UTC).timestamp())
        bis = int(datetime(2026, 12, 25, tzinfo=UTC).timestamp())
        u = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?period1={von}&period2={bis}&interval=1d&events=div%2Csplits"
        for v in range(5):
            try:
                with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=60) as r:
                    d = json.load(r)["chart"]["result"][0]
                break
            except OSError:
                time.sleep(3 * (v + 1))
        q, adj = d["indicators"]["quote"][0], d["indicators"]["adjclose"][0]["adjclose"]
        a = np.array([[t // TAG, *(np.nan if q[k][i] is None else q[k][i] for k in ("open", "high", "low", "close", "volume")),
                       np.nan if adj[i] is None else adj[i]] for i, t in enumerate(d["timestamp"])], dtype=float)
        a = a[np.isfinite(a).all(1) & (a[:, 1:5] > 0).all(1)]
        a[:, 1:5] *= (a[:, 6] / a[:, 4])[:, None]  # Dividenden einrechnen
        ordner.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(p, t=a[:, 0].astype(np.int64), **{k: a[:, i + 1] for i, k in enumerate("ohlcv")})
    return Reihe.aus_npz(p)


def signale(r: Reihe, art: str) -> np.ndarray:
    n = len(r.c)
    a = atr(r)
    s200 = np.full(n, np.nan)
    s200[199:] = np.convolve(r.c, np.ones(200) / 200, "valid")
    if art == "A1":
        s = (r.c > s200) & (rsi(r.c, 2) < 10)
    elif art == "A2":
        s = (r.c > roll_vor(r.h, 252, np.max)) & (r.v > 1.5 * roll_vor(r.v, 20, np.mean))
    else:
        vor = np.concatenate([[np.nan], r.c[:-1]])
        s = (r.c > s200) & (vor - r.c > 2 * np.concatenate([[np.nan], a[:-1]]))
    s[:252] = False
    return s


def trades(r: Reihe, s: np.ndarray, art: str) -> list[tuple[int, int, float]]:
    """(Einstiegstag, Ausstiegstag, Nettoertrag)."""
    a, out, frei, n = atr(r), [], 0, len(r.t)
    s5 = np.full(n, np.nan)
    s5[4:] = np.convolve(r.c, np.ones(5) / 5, "valid")
    for i in np.nonzero(s)[0]:
        if i < frei or i + 5 >= n:
            continue
        ein = r.o[i + 1]
        stop = ein - 3 * a[i]
        for j in range(i + 1, i + 5):  # hoechstens 4 Handelstage
            if r.l[j] <= stop:
                raus = min(r.o[j], stop)
                break
            raus = r.c[j]
            if art == "A1" and r.c[j] > s5[j]:
                break
        out.append((int(r.t[i + 1]), int(r.t[j]), float(raus / ein * (1 - SEITE) ** 2 - 1)))
        frei = j
    return out


def boot(tage: np.ndarray, x: np.ndarray, alpha: float) -> tuple[float, float]:
    _, inv = np.unique(tage, return_inverse=True)
    s, k = np.bincount(inv, x), np.bincount(inv)
    rng = np.random.default_rng(7)
    m = np.concatenate([(lambda w: s[w].sum(1) / k[w].sum(1))(rng.integers(0, len(k), (250, len(k)))) for _ in range(20)])
    return float(np.quantile(m, alpha / 2)), float(np.quantile(m, 1 - alpha / 2))


def tag(j: int) -> int:
    return int(datetime(j, 1, 1, tzinfo=UTC).timestamp()) // TAG


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    R = {s: lade(s, Path(a.daten)) for s in LISTE}
    # Vergleich: gleichgewichteter Schnitt aller Aktien. Eroeffnung bis Schluss am ersten Tag, danach Schluss zu Schluss
    tage = np.unique(np.concatenate([r.t for r in R.values()]))
    on, cc = (np.full((len(LISTE), len(tage)), np.nan) for _ in range(2))
    for k, r in enumerate(R.values()):
        ix = np.searchsorted(tage, r.t)
        on[k, ix] = r.c / r.o
        cc[k, ix[1:]] = r.c[1:] / r.c[:-1]
    on, kum = np.nanmean(on, 0), np.cumsum(np.log(np.nan_to_num(np.nanmean(cc[:, 1:], 0), nan=1.0)))
    kum = np.concatenate([[0.0], kum])

    def werte(art: str, von: int, bis: int, alpha: float) -> dict:
        t = [x for r in R.values() for x in trades(r, signale(r, art), art) if von <= x[0] < bis]
        e, z = (np.searchsorted(tage, [x[k] for x in t]) for k in (0, 1))
        x = np.array([q[2] for q in t])
        mehr = x - (on[e] * np.exp(kum[z] - kum[e]) - 1)
        et = np.array([q[0] for q in t])
        mitte = (von + bis) // 2
        u, o = boot(et, mehr, alpha)
        ur, _ = boot(et, x, alpha)
        g, v = x[x > 0].sum(), -x[x < 0].sum()
        return {"n": len(x), "je_jahr": round(len(x) / ((bis - von) / 365.25)), "netto_pct": round(x.mean() * 100, 3), "netto_unten": round(ur * 100, 3),
                "mehr_pct": round(mehr.mean() * 100, 3), "mehr_unten": round(u * 100, 3), "mehr_oben": round(o * 100, 3),
                "treffer": round(float((x > 0).mean()), 3), "profitfaktor": round(float(g / v), 2),
                "haelften_netto": [round(float(x[(et < mitte) == b].mean() * 100), 3) for b in (True, False)],
                "haelften_mehr": [round(float(mehr[(et < mitte) == b].mean() * 100), 3) for b in (True, False)]}

    out: dict = {"erzeugt": datetime.now(UTC).isoformat(), "ansaetze": {}}
    for art in ("A1", "A2", "A3"):
        d = werte(art, tag(2005), tag(2016), 0.05 / 3)
        ok = d["n"] >= 200 and d["netto_pct"] > 0 and d["mehr_unten"] > 0
        q: dict = {"entwicklung": d, "weiter": bool(ok), "bestanden": False}
        print(art, d, "->", ok)
        if ok:
            p = werte(art, tag(2016), tag(2027), 0.05)
            q["pruefung"] = p
            q["bestanden"] = bool(p["n"] >= 200 and p["netto_pct"] > 0 and p["mehr_unten"] > 0 and min(p["haelften_netto"] + p["haelften_mehr"]) > 0)
            print("   PRUEFUNG", p, "->", q["bestanden"])
        out["ansaetze"][art] = q
    Path(a.out).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
