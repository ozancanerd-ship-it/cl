#!/usr/bin/env python3
"""V8: dieselbe Regel auf der laufenden 4H-Kerze (docs/PRAEREGISTRIERUNG-V8-SOFORT-2026-12.md).

    python3 scripts/sofort_signal.py --daten /home/claude/daten --out docs/V8-SOFORT-2026-12-ERGEBNIS.json
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]
from regime_studie import kennzahlen  # noqa: E402

from trading_agent.kurzfrist.engine import H4, M15, H, Kosten, Reihe  # noqa: E402
from trading_agent.kurzfrist.sofort import signale, verwalte  # noqa: E402

FUT = Kosten(0.10, 0.0, funding_pct_tag=0.03)


def ms(j: int, m: int) -> int:
    return int(datetime(j, m, 1, tzinfo=UTC).timestamp() * 1000)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    x = ap.parse_args()
    d = Path(x.daten) / "npz"
    zeit = {"entwicklung_2021_2023": (ms(2021, 1), ms(2024, 1)), "pruefung_2024_2026": (ms(2024, 1), ms(2026, 12))}
    erg: dict = {z: {} for z in zeit}
    for name, takt in {"T4": H4, "S": M15, "S1": H}.items():
        je = {}
        for c in ("BTC", "ETH", "SOL"):
            r15, r4, rd = (Reihe.aus_npz(d / f"{c}_{tf}.npz") for tf in ("15m", "4h", "1d"))
            sig = signale(r15, r4, rd, takt)
            je[c] = {z: [t.r for t in verwalte(c, sig, r15, r4, FUT, *w, wie_v3=takt == H4)] for z, w in zeit.items()}
        for z in zeit:
            erg[z][name] = {**kennzahlen([r for c in je for r in je[c][z]]), "coins": {c: round(float(np.mean(je[c][z])), 3) for c in je}}
    e, p = erg["entwicklung_2021_2023"], erg["pruefung_2024_2026"]
    erg["reproduziert"] = p["T4"]["n"] == 360 and abs(p["T4"]["mittel_r"] - 0.139) < 0.006
    erg["urteil"] = {n: {"haupt": all(q[n]["mittel_r"] >= q["T4"]["mittel_r"] and q[n]["summe_r"] >= q["T4"]["summe_r"] for q in (e, p)),
                         "zweite_spur": e[n]["mittel_r"] > 0 and p[n]["mittel_r"] > 0} for n in ("S", "S1")}
    text = json.dumps(erg, ensure_ascii=False, indent=1, default=lambda v: v.item())
    Path(x.out).write_text(text, encoding="utf-8")
    for z in zeit:
        for n, q in erg[z].items():
            print(z, n, {k: q[k] for k in ("n", "mittel_r", "ci95", "summe_r", "pf", "treffer", "max_dd_r", "coins")})
    print(erg["reproduziert"], erg["urteil"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
