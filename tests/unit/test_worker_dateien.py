"""Die Cloudflare-Anleitung verlinkt worker/dist/*.js. Bis 25.12.2026 schloss .gitignore den
Ordner aus — der Link lief ins Leere, und lokal fiel es nicht auf."""

import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def test_fertige_worker_liegen_im_repo() -> None:
    aus = subprocess.run(["git", "ls-files", "worker/dist"], cwd=REPO, capture_output=True, text=True, check=True).stdout.split()
    assert {"worker/dist/worker.js", "worker/dist/worker-test.js"} <= set(aus)


def test_deploy_ordner_sind_vollstaendig_und_ohne_geheimnisse() -> None:
    import json

    app = (REPO / "site/app.js").read_text(encoding="utf-8")
    assert "/tree/main/worker/einrichten/" in app
    for name in ("lesen", "testnetz", "kraken-demo", "kraken-lesen", "bybit-demo", "kraken-trocken"):
        o = REPO / "worker/einrichten" / name
        w = json.loads((o / "wrangler.json").read_text(encoding="utf-8"))
        assert (o / w["main"]).exists()
        assert w["observability"] == {"enabled": False}
        for zeile in (o / ".dev.vars.example").read_text(encoding="utf-8").splitlines():
            assert zeile.endswith("="), "nur Namen, nie Werte"
    # Der Lese-Worker fragt beim Anlegen bewusst noch nicht nach dem Bybit-Schluessel.
    assert "BYBIT" not in (REPO / "worker/einrichten/lesen/.dev.vars.example").read_text(encoding="utf-8")
    test = (REPO / "worker/einrichten/testnetz/src/worker.js").read_text(encoding="utf-8")
    assert "//api.bybit.eu" not in test and "//api.bybit.com" not in test
    # futures.kraken.com kommt nur im Trockenlauf vor: oeffentliche Kurse, kein Schluessel, kein Senden.
    assert test.count("//futures.kraken.com") == 1 and "//api.kraken.com" not in test
    trocken = (REPO / "worker/src/trocken.js").read_text(encoding="utf-8")
    assert "API_SECRET" not in trocken and "method:" not in trocken and "sendorder" not in trocken
