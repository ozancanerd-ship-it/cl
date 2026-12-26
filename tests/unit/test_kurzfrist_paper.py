"""Paper-Phase: gleiche Rechnung wie der Backtest, keine doppelten Trades, Hinweis 'TEST'."""

from __future__ import annotations

import numpy as np
import pytest

from trading_agent.kurzfrist import paper
from trading_agent.kurzfrist.engine import H4, M15, Einstieg, Reihe, simuliere


def _markt(n15: int = 12000, seed: int = 3) -> tuple[np.ndarray, ...]:
    rng = np.random.default_rng(seed)
    ret = rng.normal(0.0002, 0.004, n15)
    c = 100 * np.exp(np.cumsum(ret))
    o = np.concatenate([[100.0], c[:-1]])
    h = np.maximum(o, c) * (1 + rng.uniform(0, 0.002, n15))
    low = np.minimum(o, c) * (1 - rng.uniform(0, 0.002, n15))
    v = rng.uniform(1, 3, n15) * np.where(rng.uniform(size=n15) < 0.03, 6, 1)
    t = 1_700_006_400_000 + np.arange(n15, dtype=np.int64) * M15  # 4H-ausgerichtet
    return t, o, h, low, c, v


def _aggregiert(t, o, h, low, c, v, k):
    n = len(t) // k
    return (t[: n * k : k], o[: n * k : k], h[: n * k].reshape(n, k).max(1),
            low[: n * k].reshape(n, k).min(1), c[k - 1 : n * k : k], v[: n * k].reshape(n, k).sum(1))


def _holer_fuer(t, o, h, low, c, v):
    def holer(pair: str, minuten: int):
        tt, oo, hh, ll, cc, vv = (t, o, h, low, c, v) if minuten == 15 else _aggregiert(t, o, h, low, c, v, 16)
        rows = [[int(a / 1000), b, d, e, f, 0, g, 1] for a, b, d, e, f, g in zip(tt, oo, hh, ll, cc, vv, strict=True)]
        return rows[-720:]  # wie Kraken: nur die letzten 720 Kerzen
    return holer


def test_paper_wie_backtest_ohne_doppelte() -> None:
    t, o, h, low, c, v = _markt()
    holer = _holer_fuer(t, o, h, low, c, v)
    start = int(t[0] + 200 * H4)
    stand: dict = {"start_ms": start}
    # 10-Minuten-Takt simulieren: viele Laeufe hintereinander
    for jetzt in range(int(t[0]) + 230 * H4, int(t[-1]), 2 * 3_600_000):
        teil = [x for x in (t, o, h, low, c, v)]
        m = teil[0] < jetzt
        stand = paper.schritt(stand, jetzt, _holer_fuer(*(x[m] for x in teil)))
    schluessel = [(x["coin"], x["einstieg_t"]) for x in stand["trades"]]
    assert len(schluessel) == len(set(schluessel)), "keine doppelten Trades"
    assert stand["hinweis"].startswith("TEST")
    # Vergleich mit dem Backtest auf denselben Daten (ein Coin)
    a4 = _aggregiert(t, o, h, low, c, v, 16)
    r4, r15 = Reihe(*a4), Reihe(t, o, h, low, c, v)
    bt = simuliere("BTC", r4, r4, r15, Einstieg("E1", {"fenster": 12}), "X2", paper.KOSTEN,
                   start, int(t[-1]), H4)
    pt = [x for x in stand["trades"] if x["coin"] == "BTC"]
    assert bt, "Testdaten sollten Trades erzeugen"
    assert [x.einstieg_t for x in bt[: len(pt)]] == [x["einstieg_t"] for x in pt]
    assert np.allclose([x.r for x in bt[: len(pt)]], [x["r"] for x in pt], atol=1e-3)


def test_verlauf_beschreibt_den_trade_ohne_ihn_zu_aendern() -> None:
    t, o, h, low, c, v = _markt()
    start = int(t[0] + 200 * H4)
    stand: dict = {"start_ms": start}
    for jetzt in range(int(t[0]) + 230 * H4, int(t[-1]), 2 * 3_600_000):
        m = t < jetzt
        stand = paper.schritt(stand, jetzt, _holer_fuer(*(x[m] for x in (t, o, h, low, c, v))))
    mit = [x for x in stand["trades"] if "mfe_r" in x]
    assert mit, "die 15M-Kerzen reichen im laufenden Betrieb immer bis zum Einstieg"
    for x in mit:
        einheit = abs(x["einstieg"] - x["stop"])
        r_aus = x["seite"] * (x["ausstieg"] - x["einstieg"]) / einheit
        # Unterwegs mindestens so gut und so schlecht wie Einstieg und Ausstieg
        assert x["mfe_r"] >= max(0, r_aus) - 0.01
        assert x["mae_r"] <= min(0, r_aus) + 0.01
        assert x["kerzen"][0][0] < x["einstieg_t"] < x["kerzen"][-1][0] + H4
    s = stand["status"]["BTC"]
    assert len(s["kerzen"]) == 48 and s["stop_abstand"] == pytest.approx(2 * s["atr_4h"])


class _Kanal:
    name = "test"

    def __init__(self, geht: bool = True, kracht: bool = False) -> None:
        self.geht, self.kracht, self.sent, self.notes = geht, kracht, 0, []

    def available(self) -> bool:
        return True

    def deliver(self, note) -> None:
        if self.kracht:
            raise RuntimeError("weg")
        if self.geht:
            self.sent += 1
            self.notes.append(note)


def _stand_mit_einstieg(alter_min: int) -> tuple[dict, int]:
    t = 1_798_000_000_000
    return {"offen": [{"coin": "BTC", "seite": -1, "einstieg_t": t, "einstieg": 50000.0,
                       "stop": 49000.0, "stop_start": 52000.0}]}, t + alter_min * 60_000


def test_neuer_einstieg_wird_genau_einmal_und_als_test_gemeldet() -> None:
    from trading_agent.ops.notify import Notifier

    stand, jetzt = _stand_mit_einstieg(5)
    k = _Kanal()
    assert paper.einstieg_melden(stand, jetzt, Notifier([k])) == 1
    assert paper.einstieg_melden(stand, jetzt, Notifier([k])) == 0  # naechster Lauf, neuer Notifier
    n = k.notes[0]
    assert n.title.startswith("TEST: Bitcoin Short")
    assert "kein Kaufrat" in n.body and "52.000 $" in n.body and "4,0 % Abstand" in n.body


def test_alter_einstieg_wird_nicht_nachgemeldet() -> None:
    from trading_agent.ops.notify import Notifier

    for alter in (-5, 91):
        stand, jetzt = _stand_mit_einstieg(alter)
        assert paper.einstieg_melden(stand, jetzt, Notifier([_Kanal()])) == 0


def test_meldung_ohne_erfolg_wird_wiederholt_und_ein_kanal_genuegt() -> None:
    from trading_agent.ops.notify import Notifier

    stand, jetzt = _stand_mit_einstieg(5)
    assert paper.einstieg_melden(stand, jetzt, Notifier([_Kanal(geht=False)])) == 0
    assert paper.einstieg_melden(stand, jetzt, Notifier([_Kanal(), _Kanal(kracht=True)])) == 1
    assert paper.einstieg_melden(stand, jetzt, Notifier([_Kanal()])) == 0
