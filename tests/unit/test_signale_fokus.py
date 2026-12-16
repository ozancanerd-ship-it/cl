"""Strategiewechsel 16.12.2026: Signale nur fuer BTC, ETH, SOL — alles andere nur Beobachtung."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

_P = Path(__file__).resolve().parents[2] / "scripts" / "build_scan_data.py"
_spec = importlib.util.spec_from_file_location("build_scan_data", _P)
assert _spec and _spec.loader
bsd = importlib.util.module_from_spec(_spec)
sys.modules["build_scan_data"] = bsd
_spec.loader.exec_module(bsd)


def test_fokus_coins_bleiben_handelbar() -> None:
    z = [{"instrument": "BTCUSD", "klasse": "krypto", "handelbar": True},
         {"instrument": "SOLUSDT", "klasse": "krypto", "handelbar": True}]
    assert bsd.signale_begrenzen(z) == 0
    assert all(r["handelbar"] for r in z)
    assert not any(r.get("beobachtung") for r in z)


def test_alles_andere_nur_beobachtung() -> None:
    z = [
        {"instrument": "INJUSD", "klasse": "krypto", "handelbar": True, "plan": {"stop": 1}},
        {"instrument": "NVDA", "klasse": "aktien", "handelbar": True},
        {"instrument": "PAXGUSD", "klasse": "gold", "handelbar": False},
        {"instrument": "SOLBTC", "klasse": "krypto", "handelbar": True},
    ]
    assert bsd.signale_begrenzen(z) == 3
    for r in z:
        assert r["handelbar"] is False
        assert r["beobachtung"] is True
        assert "nur Beobachtung" in r["signal_grund"]
    # Die Analyse bleibt erhalten (Depot braucht Stops)
    assert z[0]["plan"] == {"stop": 1}
