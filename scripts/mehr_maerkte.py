#!/usr/bin/env python3
"""V3 auf Aktien und Rohstoffen (docs/PRAEREGISTRIERUNG-MEHR-MAERKTE-2026-12.md).

    python3 scripts/mehr_maerkte.py --daten /home/claude/daten/yahoo --out docs/MEHR-MAERKTE-2026-12-ERGEBNIS.json
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "scripts"))
from neue_wege import auswertung  # noqa: E402

from trading_agent.kurzfrist.engine import H4, H, Einstieg, Kosten, Reihe, simuliere  # noqa: E402

AKTIEN = ("NVDA", "TSLA", "AAPL", "AMZN", "GOOGL", "META", "MSTR", "COIN", "HOOD", "PLTR", "AMD", "MU", "INTC", "MRVL")
ROHSTOFFE = {"Gold": "GC=F", "Silber": "SI=F", "Kupfer": "HG=F", "Öl": "CL=F", "Erdgas": "NG=F"}
B4 = Einstieg("E1", {"fenster": 12, "bestaetigung": True, "tagestrend": True})
TAG = 86_400_000


def lade(sym: str, ordner: Path) -> Reihe:
    p = ordner / f"{sym}.npz"
    if not p.exists():
        u = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range=730d&interval=1h&includePrePost=false"
        with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=60) as r:
            d = json.load(r)["chart"]["result"][0]
        q = d["indicators"]["quote"][0]
        a = np.array([[t * 1000, *(np.nan if q[k][i] is None else q[k][i] for k in ("open", "high", "low", "close", "volume"))]
                      for i, t in enumerate(d["timestamp"])], dtype=float)
        a = a[np.isfinite(a).all(1)][:-1]  # letzte Kerze kann noch laufen
        ordner.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(p, t=a[:, 0].astype(np.int64), **{k: a[:, i + 1] for i, k in enumerate("ohlcv")})
    return Reihe.aus_npz(p)


def zusammenschieben(r: Reihe) -> tuple[Reihe, Reihe, Reihe, np.ndarray]:
    """(4H, 15m, Tag) in fortlaufender Handelszeit und die echte Zeit je Handelsstunde.
    Eine Stundenkerze wird zu vier Viertelstunden: die erste traegt die ganze Spanne (Stop zuerst),
    die anderen stehen auf dem Schlusskurs."""
    n = len(r.t) // 4 * 4
    o, h, lo, c, v = (getattr(r, k)[:n] for k in ("o", "h", "l", "c", "v"))
    basis = 1000 * H4
    t1 = basis + np.arange(n) * H
    g = lambda x: x.reshape(-1, 4)  # noqa: E731
    r4 = Reihe(t1[::4], g(o)[:, 0], g(h).max(1), g(lo).min(1), g(c)[:, 3], g(v).sum(1))
    f = lambda x: np.column_stack([x, c, c, c]).ravel()  # noqa: E731
    r15 = Reihe(basis + np.arange(4 * n) * (H // 4), f(o), f(h), f(lo), np.repeat(c, 4), np.repeat(v / 4, 4))
    tag = r.t[:n] // TAG
    ende = np.nonzero(np.append(tag[1:] != tag[:-1], False))[0]  # letzter, evtl. angebrochener Tag faellt weg
    # Beginn so gesetzt, dass der Tag genau mit seiner letzten Handelsstunde als abgeschlossen gilt
    rd = Reihe(t1[ende] + H - TAG, *(c[ende],) * 4, c[ende] * 0)
    return r4, r15, rd, r.t[:n]


def werte(sym: str, ordner: Path, art: str) -> tuple[list[tuple[int, int, float]], dict]:
    roh = lade(sym, ordner)
    r4, r15, rd, echt = zusammenschieben(roh)
    std_tag = 7 if art == "aktien" else 23
    k = Kosten(0.15 if art == "aktien" else 0.10, 0.0, funding_pct_tag=0.03 * 24 / std_tag * 7 / 5)
    tr = simuliere(sym, r4, r4, r15, B4, "X2", k, int(r4.t[60]), int(r4.t[-1]) + H4, H4, rd=rd, max_h=4 * std_tag)
    zeit = lambda t: int(echt[min((t - int(r4.t[0])) // H, len(echt) - 1)])  # noqa: E731
    return [(zeit(t.einstieg_t), t.seite, t.r) for t in tr], {
        "stunden": len(echt), "von": datetime.fromtimestamp(echt[0] / 1000, UTC).date().isoformat(),
        "bis": datetime.fromtimestamp(echt[-1] / 1000, UTC).date().isoformat()}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daten", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    out: dict = {"erzeugt": datetime.now(UTC).isoformat(), "gruppen": {}}
    for art, liste in (("aktien", {s: s for s in AKTIEN}), ("rohstoffe", ROHSTOFFE)):
        alle, je, info = [], {}, {}
        for name, sym in liste.items():
            t, info[name] = werte(sym, Path(a.daten), art)
            alle += t
            je[name] = {"n": len(t), "mittel_r": round(float(np.mean([x[2] for x in t])), 3) if t else None}
        g = auswertung(alle, 0.05)
        zt = sorted(x[0] for x in alle)
        mitte = (zt[0] + zt[-1]) // 2
        h1, h2 = (round(float(np.mean([x[2] for x in alle if (x[0] < mitte) == b])), 3) for b in (True, False))
        pos = sum(1 for x in je.values() if (x["mittel_r"] or -1) > 0)
        ok = g["n"] >= 100 and g["mittel_r"] > 0 and g["unten"] > -0.10 and h1 > 0 and h2 > 0 and pos >= 0.6 * len(je)
        out["gruppen"][art] = {"gesamt": g, "haelfte1": h1, "haelfte2": h2, "positiv": f"{pos}/{len(je)}",
                               "je_wert": je, "daten": info, "kandidat": bool(ok), "belegt": bool(ok and g["unten"] > 0)}
        print(art, g, h1, h2, pos, "Kandidat:", ok)
        print(je)
        print(next(iter(info.values())))
    Path(a.out).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
