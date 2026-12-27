#!/usr/bin/env python3
"""Baut die Web-App aus dem Forward-Journal — dieselbe Rechnung wie der Telegram-Report.

Warum es das gibt: der Telegram-Text ist gut zum Handeln, aber schlecht zum Nachschauen.
Diese Seite ist das Nachschlagewerk — Plan, Signale, Erwartung, Grenzen — und sie wird von
``.github/workflows/daily.yml`` jeden Tag neu erzeugt und auf GitHub Pages veroeffentlicht.

Die Vorlage liegt in ``site/``, das Ergebnis in ``_site/``. Getrennt, weil GitHub Pages
den ganzen Ausgabeordner ausliefert — die Vorlage mit ihrem ``__DATA__``-Platzhalter
hat dort nichts zu suchen.

Wichtig: sie zieht sich ihre Zahlen NICHT selbst. Sie ist statisch und traegt ihr Baudatum
sichtbar im Fuss. Steht dort ein altes Datum, ist der taegliche Job nicht gelaufen — das
ist die Anzeige dafuer, dass etwas kaputt ist, und genau so soll es sein. Eine Seite, die
sich selbst live nachlaedt, wuerde einen Ausfall verbergen.

    python3 scripts/build_site.py --out _site
"""

from __future__ import annotations

import argparse
import contextlib
import hashlib
import json
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

from trading_agent.ops.notify import VAPID_PUBLIC

# Lesbare Namen. Der Instrumentenschluessel ist fuer die Maschine, nicht fuer Ozan.
NAMES: dict[str, str] = {
    "BTCUSDT": "Bitcoin",
    "ETHUSDT": "Ethereum",
    "BNBUSDT": "BNB",
    "NVDA-YFD": "NVIDIA",
    "AAPL-YFD": "Apple",
    "MSFT-YFD": "Microsoft",
    "AMD-YFD": "AMD",
    "GOOGL-YFD": "Alphabet",
    "META-YFD": "Meta",
    "EURUSD-YFD": "EUR/USD",
    "GBPUSD-YFD": "GBP/USD",
    "USDJPY-YFD": "USD/JPY",
    "XAUUSD-YFD": "Gold",
}
KLASSE: dict[str, str] = {
    "BTCUSDT": "Krypto",
    "ETHUSDT": "Krypto",
    "BNBUSDT": "Krypto",
    "NVDA-YFD": "Aktien",
    "AAPL-YFD": "Aktien",
    "MSFT-YFD": "Aktien",
    "AMD-YFD": "Aktien",
    "GOOGL-YFD": "Aktien",
    "META-YFD": "Aktien",
    "EURUSD-YFD": "W\u00e4hrungen",
    "GBPUSD-YFD": "W\u00e4hrungen",
    "USDJPY-YFD": "W\u00e4hrungen",
    "XAUUSD-YFD": "Rohstoffe",
}


# Aus scripts/tsmom_trade_stats.py auf dem Multi-Asset-Panel, Stand 2026-09-04, 398
# Positionen. Bewusst eingefroren: das beschreibt die Vergangenheit und aendert sich nicht
# taeglich. Neu berechnen heisst, das Skript mit dem vollen Parquet-Repo laufen zu lassen —
# in der CI liegen diese 271 MB nicht, und sie sollen dort auch nicht liegen.
def _alarm_verlauf(repo: Path, grenze: int = 25) -> list[dict]:
    """Die zuletzt tatsaechlich verschickten Alarme.

    Nicht "was koennte man melden", sondern was rausgegangen ist. Damit steht auf der
    Seite dasselbe wie im Telegram-Verlauf und man sieht, ob das System still war, weil
    nichts los war — oder weil es kaputt ist.
    """
    f = repo / "data" / "repository_real" / "live" / "alerts.jsonl"
    if not f.exists():
        return []
    zeilen: list[dict] = []
    for zeile in f.read_text(encoding="utf-8").splitlines():
        zeile = zeile.strip()
        if not zeile:
            continue
        try:
            eintrag = json.loads(zeile)
        except json.JSONDecodeError:
            continue
        if isinstance(eintrag, dict):
            zeilen.append(eintrag)
    return zeilen[-grenze:][::-1]


