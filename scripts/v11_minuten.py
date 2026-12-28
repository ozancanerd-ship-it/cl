#!/usr/bin/env python3
"""V11-Nachpruefung: Was geschah in der 15M-Kerze, in der +1 R erreicht wurde? Minutenkurse statt Annahme.

Beruehrt diese Kerze auch den neuen Stop (Einstieg), entscheidet die Minutenreihe von data.binance.vision, was zuerst kam.
Gleiche Minute zaehlt gegen uns. Gilt fuer beide Seiten des Vergleichs (mit und ohne Nachkauf).

    python3 scripts/v11_minuten.py --daten /home/claude/daten --cache /tmp/m1 --out docs/V11-NACHKAUF-MINUTEN-2026-12.json
"""

from __future__ import annotations

import argparse
import io
import json
import sys
import urllib.request
import zipfile
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]
import v11_signalfilter as v  # noqa: E402
from sofort_signal import ms  # noqa: E402

from trading_agent.kurzfrist.engine import H4, M15, H, atr, ema  # noqa: E402
from trading_agent.kurzfrist.sofort import naechstes_fenster, signale  # noqa: E402


class Minuten:
    def __init__(self, ordner: Path) -> None:
        self.o, self.n = ordner, 0
        ordner.mkdir(parents=True, exist_ok=True)

    def hole(self, coin: str, t: int) -> np.ndarray:
        tag = datetime.fromtimestamp(t / 1000, UTC).strftime("%Y-%m-%d")
        f = self.o / f"{coin}-{tag}.npy"
        if not f.exists():
            u = f"https://data.binance.vision/data/spot/daily/klines/{coin}USDT/1m/{coin}USDT-1m-{tag}.zip"
            with urllib.request.urlopen(u, timeout=60) as r:
                z = zipfile.ZipFile(io.BytesIO(r.read()))
            x = [q.split(",")[:5] for q in z.read(z.namelist()[0]).decode().splitlines() if q[:1].isdigit()]
            a = np.array(x, dtype=float)
            if a[0, 0] > 1e14:   # ab 2025 Mikrosekunden
                a[:, 0] //= 1000
            np.save(f, a)
        a = np.load(f)
        return a[(a[:, 0] >= t) & (a[:, 0] < t + M15)]

    def zurueck(self, coin: str, t: int, s: int, ziel: float, stop: float) -> bool:
        """True, wenn der Kurs nach dem Ziel (oder in derselben Minute) noch den Stop erreicht."""
        self.n += 1
        a = self.hole(coin, t)
        i = np.flatnonzero(a[:, 2] >= ziel if s == 1 else a[:, 3] <= ziel)
        if not len(i):
            return True
        r = a[i[0]:]
        erste = r[0]
        # In der Zielminute selbst: nur ein Schluss jenseits oder ein Durchlauf bis zum Stop zaehlt, also streng.
        return bool((erste[3] <= stop if s == 1 else erste[2] >= stop) or (len(r) > 1 and ((r[1:, 3] <= stop).any() if s == 1 else (r[1:, 2] >= stop).any())))


def lauf(coin: str, sig: list, r15: v.Reihe, r4: v.Reihe, von: int, bis: int, mehr: bool, m: Minuten) -> list[tuple[int, float]]:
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
        eh, stop, best, beine, da = abs(ein - st), st, ein, [(ein, start)], False
        raus, t_raus = None, 0
        for j in range(k, n):
            t, o = int(r15.t[j]), float(r15.o[j])
            if t >= start + 96 * H:
                raus, t_raus = o, t
                break
            if (s == 1 and r15.l[j] <= stop) or (s == -1 and r15.h[j] >= stop):
                raus, t_raus = (o if s * (o - stop) < 0 else stop), t
                break
            if not da and ((s == 1 and r15.h[j] >= ein + eh) or (s == -1 and r15.l[j] <= ein - eh)):
                da, stop, z = True, max(stop, ein) if s == 1 else min(stop, ein), ein + s * eh
                if mehr:
                    beine.append((o if s * (o - z) > 0 else z, t))
                if ((s == 1 and r15.l[j] <= stop) or (s == -1 and r15.h[j] >= stop)) and m.zurueck(coin, t, s, z, stop):
                    raus, t_raus = stop, t
                    break
            zu = t + M15
            if zu % H4 == 0:
                q = int(np.searchsorted(r4.t, zu - H4))
                if q < len(r4.t) and r4.t[q] == zu - H4:
                    best = max(best, float(r4.c[q])) if s == 1 else min(best, float(r4.c[q]))
                    if da and np.isfinite(a[q]):
                        ch = float(best - s * 3.0 * a[q])
                        stop = max(stop, ch) if s == 1 else min(stop, ch)
                    if s * (r4.c[q] - e50[q]) < 0:
                        if j + 1 < n:
                            raus, t_raus = float(r15.o[j + 1]), int(r15.t[j + 1])
                        break
        if raus is None:
            break
        geld = sum(s * (raus - p) - v.FUT.seite_pct / 100 * (p + raus) - v.FUT.funding_pct_tag / 100 * p * (t_raus - tt) / v.TAG for p, tt in beine)
        out.append((t_raus, float(geld / eh)))
        frei = naechstes_fenster(t_raus)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--cache", required=True)
    ap.add_argument("--out", required=True)
    x = ap.parse_args()
    m, roh = Minuten(Path(x.cache)), {c: v.lade(Path(x.daten), c) for c in v.KERN}
    sig = {c: signale(*roh[c], H) for c in v.KERN}
    erg: dict = {}
    for z, w in {"2021_2023": (ms(2021, 1), ms(2024, 1)), "2024_2026": (ms(2024, 1), ms(2026, 12))}.items():
        for name, mehr in (("ohne", False), ("mit_nachkauf", True)):
            m.n = 0
            je = {c: lauf(c, sig[c], roh[c][0], roh[c][1], *w, mehr, m) for c in v.KERN}
            tr = [t for q in je.values() for t in q]
            zwei = np.zeros(int((w[1] - w[0]) // (14 * v.TAG)) + 1)
            for t, r in tr:
                zwei[min((t - w[0]) // (14 * v.TAG), len(zwei) - 1)] += r
            erg.setdefault(z, {})[name] = {**v.bilanz(tr, *w), "zwei_wochen_plus": round(float((zwei > 0).mean()), 3), "unklare_kerzen": m.n,
                                           "je_coin": {c: v.bilanz(q, *w)["summe_r"] for c, q in je.items()}}
            print(z, name, erg[z][name])
    Path(x.out).write_text(json.dumps(erg, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
