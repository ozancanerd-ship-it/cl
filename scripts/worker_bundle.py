#!/usr/bin/env python3
"""Baut den Worker als EINE Datei fuer den Cloudflare-Editor im Browser.

    python3 scripts/worker_bundle.py   # -> worker/dist/worker.js

Der Editor im Cloudflare-Dashboard nimmt am einfachsten eine einzelne Datei. Die Quelle
bleibt aufgeteilt (src/bybit.js, src/index.js) und getestet; hier werden die beiden nur
aneinandergehaengt: ``export`` vor den Hilfsfunktionen faellt weg, der ``import`` in
index.js ebenso. Die Datei traegt eine Pruefsumme der Quellen, damit sichtbar ist, ob die
eingefuegte Fassung zum Repo passt.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path

W = Path(__file__).resolve().parents[1] / "worker"


def main() -> None:
    bybit = (W / "src" / "bybit.js").read_text(encoding="utf-8")
    index = (W / "src" / "index.js").read_text(encoding="utf-8")
    pruef = hashlib.sha256((bybit + index).encode()).hexdigest()[:16]
    bybit = re.sub(r"^export (const|async function|function) ", r"\1 ", bybit, flags=re.M)
    index = re.sub(r"^import .*? from '\./bybit\.js';\n", "", index, flags=re.M)
    kopf = (
        "/* trading-bybit Worker — Einzeldatei fuer den Cloudflare-Editor.\n"
        f"   Erzeugt aus worker/src (Pruefsumme {pruef}). Nicht hier aendern. */\n"
    )
    (W / "dist").mkdir(exist_ok=True)
    (W / "dist" / "worker.js").write_text(kopf + bybit + "\n" + index, encoding="utf-8")
    print(f"worker/dist/worker.js ({pruef})")


def testhandel() -> None:
    """Zweiter Worker: fuehrt Test-Trades aus (nur Testserver). Eigene Datei, damit der
    Lese-Worker keine Zeile Handelscode enthaelt."""
    teile = [(W / "src" / n).read_text(encoding="utf-8") for n in ("bybit.js", "handel.js", "handel-index.js")]
    pruef = hashlib.sha256("".join(teile).encode()).hexdigest()[:16]
    # Aus bybit.js wird nur die Signatur gebraucht. Der Rest (mit der Live-Adresse) bleibt weg.
    a = teile[0].index("const hex = ")
    signatur = teile[0][a : teile[0].index("export async function lese(")]
    code = "\n".join([signatur, teile[1], teile[2]])
    code = re.sub(r"^import .*?;\n", "", code, flags=re.M)
    code = re.sub(r"^export (const|async function|function) ", r"\1 ", code, flags=re.M)
    # Beide Dateien nutzen diese Namen nur einmal; der Test laedt das Ergebnis und prueft es.
    kopf = (
        "/* trading-bybit-test Worker — NUR TESTSERVER. Einzeldatei fuer den Cloudflare-Editor.\n"
        f"   Erzeugt aus worker/src (Pruefsumme {pruef}). Nicht hier aendern. */\n"
    )
    (W / "dist" / "worker-test.js").write_text(kopf + code, encoding="utf-8")
    print(f"worker/dist/worker-test.js ({pruef})")


if __name__ == "__main__":
    main()
    testhandel()
