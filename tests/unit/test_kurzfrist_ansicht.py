"""Die App zeigt zu Bitcoin/Ethereum/Solana genau eine Aussage, klar als TEST (24.12.2026)."""

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
TPL = (REPO / "site/template.html").read_text(encoding="utf-8")


def test_lage_steht_vor_dem_alten_markt() -> None:
    assert TPL.index('id="lage"') < TPL.index('id="altmarkt"') < TPL.index('id="marktstatus"')


def test_neue_version_wird_auch_bei_js_aenderung_erkannt() -> None:
    bau = (REPO / "scripts/build_site.py").read_text(encoding="utf-8")
    assert "sha256((tpl + kalk + kurz + ueb)" in bau


def test_alter_einstiegsalarm_ist_als_test_gekennzeichnet() -> None:
    quelle = (REPO / "src/trading_agent/scanner/watchlist.py").read_text(encoding="utf-8")
    assert "TEST · {'KAUFEN'" in quelle and "text=TEST_HINWEIS + einstieg_text(" in quelle
