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
import json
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
    teile = [(W / "src" / n).read_text(encoding="utf-8") for n in ("bybit.js", "handel.js", "kraken.js", "trocken.js", "push.js", "handel-index.js")]
    pruef = hashlib.sha256("".join(teile).encode()).hexdigest()[:16]
    # Aus bybit.js wird nur die Signatur gebraucht. Der Rest (mit der Live-Adresse) bleibt weg.
    a = teile[0].index("const hex = ")
    signatur = teile[0][a : teile[0].index("export async function lese(")]
    code = "\n".join([signatur, *teile[1:]])
    code = re.sub(r"^import .*?;\n", "", code, flags=re.M)
    code = re.sub(r"^export (const|async function|function) ", r"\1 ", code, flags=re.M)
    # Beide Dateien nutzen diese Namen nur einmal; der Test laedt das Ergebnis und prueft es.
    kopf = (
        "/* trading-bybit-test Worker — NUR TESTSERVER. Einzeldatei fuer den Cloudflare-Editor.\n"
        f"   Erzeugt aus worker/src (Pruefsumme {pruef}). Nicht hier aendern. */\n"
    )
    (W / "dist" / "worker-test.js").write_text(kopf + code, encoding="utf-8")
    print(f"worker/dist/worker-test.js ({pruef})")


def echthandel() -> None:
    """Dritter Worker: echte Orders bei Kraken-Futures, gesperrt bis Ozan bei Cloudflare
    ECHTGELD auf JA stellt. Eigene Datei: Die Test-Worker kennen echt.js nicht."""
    namen = ("bybit.js", "handel.js", "kraken.js", "trocken.js", "push.js", "handel-index.js", "echt.js")
    teile = [(W / "src" / n).read_text(encoding="utf-8") for n in namen]
    pruef = hashlib.sha256("".join(teile).encode()).hexdigest()[:16]
    a = teile[0].index("const hex = ")
    teile[0] = teile[0][a : teile[0].index("export async function lese(")]
    # Nur echt.js liefert den Einstiegspunkt; der von handel-index.js faellt weg.
    teile[5] = teile[5][: teile[5].index("\nexport default {")]
    code = re.sub(r"^import .*?;\n", "", "\n".join(teile), flags=re.M)
    code = re.sub(r"^export (const|async function|function) ", r"\1 ", code, flags=re.M)
    kopf = (
        "/* trading-kraken-echt Worker — ECHTES GELD, gesperrt bis ECHTGELD=JA.\n"
        f"   Erzeugt aus worker/src (Pruefsumme {pruef}). Nicht hier aendern. */\n"
    )
    (W / "dist" / "worker-echt.js").write_text(kopf + code, encoding="utf-8")
    print(f"worker/dist/worker-echt.js ({pruef})")


