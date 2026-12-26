#!/usr/bin/env python3
"""V6 nach docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-V6-2026-12.md. Nach dem ersten Lauf nicht anpassen.

    python3 scripts/kurzfrist_v6.py --daten /home/claude/daten --out docs/KURZFRIST-ENGINE-V6-2026-12-ERGEBNIS.json

Ordner in --daten: npz (BTC/ETH/SOL), npz_test (8 Coins), neu (10 Coins, 15m/1d), tak (alle, 4h
mit Feld tq = aggressive Kaeufe in USD), fund (Finanzierung je Zahlung).
"""

from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "scripts"))
from kurzfrist_studie import mc_drawdown  # noqa: E402
from regime_studie import kennzahlen  # noqa: E402

from trading_agent.kurzfrist.engine import H4, Einstieg, Kosten, Reihe, richtung_4h, simuliere  # noqa: E402

GROSS = ("BTC", "ETH", "SOL")
ACHT = ("XRP", "BNB", "ADA", "DOGE", "LINK", "AVAX", "LTC", "DOT")
NEU = ("TRX", "BCH", "ATOM", "UNI", "NEAR", "FIL", "ETC", "XLM", "AAVE", "ALGO")
BAUSTEINE = ("F1", "F2", "F3", "F4", "F5", "F6")


def ms(j: int, m: int) -> int:
    return int(datetime(j, m, 1, tzinfo=UTC).timestamp() * 1000)


START, OOS, ENDE = ms(2021, 1), ms(2024, 1), ms(2026, 12)
KOSTEN = Kosten(0.10, 0.0, limit_pct=0.02, funding_pct_tag=0.03)


@lru_cache(4)
def richtung(d: str, coin: str) -> tuple[np.ndarray, np.ndarray]:
    r = Reihe.aus_npz(Path(d) / "tak" / f"{coin}_4h.npz")
    return r.t, richtung_4h(r)


def lauf(d: str, coin: str, an: frozenset[str], von: int, bis: int) -> list[tuple[int, int, float]]:
    p = Path(d)
    ordner = "npz" if coin in GROSS else "npz_test" if coin in ACHT else "neu"
    r4 = Reihe.aus_npz(p / "tak" / f"{coin}_4h.npz")
    r15, rd = (Reihe.aus_npz(p / ordner / f"{coin}_{tf}.npz") for tf in ("15m", "1d"))
    _, ri = richtung(d, coin)  # Seite eines Signals = 4H-Richtung dieser Kerze
    m = np.ones(len(r4.t), dtype=bool)
    if "F1" in an:
        z = np.load(p / "tak" / f"{coin}_4h.npz")
        anteil = z["tq"] / np.where(z["q"] > 0, z["q"], np.nan)
        m &= np.where(ri == 1, anteil >= 0.52, anteil <= 0.48)
    if "F2" in an:
        f = np.load(p / "fund" / f"{coin}.npz")
        je8 = f["f"] * 8 / f["std"]
        summe = np.concatenate([[0.0], np.cumsum(je8)])
        k = np.searchsorted(f["t"], r4.t + H4, side="right")
        mittel = np.where(k >= 9, (summe[k] - summe[np.maximum(k - 9, 0)]) / 9, np.nan)
        m &= np.where(ri == 1, mittel <= 0.0002, mittel >= 0.0)
    if "F3" in an:
        tb, rb = richtung(d, "ETH" if coin == "BTC" else "BTC")
        j = np.clip(np.searchsorted(tb, r4.t), 0, len(tb) - 1)
        m &= (tb[j] == r4.t) & (rb[j] == ri)
    e = Einstieg("E1", {"fenster": 30 if "F4" in an else 12, "bestaetigung": True, "tagestrend": True})
    tr = simuliere(coin, r4, r4, r15, e, "X2", KOSTEN, von, bis, H4, rd=rd, maske=m,
                   frueh_h=24 if "F5" in an else None, limit_schluss="F6" in an)
    return [(t.einstieg_t, t.seite, t.r) for t in tr]


