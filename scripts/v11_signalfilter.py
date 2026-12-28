#!/usr/bin/env python3
"""V11: lernender Signalfilter, Nachkauf im Gewinn, staerkste Aktien (docs/PRAEREGISTRIERUNG-V11-SIGNALFILTER-2026-12.md).

    python3 scripts/v11_signalfilter.py --daten /home/claude/daten --out docs/V11-SIGNALFILTER-2026-12-ERGEBNIS.json
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]
from sofort_signal import FUT, ms  # noqa: E402

from trading_agent.kurzfrist.engine import H4, M15, H, Reihe, atr, ema, roll_vor  # noqa: E402
from trading_agent.kurzfrist.sofort import naechstes_fenster, signale, verwalte  # noqa: E402

KERN = ("BTC", "ETH", "SOL")
TAG, WOCHE = 24 * H, 7 * 24 * H


def lade(d: Path, c: str) -> tuple[Reihe, Reihe, Reihe]:
    def finde(tf: str) -> Reihe:
        for o in ("npz", "npz_test", "neu", "tak"):
            if (d / o / f"{c}_{tf}.npz").exists():
                return Reihe.aus_npz(d / o / f"{c}_{tf}.npz")
        raise FileNotFoundError(c + tf)
    return finde("15m"), finde("4h"), finde("1d")


def rsi(c: np.ndarray, n: int = 14) -> np.ndarray:
    x = np.diff(c, prepend=c[0])
    auf, ab = ema(np.maximum(x, 0), 2 * n - 1), ema(np.maximum(-x, 0), 2 * n - 1)
    return 100 * auf / np.maximum(auf + ab, 1e-12)


def merkmale(d: Path, coins: list[str]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, dict]:
    roh = {c: lade(d, c) for c in coins}
    p = {}
    for c, (_, r4, _) in roh.items():
        a = atr(r4)
        p[c] = {"t": r4.t, "c": r4.c, "a": a, "e": ema(r4.c, 50), "rsi": rsi(r4.c), "v": r4.v / roll_vor(r4.v, 20, np.mean),
                "b": (roll_vor(r4.h, 12, np.max) - roll_vor(r4.l, 12, np.min)) / a}
    X, y, ein, aus, kern = [], [], [], [], []
    for c, (r15, r4, rd) in roh.items():
        f = np.load(d / "fund" / f"{c}.npz")
        ft, fw = f["t"].astype(np.int64), f["f"].astype(float) / np.maximum(f["std"].astype(float), 1)
        for tr in verwalte(c, signale(r15, r4, rd, H), r15, r4, FUT, ms(2020, 9), ms(2026, 12)):
            t, s = tr.einstieg_t, tr.seite

            def pos(q: dict, t: int = t) -> int:
                return int(np.searchsorted(q["t"], t - H4, side="right")) - 1   # letzte fertige 4H-Kerze

            q, b = p[c], p["BTC"]
            j, jb = pos(q), pos(b)
            if j < 170 or jb < 45:
                continue
            k = int(np.searchsorted(ft, t, side="right"))
            if k < 21:
                continue
            breite = [q2["c"][i] > q2["e"][i] for q2 in p.values() if (i := pos(q2)) > 60]
            std = (t // H) % 24
            X.append([s * np.log(tr.einstieg / q["c"][j - n + 1]) for n in (1, 6, 18, 42, 168)]
                     + [q["a"][j] / q["c"][j], tr.risiko_pct, q["v"][j], q["b"][j], s * (tr.einstieg - q["e"][j]) / q["a"][j], s * (q["rsi"][j] - 50),
                        np.sin(std / 12 * np.pi), np.cos(std / 12 * np.pi), float((t // TAG + 3) % 7 >= 5), s * fw[k - 1], s * fw[k - 21:k].mean(),
                        s * np.log(b["c"][jb] / b["c"][jb - 6]), s * np.log(b["c"][jb] / b["c"][jb - 42]), b["a"][jb] / b["c"][jb],
                        s * (np.mean(breite) - 0.5), float(s)])
            y.append(tr.r)
            ein.append(t)
            aus.append(tr.ausstieg_t)
            kern.append(c in KERN)
    return np.array(X), np.array(y), np.array(ein), np.array(aus), np.array(kern), roh


def filter_test(X: np.ndarray, y: np.ndarray, ein: np.ndarray, aus: np.ndarray, kern: np.ndarray) -> dict:
    ok = np.isfinite(X).all(1)
    X, y, ein, aus, kern = X[ok], y[ok], ein[ok], aus[ok], kern[ok]
    modelle = {"F1": lambda: make_pipeline(StandardScaler(), Ridge(alpha=100)),
               "F2": lambda: GradientBoostingRegressor(n_estimators=100, max_depth=3, learning_rate=0.03, min_samples_leaf=100, random_state=0)}
    erg: dict = {}
    rng = np.random.default_rng(11)
    for name, bau in modelle.items():
        jahre, vor, ist, sch = {}, [], [], []
        for j in (2023, 2024, 2025, 2026):
            lern, test = aus < ms(j, 1), (ein >= ms(j, 1)) & (ein < (ms(j + 1, 1) if j < 2026 else ms(2026, 12))) & kern
            m = bau().fit(X[lern], np.clip(y[lern], -1.5, 5))
            v, grenze = m.predict(X[test]), float(np.median(m.predict(X[lern])))
            w = v >= grenze
            vor.append(v)
            ist.append(y[test])
            sch.append(w)
            jahre[j] = {"gelernt": int(lern.sum()), "n": int(test.sum()), "genommen": int(w.sum()), "alle_r": round(float(y[test].mean()), 3),
                        "genommen_r": round(float(y[test][w].mean()), 3) if w.any() else None}
        yy, ww = np.concatenate(ist), np.concatenate(sch)
        echt = yy[ww].mean() - yy.mean()
        zufall = np.empty(10_000)
        for i in range(len(zufall)):
            g = np.concatenate([rng.permutation(w) for w in sch])
            zufall[i] = yy[g].mean() - yy.mean()
        besser = sum(q["genommen_r"] is not None and q["genommen_r"] > q["alle_r"] for q in jahre.values())
        pw = float((zufall >= echt).mean())
        erg[name] = {"alle": len(yy), "alle_r": round(float(yy.mean()), 3), "genommen": int(ww.sum()), "genommen_r": round(float(yy[ww].mean()), 3), "weggelassen_r": round(float(yy[~ww].mean()), 3),
                     "vorsprung_r": round(float(echt), 3), "p": pw, "jahre_besser": besser, "jahre": jahre, "bestanden": bool(echt >= 0.08 and besser >= 3 and pw <= 0.0125)}
    return erg


def nachkauf(sig: list, r15: Reihe, r4: Reihe, von: int, bis: int, mehr: bool) -> list[tuple[int, float]]:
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
                da, stop = True, max(stop, ein) if s == 1 else min(stop, ein)
                if mehr:
                    z = ein + s * eh
                    beine.append((o if s * (o - z) > 0 else z, t))   # Kurssprung: schlechterer Kurs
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
        geld = sum(s * (raus - p) - FUT.seite_pct / 100 * (p + raus) - FUT.funding_pct_tag / 100 * p * (t_raus - tt) / TAG for p, tt in beine)
        out.append((t_raus, float(geld / eh)))
        frei = naechstes_fenster(t_raus)
    return out


def bilanz(tr: list[tuple[int, float]], von: int, bis: int) -> dict:
    tr = sorted(tr)
    r = np.array([x[1] for x in tr])
    k = np.concatenate([[0], np.cumsum(r)])
    dd = float((np.maximum.accumulate(k) - k).max())
    w = np.zeros(int((bis - von) // WOCHE) + 2)
    for t, x in tr:
        w[(t - von) // WOCHE] += x
    return {"n": len(r), "mittel_r": round(float(r.mean()), 3), "summe_r": round(float(r.sum()), 1), "rueckgang_r": round(dd, 1),
            "verhaeltnis": round(float(r.sum() / dd), 2), "t": round(float(w.mean() / w.std(ddof=1) * np.sqrt(len(w))), 2)}


def aktien(d: Path) -> dict:
    kurse = {}
    for f in sorted((d / "yahoo_1d").glob("*.npz")):
        q = np.load(f)
        kurse[f.stem] = dict(zip(q["t"].astype(np.int64).tolist(), q["c"].astype(float).tolist(), strict=True))
    tage = sorted(set().union(*[set(k) for k in kurse.values()]))
    ende = [a for a, b in zip(tage, [*tage[1:], None], strict=True) if b is None or datetime.fromtimestamp(a * 86400, UTC).month != datetime.fromtimestamp(b * 86400, UTC).month]
    P = np.array([[kurse[s].get(t, np.nan) for t in ende] for s in kurse])
    reihe, alt = [], set()
    for m in range(12, len(ende) - 1):
        kraft, folge = P[:, m - 1] / P[:, m - 12] - 1, P[:, m + 1] / P[:, m] - 1
        da = np.flatnonzero(np.isfinite(kraft) & np.isfinite(folge))
        wahl = set(da[np.argsort(-kraft[da])[:5]].tolist())
        kost = 2 * 0.0015 * len(wahl - alt) / 5
        alt = wahl
        reihe.append((datetime.fromtimestamp(ende[m + 1] * 86400, UTC).year, float(folge[list(wahl)].mean() - kost), float(folge[da].mean())))

    def teil(a: int, b: int) -> dict:
        x = np.array([(q[1], q[2]) for q in reihe if a <= q[0] <= b])
        e = x[:, 0] - x[:, 1]
        k = np.cumprod(1 + x[:, 0])
        return {"monate": len(x), "jahr_pct": round(float((k[-1] ** (12 / len(x)) - 1) * 100), 1), "alle60_jahr_pct": round(float((np.prod(1 + x[:, 1]) ** (12 / len(x)) - 1) * 100), 1),
                "mehr_je_monat_pct": round(float(e.mean() * 100), 2), "t": round(float(e.mean() / e.std(ddof=1) * np.sqrt(len(e))), 2),
                "rueckgang_pct": round(float((1 - k / np.maximum.accumulate(k)).max() * 100), 1), "monate_plus": round(float((x[:, 0] > 0).mean()), 2)}

    e = teil(2005, 2015)
    aus = {"entwicklung": e}
    if e["mehr_je_monat_pct"] > 0 and e["t"] >= 2.24:
        aus["pruefung"] = teil(2016, 2026)
    aus["bestanden"] = bool("pruefung" in aus and aus["pruefung"]["mehr_je_monat_pct"] > 0 and aus["pruefung"]["t"] >= 1.65)
    return aus


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    x = ap.parse_args()
    d = Path(x.daten)
    X, y, ein, aus, kern, roh = merkmale(d, sorted(f.stem for f in (d / "fund").glob("*.npz")))
    print("Trades", len(y), "davon Kern", int(kern.sum()))
    erg: dict = {"filter": filter_test(X, y, ein, aus, kern)}
    sig = {c: signale(*roh[c], H) for c in KERN}
    n: dict = {}
    zeit = {"entwicklung": (ms(2021, 1), ms(2024, 1)), "pruefung": (ms(2024, 1), ms(2026, 12))}
    for z, w in zeit.items():
        n[z] = {k: bilanz([t for c in KERN for t in nachkauf(sig[c], roh[c][0], roh[c][1], *w, m)], *w) for k, m in (("S1", False), ("N", True))}
        if n[z]["N"]["verhaeltnis"] <= n[z]["S1"]["verhaeltnis"]:
            break
    n["bestanden"] = bool("pruefung" in n and n["pruefung"]["N"]["verhaeltnis"] > n["pruefung"]["S1"]["verhaeltnis"] and n["pruefung"]["N"]["t"] >= 1.65)
    erg["nachkauf"], erg["aktien"] = n, aktien(d)
    print(json.dumps(erg, indent=1, ensure_ascii=False))
    Path(x.out).write_text(json.dumps(erg, indent=1, ensure_ascii=False), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
