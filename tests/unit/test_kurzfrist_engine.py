"""Kurzfrist-Engine: kein Blick in die Zukunft, Stop vor Ziel, Kosten."""

from __future__ import annotations

import numpy as np

from trading_agent.kurzfrist.engine import (
    H,
    H4,
    M15,
    Einstieg,
    Kosten,
    Reihe,
    richtung_zu_1h,
    roll_vor,
    simuliere,
)


def _reihe(t0: int, schritt: int, c: np.ndarray, spanne: float = 0.0) -> Reihe:
    n = len(c)
    t = t0 + np.arange(n, dtype=np.int64) * schritt
    return Reihe(t, c.copy(), c + spanne, c - spanne, c.copy(), np.ones(n))


def test_roll_vor_ohne_aktuellen_wert() -> None:
    x = np.array([1.0, 5, 2, 9, 3])
    r = roll_vor(x, 2, np.max)
    assert np.isnan(r[:2]).all()
    assert list(r[2:]) == [5, 5, 9]  # nur Vorwerte, nie x[i] selbst


def test_richtung_nur_aus_abgeschlossener_4h_kerze() -> None:
    r4 = _reihe(0, H4, np.arange(10, dtype=float))
    ri4 = np.arange(10)  # Wert = Index der 4H-Kerze
    r1 = _reihe(0, H, np.zeros(40))
    ri1 = richtung_zu_1h(r1, r4, ri4)
    # 1H-Kerze 0..2 schliessen vor dem Ende der ersten 4H-Kerze -> keine abgeschlossene
    assert list(ri1[:3]) == [0, 0, 0]
    # 1H-Kerze 3 schliesst um 4h: 4H-Kerze 0 ist gerade abgeschlossen
    assert ri1[3] == 0 and ri1[7] == 1 and ri1[8] == 1


def test_stop_vor_ziel_und_kosten() -> None:
    # Kuenstlicher Aufwaertstrend mit Ausbruch, danach eine 15M-Kerze, die Stop UND Ziel beruehrt
    n1 = 400
    c1 = np.linspace(100, 200, n1)
    r1 = _reihe(0, H, c1, spanne=0.1)
    r1 = Reihe(r1.t, r1.o, r1.h, r1.l, r1.c, np.where(np.arange(n1) % 50 == 0, 10.0, 1.0))
    r4 = _reihe(0, H4, c1[::4].copy(), spanne=0.5)
    c15 = np.repeat(c1, 4)
    r15 = _reihe(0, M15, c15, spanne=0.1)
    # nach jedem Einstieg: riesige Kerze, die Stop und Ziel gleichzeitig trifft
    h15, l15 = r15.h.copy(), r15.l.copy()
    h15[:] += 50
    l15[:] -= 50
    r15 = Reihe(r15.t, r15.o, h15, l15, r15.c, r15.v)
    tr = simuliere("T", r1, r4, r15, Einstieg("E1"), "X1", Kosten(0.3, 0.0), 0, int(r1.t[-1]))
    assert tr, "es sollte mindestens ein Ausbruch entstehen"
    assert all(t.grund == "stop" for t in tr)
    t = tr[0]
    # Verlust = 1 R plus Kosten
    assert t.r < -1.0
    kosten_r = (0.3 + 0.3 * t.ausstieg / t.einstieg) / t.risiko_pct
    assert abs(t.r - (-1.0 - kosten_r)) < 1e-6
