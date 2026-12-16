#!/usr/bin/env python3
"""Kerzen aus dem oeffentlichen Binance-Archiv als npz fuer ``signal_replay.py``.

    python3 scripts/hole_binance_npz.py --coins BTC,ETH,SOL --von 2020-09 --bis 2026-11 \
        --out data/replay/npz

Je Coin und Zeitebene eine Datei ``{COIN}_{5m,15m,1h,4h,1d}.npz`` mit den Feldern
t (ms, Kerzenbeginn), o, h, l, c, v, q (Quote-Umsatz), n (Anzahl Trades) — genau das
Format, das ``signal_replay.Reihe`` liest.

Quelle: https://data.binance.vision/data/spot/monthly/klines/{SYM}/{TF}/{SYM}-{TF}-{JJJJ-MM}.zip
(Spot, USDT-Paare). Ab 2025 liefert Binance die Zeitstempel in Mikrosekunden statt
Millisekunden — das wird hier vereinheitlicht. Fehlende Monate (vor dem Listing) werden
uebersprungen und gemeldet, nicht erfunden.

Warum Binance und nicht Bybit: Bybit ist aus der Arbeitsumgebung und von GitHub-Laeufern
gesperrt (HTTP 403). Fuer BTC, ETH und SOL laufen die Kurse der grossen Boersen eng
beieinander; fuer Strukturanalyse auf 5M bis 1D reicht das. Die Abweichung zu Bybit wird
beim Paper-Test mit echten Bybit-Kursen gemessen.
"""

from __future__ import annotations

import argparse
import csv
import io
import sys
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

import numpy as np

BASIS = "https://data.binance.vision/data/spot/monthly/klines"
ZEITEBENEN = ("5m", "15m", "1h", "4h", "1d")


def monate(von: str, bis: str) -> list[str]:
    j, m = map(int, von.split("-"))
    j2, m2 = map(int, bis.split("-"))
    out = []
    while (j, m) <= (j2, m2):
        out.append(f"{j:04d}-{m:02d}")
        m += 1
        if m == 13:
            j, m = j + 1, 1
    return out


def lade_monat(sym: str, tf: str, monat: str) -> list[list[float]] | None:
    url = f"{BASIS}/{sym}/{tf}/{sym}-{tf}-{monat}.zip"
    try:
        with urllib.request.urlopen(url, timeout=60) as r:
            roh = r.read()
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise
    with zipfile.ZipFile(io.BytesIO(roh)) as z:
        name = z.namelist()[0]
        text = z.read(name).decode()
    zeilen = []
    for row in csv.reader(io.StringIO(text)):
        if not row or not row[0].isdigit():
            continue  # Kopfzeile (manche Monate haben eine)
        t = int(row[0])
        if t > 10**14:  # Mikrosekunden (ab 2025)
            t //= 1000
        zeilen.append(
            [t, float(row[1]), float(row[2]), float(row[3]), float(row[4]),
             float(row[5]), float(row[7]), float(row[8])]
        )
    return zeilen


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--coins", default="BTC,ETH,SOL")
    ap.add_argument("--quote", default="USDT")
    ap.add_argument("--von", default="2020-09")
    ap.add_argument("--bis", default="2026-11")
    ap.add_argument("--out", default="data/replay/npz")
    ap.add_argument("--zeitebenen", default=",".join(ZEITEBENEN))
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for coin in [c.strip() for c in args.coins.split(",") if c.strip()]:
        sym = f"{coin}{args.quote}"
        for tf in [z.strip() for z in args.zeitebenen.split(",") if z.strip()]:
            alle: list[list[float]] = []
            fehlend = []
            for mo in monate(args.von, args.bis):
                z = lade_monat(sym, tf, mo)
                if z is None:
                    fehlend.append(mo)
                    continue
                alle.extend(z)
            if not alle:
                print(f"  {sym} {tf}: keine Daten", file=sys.stderr)
                continue
            a = np.array(alle, dtype=np.float64)
            a = a[np.argsort(a[:, 0], kind="stable")]
            _, idx = np.unique(a[:, 0], return_index=True)
            a = a[idx]
            np.savez_compressed(
                out / f"{coin}_{tf}.npz",
                t=a[:, 0].astype(np.int64), o=a[:, 1], h=a[:, 2], l=a[:, 3], c=a[:, 4],
                v=a[:, 5], q=a[:, 6], n=a[:, 7],
            )
            print(f"  {coin}_{tf}: {len(a)} Kerzen"
                  + (f", fehlend {fehlend[0]}…{fehlend[-1]} ({len(fehlend)})" if fehlend else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
