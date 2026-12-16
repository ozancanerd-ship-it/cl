#!/usr/bin/env python3
"""Lauf und Auswertung der Kurzfrist-Engine nach docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-2026-12.md.

    python3 scripts/kurzfrist_studie.py --npz /pfad/npz --out docs/KURZFRIST-ENGINE-2026-12-ERGEBNIS.json

Setzt die Bestehensregeln 1:1 um. Nach dem ersten Lauf nicht mehr anpassen.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "scripts"))
from regime_studie import Tag, kennzahlen  # noqa: E402

from trading_agent.kurzfrist.engine import (  # noqa: E402
    H,
    H4,
    STANDARD,
    Einstieg,
    Kosten,
    Reihe,
    simuliere,
    variiere,
)

COINS = ("BTC", "ETH", "SOL")
START = int(datetime(2021, 1, 1, tzinfo=UTC).timestamp() * 1000)
OOS = int(datetime(2024, 1, 1, tzinfo=UTC).timestamp() * 1000)
ENDE = int(datetime(2026, 12, 1, tzinfo=UTC).timestamp() * 1000)


def iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, UTC).isoformat()


#: Version -> (Setup-Ebene, Kerzenlaenge, Einstiege mit Parametern)
VERSIONEN: dict[int, tuple[str, int, dict[str, dict[str, float]]]] = {
    1: ("1h", H, {"E1": {}, "E2": {}, "E3": {}, "E4": {}}),
    2: ("4h", H4, {"E1": {"fenster": 12}, "E4": {"fenster": 30}}),
    # V3: Bausteine B0..B4 auf V2 E1 (Name -> Parameter, alle Art E1)
    3: ("4h", H4, {
        "B0": {"fenster": 12},
        "B1": {"fenster": 12, "bestaetigung": True},
        "B2": {"fenster": 12, "tagestrend": True},
        "B3": {"fenster": 12, "retest": True},
        "B4": {"fenster": 12, "bestaetigung": True, "tagestrend": True},
    }),
}
VERSIONEN[5] = ("4h", H4, {
    "B4": {"fenster": 12, "bestaetigung": True, "tagestrend": True},
    "B0": {"fenster": 12},
})
AUSSTIEGE_JE_VERSION = {1: ("X1", "X2"), 2: ("X1", "X2"), 3: ("X2", "X3", "X4", "X5"), 5: ("X2",)}
VERSION = 1


def lauf(daten: dict[str, dict[str, Reihe]], e: Einstieg, x: str, k: Kosten) -> list[dict[str, Any]]:
    ebene, tf, _ = VERSIONEN[VERSION]
    out = []
    for coin in COINS:
        d = daten[coin]
        for t in simuliere(coin, d[ebene], d["4h"], d["15m"], e, x, k, START, ENDE, tf,
                           rd=d.get("1d")):
            out.append({"coin": coin, "t": t.einstieg_t, "seite": t.seite, "r": t.r,
                        "grund": t.grund, "stunden": t.stunden, "risiko_pct": t.risiko_pct,
                        "brutto_pct": t.brutto_pct})
    out.sort(key=lambda z: z["t"])
    return out


def mc_drawdown(r: list[float], risiko: float = 0.01, n: int = 5000, seed: int = 7) -> dict[str, float]:
    if not r:
        return {"p50": 0.0, "p95": 0.0}
    rng = np.random.default_rng(seed)
    a = np.array(r)
    dds = []
    for _ in range(n):
        eq = np.cumprod(1 + risiko * rng.permutation(a))
        hoch = np.maximum.accumulate(np.concatenate([[1.0], eq]))[1:]
        dds.append(float(((hoch - eq) / hoch).max()))
    return {"p50": round(float(np.quantile(dds, 0.5)) * 100, 1),
            "p95": round(float(np.quantile(dds, 0.95)) * 100, 1)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--npz", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--version", type=int, default=1, choices=[1, 2, 3, 5])
    args = ap.parse_args()
    global VERSION
    VERSION = args.version
    npz = Path(args.npz)
    daten = {c: {tf: Reihe.aus_npz(npz / f"{c}_{tf}.npz") for tf in ("1h", "4h", "15m", "1d")} for c in COINS}
    btc = Tag(npz / "BTC_1d.npz")
    # Bybit EU: 0,25 % je Seite (Maker = Taker), + 0,05 % Slippage bei Marktorder;
    # Limit-Einstieg (Retest) nur Gebuehr. Vergleich: 0,1 % Gebuehr.
    k6, k3 = Kosten(0.30, 0.05, limit_pct=0.25), Kosten(0.15, 0.05, limit_pct=0.10)
    if VERSION == 5:
        # V5: Futures-Kosten (Kraken Stufe 1): 0,05 % Taker + 0,05 % Slippage je Seite,
        # Funding 0,03 %/Tag fuer beide Seiten; kein Leihzins. Vergleich: Bybit-EU-Spot.
        k6 = Kosten(0.10, 0.0, funding_pct_tag=0.03)
        k3 = Kosten(0.30, 0.05)

    def regime(trs: list[dict[str, Any]]) -> None:
        for z in trs:
            z["trend"], z["vola"] = btc.an(iso(z["t"]))

    def ber(trs: list[dict[str, Any]]) -> dict[str, Any]:
        return kennzahlen([z["r"] for z in trs])

    ergebnisse: dict[str, Any] = {}
    for art, p in VERSIONEN[VERSION][2].items():
        for x in AUSSTIEGE_JE_VERSION[VERSION]:
            name = f"{art}-{x}"
            e = Einstieg("E1" if VERSION in (3, 5) else art, p)
            trs = lauf(daten, e, x, k6)
            regime(trs)
            is_ = [z for z in trs if z["t"] < OOS]
            oos = [z for z in trs if z["t"] >= OOS]
            r3 = lauf(daten, e, x, k3)
            res: dict[str, Any] = {
                "is": ber(is_), "oos": ber(oos), "gesamt": ber(trs),
                "oos_kosten_0_3": ber([z for z in r3 if z["t"] >= OOS]),
                "long_oos": ber([z for z in oos if z["seite"] == 1]),
                "short_oos": ber([z for z in oos if z["seite"] == -1]),
                "trend": {g: ber([z for z in trs if z["trend"] == g]) for g in ("bulle", "baer", "seitwaerts")},
                "vola": {g: ber([z for z in trs if z["vola"] == g]) for g in ("niedrig", "mittel", "hoch")},
                "coins": {c: ber([z for z in trs if z["coin"] == c]) for c in COINS},
                "jahre": {j: ber([z for z in trs if iso(z["t"])[:4] == j]) for j in
                          sorted({iso(z["t"])[:4] for z in trs})},
                "ausstiege": {g: sum(1 for z in trs if z["grund"] == g) for g in
                              sorted({z["grund"] for z in trs})},
                "stunden_median": round(float(np.median([z["stunden"] for z in trs])), 1) if trs else None,
                "mc_dd_oos_1pct": mc_drawdown([z["r"] for z in oos]),
            }
            reg = []
            reg.append(res["is"].get("mittel_r", -1) > 0)
            o = res["oos"]
            reg.append(o.get("n", 0) >= 30 and o.get("mittel_r", -1) > 0 and o.get("unten", -1) > -0.10)
            reg.append(sum(1 for v in res["trend"].values() if v.get("n", 0) >= 20 and v.get("mittel_r", -1) > 0) >= 2)
            reg.append(sum(1 for v in res["coins"].values() if v.get("mittel_r", -1) > 0) >= 2)
            reg.append(res["mc_dd_oos_1pct"]["p95"] <= 25.0)
            robust = None
            if all(reg):
                werte = []
                for kk in STANDARD[e.art]:
                    for f in (0.8, 1.2):
                        rv = lauf(daten, variiere(e, kk, f), x, k6)
                        ro = [z["r"] for z in rv if z["t"] >= OOS]
                        werte.append({"param": kk, "faktor": f, "n": len(ro),
                                      "mittel_r": round(sum(ro) / len(ro), 3) if ro else None})
                anteil = sum(1 for w in werte if (w["mittel_r"] or -1) > 0) / len(werte)
                robust = {"abwandlungen": werte, "anteil_positiv": round(anteil, 2)}
                reg.append(anteil >= 0.75)
            else:
                reg.append(False)
            reg = [bool(v) for v in reg]
            res["_trades"] = trs
            res["regeln"] = dict(zip(["1_is_positiv", "2_oos", "3_regime", "4_coins", "5_mc_dd", "6_robust"], reg, strict=True))
            res["robustheit"] = robust
            res["bestanden"] = all(reg)
            ergebnisse[name] = res
            o = res["oos"]
            print(f"{name}: IS n={res['is'].get('n')} Ø={res['is'].get('mittel_r')} | OOS n={o.get('n')} "
                  f"Ø={o.get('mittel_r')}±{o.get('ci95')} | bestanden={res['bestanden']}", flush=True)

    zusatz: dict[str, Any] = {}
    if VERSION == 3:
        # Haupt-Kandidat: hoechster IS-Durchschnitt (n >= 60) — nur er zaehlt
        wahl = [(v["is"].get("mittel_r", -9), k) for k, v in ergebnisse.items() if v["is"].get("n", 0) >= 60]
        haupt = max(wahl)[1] if wahl else None
        for k, v in ergebnisse.items():
            v["hauptkandidat"] = k == haupt
            if k != haupt:
                v["bestanden_wenn_ausgewaehlt"] = v["bestanden"]
                v["bestanden"] = False
        # Je Coin: beste Kombination aus IS (n >= 25), dann einmal OOS
        je_coin = {}
        for c in COINS:
            kand = []
            for k, v in ergebnisse.items():
                r_is = [z["r"] for z in v["_trades"] if z["coin"] == c and z["t"] < OOS]
                if len(r_is) >= 25:
                    kand.append((sum(r_is) / len(r_is), k))
            if not kand:
                continue
            k = max(kand)[1]
            r_oos = [z["r"] for z in ergebnisse[k]["_trades"] if z["coin"] == c and z["t"] >= OOS]
            o = kennzahlen(r_oos)
            je_coin[c] = {"auswahl": k, "is_mittel_r": round(max(kand)[0], 3), "oos": o,
                          "mc_dd_oos_1pct": mc_drawdown(r_oos),
                          "regel_2": bool(o.get("n", 0) >= 30 and o.get("mittel_r", -1) > 0 and o.get("unten", -1) > -0.10)}
            je_coin[c]["regel_5"] = bool(je_coin[c]["mc_dd_oos_1pct"]["p95"] <= 25.0)
        zusatz = {"hauptkandidat": haupt, "je_coin": je_coin,
                  "trades_pro_jahr": {k: round(v["gesamt"].get("n", 0) / 5.9) for k, v in ergebnisse.items()}}
        print("Hauptkandidat (nur IS gewaehlt):", haupt)
        for c, v in je_coin.items():
            print(f"  {c}: {v['auswahl']} IS {v['is_mittel_r']} -> OOS n={v['oos'].get('n')} Ø={v['oos'].get('mittel_r')}±{v['oos'].get('ci95')}")
    for v in ergebnisse.values():
        v.pop("_trades", None)
    bestanden = [k for k, v in ergebnisse.items() if v["bestanden"]]
    out = {
        "erzeugt": datetime.now(UTC).isoformat(),
        "version": VERSION,
        "registrierung": {1: "docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-2026-12.md",
                          2: "docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-V2-2026-12.md",
                          3: "docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-V3-2026-12.md",
                          5: "docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-V5-2026-12.md"}[VERSION],
        "varianten": ergebnisse,
        **zusatz,
        "bestanden": bestanden,
        "ergebnis": ("Varianten bestanden: " + ", ".join(bestanden)) if bestanden
        else "keine Engine mit belegtem Vorteil",
    }
    Path(args.out).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(out["ergebnis"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
