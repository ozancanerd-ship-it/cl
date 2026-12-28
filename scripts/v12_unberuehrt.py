#!/usr/bin/env python3
"""V12: V8 S1 mit und ohne Nachkauf auf 2018 bis August 2020 (docs/PRAEREGISTRIERUNG-V12-UNBERUEHRTE-JAHRE-2026-12.md).

    python3 scripts/v12_unberuehrt.py --cache /tmp/alt --out docs/V12-UNBERUEHRTE-JAHRE-2026-12-ERGEBNIS.json
"""

from __future__ import annotations

import argparse
import io
import json
import sys
import urllib.request
import zipfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]
import v11_signalfilter as v  # noqa: E402
from sofort_signal import ms  # noqa: E402
from v11_minuten import Minuten, lauf  # noqa: E402

from trading_agent.kurzfrist.engine import H, Reihe  # noqa: E402
from trading_agent.kurzfrist.sofort import signale  # noqa: E402

MONATE = [(j, m) for j in (2017, 2018, 2019, 2020) for m in range(1, 13) if (2017, 8) <= (j, m) <= (2020, 9)]


def reihe(cache: Path, coin: str, tf: str) -> Reihe:
    zeilen = []
    for j, m in MONATE:
        f = cache / f"{coin}-{tf}-{j}-{m:02d}.zip"
        if not f.exists():
            u = f"https://data.binance.vision/data/spot/monthly/klines/{coin}USDT/{tf}/{coin}USDT-{tf}-{j}-{m:02d}.zip"
            with urllib.request.urlopen(u, timeout=60) as r:
                f.write_bytes(r.read())
        z = zipfile.ZipFile(io.BytesIO(f.read_bytes()))
        zeilen += [q.split(",")[:6] for q in z.read(z.namelist()[0]).decode().splitlines() if q[:1].isdigit()]
    a = np.array(zeilen, dtype=float)
    a = a[np.unique(a[:, 0], return_index=True)[1]]
    return Reihe(a[:, 0].astype(np.int64), *(a[:, i] for i in range(1, 6)))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--cache", required=True)
    ap.add_argument("--out", required=True)
    x = ap.parse_args()
    c0 = Path(x.cache)
    c0.mkdir(parents=True, exist_ok=True)
    w = (ms(2018, 1), ms(2020, 9))
    roh = {c: tuple(reihe(c0, c, tf) for tf in ("15m", "4h", "1d")) for c in ("BTC", "ETH")}
    sig = {c: signale(*r, H) for c, r in roh.items()}
    erg: dict = {}
    for name, mehr in (("ohne", False), ("mit_nachkauf", True)):
        m = Minuten(c0 / "minuten")
        je = {c: lauf(c, sig[c], roh[c][0], roh[c][1], *w, mehr, m) for c in roh}
        tr = [t for q in je.values() for t in q]
        erg[name] = {**v.bilanz(tr, *w), "unklare_kerzen": m.n, "je_coin": {c: v.bilanz(q, *w) for c, q in je.items()},
                     "je_jahr": {j: round(sum(r for t, r in tr if ms(j, 1) <= t < ms(j + 1, 1)), 1) for j in (2018, 2019, 2020)}}
        print(name, json.dumps(erg[name]))
    a, b = erg["ohne"], erg["mit_nachkauf"]
    stuetzt = b["mittel_r"] > a["mittel_r"] and b["verhaeltnis"] > a["verhaeltnis"]
    erg["regel_bestaetigt"] = bool(a["mittel_r"] > 0 and a["t"] >= 1.65)
    erg["nachkauf"] = "bestaetigt" if stuetzt and b["t"] >= 1.65 else "gestuetzt" if stuetzt else "widerlegt"
    print(erg["regel_bestaetigt"], erg["nachkauf"])
    Path(x.out).write_text(json.dumps(erg, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
