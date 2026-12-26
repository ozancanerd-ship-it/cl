#!/usr/bin/env python3
"""Relative Staerke ueber viele Coins, genau nach docs/PRAEREGISTRIERUNG-RANGSTAERKE-2026-12.md.

    python3 scripts/rangstaerke_studie.py --npz tage.npz --out docs/RANGSTAERKE-2026-12-ERGEBNIS.json

npz: je Symbol ein Feld [Tag seit 1970, Eroeffnung, Schluss, Umsatz USDT].
"""

from __future__ import annotations

import argparse
import json
from datetime import UTC, date, datetime
from pathlib import Path

import numpy as np

HALTEN, TOP, UNIVERSUM, MIN_TAGE = 4, 5, 30, 90
VARIANTEN = [(bau, lb) for bau in ("M", "LS") for lb in (7, 14, 28)]


def tag(j: int, m: int, d: int) -> int:
    return (date(j, m, d) - date(1970, 1, 1)).days


def matrizen(npz: str):
    z = np.load(npz)
    t0 = min(int(z[s][0, 0]) for s in z.files)
    t1 = max(int(z[s][-1, 0]) for s in z.files)
    namen: list[str] = []
    teile = []
    for s in z.files:
        a = z[s]
        # Luecke von 3+ Tagen: oft ein neuer Token unter altem Kuerzel (LUNA) oder eine
        # Umstellung. Danach zaehlt der Coin als neu, sonst entstuenden Phantasie-Renditen.
        for k, x in enumerate(np.split(a, np.flatnonzero(np.diff(a[:, 0]) >= 3) + 1)):
            namen.append(s if k == 0 else f"{s}#{k}")
            teile.append(x)
    o, c, q = (np.full((t1 - t0 + 1, len(teile)), np.nan) for _ in range(3))
    for i, x in enumerate(teile):
        z_ = x[:, 0].astype(int) - t0
        o[z_, i], c[z_, i], q[z_, i] = x[:, 1], x[:, 2], x[:, 3]
    return t0, namen, o, c, q


def lauf(t0, namen, o, c, q, bau: str, lb: int, von: int, bis: int, kosten_seite: float, fund: float = 0.0003,
         versatz: int = 0, universum_halten: bool = False):
    btc = namen.index("BTCUSDT")
    n = len(namen)
    w = np.zeros(n)
    zeit, rend, gewaehlt = [], [], []
    for t in range(von - t0 + versatz, bis - t0 - HALTEN - 1, HALTEN):
        ok = (np.isfinite(c[t - MIN_TAGE + 1 : t + 1]).sum(0) >= MIN_TAGE) & np.isfinite(o[t + 1])
        med = np.where(ok, np.nanmedian(np.where(ok, q[t - 29 : t + 1], 0.0), axis=0), -1)
        uni = np.argsort(-med)[:UNIVERSUM]
        uni = uni[med[uni] > 0]
        neu = np.zeros(n)
        sig = c[t, uni] / c[t - lb, uni] - 1
        rang = uni[np.argsort(-sig)]
        if universum_halten:
            neu[uni] = 1 / len(uni)
        elif bau == "M":
            if c[t, btc] > np.nanmean(c[t - 49 : t + 1, btc]):
                neu[rang[:TOP]] = 1 / TOP
        else:
            neu[rang[:TOP]] = 0.5 / TOP
            neu[rang[-TOP:]] = -0.5 / TOP
        r = np.zeros(n)
        for i in np.flatnonzero(neu):
            ende = o[t + 1 + HALTEN, i]
            if not np.isfinite(ende):  # ausgelistet
                rest = c[t + 1 : t + 1 + HALTEN, i]
                ende = rest[np.isfinite(rest)][-1] * (0.8 if neu[i] > 0 else 1.0)
            r[i] = ende / o[t + 1, i] - 1
        brutto = float(neu @ r)
        netto = brutto - np.abs(neu - w).sum() * kosten_seite - np.abs(neu).sum() * fund * HALTEN
        w = neu * (1 + r) / (1 + brutto) if brutto > -1 else np.zeros(n)
        zeit.append(t0 + t + 1)
        rend.append(max(netto, -1.0))
        gewaehlt.append([namen[i] for i in np.flatnonzero(neu)])
    return np.array(zeit), np.array(rend), gewaehlt


