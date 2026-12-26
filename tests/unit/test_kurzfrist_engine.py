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


def _zufallsmarkt(seed: int = 5, n15: int = 16000):
    rng = np.random.default_rng(seed)
    c = 100 * np.exp(np.cumsum(rng.normal(0.0001, 0.004, n15)))
    o = np.concatenate([[100.0], c[:-1]])
    h = np.maximum(o, c) * (1 + rng.uniform(0, 0.002, n15))
    low = np.minimum(o, c) * (1 - rng.uniform(0, 0.002, n15))
    v = rng.uniform(1, 3, n15) * np.where(rng.uniform(size=n15) < 0.03, 6, 1)
    t = 1_700_006_400_000 + np.arange(n15, dtype=np.int64) * M15
    r15 = Reihe(t, o, h, low, c, v)
    k = 16
    m = len(t) // k
    r4 = Reihe(t[: m * k : k], o[: m * k : k], h[: m * k].reshape(m, k).max(1),
               low[: m * k].reshape(m, k).min(1), c[k - 1 : m * k : k], v[: m * k].reshape(m, k).sum(1))
    return r4, r15


def test_v3_retest_und_teilverkauf() -> None:
    r4, r15 = _zufallsmarkt()
    von, bis = int(r4.t[100]), int(r4.t[-1])
    basis = simuliere("T", r4, r4, r15, Einstieg("E1", {"fenster": 12}), "X2", Kosten(0.3, 0.05, 0.25), von, bis, H4)
    retest = simuliere("T", r4, r4, r15, Einstieg("E1", {"fenster": 12, "retest": True}), "X2",
                       Kosten(0.3, 0.05, 0.25), von, bis, H4)
    assert basis and retest
    # Retest-Einstieg liegt nie schlechter als der Basis-Einstieg desselben Signals
    b = {t.einstieg_t: t for t in basis}
    for t in retest:
        if t.einstieg_t in b:
            assert t.seite * (b[t.einstieg_t].einstieg - t.einstieg) >= -1e-9
    # Teilverkauf aendert nur das Ergebnis, nicht die Einstiege
    x3 = simuliere("T", r4, r4, r15, Einstieg("E1", {"fenster": 12}), "X3", Kosten(0.3, 0.05), von, bis, H4)
    assert [t.einstieg_t for t in x3] == [t.einstieg_t for t in basis]


def test_v6_zusaetze_maske_frueh_limit() -> None:
    r4, r15 = _zufallsmarkt()
    von, bis = int(r4.t[100]), int(r4.t[-1])
    e, k = Einstieg("E1", {"fenster": 12}), Kosten(0.10, 0.0, limit_pct=0.02)
    basis = simuliere("T", r4, r4, r15, e, "X2", k, von, bis, H4)
    assert basis
    assert simuliere("T", r4, r4, r15, e, "X2", k, von, bis, H4, maske=np.zeros(len(r4.t), bool)) == []
    assert simuliere("T", r4, r4, r15, e, "X2", k, von, bis, H4, maske=np.ones(len(r4.t), bool)) == basis
    for t in simuliere("T", r4, r4, r15, e, "X2", k, von, bis, H4, frueh_h=24):
        if t.grund == "frueh":
            assert t.stunden == 24 and t.brutto_pct < 0
    # Limit: Einstieg genau zum Signalschluss, und der Kurs hat ihn in der 1. Stunde durchschritten
    lim = simuliere("T", r4, r4, r15, e, "X2", k, von, bis, H4, limit_schluss=True)
    assert lim
    for t in lim:
        assert t.einstieg == r4.c[np.searchsorted(r4.t, t.einstieg_t - H4)]
        i = np.searchsorted(r15.t, t.einstieg_t)
        assert (r15.l[i : i + 4].min() < t.einstieg) if t.seite == 1 else (r15.h[i : i + 4].max() > t.einstieg)
