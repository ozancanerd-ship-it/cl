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


if __name__ == "__main__":
    main()