def kennzahlen(zeit, r) -> dict:
    kurve = np.cumprod(1 + r)
    hoch = np.maximum.accumulate(np.concatenate([[1.0], kurve]))[1:]
    rng = np.random.default_rng(7)
    k = 6
    n = len(r)
    st = rng.integers(0, n - k + 1, size=(5000, n // k + 1))
    mittel = np.array([np.concatenate([r[a : a + k] for a in z])[:n].mean() for z in st])
    jahre = np.array([datetime.fromtimestamp(int(t) * 86400, UTC).year for t in zeit])
    return {"n": n, "mittel_pct": round(float(r.mean() * 100), 3),
            "sharpe": round(float(r.mean() / r.std() * np.sqrt(365 / HALTEN)), 2) if r.std() > 0 else 0.0,
            "unten90_pct": round(float(np.quantile(mittel, 0.05) * 100), 3),
            "oben90_pct": round(float(np.quantile(mittel, 0.95) * 100), 3),
            "gesamt_pct": round(float((kurve[-1] - 1) * 100), 1), "rueckgang_pct": round(float((1 - kurve / hoch).max() * 100), 1),
            "jahre_pct": {str(j): round(float((np.prod(1 + r[jahre == j]) - 1) * 100), 1) for j in sorted(set(jahre))}}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--npz", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    d = matrizen(a.npz)
    ent, pruef, ende = tag(2021, 1, 1), tag(2024, 1, 1), tag(2026, 12, 1)
    k, bybit = 0.0015, 0.0035
    entw = {f"{b}{lb}": kennzahlen(*lauf(*d, b, lb, ent, pruef, k)[:2]) for b, lb in VARIANTEN}
    wahl = max(entw, key=lambda x: entw[x]["sharpe"])
    bau, lb = ("LS", int(wahl[2:])) if wahl.startswith("LS") else ("M", int(wahl[1:]))
    z, r, gew = lauf(*d, bau, lb, pruef, ende, k)
    p = kennzahlen(z, r)
    nachbarn = {f"{bau}{x}": kennzahlen(*lauf(*d, bau, x, pruef, ende, k)[:2])["mittel_pct"] for x in (7, 14, 28) if x != lb}
    versatz = [kennzahlen(*lauf(*d, bau, lb, pruef, ende, k, versatz=v)[:2])["mittel_pct"] for v in range(HALTEN)]
    t0, namen, _, c, _ = d
    btc = c[:, namen.index("BTCUSDT")]
    regeln = {"1_mittel_und_untergrenze": p["mittel_pct"] > 0 and p["unten90_pct"] > 0,
              "2_zwei_von_drei_jahren": sum(v > 0 for v in p["jahre_pct"].values()) >= 2,
              "3_rueckgang_max_35": p["rueckgang_pct"] <= 35,
              "4_nachbarn_im_mittel_positiv": float(np.mean(list(nachbarn.values()))) > 0,
              "5_versatz_mittel_positiv": float(np.mean(versatz)) > 0}
    aus = {"entwicklung": entw, "wahl": wahl, "pruefung": p, "nachbarn_mittel_pct": nachbarn, "versatz_mittel_pct": versatz,
           "pruefung_bybit_spot": kennzahlen(*lauf(*d, bau, lb, pruef, ende, bybit)[:2]),
           "pruefung_ohne_kosten": kennzahlen(*lauf(*d, bau, lb, pruef, ende, 0.0, 0.0)[:2]),
           "btc_halten_pct": round(float((btc[ende - 1 - t0] / btc[pruef - t0] - 1) * 100), 1),
           "universum_halten": kennzahlen(*lauf(*d, "M", 7, pruef, ende, k, 0.0, universum_halten=True)[:2]),
           "regeln": regeln, "bestanden": all(regeln.values()), "symbole": len(namen), "letzte_auswahl": gew[-1]}
    Path(a.out).write_text(json.dumps(aus, ensure_ascii=False, indent=1, default=bool), encoding="utf-8")
    print(json.dumps(aus, ensure_ascii=False, indent=1, default=bool))


if __name__ == "__main__":
    main()
