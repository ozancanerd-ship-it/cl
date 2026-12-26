#!/usr/bin/env python3
"""V3 auf Kraken-Futures-Kerzen (docs/PRAEREGISTRIERUNG-KRAKEN-NACHRECHNUNG-2026-12.md).

    python3 scripts/kraken_nachrechnung.py --daten /home/claude/daten --out docs/KRAKEN-NACHRECHNUNG-2026-12-ERGEBNIS.json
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
sys.path.insert(0, str(ROOT / "scripts"))
from kurzfrist_studie import mc_drawdown  # noqa: E402
from regime_studie import kennzahlen  # noqa: E402

from trading_agent.kurzfrist.engine import H4, Einstieg, Kosten, Reihe, simuliere  # noqa: E402

SYM = {"BTC": "PF_XBTUSD", "ETH": "PF_ETHUSD", "SOL": "PF_SOLUSD"}
DAUER = {"15m": 900, "4h": 14400, "1d": 86400}
B4 = Einstieg("E1", {"fenster": 12, "bestaetigung": True, "tagestrend": True})
K = Kosten(0.10, 0.0, funding_pct_tag=0.03)


def ms(j: int, m: int) -> int:
    return int(datetime(j, m, 1, tzinfo=UTC).timestamp() * 1000)


def hole(url: str) -> dict:
    for v in range(5):
        try:
            with urllib.request.urlopen(url, timeout=40) as r:
                return json.load(r)
        except OSError:
            time.sleep(2 ** v)
    raise RuntimeError(url)


def kerzen(coin: str, tf: str, ordner: Path) -> Reihe:
    p = ordner / f"{coin}_{tf}.npz"
    if not p.exists():
        von, alle = ms(2022, 1) // 1000, {}
        while True:
            c = hole(f"https://futures.kraken.com/api/charts/v1/trade/{SYM[coin]}/{tf}?from={von}")["candles"]
            neu = [x for x in c if x["time"] not in alle]
            if not neu:
                break
            alle.update({x["time"]: x for x in neu})
            von = max(alle) // 1000
            if von * 1000 >= ms(2026, 12):
                break
        a = np.array([[t, *(float(x[k]) for k in ("open", "high", "low", "close", "volume"))]
                      for t, x in sorted(alle.items()) if t < ms(2026, 12)])
        ordner.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(p, t=a[:, 0].astype(np.int64), **{k: a[:, i + 1] for i, k in enumerate("ohlcv")})
    return Reihe.aus_npz(p)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    d = Path(a.daten)
    erg: dict = {"datenluecken_15m": {}, "zeitraeume": {}, "coins_pruefung": {}, "finanzierung_12_monate_pct": {}}
    zeit = {"2022-07_2023-12": (ms(2022, 7), ms(2024, 1)), "2024-01_2026-11": (ms(2024, 1), ms(2026, 12))}
    r: dict = {z: {v: [] for v in ("binance", "K1", "K2")} for z in zeit}
    coins: dict = {v: {} for v in ("binance", "K1", "K2")}
    for c in SYM:
        k = {tf: kerzen(c, tf, d / "kraken") for tf in DAUER}
        b = {tf: Reihe.aus_npz(d / "npz" / f"{c}_{tf}.npz") for tf in DAUER}
        dt = np.diff(k["15m"].t)
        erg["datenluecken_15m"][c] = {"kerzen": len(k["15m"].t), "fehlend": int((dt // 900_000 - 1).sum())}
        for z, (von, bis) in zeit.items():
            for v, (s, x) in {"binance": (b, b), "K1": (k, k), "K2": (b, k)}.items():
                t = [q.r for q in simuliere(c, s["4h"], s["4h"], x["15m"], B4, "X2", K, von, bis, H4, rd=s["1d"])]
                r[z][v] += t
                if z.startswith("2024"):
                    coins[v][c] = kennzahlen(t)
        f = hole(f"https://futures.kraken.com/derivatives/api/v4/historicalfundingrates?symbol={SYM[c]}")["rates"]
        ab = datetime.now(UTC).timestamp() - 365 * 86400
        erg["finanzierung_12_monate_pct"][c] = round(100 * sum(
            x["relativeFundingRate"] for x in f if datetime.fromisoformat(x["timestamp"]).timestamp() >= ab), 2)
    erg["zeitraeume"] = {z: {v: kennzahlen(t) for v, t in x.items()} for z, x in r.items()}
    erg["coins_pruefung"] = coins
    p = erg["zeitraeume"]["2024-01_2026-11"]
    erg["mc_dd_1pct"] = {v: mc_drawdown(t) for v, t in r["2024-01_2026-11"].items()}
    erg["bestaetigt"] = p["K1"]["mittel_r"] > 0 and p["K2"]["mittel_r"] > 0
    erg["uebertragbar"] = p["K2"]["mittel_r"] >= p["binance"]["mittel_r"] - 0.07
    Path(a.out).write_text(json.dumps(erg, ensure_ascii=False, indent=1, default=lambda x: x.item()), encoding="utf-8")
    for z, x in erg["zeitraeume"].items():
        print(z, {v: (q["n"], q["mittel_r"], q["ci95"], q.get("profit_factor")) for v, q in x.items()})
    print({v: {c: (q["n"], q["mittel_r"]) for c, q in x.items()} for v, x in coins.items()})
    print({k: erg[k] for k in ("datenluecken_15m", "finanzierung_12_monate_pct", "mc_dd_1pct", "bestaetigt", "uebertragbar")})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
