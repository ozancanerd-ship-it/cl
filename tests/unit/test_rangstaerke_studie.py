"""Kein Blick in die Zukunft, Kosten und Auslistung richtig verrechnet."""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from rangstaerke_studie import lauf  # noqa: E402


def _markt(seed: int = 1, tage: int = 400, n: int = 40):
    rng = np.random.default_rng(seed)
    c = 100 * np.exp(np.cumsum(rng.normal(0, 0.03, (tage, n)), 0))
    o = np.vstack([c[:1], c[:-1]]) * (1 + rng.normal(0, 0.001, (tage, n)))
    return 0, ["BTCUSDT", *[f"C{i}" for i in range(n - 1)]], o, c, rng.uniform(1, 2, (tage, n))


def test_auswahl_haengt_nicht_von_der_zukunft_ab() -> None:
    d = _markt()
    _, _, g1 = lauf(*d, "LS", 14, 100, 300, 0.001)
    t0, namen, o, c, q = d
    o2, c2, q2 = o.copy(), c.copy(), q.copy()
    o2[201:], c2[201:], q2[201:] = o2[201:][:, ::-1], c2[201:] * 3, q2[201:][:, ::-1]
    _, _, g2 = lauf(t0, namen, o2, c2, q2, "LS", 14, 100, 300, 0.001)
    assert g1[:26] == g2[:26]  # Stichtage bis einschliesslich Tag 200


def test_kosten_senken_das_ergebnis_und_zufall_hat_keinen_vorteil() -> None:
    d = _markt(3)
    r0 = lauf(*d, "LS", 14, 100, 390, 0.0, 0.0)[1]
    r1 = lauf(*d, "LS", 14, 100, 390, 0.002)[1]
    assert (r1 < r0).all()
    assert abs(r0.mean()) < 0.02


def test_auslistung_kostet_long_zwanzig_prozent() -> None:
    t0, namen, o, c, q = _markt(5)
    c[:, 1] = np.geomspace(1, 1e12, len(c))  # C0 ist immer der staerkste
    o[:, 1], q[:, 1] = c[:, 1], 99.0
    o[103:, 1], c[103:, 1] = np.nan, np.nan
    c[:, 0] = np.linspace(1, 2, len(c))  # Bitcoin ueber dem Schnitt
    z, r, g = lauf(t0, namen, o, c, q, "M", 14, 100, 110, 0.0, 0.0)
    assert "C0" in g[0]
    andere = [namen.index(x) for x in g[0] if x != "C0"]
    erwartet = (sum(o[105, i] / o[101, i] - 1 for i in andere) + c[102, 1] / o[101, 1] * 0.8 - 1) / 5
    assert abs(r[0] - erwartet) < 1e-12