def _kopiere_scan(repo: Path, out: Path) -> dict[str, int]:
    """``web/scan.json`` und ``web/asset/*.json`` in die Ausgabe legen.

    Fehlt der Scan, wird bewusst NICHTS kopiert und auch nichts Altes stehengelassen:
    die App zeigt dann „kein Scan vorhanden" statt einer Rangliste von gestern. Ein
    veralteter Scan ist gefaehrlicher als gar keiner — er sieht richtig aus.
    """
    import shutil

    quelle = repo / "web"
    stat = {
        "scan": 0,
        "wachliste": 0,
        "assets": 0,
        "bilanz": 0,
        "waechter": 0,
        "aktien_info": 0,
        "notenbanken": 0,
        "chatgpt_meinung": 0,
        "day_trading": 0,
        "daytrade": 0,
        "kurzfrist_paper": 0,
        "kurzfrist_paper_v3": 0,
        "kurzfrist_paper_v8": 0,
    }
    # performance.json wurde hier vergessen — die App holte sie, bekam 404 und zeigte
    # deshalb "noch kein abgeschlossener Trade ausgewertet", obwohl 60 in der Datei
    # standen. Genau die Zahl, die man sehen muss, bevor man dem naechsten Signal glaubt.
    for name, schluessel in (
        ("scan.json", "scan"),
        ("watchlist.json", "wachliste"),
        ("performance.json", "bilanz"),
        # Nur Zaehler und ein Fingerabdruck — die App zeigt damit, ob der Depot-Waechter
        # auf GitHub laeuft und denselben Stand kennt wie das Geraet.
        ("waechter.json", "waechter"),
        # Termine, Sektoren, Kursziele — liegt auf der Seite, damit der naechste Lauf sie
        # uebernehmen kann, statt sie jedes Mal neu bei Nasdaq zu holen.
        ("aktien_info.json", "aktien_info"),
        # Beschluesse von Fed, EZB, BoE — die App ordnet sie fuer Markt und Depot ein.
        ("notenbanken.json", "notenbanken"),
        # Zweite Meinung von ChatGPT (Ozan, 07.10.) — nur vorhanden, wenn OPENAI_API_KEY
        # im Lauf hinterlegt ist; sonst schreibt der Zweitmeinung-Schritt gar nichts.
        ("chatgpt_meinung.json", "chatgpt_meinung"),
        # Gold-Tageshandel-Stand (Ozan, 11.10.) — S9 IN_VALIDATION + die beiden
        # Studien ohne Edge. Fehlt die Datei (Yahoo-Ausfall im allerersten Lauf),
        # zeigt die App ehrlich "kein Stand vorhanden" statt nichts zu sagen.
        ("day_trading.json", "day_trading"),
        # Tageshandel-Alarme Krypto-Welle + Gold (Ozan, 11.10. 22:33).
        ("daytrade.json", "daytrade"),
        # Paper-Phase der Kurzfrist-Engine (17.12.) — TEST, keine Kaufempfehlung
        ("kurzfrist_paper.json", "kurzfrist_paper"),
        ("kurzfrist_paper_v3.json", "kurzfrist_paper_v3"),
        ("kurzfrist_paper_v8.json", "kurzfrist_paper_v8"),
    ):
        f = quelle / name
        if f.exists():
            shutil.copy2(f, out / name)
            stat[schluessel] = 1
    ordner = quelle / "asset"
    if ordner.is_dir():
        ziel = out / "asset"
        ziel.mkdir(parents=True, exist_ok=True)
        for datei in sorted(ordner.glob("*.json")):
            shutil.copy2(datei, ziel / datei.name)
            stat["assets"] += 1
    return stat


def _plan_json(repo: Path) -> dict:
    """daily_report.py als Unterprozess — eine Quelle fuer die Zahlen, nicht zwei."""
    out = subprocess.run(
        [sys.executable, str(repo / "scripts" / "daily_report.py"), "--json"],
        capture_output=True,
        text=True,
        cwd=repo,
        check=True,
    )
    return json.loads(out.stdout)


