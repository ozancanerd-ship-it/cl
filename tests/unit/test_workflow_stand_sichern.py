"""Der Lauf muss seinen Stand wirklich sichern — sonst vergisst das System, was es gemeldet hat.

WARUM ES DIESEN TEST GIBT

11.10. abends, beim Pruefen der neuen Gold-S9-Alarme: in 6 von 30 Laeufen stand im Log
"Journalzeile konnte nicht gesichert werden". Ursache: ``actions/checkout`` holt ohne
``ref`` den Commit vom AUSLOESEN des Laufs. Wartet der Lauf hinter einem anderen in der
Sperre "scan", hat der vorige Lauf inzwischen neuen Stand gepusht — der wartende rechnet
auf altem Stand, sein Commit kollidiert beim Rebase und der komplette Stand des Laufs
(Wachliste, Alarm-Gedaechtnis, Gold-S9-Paper-Trade) war weg. Folge: Alarme doppelt oder
gar nicht, Paper-Trades ohne Ergebnis.

Festgehalten wird:

1. Der Scan-Job checkt ``main`` aus, nicht den Ausloese-SHA.
2. Bei einer Kollision gewinnt der Stand dieses Laufs (``-X theirs``) statt abzubrechen.
3. Der Gold-S9-Stand ist in der Liste der gesicherten Dateien.
"""

from __future__ import annotations

from pathlib import Path

import yaml

WORKFLOW = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "daily.yml"


def _schritte() -> list[dict]:
    doc = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    return doc["jobs"]["tagesplan"]["steps"]


def test_scan_job_checkt_main_aus() -> None:
    checkout = next(s for s in _schritte() if str(s.get("uses", "")).startswith("actions/checkout"))
    assert (checkout.get("with") or {}).get("ref") == "main"


def test_kollision_behaelt_den_stand_dieses_laufs() -> None:
    sichern = next(s for s in _schritte() if s.get("name") == "Journal sichern")
    assert "git pull --rebase -X theirs" in sichern["run"]
    assert "git rebase --abort" in sichern["run"]


def test_gold_s9_stand_wird_gesichert() -> None:
    sichern = next(s for s in _schritte() if s.get("name") == "Journal sichern")
    assert "data/repository_real/live/gold_s9_stand.json" in sichern["run"]


def test_fokus_ohne_tageshandel_und_gold() -> None:
    """Strategiewechsel 16.12.2026: Tageshandel und Gold sind raus, der Scan laeuft nur
    noch ueber das Fokus-Universum (BTC, ETH, SOL)."""
    namen = {s.get("name") for s in _schritte()}
    assert "Tageshandel-Alarme" not in namen
    assert "Gold-Tageshandel-Stand" not in namen
    scan = next(s for s in _schritte() if s.get("name") == "Markt scannen")
    assert "--signale fokus" in scan["run"]
    assert "--universum fokus" not in scan["run"]  # Depot-Ueberwachung braucht den breiten Scan


def test_kurzfrist_paper_vor_dem_seitenbau() -> None:
    """Die Paper-Dateien muessen VOR dem Seitenbau entstehen, sonst fehlen sie auf der Seite
    (17.12.: erster Lauf lieferte 404, weil der Schritt nach 'Web-App bauen' lag)."""
    namen = [s.get("name") for s in _schritte()]
    assert namen.index("Kurzfrist-Paper") < namen.index("Web-App bauen")


def test_big_plan_wird_nicht_mehr_verschickt():
    """17.12.2026: langfristige Momentum-Regel ist nicht mehr Teil der Strategie.
    Sie darf berechnet werden, aber keine Kauf-/Verkauf-Meldungen mehr verschicken."""
    from pathlib import Path

    wf = (Path(__file__).resolve().parents[2] / ".github/workflows/daily.yml").read_text(encoding="utf-8")
    assert "daily_report.py --send" not in wf
    tpl = (Path(__file__).resolve().parents[2] / "site/template.html").read_text(encoding="utf-8")
    assert 'id="t5" hidden>Plan<' in tpl
