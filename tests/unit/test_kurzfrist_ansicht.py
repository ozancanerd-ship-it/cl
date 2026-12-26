"""Die App zeigt zu Bitcoin/Ethereum/Solana genau eine Aussage, klar als TEST (24.12.2026)."""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
TPL = (REPO / "site/template.html").read_text(encoding="utf-8")


def test_start_zeigt_die_neue_app_und_nicht_das_alte_system() -> None:
    p0 = TPL[TPL.index('id="p0"') : TPL.index('id="p1"')]
    assert 'data-app="start"' in p0
    for altes in ("marktstatus", "radar", "bilanz", "alarme"):
        assert f'id="{altes}"' not in p0


def test_neue_version_wird_auch_bei_js_aenderung_erkannt() -> None:
    bau = (REPO / "scripts/build_site.py").read_text(encoding="utf-8")
    assert "(tpl + kalk + kurz + ueb + stil + test + app + ana)" in bau


def test_alter_einstiegsalarm_ist_als_test_gekennzeichnet() -> None:
    quelle = (REPO / "src/trading_agent/scanner/watchlist.py").read_text(encoding="utf-8")
    assert "TEST · {'KAUFEN'" in quelle and "text=TEST_HINWEIS + einstieg_text(" in quelle


def test_kern_coins_nehmen_nie_den_plan_des_alten_systems() -> None:
    a = TPL.index("function chartPlan(sym, c){")
    kopf = TPL[a : a + 120]
    assert "if (KERN_KURZ[sym]) return kernPlan(sym);" in kopf


def test_altes_system_raet_nicht_zu_kaeufen() -> None:
    assert "const ALTES_SYSTEM_KAUFT = false;" in TPL
    assert "const setzt = ALTES_SYSTEM_KAUFT &&" in TPL


def test_coins_behalten_ihre_chartdaten_unabhaengig_vom_rang() -> None:
    bau = (REPO / "scripts/build_scan_data.py").read_text(encoding="utf-8")
    assert 'behalten |= {c.instrument for c in klassen.get("krypto", [])}' in bau


def test_schrift_liegt_auf_der_eigenen_seite() -> None:
    stil = (REPO / "site/stil.css").read_text(encoding="utf-8")
    import re

    for datei in re.findall(r"url\((schrift/[^)]+)\)", stil):
        assert (REPO / "site" / datei).exists(), datei
    assert "fonts.googleapis" not in TPL


def test_jeder_sichtbare_bereich_ist_am_handy_erreichbar() -> None:
    import re

    sichtbar = {int(i) for i, h in re.findall(r'id="t(\d+)"( hidden)?>', TPL) if not h}
    app = (REPO / "site/app.js").read_text(encoding="utf-8")
    unten = {int(i) for i in re.findall(r'data-dock="(\d+)"', TPL)}
    unten |= {int(i) for i in re.findall(r"\[(\d+), '\w+', '", app)}
    assert sichtbar == unten
