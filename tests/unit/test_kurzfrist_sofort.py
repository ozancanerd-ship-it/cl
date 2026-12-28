"""Sofort-Signal: Paper rechnet wie der Backtest, kein Blick nach vorn, Signal erscheint ohne Wartezeit."""

from __future__ import annotations

import numpy as np

from tests.unit.test_kurzfrist_paper import _aggregiert, _holer_fuer, _markt
from trading_agent.kurzfrist import paper, sofort
from trading_agent.kurzfrist.engine import H4, M15, Einstieg, H, Kosten, Reihe, Trade, simuliere

B4 = Einstieg("E1", {"fenster": 12, "bestaetigung": True, "tagestrend": True})


def _reihen(m):
    return Reihe(*m), Reihe(*_aggregiert(*m, 16)), Reihe(*_aggregiert(*m, 96))


def _tagesbeginn(m):
    k = int(np.argmax(m[0] % 86_400_000 == 0))
    return tuple(x[k:] for x in m)


def _daten(n=16000, seed=5):
    """Zufallskurse mit etwa einem kraeftigen Schub je 20 Kerzen (Kurs und Volumen), sonst gaebe es kaum Signale."""
    t, o, h, low, c, v = _markt(n, seed)
    rng = np.random.default_rng(seed)
    schub = np.repeat(np.where(rng.uniform(size=n // 16 + 1) < 0.05, rng.choice([-1, 1], n // 16 + 1), 0), 16)[:n]
    f = np.exp(np.cumsum(schub * 0.004))
    vor = np.concatenate([[1.0], f[:-1]])
    o2, c2 = o * vor, c * f
    return _tagesbeginn((t, o2, np.maximum(np.maximum(o2, c2), h * np.minimum(f, vor)), np.minimum(np.minimum(o2, c2), low * np.maximum(f, vor)), c2,
                         v * np.where(schub != 0, 4, 1)))


def test_takt_4h_ist_die_v3_regel() -> None:
    r15, r4, rd = _reihen(_daten())
    von, bis = int(r15.t[0]), int(r15.t[-1])
    a = simuliere("BTC", r4, r4, r15, B4, "X2", paper.KOSTEN_FUTURES, von, bis, H4, rd=rd)
    b = sofort.verwalte("BTC", sofort.signale(r15, r4, rd, H4), r15, r4, paper.KOSTEN_FUTURES, von, bis, wie_v3=True)
    assert len(a) > 5
    assert [(t.einstieg_t, t.seite, t.grund) for t in a] == [(t.einstieg_t, t.seite, t.grund) for t in b]
    assert np.allclose([t.r for t in a], [t.r for t in b])


def test_kein_blick_nach_vorn() -> None:
    """Ein Signal darf sich nicht aendern, wenn spaetere Kerzen dazukommen."""
    m = _daten()
    r15, r4, rd = _reihen(m)
    alle = {(int(r15.t[k - 1]) + M15, s, round(st, 8)) for k, s, st in sofort.signale(r15, r4, rd) if k < len(r15.t)}
    assert len(alle) > 10
    for t, s, st in sorted(alle)[3:9]:
        teil = tuple(x[m[0] < t] for x in m)
        q15, q4, qd = _reihen(teil)
        frueh = sofort.signale(q15, q4, qd, laufend=True)
        k, s2, st2 = frueh[-1]
        assert (k, s2, round(st2, 8)) == (len(q15.t), s, st)
        offen: list = []   # sofort sichtbar, obwohl die Einstiegskerze noch laeuft
        sofort.verwalte("BTC", frueh[-1:], q15, q4, paper.KOSTEN, t - H, t, offen)
        assert [o["einstieg_t"] for o in offen] == [t]


def test_paper_wie_backtest(monkeypatch) -> None:
    monkeypatch.setattr(paper, "COINS", {"BTC": "XBTUSD"})
    m = _daten()
    start = int(m[0][0]) + 230 * H4
    ende = start + 200 * H4
    stand: dict = {"start_ms": start}

    def holer_bis(jetzt):
        teil = tuple(x[m[0] < jetzt] for x in m)
        basis = _holer_fuer(*teil)

        def holer(pair, minuten):
            if minuten == 1440:
                return [[int(a / 1000), b, c, d, e, 0, f, 1] for a, b, c, d, e, f in zip(*_aggregiert(*teil, 96), strict=True)]
            return basis(pair, minuten)
        return holer

    for jetzt in range(start + H, ende, H):
        stand = paper.schritt(stand, jetzt, holer_bis(jetzt), paper.KANDIDATEN["v8"])
    r15, r4, rd = _reihen(m)
    bt = sofort.verwalte("BTC", sofort.signale(r15, r4, rd), r15, r4, paper.KOSTEN, start, ende)
    pt = [t for t in stand["trades"] if t["coin"] == "BTC"]
    assert len(pt) >= 3
    gleich = sum(p["einstieg_t"] in {b.einstieg_t for b in bt} for p in pt)
    assert gleich >= 0.8 * len(pt), (len(pt), gleich)


def test_kein_zweiter_klingelton_fuer_denselben_ausbruch() -> None:
    from types import SimpleNamespace

    sink = SimpleNamespace(sent=0)

    def notify(_n):
        sink.sent += 1
    nt = SimpleNamespace(active_sinks=[sink], sinks=[sink], notify=notify)
    o = {"coin": "BTC", "einstieg_t": 1000, "seite": 1, "einstieg": 100.0, "stop_start": 95.0}
    s = {"offen": [o]}
    assert paper.einstieg_melden(s, 2000, nt, {("BTC", 1)}) == 0
    assert sink.sent == 0 and paper.einstieg_melden({"offen": [o]}, 2000, nt, {("BTC", -1)}) == 1


def test_laufende_kerze_passt_zum_signal() -> None:
    """Im Moment eines Signals muss die Anzeige alle Bedingungen als erfuellt zeigen."""
    m = _daten()
    r15, r4, rd = _reihen(m)
    n = 0
    for k, s, _ in sofort.signale(r15, r4, rd):
        t = int(r15.t[k - 1]) + M15
        if t % H4 == 0 or k >= len(r15.t):
            continue
        q15, q4, _qd = _reihen(tuple(x[m[0] < t] for x in m))
        x = sofort.laufende_kerze(q15, q4)
        assert x and x["bis_t"] == t and x["vol_faktor"] >= 1.5 and x["koerper_atr"] >= 0.5
        assert x["abstand_hoch" if s == 1 else "abstand_tief"] <= 0.3
        n += 1
    assert n > 3


def test_frisches_signal_bekommt_eine_eigene_datei(tmp_path) -> None:
    jetzt = 1_798_390_807_000
    o = {"coin": "BTC", "einstieg_t": 1_798_390_800_000, "seite": 1, "einstieg": 1.0, "stop": 0.9}
    assert paper.einzeln_sichern({"offen": [o, {**o, "einstieg_t": jetzt - 10 * H}]}, jetzt, tmp_path) == ["1798390800000"]
    import json
    assert json.loads((tmp_path / "1798390800000.json").read_text())["offen"] == [o]


def test_nachkauf_rechnet_wie_die_studie():
    k15 = Kosten(0.10, 0.0, funding_pct_tag=0.03)
    t = np.arange(8, dtype=np.int64) * M15
    r = Reihe(t, np.array([100, 101, 104, 106, 107, 108, 107, 106.0]), np.array([101, 104, 105.5, 108, 109, 109, 108, 107.0]),
              np.array([99, 100.5, 103, 105, 106, 106, 106, 105.0]), np.array([101, 104, 106, 107, 108, 107, 106, 106.0]), np.ones(8))
    tr = Trade("ETH", 0, 1, 100.0, 95.0, 7 * M15, 106.0, "zeit", r=1.0)
    erwartet = 1.0 + ((106 - 105) - 0.001 * (105 + 106) - 0.0003 * 105 * 5 * 0.25 / 24) / 5
    assert abs(sofort.nachkauf_r(tr, r, k15) - erwartet) < 1e-9       # +1 R bei 105, erreicht in der dritten Kerze
    nie = Trade("ETH", 0, 1, 100.0, 80.0, 7 * M15, 106.0, "zeit", r=0.3)
    assert sofort.nachkauf_r(nie, r, k15) == 0.3
    assert sofort.nachkauf_r(tr, Reihe(*(getattr(r, k)[2:] for k in "tohlcv")), k15) is None