HERKUNFT = "https://ozancanerd-ship-it.github.io"
ORDNER: dict[str, dict] = {
    "lesen": {
        "quelle": "worker.js",
        "titel": "Bybit EU, nur lesen",
        "wrangler": {
            "name": "trading-bybit",
            "main": "src/worker.js",
            "compatibility_date": "2026-12-01",
            "observability": {"enabled": False},
            "vars": {"HERKUNFT": HERKUNFT},
        },
        # Bewusst OHNE Bybit-Schluessel: der kommt erst nach dem Verbindungstest dazu.
        "geheim": {"APP_TOKEN": "Der Zugangscode aus der App (Mehr, Bybit verbinden, Schritt 1). Kein Bybit-Schlüssel."},
    },
    "kraken-lesen": {
        "quelle": "../src/kraken-lesen.js",
        "titel": "Kraken, echtes Konto, nur lesen",
        "wrangler": {
            "name": "trading-kraken",
            "main": "src/worker.js",
            "compatibility_date": "2026-12-01",
            "observability": {"enabled": False},
            "workers_dev": True,
            "vars": {"HERKUNFT": HERKUNFT},
        },
        "geheim": {
            "APP_TOKEN": "Der Zugangscode aus der App.",
            "KRAKEN_API_KEY": "Kraken: API key (öffentlicher Teil). Der Schlüssel darf nur abfragen.",
            "KRAKEN_API_SECRET": "Kraken: Private key.",
        },
    },
    "testnetz": {
        "quelle": "worker-test.js",
        "titel": "Bybit-Testserver, nur Spielgeld",
        "wrangler": {
            "name": "trading-bybit-test",
            "main": "src/worker.js",
            "compatibility_date": "2026-12-01",
            "observability": {"enabled": False},
            "vars": {"HANDEL_MODUS": "testnet", "KAPITAL_USD": "330"},
            "triggers": {"crons": ["* * * * *"]},
            "d1_databases": [{"binding": "DB", "database_name": "trading-test"}],
        },
        "geheim": {
            "HANDEL_TOKEN": "Der Zugangscode aus der App (Handeln, Testnetz).",
            "TEST_API_KEY": "Schlüssel von testnet.bybit.com. NIE der Schlüssel des echten Kontos.",
            "TEST_API_SECRET": "Das Secret zu diesem Test-Schlüssel.",
        },
    },
    "bybit-demo": {
        "quelle": "worker-test.js",
        "titel": "Bybit EU, Demo-Modus, nur Spielgeld",
        "wrangler": {
            "name": "trading-bybit-demo",
            "main": "src/worker.js",
            "compatibility_date": "2026-12-01",
            "observability": {"enabled": False},
            "workers_dev": True,
            "vars": {"HANDEL_MODUS": "demo", "KAPITAL_USD": "330"},
            "triggers": {"crons": ["* * * * *"]},
            "d1_databases": [{"binding": "DB", "database_name": "trading-bybit-demo"}],
        },
        "geheim": {
            "HANDEL_TOKEN": "Der Zugangscode aus der App (Handeln, Testnetz).",
            "TEST_API_KEY": "API-Schlüssel, im DEMO-Modus von bybit.eu erstellt. NIE der des echten Kontos.",
            "TEST_API_SECRET": "Das API-Secret zu diesem Demo-Schlüssel.",
        },
    },
    "kraken-trocken": {
        "quelle": "worker-test.js",
        "titel": "Kraken-Futures, Trockenlauf (echte Kurse, keine Orders)",
        "wrangler": {
            "name": "trading-kraken-trocken",
            "main": "src/worker.js",
            "compatibility_date": "2026-12-01",
            "observability": {"enabled": False},
            "workers_dev": True,
            "vars": {"HANDEL_MODUS": "kraken-trocken", "KAPITAL_USD": "330"},
            "triggers": {"crons": ["* * * * *"]},
            "d1_databases": [{"binding": "DB", "database_name": "trading-kraken-trocken"}],
        },
        "geheim": {"HANDEL_TOKEN": "Der Zugangscode aus der App (Handeln, Testnetz). Kein Kraken-Schlüssel nötig."},
    },
    "kraken-echt": {
        "quelle": "worker-echt.js",
        "titel": "Kraken-Futures, ECHTES GELD (gesperrt, bis ECHTGELD auf JA steht)",
        "wrangler": {
            "name": "trading-kraken-echt",
            "main": "src/worker.js",
            "compatibility_date": "2026-12-01",
            "observability": {"enabled": False},
            "workers_dev": True,
            # ECHTGELD steht hier immer auf NEIN. Auf JA stellt es nur Ozan, bei Cloudflare.
            "vars": {"ECHTGELD": "NEIN", "MAX_ORDER_USD": "10", "KAPITAL_USD": "330"},
            "triggers": {"crons": ["* * * * *"]},
            "d1_databases": [{"binding": "DB", "database_name": "trading-kraken-echt"}],
        },
        "geheim": {
            "HANDEL_TOKEN": "Der Zugangscode aus der App (Handeln, Echtgeld).",
            "KRAKEN_FUTURES_KEY": "Kraken-Futures: öffentlicher Schlüssel. General API: Full Access. Withdrawal API: No Access.",
            "KRAKEN_FUTURES_SECRET": "Der private Schlüssel dazu.",
        },
    },
    "kraken-demo": {
        "quelle": "worker-test.js",
        "titel": "Kraken-Futures-Demo, nur Spielgeld",
        "wrangler": {
            "name": "trading-kraken-demo",
            "main": "src/worker.js",
            "compatibility_date": "2026-12-01",
            "observability": {"enabled": False},
            "vars": {"HANDEL_MODUS": "kraken-demo", "KAPITAL_USD": "330"},
            "triggers": {"crons": ["* * * * *"]},
            "d1_databases": [{"binding": "DB", "database_name": "trading-kraken-demo"}],
        },
        "geheim": {
            "HANDEL_TOKEN": "Der Zugangscode aus der App (Handeln, Testnetz).",
            "TEST_API_KEY": "Öffentlicher Schlüssel von demo-futures.kraken.com. NIE der Schlüssel des echten Kontos.",
            "TEST_API_SECRET": "Der private Schlüssel dazu (wird bei Kraken nur einmal angezeigt).",
        },
    },
}


def ordner() -> None:
    """In sich geschlossene Ordner fuer Cloudflares Deploy-Knopf: Er legt Worker, Datenbank,
    Zeitplan und Einstellungen selbst an und fragt nur die Geheimnisse ab."""
    for name, o in ORDNER.items():
        ziel = W / "einrichten" / name
        (ziel / "src").mkdir(parents=True, exist_ok=True)
        (ziel / "src" / "worker.js").write_text((W / "dist" / o["quelle"]).read_text(encoding="utf-8"), encoding="utf-8")
        dateien = {
            "wrangler.json": json.dumps(o["wrangler"], ensure_ascii=False, indent=2) + "\n",
            "package.json": json.dumps({
                "name": o["wrangler"]["name"], "private": True, "type": "module",
                "scripts": {"deploy": "wrangler deploy"}, "devDependencies": {"wrangler": "^4.0.0"},
                "cloudflare": {"bindings": {k: {"description": v} for k, v in o["geheim"].items()}},
            }, ensure_ascii=False, indent=2) + "\n",
            ".dev.vars.example": "".join(f"{k}=\n" for k in o["geheim"]),
            "README.md": f"# {o['titel']}\n\nErzeugt von scripts/worker_bundle.py. Nicht hier ändern.\n",
        }
        for d, text in dateien.items():
            (ziel / d).write_text(text, encoding="utf-8")
        print(f"worker/einrichten/{name}")


if __name__ == "__main__":
    main()
    testhandel()
    echthandel()
    ordner()