def _job(a: tuple) -> tuple:
    return a, lauf(*a)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    leer: frozenset[str] = frozenset()
    r_von = lambda erg, an, coins: [t[2] for c in coins for t in erg[(c, an)]]  # noqa: E731
    with ProcessPoolExecutor(2) as ex:
        def rechne(coins: tuple[str, ...], sets: list[frozenset[str]], von: int, bis: int) -> dict:
            jobs = [(a.daten, c, s, von, bis) for c in coins for s in sets]
            return {(j[1], j[2]): t for j, t in ex.map(_job, jobs)}

        sets = [leer] + [frozenset([b]) for b in BAUSTEINE]
        dev = rechne(GROSS + ACHT, sets, START, OOS)
        basis = {g: kennzahlen(r_von(dev, leer, cs)) for g, cs in (("alle", GROSS + ACHT), ("gross", GROSS), ("acht", ACHT))}
        print("V3 Entwicklung", {g: (v["n"], v["mittel_r"]) for g, v in basis.items()}, flush=True)
        entw, gewaehlt = {}, []
        for b in BAUSTEINE:
            s = frozenset([b])
            k = {g: kennzahlen(r_von(dev, s, cs)) for g, cs in (("alle", GROSS + ACHT), ("gross", GROSS), ("acht", ACHT))}
            diff = {g: round(k[g]["mittel_r"] - basis[g]["mittel_r"], 3) for g in k}
            ok = diff["alle"] >= 0.03 and diff["gross"] >= 0 and diff["acht"] >= 0
            entw[b] = {**k, "differenz": diff, "uebernommen": ok}
            if ok:
                gewaehlt.append(b)
            print(b, "n", k["alle"]["n"], "Ø", k["alle"]["mittel_r"], "Differenz", diff, "->", ok, flush=True)
        out: dict = {"erzeugt": datetime.now(UTC).isoformat(),
                     "registrierung": "docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-V6-2026-12.md",
                     "entwicklung_v3": basis, "entwicklung": entw, "v6": gewaehlt, "bestanden": False}
        if gewaehlt:
            v6 = frozenset(gewaehlt)
            pa, pb = rechne(GROSS, [leer, v6], OOS, ENDE), rechne(NEU, [leer, v6], START, ENDE)
            out["pruefung"] = {}
            for name, erg, coins in (("A", pa, GROSS), ("B", pb, NEU)):
                out["pruefung"][name] = {
                    v: {"gesamt": kennzahlen(r_von(erg, s, coins)),
                        "long": kennzahlen([t[2] for c in coins for t in erg[(c, s)] if t[1] == 1]),
                        "short": kennzahlen([t[2] for c in coins for t in erg[(c, s)] if t[1] == -1]),
                        "coins": {c: kennzahlen(r_von(erg, s, (c,))) for c in coins}}
                    for v, s in (("v3", leer), ("v6", v6))}
            ga, gb = (out["pruefung"][x]["v6"]["gesamt"] for x in "AB")
            va, vb = (out["pruefung"][x]["v3"]["gesamt"] for x in "AB")
            pos = sum(1 for v in out["pruefung"]["B"]["v6"]["coins"].values() if v.get("mittel_r", -1) > 0)
            dd = mc_drawdown(r_von(pa, v6, GROSS))
            dd3 = mc_drawdown(r_von(pa, leer, GROSS))
            regeln = {"1_A": ga["n"] >= 30 and ga["mittel_r"] > 0 and ga["mittel_r"] - ga["ci95"] > -0.10,
                      "2_B": gb["mittel_r"] > 0 and pos >= 6,
                      "3_besser_als_v3": ga["mittel_r"] > va["mittel_r"] and gb["mittel_r"] > vb["mittel_r"],
                      "4_drawdown": dd["p95"] <= 25.0}
            out.update(b_coins_positiv=pos, mc_dd_1pct={"v6": dd, "v3": dd3}, regeln=regeln, bestanden=all(regeln.values()))
            for x in "AB":
                for v in ("v3", "v6"):
                    g = out["pruefung"][x]
                    print(x, v, {k: (g[v][k].get("n"), g[v][k].get("mittel_r"), g[v][k].get("ci95")) for k in ("gesamt", "long", "short")})
            print("B positiv", pos, "DD", dd, dd3, regeln)
    print("V6 =", gewaehlt, "bestanden:", out["bestanden"])
    Path(a.out).write_text(json.dumps(out, ensure_ascii=False, indent=1, default=lambda x: x.item()), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
