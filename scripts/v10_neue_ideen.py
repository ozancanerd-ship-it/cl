#!/usr/bin/env python3
"""V10: sieben andere Ideen, je eine feste Einstellung (docs/PRAEREGISTRIERUNG-V10-NEUE-IDEEN-2026-12.md).

    python3 scripts/v10_neue_ideen.py --daten /home/claude/daten --out docs/V10-NEUE-IDEEN-2026-12-ERGEBNIS.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]
from sofort_signal import ms  # noqa: E402

from trading_agent.kurzfrist.engine import H4, H, Reihe, ema  # noqa: E402

TAG, WOCHE = 24 * H, 7 * 24 * H
SEITE, FUND = 0.10, 0.03
PAARE = (("ETH", "BTC"), ("SOL", "BTC"), ("SOL", "ETH"))


def gitter(r: Reihe, t0: int, t1: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Eroeffnung und Schluss auf lueckenlosem Stundenraster; fehlende Stunden sind nan."""
    t = np.arange(t0, t1, H)
    o, c = np.full(len(t), np.nan), np.full(len(t), np.nan)
    m = (r.t >= t0) & (r.t < t1)
    i = (r.t[m] - t0) // H
    o[i], c[i] = r.o[m], r.c[m]
    return t, o, c


def rollend(x: np.ndarray, n: int) -> tuple[np.ndarray, np.ndarray]:
    f = np.lib.stride_tricks.sliding_window_view(x, n)
    m, s = np.full(len(x), np.nan), np.full(len(x), np.nan)
    m[n - 1:], s[n - 1:] = f.mean(1), f.std(1)
    return m, s


def netto(s: int, ein: float, aus: float, stunden: float) -> float:
    return s * (aus - ein) / ein * 100 - SEITE * (1 + aus / ein) - FUND * stunden / 24


def ideen(d: Path) -> dict[str, list[tuple[int, int, float]]]:
    t0, t1 = ms(2020, 9), ms(2026, 12)
    r1 = {c: Reihe.aus_npz(d / f"{c}_1h.npz") for c in ("BTC", "ETH", "SOL")}
    r4 = {c: Reihe.aus_npz(d / f"{c}_4h.npz") for c in r1}
    rd = {c: Reihe.aus_npz(d / f"{c}_1d.npz") for c in r1}
    g = {c: gitter(r, t0, t1) for c, r in r1.items()}
    t = g["BTC"][0]
    aus: dict[str, list[tuple[int, int, float]]] = {k: [] for k in ("P1", "P2", "M1", "M2", "N1", "Q1", "W1")}

    def dazu(k: str, i: int, j: int, beine: list[tuple[str, int]]) -> None:
        if j >= len(t):
            return
        w = [netto(s, g[c][1][i], g[c][1][j], j - i) for c, s in beine]
        if np.isfinite(w).all():
            aus[k].append((int(t[i]), int(t[j]), float(np.mean(w))))   # Kapital je zur Haelfte auf beide Beine

    for a, b in PAARE:
        x = np.log(g[a][2] / g[b][2])
        m, s = rollend(x, 336)
        z = (x - m) / s
        i = 336
        while i < len(t) - 1:
            if np.isfinite(z[i]) and abs(z[i]) > 2:
                v = -1 if z[i] > 0 else 1
                j = i + 1
                while j < min(i + 97, len(t) - 1) and not (np.isfinite(z[j]) and v * z[j] >= 0):
                    j += 1
                dazu("P1", i + 1, j + 1, [(a, v), (b, -v)])
                i = j + 1
            else:
                i += 1
        for i in range(336, len(t) - 97, 96):
            v = x[i] - x[i - 336]
            if np.isfinite(v) and v:
                s_ = 1 if v > 0 else -1
                dazu("P2", i + 1, i + 97, [(a, s_), (b, -s_)])

    for c in r1:
        o, k = g[c][1], g[c][2]
        for i in range(28 * 24, len(t) - 121, 120):
            v = k[i] - k[i - 28 * 24]
            if np.isfinite(v) and v:
                dazu("M1", i + 1, i + 121, [(c, 1 if v > 0 else -1)])
                if v > 0:
                    dazu("M2", i + 1, i + 121, [(c, 1)])
        e20 = ema(rd[c].c, 20)
        for i in np.flatnonzero((t // H) % 24 == 21):
            q = int(np.searchsorted(rd[c].t, t[i] - TAG, side="right")) - 1   # letzter fertiger Tag
            if q >= 20 and rd[c].c[q] > e20[q]:
                dazu("N1", i, i + 18, [(c, 1)])
        spanne = (rd[c].h - rd[c].l) / rd[c].c
        for i in np.flatnonzero((t // H + 4 * 24) % (7 * 24) == 23):          # Sonntag 23 Uhr UTC (1.1.1970 war Donnerstag)
            i = int(i)
            q = int(np.searchsorted(rd[c].t, t[i] - TAG, side="right")) - 1
            if i < 60 or q < 14 or not np.isfinite(o[i]) or not np.isfinite(o[i - 50]):
                continue
            v = o[i] / o[i - 50] - 1
            if abs(v) > spanne[q - 13:q + 1].mean():
                dazu("W1", i, i + 48, [(c, -1 if v > 0 else 1)])
        x = r4[c]
        m, s = rollend(x.c, 20)
        breite, frei = 4 * s / m, 0
        for i in range(600, len(x.t) - 1):
            if x.t[i] < frei or breite[i - 1] > np.quantile(breite[i - 540:i], 0.2):
                continue
            v = 1 if x.c[i] > m[i] + 2 * s[i] else -1 if x.c[i] < m[i] - 2 * s[i] else 0
            if not v:
                continue
            j = i + 1
            while j < min(i + 24, len(x.t) - 2) and v * (x.c[j] - m[j]) > 0:
                j += 1
            p, q = int((x.t[i] + H4 - t0) // H), int((x.t[j] + H4 - t0) // H)
            if q < len(t):
                dazu("Q1", p, q, [(c, v)])
                frei = x.t[j] + H4
    return aus


def zahlen(tr: list[tuple[int, int, float]], von: int, bis: int) -> dict[str, float]:
    y = [(b, r) for a, b, r in tr if a >= von and b < bis]
    r = np.array([q[1] for q in y])
    w = np.zeros(int((bis - von) // WOCHE) + 1)
    for b, v in y:
        w[(b - von) // WOCHE] += v
    zwei = w[: len(w) // 2 * 2].reshape(-1, 2).sum(1)
    return {"n": len(r), "mittel_pct": round(float(r.mean()), 3), "treffer": round(float((r > 0).mean()), 3),
            "t": round(float(w.mean() / w.std(ddof=1) * np.sqrt(len(w))), 2), "zwei_wochen_plus": round(float((zwei > 0).mean()), 3)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    x = ap.parse_args()
    tr = ideen(Path(x.daten) / "npz")
    e = {k: zahlen(v, ms(2021, 1), ms(2024, 1)) for k, v in tr.items()}
    weiter = [k for k, q in e.items() if q["mittel_pct"] > 0 and q["t"] >= 2.45]
    p = {k: zahlen(tr[k], ms(2024, 1), ms(2026, 12)) for k in weiter}
    ok = [k for k, q in p.items() if q["mittel_pct"] > 0 and q["t"] >= 1.65]
    for k, q in e.items():
        print("Entwicklung", k, q)
    for k, q in p.items():
        print("Pruefung", k, q)
    print("weiter", weiter, "bestanden", ok)
    Path(x.out).write_text(json.dumps({"entwicklung": e, "weiter": weiter, "pruefung": p, "bestanden": ok}, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
