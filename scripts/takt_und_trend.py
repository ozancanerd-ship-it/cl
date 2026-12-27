#!/usr/bin/env python3
"""Test A (Takt) und Test B (Trend-Ensemble), docs/PRAEREGISTRIERUNG-V7-TAKT-UND-TREND-2026-12.md.

    python3 scripts/takt_und_trend.py --daten /home/claude/daten --out docs/TAKT-UND-TREND-2026-12-ERGEBNIS.json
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
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]
from regime_studie import kennzahlen  # noqa: E402

from trading_agent.kurzfrist.engine import H4, M15, Einstieg, H, Kosten, Reihe, simuliere  # noqa: E402

COINS = ("BTC", "ETH", "SOL")
FUT = Kosten(0.10, 0.0, funding_pct_tag=0.03)
TAGE = (5, 10, 20, 30, 60, 90, 150, 250, 360)


def ms(j: int, m: int, t: int = 1) -> int:
    return int(datetime(j, m, t, tzinfo=UTC).timestamp() * 1000)


def b4(fenster: int) -> Einstieg:
    return Einstieg("E1", {"fenster": fenster, "bestaetigung": True, "tagestrend": True})


def schiebe(r: Reihe, d: int) -> Reihe:
    return Reihe(r.t - d, r.o, r.h, r.l, r.c, r.v)


def vier_stunden(r1: Reihe, versatz: int) -> Reihe:
    """4H-Kerzen aus 1H, Beginn um ``versatz`` Stunden verschoben. Nur vollstaendige Kerzen."""
    g = (r1.t - versatz * H) // H4
    start = np.nonzero(np.diff(g, prepend=g[0] - 1))[0]
    start = np.array([i for i in start if i + 3 < len(g) and g[i + 3] == g[i]])
    j = start[:, None] + np.arange(4)
    return Reihe(g[start] * H4 + versatz * H, r1.o[start], r1.h[j].max(1), r1.l[j].min(1), r1.c[start + 3], r1.v[j].sum(1))


def takt(d: Path) -> dict:
    zeit = {"entwicklung_2021_2023": (ms(2021, 1), ms(2024, 1)), "pruefung_2024_2026": (ms(2024, 1), ms(2026, 12))}
    out: dict = {}
    for z, (von, bis) in zeit.items():
        alle: dict[str, list] = {k: [] for k in ("T4", "R4", "T1", "T15")}
        for c in COINS:
            k = {tf: Reihe.aus_npz(d / "npz" / f"{c}_{tf}.npz") for tf in ("15m", "1h", "4h", "1d")}
            alle["T4"] += simuliere(c, k["4h"], k["4h"], k["15m"], b4(12), "X2", FUT, von, bis, H4, rd=k["1d"])
            alle["T1"] += simuliere(c, k["1h"], k["4h"], k["15m"], b4(48), "X2", FUT, von, bis, H, rd=k["1d"])
            alle["T15"] += simuliere(c, k["15m"], k["4h"], k["15m"], b4(192), "X2", FUT, von, bis, M15, rd=k["1d"])
            kand = []
            for v in range(4):
                s, r4 = v * H, vier_stunden(k["1h"], v)
                r4 = schiebe(r4, s)
                for t in simuliere(c, r4, r4, schiebe(k["15m"], s), b4(12), "X2", FUT, von - s, bis - s, H4, rd=schiebe(k["1d"], s)):
                    kand.append((t.einstieg_t + s, t.ausstieg_t + s, t))
            frei = 0
            for ein, aus, t in sorted(kand, key=lambda x: x[0]):
                if ein >= frei:
                    alle["R4"].append(t)
                    frei = aus
        out[z] = {n: {**kennzahlen([t.r for t in x]), "coins": {c: round(float(np.mean([t.r for t in x if t.coin == c])), 3) for c in COINS}} for n, x in alle.items()}
    e, p = out["entwicklung_2021_2023"], out["pruefung_2024_2026"]
    wahl = max(("R4", "T1", "T15"), key=lambda n: e[n]["summe_r"])
    out["kandidat"] = wahl
    out["bestanden"] = bool(p[wahl]["mittel_r"] > 0 and p[wahl]["mittel_r"] >= p["T4"]["mittel_r"] and p[wahl]["summe_r"] > p["T4"]["summe_r"])
    return out


def yahoo(sym: str) -> tuple[np.ndarray, np.ndarray]:
    u = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}-USD?period1=1262304000&period2={int(time.time())}&interval=1d"
    with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=40) as f:
        r = json.load(f)["chart"]["result"][0]
    t = np.array(r["timestamp"]) // 86400
    c = np.array([np.nan if x is None else x for x in r["indicators"]["quote"][0]["close"]], float)
    ok = np.isfinite(c) & (t < int(time.time()) // 86400)   # nur abgeschlossene Tage
    return t[ok], c[ok]


def ensemble_gewicht(c: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(Zielgewicht nach Schwelle, Anteil aktiver Modelle), bekannt am Schluss jedes Tages."""
    n = len(c)
    aktiv = np.zeros(n)
    for L in TAGE:
        pos, stop = False, 0.0
        for i in range(L - 1, n):
            w = c[i - L + 1 : i + 1]
            mitte = (w.max() + w.min()) / 2
            if pos and c[i] <= stop:
                pos = False
            elif not pos and c[i] >= w.max():
                pos, stop = True, mitte
            elif pos:
                stop = max(stop, mitte)
            aktiv[i] += pos
    aktiv /= len(TAGE)
    r = np.diff(np.log(c), prepend=np.log(c[0]))
    g = np.zeros(n)
    for i in range(90, n):
        ziel = aktiv[i] * min(0.25 / (r[i - 89 : i + 1].std(ddof=1) * np.sqrt(365)), 1.0)
        alt = g[i - 1]
        g[i] = ziel if aktiv[i] != aktiv[i - 1] or alt == 0 or abs(ziel / alt - 1) > 0.2 else alt
    return g, aktiv


