"""Sofort-Signal (V8, Regel S1): die V3-Regel zu jeder vollen Stunde auf der LAUFENDEN
4H-Kerze geprueft statt erst an ihrem Ende. docs/PRAEREGISTRIERUNG-V8-SOFORT-2026-12.md

Backtest und Paper-Betrieb nutzen dieselben Funktionen. Jede Pruefung kennt nur Daten bis
zu ihrem Zeitpunkt; die Verwaltung der Position entspricht ``engine.simuliere`` (X2).
"""

from __future__ import annotations

from typing import Any

import numpy as np

from trading_agent.kurzfrist.engine import (
    H4,
    M15,
    H,
    Kosten,
    Reihe,
    Trade,
    atr,
    ema,
    richtung_4h,
    roll_vor,
)

TAG = 86_400_000
Signal = tuple[int, int, float]


def _mit_laufender(r4: Reihe, r15: Reihe) -> Reihe:
    """Haengt die noch laufende 4H-Kerze aus 15M-Kerzen an (nur fuer den Paper-Betrieb)."""
    start = int(r4.t[-1]) + H4
    m = (r15.t >= start) & (r15.t < start + H4)
    if not m.any() or int(r15.t[m][0]) != start:
        return r4
    x = (start, r15.o[m][0], r15.h[m].max(), r15.l[m].min(), r15.c[m][-1], r15.v[m].sum())
    return Reihe(*(np.append(getattr(r4, k), w) for k, w in zip(("t", "o", "h", "l", "c", "v"), x, strict=True)))


def signale(r15: Reihe, r4: Reihe, rd: Reihe, takt: int = H, laufend: bool = False) -> list[Signal]:
    """(Index der letzten bekannten 15M-Kerze + 1, Seite, Stop). ``takt`` = Pruefabstand in ms;
    ``takt`` = 4H ist die V3-Regel. ``laufend``: auch das noch offene 4H-Fenster pruefen."""
    fertig = len(r4.t)
    if laufend:
        r4 = _mit_laufender(r4, r15)
    a, e50, ri = atr(r4), ema(r4.c, 50), richtung_4h(r4)
    hoch, tief, vs = roll_vor(r4.h, 12, np.max), roll_vor(r4.l, 12, np.min), roll_vor(r4.v, 20, np.mean)
    ed = ema(rd.c, 20)
    tri = np.where(rd.c > ed, 1, np.where(rd.c < ed, -1, 0))
    i15 = np.searchsorted(r15.t, r4.t)
    out: list[Signal] = []
    for j in range(60, len(r4.t)):
        i0, start = int(i15[j]), int(r4.t[j])
        if i0 >= len(r15.t) or r15.t[i0] != start or np.isnan(vs[j]):
            continue
        if j < fertig and not laufend and (i0 + 16 >= len(r15.t) or r15.t[i0 + 16] != start + H4):
            continue  # Luecke in den Daten: kein Trade statt Schaetzung
        o = float(r15.o[i0])
        hi, lo, vol = -np.inf, np.inf, 0.0
        for k in range(16):
            i = i0 + k
            if i >= len(r15.t) or r15.t[i] != start + k * M15:
                break
            hi, lo, vol = max(hi, r15.h[i]), min(lo, r15.l[i]), vol + r15.v[i]
            schluss = int(r15.t[i]) + M15
            if schluss % takt:
                continue
            c = float(r15.c[i])
            if k == 15:  # fertige Kerze: exakt die Werte der V3-Regel
                o, hi, lo, c, vol = float(r4.o[j]), r4.h[j], r4.l[j], float(r4.c[j]), r4.v[j]
                atr_j, richt = a[j], ri[j]
            else:
                tr = max(hi - lo, abs(hi - r4.c[j - 1]), abs(lo - r4.c[j - 1]))
                atr_j = (a[j - 1] * 13 + tr) / 14
                e = 2 / 51 * c + 49 / 51 * e50[j - 1]
                richt = 1 if c > e and e > e50[j - 6] else -1 if c < e and e < e50[j - 6] else 0
            spanne = hi - lo
            if not vol > 1.5 * vs[j] or not abs(c - o) > 0.5 * atr_j or spanne <= 0:
                continue
            jd = int(np.searchsorted(rd.t, schluss - TAG, side="right")) - 1
            tag = tri[jd] if jd >= 0 else 0
            s = 0
            if c > hoch[j] and richt == 1 and tag == 1 and (hi - c) / spanne <= 0.3:
                s = 1
            elif c < tief[j] and richt == -1 and tag == -1 and (c - lo) / spanne <= 0.3:
                s = -1
            if s:
                out.append((i + 1, s, float(c - s * 2.0 * atr_j)))
    return out


