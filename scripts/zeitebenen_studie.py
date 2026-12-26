#!/usr/bin/env python3
"""Was sagen uebereinstimmende Zeitebenen ueber die naechsten vier Tage? Nur Beschreibung.

    python3 scripts/zeitebenen_studie.py --npz h1.npz --out docs/ZEITEBENEN-2026-12-ERGEBNIS.json

Dieselbe Trend-Definition wie site/analyse.js: Schluss ueber EMA20 UND EMA20 ueber EMA50 = auf,
beides umgekehrt = ab, sonst unklar. Ebenen 1 Std., 4 Std., 1 Tag, 1 Woche, jeweils nur
abgeschlossene Kerzen. Ein Stichtag je Coin und Tag (00:00 UTC), Horizont 96 Stunden, ohne Kosten.
"""

from __future__ import annotations

import argparse
import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

H = 3_600_000
EBENEN = {"1h": 1, "4h": 4, "1T": 24, "1W": 168}


def ema(x: np.ndarray, n: int) -> np.ndarray:
    a, y = 2 / (n + 1), np.empty_like(x)
    y[0] = x[0]
    for i in range(1, len(x)):
        y[i] = a * x[i] + (1 - a) * y[i - 1]
    return y


def trend(t: np.ndarray, c: np.ndarray, stunden: int) -> tuple[np.ndarray, np.ndarray]:
    """(Zeitpunkt des Kerzenschlusses, Trend) je Ebene. Wochen beginnen montags."""
    versatz = 4 * 24 * H if stunden == 168 else 0
    k = (t - versatz) // (stunden * H)
    ende = np.flatnonzero(np.diff(k)) if len(k) else np.array([], int)
    cc = c[ende]
    e20, e50 = ema(cc, 20), ema(cc, 50)
    r = np.where((cc > e20) & (e20 > e50), 1, np.where((cc < e20) & (e20 < e50), -1, 0))
    r[:60] = 9  # Anlauf
    return t[ende] + H, r


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--npz", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    z = np.load(a.npz)
    zeilen = []
    for coin in z.files:
        x = z[coin]
        t, c = x[:, 0].astype(np.int64), x[:, 4]
        lagen = {n: trend(t, c, s) for n, s in EBENEN.items()}
        for i in np.flatnonzero((t + H) % (24 * H) == 0):
            if i + 96 >= len(t) or t[i + 96] - t[i] != 96 * H:
                continue
            jetzt, w = t[i] + H, []
            for zeit, r in lagen.values():
                j = np.searchsorted(zeit, jetzt, side="right") - 1
                w.append(int(r[j]) if j >= 0 else 9)
            if 9 not in w:
                zeilen.append((coin, int(t[i]), *w, c[i + 96] / c[i] - 1))
    grenze = int(datetime(2024, 1, 1, tzinfo=UTC).timestamp() * 1000)
    summe = np.array([sum(z_[2:6]) for z_ in zeilen])
    r = np.array([z_[6] for z_ in zeilen])
    ts = np.array([z_[1] for z_ in zeilen])
    coins = np.array([z_[0] for z_ in zeilen])
    rng = np.random.default_rng(5)

    def werte(m: np.ndarray) -> dict:
        if m.sum() < 20:
            return {"n": int(m.sum())}
        # Bootstrap ueber Wochen: benachbarte Tage und die drei Coins haengen zusammen.
        wochen = ts[m] // (7 * 24 * H)
        gruppen = [r[m][wochen == w] for w in np.unique(wochen)]
        mm = [np.concatenate([gruppen[j] for j in rng.integers(0, len(gruppen), len(gruppen))]).mean() for _ in range(1000)]
        return {"n": int(m.sum()), "hoch_pct": round(float((r[m] > 0).mean() * 100), 1), "mittel_pct": round(float(r[m].mean() * 100), 2),
                "unten_pct": round(float(np.quantile(mm, 0.05) * 100), 2), "oben_pct": round(float(np.quantile(mm, 0.95) * 100), 2)}

    gr = {"alle_auf": summe == 4, "eher_auf": (summe >= 1) & (summe < 4), "gemischt": summe == 0, "eher_ab": (summe <= -1) & (summe > -4), "alle_ab": summe == -4, "immer": np.ones(len(r), bool)}
    aus = {"stand": "Binance USDT, 2020-08 bis 2026-11, 4 Tage voraus, ohne Kosten",
           "gesamt": {n: werte(m) for n, m in gr.items()}, "bis_2023": {n: werte(m & (ts < grenze)) for n, m in gr.items()},
           "ab_2024": {n: werte(m & (ts >= grenze)) for n, m in gr.items()},
           "ab_2024_je_coin": {k: {n: werte(m & (ts >= grenze) & (coins == k)) for n, m in gr.items()} for k in z.files}}
    Path(a.out).write_text(json.dumps(aus, ensure_ascii=False, indent=1), encoding="utf-8")
    for k in ("bis_2023", "ab_2024"):
        print(k)
        for n, w in aus[k].items():
            print("  ", n, w)


if __name__ == "__main__":
    main()