def kenn(r: np.ndarray) -> dict:
    k = np.cumprod(1 + r)
    dd = (k / np.maximum.accumulate(np.concatenate([[1.0], k]))[1:] - 1).min()
    s = r.std(ddof=1)
    return {"tage": len(r), "gesamt_pct": round(100 * (k[-1] - 1), 2), "pro_jahr_pct": round(100 * (k[-1] ** (365 / len(r)) - 1), 2),
            "vola_pct": round(100 * s * np.sqrt(365), 1), "sharpe": round(float(r.mean() / s * np.sqrt(365)), 2) if s > 0 else None, "max_dd_pct": round(100 * dd, 1)}


def trend() -> dict:
    daten = {c: yahoo(c) for c in COINS}
    tage = np.arange(datetime(2021, 1, 1, tzinfo=UTC).timestamp() // 86400, datetime(2026, 12, 27, tzinfo=UTC).timestamp() // 86400).astype(int)
    netto = {"kraken_futures": np.zeros(len(tage)), "bybit_spot": np.zeros(len(tage))}
    halten, einsatz, je = np.zeros(len(tage)), np.zeros(len(tage)), {}
    for c, (t, k) in daten.items():
        g, aktiv = ensemble_gewicht(k)
        i = np.searchsorted(t, tage)
        assert (t[i] == tage).all(), f"{c}: fehlende Tage"
        r = k[i] / k[i - 1] - 1
        gv, um = g[i - 1], abs(g[i - 1] - g[i - 2])
        kr = gv * r - um * 0.0010 - gv * 0.0003
        netto["kraken_futures"] += kr / 3
        netto["bybit_spot"] += (gv * r - um * 0.0030) / 3
        halten += r / 3
        einsatz += gv / 3
        je[c] = {"ab_2021": kenn(kr), "nach_papier": kenn(kr[tage >= HP]), "jetzt_modelle_long": int(round(aktiv[-1] * 9)), "jetzt_gewicht_pct": round(100 * float(g[-1]), 1), "stand": str(np.datetime64(int(t[-1]), "D"))}
    aus: dict = {"coins": je, "einsatz_mittel_pct": round(100 * float(einsatz.mean()), 1)}
    for name, m in {"ab_2021": tage > 0, "nach_papier_2025_04": tage >= HP}.items():
        h = halten[m]
        ref = h * netto["kraken_futures"][m].std() / h.std()
        aus[name] = {**{x: kenn(v[m]) for x, v in netto.items()}, "halten": kenn(h), "halten_plus_bargeld": kenn(ref)}
    jahr = np.array([datetime.fromtimestamp(int(x) * 86400, UTC).year for x in tage])
    aus["jahre_kraken_pct"] = {int(j): kenn(netto["kraken_futures"][jahr == j])["gesamt_pct"] for j in np.unique(jahr)}
    aus["jahre_halten_pct"] = {int(j): kenn(halten[jahr == j])["gesamt_pct"] for j in np.unique(jahr)}
    rng = np.random.default_rng(1)
    for name, x in {"ab_2021": netto["kraken_futures"], "nach_papier": netto["kraken_futures"][tage >= HP]}.items():
        b = 20
        st = rng.integers(0, len(x) - b, (4000, len(x) // b))
        z = np.array([x[(s[:, None] + np.arange(b)).ravel()].mean() * 365 * 100 for s in st])
        aus[f"bootstrap_{name}_pct_jahr"] = [round(float(v), 1) for v in np.quantile(z, [0.05, 0.5, 0.95])]
    a, p = aus["ab_2021"]["kraken_futures"], aus["nach_papier_2025_04"]
    aus["regeln"] = {"1_positiv_nach_papier": p["kraken_futures"]["gesamt_pct"] > 0, "2_besser_als_halten_plus_bargeld": p["kraken_futures"]["sharpe"] > p["halten_plus_bargeld"]["sharpe"],
                     "3_sharpe_und_rueckgang": a["sharpe"] >= 0.8 and a["max_dd_pct"] >= -20}
    aus["bestanden"] = all(aus["regeln"].values())
    return aus


HP = int(datetime(2025, 4, 1, tzinfo=UTC).timestamp() // 86400)

if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    erg = {"trend": trend(), "takt": takt(Path(a.daten))}
    Path(a.out).write_text(json.dumps(erg, ensure_ascii=False, indent=1, default=lambda x: x.item()), encoding="utf-8")
    print(json.dumps(erg, ensure_ascii=False, indent=1, default=lambda x: x.item()))
