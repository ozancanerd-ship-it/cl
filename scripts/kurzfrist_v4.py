#!/usr/bin/env python3
"""V4: unabhaengige Pruefung (docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-V4-2026-12.md).

    python3 scripts/kurzfrist_v4.py --npz-test /pfad/npz_test --npz-btc /pfad/npz --out docs/KURZFRIST-ENGINE-V4-2026-12-ERGEBNIS.json
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "scripts"))
from regime_studie import Tag, kennzahlen  # noqa: E402

from trading_agent.kurzfrist.engine import H4, Einstieg, Kosten, Reihe, simuliere  # noqa: E402

COINS = ("XRP", "BNB", "ADA", "DOGE", "LINK", "AVAX", "LTC", "DOT")
START = int(datetime(2021, 1, 1, tzinfo=UTC).timestamp() * 1000)
ENDE = int(datetime(2026, 12, 1, tzinfo=UTC).timestamp() * 1000)
B4 = {"fenster": 12, "bestaetigung": True, "tagestrend": True}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--npz-test", required=True)
    ap.add_argument("--npz-btc", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--futures", action="store_true", help="V5: Futures-Kosten statt Bybit-EU-Spot")
    a = ap.parse_args()
    btc = Tag(Path(a.npz_btc) / "BTC_1d.npz")
    k = Kosten(0.10, 0.0, funding_pct_tag=0.03) if a.futures else Kosten(0.30, 0.05, limit_pct=0.25)
    erg: dict[str, dict] = {"b4x2": {}, "v4": {}}
    alle = {"b4x2": [], "v4": []}
    for c in COINS:
        n = Path(a.npz_test)
        if not (n / f"{c}_15m.npz").exists():
            erg["b4x2"][c] = erg["v4"][c] = {"fehlt": True}
            continue
        r4, r15, rd = (Reihe.aus_npz(n / f"{c}_{tf}.npz") for tf in ("4h", "15m", "1d"))
        for name, p in (("b4x2", B4), ("v4", {**B4, "nur_long": True})):
            tr = simuliere(c, r4, r4, r15, Einstieg("E1", p), "X2", k, START, ENDE, H4, rd=rd)
            r = []
            for t in tr:
                if name == "v4":
                    vola = btc.an(datetime.fromtimestamp(t.einstieg_t / 1000, UTC).isoformat())[1]
                    if vola == "hoch":
                        continue
                r.append(t.r)
            erg[name][c] = kennzahlen(r)
            alle[name].extend(r)
    g4, gb = kennzahlen(alle["v4"]), kennzahlen(alle["b4x2"])
    pos = sum(1 for c in COINS if erg["v4"][c].get("mittel_r", -1) > 0)
    r1 = bool(g4.get("n", 0) >= 100 and g4.get("mittel_r", -1) > 0 and g4.get("unten", -1) > -0.05)
    r2 = pos >= 5
    r3 = bool(g4.get("mittel_r", -9) > gb.get("mittel_r", -9))
    out = {"erzeugt": datetime.now(UTC).isoformat(),
           "registrierung": "docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-V4-2026-12.md",
           "v4_gesamt": g4, "b4x2_gesamt": gb, "je_coin": erg, "coins_positiv": pos,
           "regeln": {"1": r1, "2": r2, "3": r3}, "bestanden": r1 and r2 and r3}
    Path(a.out).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print("V4", g4, "\nB4X2", gb, "\npositiv", pos, "bestanden", out["bestanden"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