def _offen(coin: str, t: int, s: int, ein: float, st: float, stop: float, einstand: bool, r15: Reihe) -> dict[str, Any]:
    return {"coin": coin, "einstieg_t": t, "seite": s, "einstieg": ein, "stop_start": st, "stop": stop, "einstand": einstand,
            "ziel": None, "risiko_pct": abs(ein - st) / ein * 100, "spaetestens_t": t + 96 * H, "teil_verkauft": False,
            "letzter_kurs": float(r15.c[-1])}


def laufende_kerze(r15: Reihe, r4: Reihe) -> dict[str, Any] | None:
    """Wie steht die laufende 4H-Kerze zu Volumen und Kerzenform der Regel? Nur Anzeige."""
    x = _mit_laufender(r4, r15)
    if len(x.t) == len(r4.t) or len(r4.t) < 60:
        return None
    o, hi, lo, c = float(x.o[-1]), float(x.h[-1]), float(x.l[-1]), float(x.c[-1])
    vor, spanne = float(r4.c[-1]), hi - lo
    a = (float(atr(r4)[-1]) * 13 + max(spanne, abs(hi - vor), abs(lo - vor))) / 14
    m = (r15.t >= x.t[-1]) & (r15.t < x.t[-1] + H4)
    return {"start_t": int(x.t[-1]), "bis_t": int(r15.t[m][-1]) + M15, "vol_faktor": round(float(x.v[-1] / r4.v[-20:].mean()), 2),
            "koerper_atr": round(abs(c - o) / a, 2), "abstand_hoch": round((hi - c) / spanne, 2) if spanne > 0 else 1.0,
            "abstand_tief": round((c - lo) / spanne, 2) if spanne > 0 else 1.0}


