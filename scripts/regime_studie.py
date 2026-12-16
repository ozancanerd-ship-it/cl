#!/usr/bin/env python3
"""Auswertung der vorab registrierten Regime-Studie (docs/PRAEREGISTRIERUNG-REGIME-STUDIE-2026-12.md).

    python3 scripts/regime_studie.py --wachen data/replay/lauf/wachen.json \
        --npz data/replay/npz --out docs/REGIME-STUDIE-2026-12-ERGEBNIS.json

Setzt die Regeln der Vorab-Registrierung 1:1 um. Nichts hier darf nach dem ersten Ergebnis
angepasst werden; Aenderungen gehoeren als Abweichung in das Ergebnisdokument.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from bisect import bisect_left
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from trading_agent.scanner.performance import aus_wachliste  # noqa: E402

KOSTEN = (0.6, 0.3)  # % hin und zurueck; 0,6 = Hauptannahme
IS_ENDE = "2024-01-01"
OOS_ENDE = "2026-12-01"
HYP_VON, HYP_BIS = "2026-09-05", "2026-12-17"
KANDIDAT = ("Rueckeroberung nach Liquiditaetsgriff", "short")
VERGLEICH = [
    ("Rueckeroberung nach Liquiditaetsgriff", "long"),
    ("Ausbruch aus der Basis", "short"),
    ("Ausbruch aus der Basis", "long"),
    ("alle", "short"),
    ("alle", "long"),
    ("alle", "alle"),
]


class Tag:
    """Tageskerzen eines Coins mit Regime je Tag — nur aus Daten bis zum Vortag."""

    def __init__(self, npz: Path) -> None:
        d = np.load(npz)
        self.tage = [datetime.fromtimestamp(t / 1000, UTC).date().isoformat() for t in d["t"]]
        c = d["c"].astype(float)
        n = len(c)
        self.trend: list[str | None] = [None] * n
        self.vola: list[str | None] = [None] * n
        lr = np.diff(np.log(c), prepend=np.nan)
        vols: list[float] = []
        for i in range(n):
            j = i - 1  # Vortag: der Signaltag selbst ist nicht abgeschlossen
            if j >= 219:
                sma = c[j - 199 : j + 1].mean()
                sma_alt = c[j - 219 : j - 19].mean()
                stg = sma / sma_alt - 1
                if c[j] > sma and stg > 0:
                    self.trend[i] = "bulle"
                elif c[j] < sma and stg < 0:
                    self.trend[i] = "baer"
                else:
                    self.trend[i] = "seitwaerts"
            if j >= 30:
                v = float(np.std(lr[j - 29 : j + 1], ddof=1) * math.sqrt(365))
                if len(vols) >= 365:
                    lo, hi = np.quantile(vols, [1 / 3, 2 / 3])
                    self.vola[i] = "niedrig" if v <= lo else ("hoch" if v > hi else "mittel")
                vols.append(v)

    def an(self, iso: str) -> tuple[str | None, str | None]:
        tag = iso[:10]
        i = bisect_left(self.tage, tag)
        if i >= len(self.tage) or self.tage[i] != tag:
            return None, None
        return self.trend[i], self.vola[i]


def kennzahlen(r: list[float]) -> dict[str, Any]:
    n = len(r)
    if n == 0:
        return {"n": 0, "aussage": "keine Trades"}
    m = sum(r) / n
    sd = math.sqrt(sum((x - m) ** 2 for x in r) / (n - 1)) if n > 1 else 0.0
    ci = 1.96 * sd / math.sqrt(n) if n > 1 else float("nan")
    gew = sum(x for x in r if x > 0)
    verl = -sum(x for x in r if x < 0)
    kurve, hoch, dd, folge, folge_max = 0.0, 0.0, 0.0, 0, 0
    for x in r:
        kurve += x
        hoch = max(hoch, kurve)
        dd = min(dd, kurve - hoch)
        folge = folge + 1 if x < 0 else 0
        folge_max = max(folge_max, folge)
    return {
        "n": n,
        "summe_r": round(sum(r), 2),
        "mittel_r": round(m, 3),
        "ci95": round(ci, 3),
        "unten": round(m - ci, 3),
        "treffer": round(sum(1 for x in r if x > 0) / n, 3),
        "pf": round(gew / verl, 2) if verl > 0 else None,
        "max_dd_r": round(dd, 2),
        "verluste_in_folge": folge_max,
        "aussage": "keine Aussage (n<30)" if n < 30 else (
            "signifikant > 0" if m - ci > 0 else ("signifikant < 0" if m + ci < 0 else "nicht von 0 unterscheidbar")
        ),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--wachen", required=True)
    ap.add_argument("--npz", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    daten = json.loads(Path(args.wachen).read_text(encoding="utf-8"))
    if isinstance(daten, list):  # signal_replay schreibt eine Liste
        roh = {str(i): w for i, w in enumerate(daten)}
    else:
        roh = daten.get("wachen") if isinstance(daten.get("wachen"), dict) else daten
    btc = Tag(Path(args.npz) / "BTC_1d.npz")
    eigen: dict[str, Tag] = {}
    trades: list[dict[str, Any]] = []
    erg = {(e.instrument, e.begonnen): e for e in aus_wachliste({"wachen": roh})}
    for w in roh.values():
        e = erg.get((str(w.get("instrument")), str(w.get("aufgenommen") or "")))
        if e is None or not e.gezaehlt:
            continue
        try:
            risiko = abs(float(w["einstieg"]) - float(w["stop"])) / float(w["einstieg"]) * 100
        except (KeyError, TypeError, ValueError, ZeroDivisionError):
            continue
        if risiko <= 0:
            continue
        coin = str(w["instrument"]).removesuffix("USD")
        if coin not in eigen and (Path(args.npz) / f"{coin}_1d.npz").exists():
            eigen[coin] = Tag(Path(args.npz) / f"{coin}_1d.npz")
        t = str(w.get("aufgenommen"))
        trend, vola = btc.an(t)
        eigen_trend = eigen[coin].an(t)[0] if coin in eigen else None
        trades.append({
            "t": t, "coin": coin, "setup": w.get("setup") or "ohne",
            "richtung": w.get("richtung") or "long", "r": e.r_drittel, "risiko_pct": risiko,
            "trend": trend, "vola": vola, "eigen_trend": eigen_trend,
        })
    trades.sort(key=lambda x: x["t"])

    def netto(rows: list[dict[str, Any]], kosten: float) -> list[float]:
        return [x["r"] - kosten / x["risiko_pct"] for x in rows]

    def gruppe(setup: str, richtung: str) -> list[dict[str, Any]]:
        return [x for x in trades if (setup == "alle" or x["setup"] == setup)
                and (richtung == "alle" or x["richtung"] == richtung)]

    def ohne_hyp(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [x for x in rows if not (HYP_VON <= x["t"][:10] < HYP_BIS)]

    def bericht(rows: list[dict[str, Any]]) -> dict[str, Any]:
        out: dict[str, Any] = {}
        for k in KOSTEN:
            out[f"netto_{k}"] = kennzahlen(netto(rows, k))
        out["brutto"] = kennzahlen([x["r"] for x in rows])
        return out

    def zerlegen(rows: list[dict[str, Any]]) -> dict[str, Any]:
        teile = {
            "is": [x for x in rows if x["t"][:10] < IS_ENDE],
            "oos_ohne_hyp": ohne_hyp([x for x in rows if IS_ENDE <= x["t"][:10] < OOS_ENDE]),
            "oos_mit_hyp": [x for x in rows if IS_ENDE <= x["t"][:10] < OOS_ENDE],
            "hyp_fenster": [x for x in rows if HYP_VON <= x["t"][:10] < HYP_BIS],
        }
        res: dict[str, Any] = {k: bericht(v) for k, v in teile.items()}
        basis = ohne_hyp(rows)
        res["jahre"] = {j: bericht([x for x in basis if x["t"][:4] == j])
                        for j in sorted({x["t"][:4] for x in basis})}
        res["trend"] = {r: bericht([x for x in basis if x["trend"] == r])
                        for r in ("bulle", "baer", "seitwaerts")}
        res["vola"] = {r: bericht([x for x in basis if x["vola"] == r])
                       for r in ("niedrig", "mittel", "hoch")}
        res["eigener_trend"] = {r: bericht([x for x in basis if x["eigen_trend"] == r])
                                for r in ("bulle", "baer", "seitwaerts")}
        res["coins"] = {c: bericht([x for x in basis if x["coin"] == c])
                        for c in sorted({x["coin"] for x in basis})}
        return res

    kand = gruppe(*KANDIDAT)
    z = zerlegen(kand)
    oos = z["oos_ohne_hyp"]["netto_0.6"]
    h1 = oos.get("n", 0) >= 30 and oos.get("mittel_r", -1) > 0 and oos.get("unten", -1) > -0.10
    regime_pos = [r for r, v in z["trend"].items()
                  if v["netto_0.6"].get("n", 0) >= 20 and v["netto_0.6"].get("mittel_r", -1) > 0]
    h2 = len(regime_pos) >= 2
    if h1 and h2:
        folge = "Kandidat fuer die neue Engine und die Paper-Phase (nicht Echtgeld)"
    elif h1:
        folge = "Kandidat nur mit Regime-Filter, ausdruecklich so gekennzeichnet"
    else:
        folge = "nicht uebernehmen"
    ergebnis = {
        "erzeugt": datetime.now(UTC).isoformat(),
        "registrierung": "docs/PRAEREGISTRIERUNG-REGIME-STUDIE-2026-12.md",
        "trades_gesamt": len(trades),
        "zeitraum": [trades[0]["t"] if trades else None, trades[-1]["t"] if trades else None],
        "kandidat": {"setup": KANDIDAT[0], "richtung": KANDIDAT[1], **z},
        "entscheidung": {"H1": h1, "H2": h2, "regime_positiv": regime_pos, "folge": folge},
        "vergleich": {f"{s} | {r}": zerlegen(gruppe(s, r)) for s, r in VERGLEICH},
    }
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(ergebnis, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Trades: {len(trades)} · Kandidat n={len(kand)} · H1={h1} H2={h2} → {folge}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