def _rules(repo: Path) -> dict[str, float]:
    txt = (repo / "config" / "risk.yaml").read_text(encoding="utf-8")
    want = {
        "daily_loss_pct": 2.0,
        "weekly_loss_pct": 5.0,
        "max_drawdown_pct": 10.0,
        "max_total_exposure_pct": 60.0,
        "min_cash_pct": 40.0,
        "max_positions": 8.0,
    }
    out = dict(want)
    for line in txt.splitlines():
        s = line.split("#", 1)[0].strip()
        if ":" not in s:
            continue
        k, v = (x.strip() for x in s.split(":", 1))
        if k in want and v:
            with contextlib.suppress(ValueError):
                out[k] = float(v)
    return {
        "daily_loss_pct": out["daily_loss_pct"],
        "weekly_loss_pct": out["weekly_loss_pct"],
        "max_dd_pct": out["max_drawdown_pct"],
        "max_exposure_pct": out["max_total_exposure_pct"],
        "min_cash_pct": out["min_cash_pct"],
        "max_positions": int(out["max_positions"]),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", default="_site")
    args = ap.parse_args()

    repo = Path(__file__).resolve().parents[1]
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    d = _plan_json(repo)
    plan = d["plan"]
    # Der Gesamtmarkt-Scan wird NICHT mehr eingebettet, sondern zur Laufzeit geholt.
    # Mit dynamischem Universum sind das schnell mehrere hundert Kilobyte plus je Wert
    # eine Detaildatei mit Kerzen — eingebettet muesste die App das alles laden, bevor
    # sie die erste Zeile zeigt. Getrennt laedt sie die Rangliste sofort und den Rest
    # erst beim Antippen. Nebenwirkung, die wir wollen: die Seite zieht sich den neuen
    # Stundenscan selbst, ohne dass die Seite neu gebaut werden muss.
    scan_kopiert = _kopiere_scan(repo, out)
    payload = {
        "plan": plan,
        "diff": d["diff"],
        "first_run": d["first_run"],
        "alarme": _alarm_verlauf(repo),
        "rules": _rules(repo),
        "names": NAMES,
        "klasse": KLASSE,
        "journal_days": d["journal_days"],
        "scan_dateien": scan_kopiert,
        "setup": "Kurzfrist-Engine (Paper)",
        "params_version": (
            d["signals"][0].get("params_version", "tsmom-ensemble-1")
            if d.get("signals")
            else "tsmom-ensemble-1"
        ),
        "subtitle": (
            f"Time-Series-Momentum \u00fcber {plan['n_total']} Instrumente in vier "
            "Anlageklassen. Nichts wird automatisch ausgef\u00fchrt."
        ),
        "built_at": datetime.now(UTC).strftime("%d.%m.%Y %H:%M UTC"),
    }

    tpl = (repo / "site" / "template.html").read_text(encoding="utf-8")
    # In ein <script type="application/json"> darf kein "</script>" geraten.
    blob = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
    # Der oeffentliche VAPID-Schluessel wird beim Bauen eingesetzt statt fest im
    # Template zu stehen — so gibt es genau eine Quelle dafuer (den Code), und ein
    # Schluesselwechsel muss nicht an zwei Stellen nachgezogen werden.
    # Der Trade-Kalkulator (16.12.) liegt als eigene, getestete Datei daneben — dieselbe
    # Rechnung soll spaeter die Ausfuehrung benutzen, deshalb keine Kopie im Template.
    kalk = (repo / "site" / "kalkulator.js").read_text(encoding="utf-8")
    if "</script" in kalk.lower():
        raise SystemExit("kalkulator.js darf kein </script> enthalten")
    kurz = (repo / "site" / "kurzfrist.js").read_text(encoding="utf-8")
    if "</script" in kurz.lower():
        raise SystemExit("kurzfrist.js darf kein </script> enthalten")
    test = (repo / "site" / "testhandel.js").read_text(encoding="utf-8")
    if "</script" in test.lower():
        raise SystemExit("testhandel.js darf kein </script> enthalten")
    stil = (repo / "site" / "stil.css").read_text(encoding="utf-8")
    if "</style" in stil.lower():
        raise SystemExit("stil.css darf kein </style> enthalten")
    ueb = (repo / "site" / "uebung.js").read_text(encoding="utf-8")
    if "</script" in ueb.lower():
        raise SystemExit("uebung.js darf kein </script> enthalten")
    app = (repo / "site" / "app.js").read_text(encoding="utf-8")
    if "</script" in app.lower():
        raise SystemExit("app.js darf kein </script> enthalten")
    ana = (repo / "site" / "analyse.js").read_text(encoding="utf-8")
    if "</script" in ana.lower():
        raise SystemExit("analyse.js darf kein </script> enthalten")
    seite = (
        tpl.replace("__DATA__", blob)
        .replace("__VAPID__", VAPID_PUBLIC)
        .replace("__KALKULATOR__", kalk)
        .replace("__KURZFRIST__", kurz)
        .replace("__UEBUNG__", ueb)
        .replace("__STIL__", stil)
        .replace("__TESTHANDEL__", test)
        .replace("__APP__", app)
        .replace("__ANALYSE__", ana)
    )

    # Eine Kennung der AUSGELIEFERTEN Seite — und zwar nur aus der Vorlage, nicht aus
    # den Scandaten. Sie aendert sich also genau dann, wenn sich der Programmcode
    # aendert, und nicht alle zehn Minuten.
    #
    # Warum es das braucht: Ozan hatte auf dem Mac eine andere Fassung der App als auf
    # dem iPhone und daraufhin Bitcoin verkauft, weil das Handy ein Signal zeigte, das
    # der Laptop nicht kannte. Ein Browser haelt eine einmal geladene Seite fest; ohne
    # ein Signal von aussen merkt er nie, dass es eine neue gibt. Die Seite legt ihre
    # Kennung deshalb daneben ab und vergleicht sie im Betrieb mit der eigenen.
    kennung = hashlib.sha256(
        (tpl + kalk + kurz + ueb + stil + test + app + ana).encode("utf-8")
    ).hexdigest()[:12]
    seite = seite.replace("__BAUKENNUNG__", kennung)
    (out / "index.html").write_text(seite, encoding="utf-8")
    (out / "version.json").write_text(
        json.dumps({"bau": kennung, "gebaut": payload["built_at"]}, ensure_ascii=False),
        encoding="utf-8",
    )

    # Der Service Worker macht die Meldungen bei geschlossener App moeglich. Er wird
    # unveraendert kopiert — er darf keine gebauten Daten enthalten, sonst muesste er
    # bei jedem Scan neu registriert werden.
    (out / "sw.js").write_text(
        (repo / "site" / "sw.js").read_text(encoding="utf-8"), encoding="utf-8"
    )

    # ``display: standalone`` ist die Bedingung dafuer, dass iOS ueberhaupt Push
    # zulaesst: dort funktioniert Web Push nur fuer Seiten, die ueber „Zum Home-
    # Bildschirm" installiert wurden.
    (out / "manifest.webmanifest").write_text(
        json.dumps(
            {
                "name": "AI Trading Desk",
                "short_name": "Trading Desk",
                "start_url": ".",
                "scope": ".",
                "display": "standalone",
                "orientation": "any",
                "background_color": "#10151E",
                "theme_color": "#10151E",
                "icons": [
                    {"src": "icon.png", "sizes": "512x512", "type": "image/png"},
                    {
                        "src": "icon.png",
                        "sizes": "512x512",
                        "type": "image/png",
                        "purpose": "maskable",
                    },
                ],
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    (out / "icon.png").write_bytes((repo / "site" / "icon.png").read_bytes())
    # Schrift liegt mit auf der Seite: kein Aufruf bei Google, und sie ist auch bei
    # schlechtem Netz da.
    (out / "schrift").mkdir(exist_ok=True)
    for f in sorted((repo / "site" / "schrift").iterdir()):
        (out / "schrift" / f.name).write_bytes(f.read_bytes())
    (out / ".nojekyll").write_text("", encoding="utf-8")

    kb = (out / "index.html").stat().st_size / 1024
    print(f"{out / 'index.html'}  ({kb:.0f} KB, Stand {plan['date']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