def naechstes_fenster(t: int) -> int:
    """Nach einem Ausstieg kein zweiter Einstieg im selben 4H-Fenster."""
    return -(-t // H4) * H4


def nachkauf_r(t: Trade, r15: Reihe, kosten: Kosten) -> float | None:
    """Ergebnis desselben Trades, wenn bei +1 R noch einmal dieselbe Menge gekauft worden waere (V11).

    Nur Mitrechnung: Einstieg, Stop und Ausstieg bleiben, wie sie waren. ``None``, wenn die 15M-Kerzen
    nicht bis zum Einstieg zurueckreichen; geschaetzt wird nichts."""
    if not len(r15.t) or int(r15.t[0]) > t.einstieg_t:
        return None
    einheit = abs(t.einstieg - t.stop)
    ziel = t.einstieg + t.seite * einheit
    m = np.flatnonzero((r15.t >= t.einstieg_t) & (r15.t < t.ausstieg_t))
    da = [int(j) for j in m if (r15.h[j] >= ziel if t.seite == 1 else r15.l[j] <= ziel)]
    if not da:
        return t.r
    o = float(r15.o[da[0]])
    p = o if t.seite * (o - ziel) > 0 else ziel  # Kurssprung: der schlechtere Kurs
    zins = (kosten.leih_pct_tag if t.seite == -1 else 0.0) + kosten.funding_pct_tag
    tage = (t.ausstieg_t - int(r15.t[da[0]])) / H / 24
    geld = t.seite * (t.ausstieg - p) - kosten.seite_pct / 100 * (p + t.ausstieg) - zins / 100 * p * tage
    return float(t.r + geld / einheit)


def verwalte(
    coin: str, sig: list[Signal], r15: Reihe, r4: Reihe, kosten: Kosten, von: int, bis: int,
    offene: list[dict[str, Any]] | None = None, wie_v3: bool = False,
) -> list[Trade]:
    """X2: Stop zuerst, Einstand ab 1 R, danach 3 ATR vom besten Schluss, Ausstieg bei 4H-Schluss
    auf der falschen Seite der EMA50, spaetestens nach 96 Stunden."""
    a, e50 = atr(r4), ema(r4.c, 50)
    trades: list[Trade] = []
    frei, n = 0, len(r15.t)
    for k, s, st in sig:
        if k >= n:
            # Die Einstiegskerze laeuft gerade erst an. Im Paper-Betrieb das Signal trotzdem sofort
            # zeigen, vorlaeufig zum letzten Schluss. Ein spaeterer Lauf rechnet mit der Eroeffnung.
            jetzt_t, ein = int(r15.t[-1]) + M15, float(r15.c[-1])
            if offene is not None and k == n and max(von, frei) <= jetzt_t < bis + 1 and s * (ein - st) > 0:
                offene.append(_offen(coin, jetzt_t, s, ein, st, st, False, r15))
            continue
        start = int(r15.t[k])
        if start != int(r15.t[k - 1]) + M15 or start < von or start >= bis or start < frei:
            continue
        ein = float(r15.o[k])
        if s * (ein - st) <= 0:
            continue
        einheit, stop, einstand, best, ende = abs(ein - st), st, False, ein, start + 96 * H
        raus: float | None = None
        t_raus, grund = 0, ""
        for j in range(k, n):
            t, o, hi, lo = int(r15.t[j]), float(r15.o[j]), r15.h[j], r15.l[j]
            if t >= ende:
                raus, t_raus, grund = o, t, "zeit"
                break
            if (s == 1 and lo <= stop) or (s == -1 and hi >= stop):
                raus, t_raus, grund = (o if s * (o - stop) < 0 else stop), t, "einstand" if einstand and stop == ein else "stop"
                break
            if not einstand and ((s == 1 and hi >= ein + einheit) or (s == -1 and lo <= ein - einheit)):
                einstand, stop = True, max(stop, ein) if s == 1 else min(stop, ein)
            zu = t + M15
            if zu % H4 == 0:
                q = int(np.searchsorted(r4.t, zu - H4))
                if q < len(r4.t) and r4.t[q] == zu - H4:
                    best = max(best, float(r4.c[q])) if s == 1 else min(best, float(r4.c[q]))
                    if einstand and np.isfinite(a[q]):
                        ch = float(best - s * 3.0 * a[q])
                        stop = max(stop, ch) if s == 1 else min(stop, ch)
                    if s * (r4.c[q] - e50[q]) < 0:
                        if j + 1 < n:
                            raus, t_raus, grund = float(r15.o[j + 1]), int(r15.t[j + 1]), "ungueltig"
                        break
        if raus is None:
            if offene is not None:
                offene.append(_offen(coin, start, s, ein, st, float(stop), einstand, r15))
            break  # eine Position je Coin
        stunden = (t_raus - start) / H
        brutto = s * (raus - ein) / ein * 100
        zins = (kosten.leih_pct_tag if s == -1 else 0.0) + kosten.funding_pct_tag
        netto = brutto - kosten.seite_pct * (1 + raus / ein) - zins * stunden / 24
        risiko = einheit / ein * 100
        trades.append(Trade(coin, start, s, ein, st, t_raus, float(raus), grund, float(netto / risiko), brutto, risiko, stunden))
        frei = t_raus + H4 if wie_v3 else naechstes_fenster(t_raus)
    return trades
