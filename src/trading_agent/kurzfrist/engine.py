"""Kurzfrist-Engine: Indikatoren, Signale, Simulation — ohne Blick in die Zukunft.

Umsetzung von docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-2026-12.md:
- 4H gibt die Richtung (nur abgeschlossene Kerzen), 1H liefert das Setup, 15M den
  Einstieg (naechster Eroeffnungskurs) und die Pruefung von Stop und Ziel.
- Stop vor Ziel in derselben 15M-Kerze. Ungueltigkeit bei 4H-Richtungswechsel.
  Zeitausstieg nach 96 h. Kosten je Seite + Leihzins fuer Shorts.

Dieselben Funktionen sollen spaeter live laufen; deshalb arbeitet alles auf einfachen
numpy-Reihen (t in ms = Kerzenbeginn, o, h, l, c, v).
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Any

import numpy as np

H = 3_600_000
M15 = 15 * 60_000
H4 = 4 * H


@dataclass(frozen=True)
class Reihe:
    t: np.ndarray
    o: np.ndarray
    h: np.ndarray
    l: np.ndarray  # noqa: E741
    c: np.ndarray
    v: np.ndarray

    @classmethod
    def aus_npz(cls, pfad: Any) -> Reihe:
        d = np.load(pfad)
        return cls(d["t"].astype(np.int64), *(d[k].astype(float) for k in "ohlcv"))

    def schnitt(self, von_ms: int, bis_ms: int) -> Reihe:
        m = (self.t >= von_ms) & (self.t < bis_ms)
        return Reihe(*(getattr(self, k)[m] for k in ("t", "o", "h", "l", "c", "v")))


# ------------------------------------------------------------------ Indikatoren


def ema(x: np.ndarray, n: int) -> np.ndarray:
    a = 2 / (n + 1)
    out = np.empty_like(x)
    out[0] = x[0]
    for i in range(1, len(x)):
        out[i] = a * x[i] + (1 - a) * out[i - 1]
    return out


def wilder(x: np.ndarray, n: int) -> np.ndarray:
    out = np.full_like(x, np.nan)
    if len(x) < n:
        return out
    out[n - 1] = np.nanmean(x[:n])
    for i in range(n, len(x)):
        out[i] = (out[i - 1] * (n - 1) + x[i]) / n
    return out


def atr(r: Reihe, n: int = 14) -> np.ndarray:
    vor = np.concatenate([[r.c[0]], r.c[:-1]])
    tr = np.maximum(r.h - r.l, np.maximum(abs(r.h - vor), abs(r.l - vor)))
    return wilder(tr, n)


def rsi(c: np.ndarray, n: int = 14) -> np.ndarray:
    d = np.diff(c, prepend=c[0])
    auf = wilder(np.maximum(d, 0), n)
    ab = wilder(np.maximum(-d, 0), n)
    with np.errstate(divide="ignore", invalid="ignore"):
        rs = auf / ab
        return np.where(ab == 0, 100.0, 100 - 100 / (1 + rs))


def roll_vor(x: np.ndarray, n: int, fn: Any) -> np.ndarray:
    """fn ueber die n Werte VOR i (i selbst nicht enthalten)."""
    out = np.full(len(x), np.nan)
    if len(x) <= n:
        return out
    from numpy.lib.stride_tricks import sliding_window_view

    w = fn(sliding_window_view(x, n), axis=1)  # w[k] = fn(x[k..k+n-1])
    out[n:] = w[: len(x) - n]
    return out


# ------------------------------------------------------------------ Parameter


@dataclass(frozen=True)
class Einstieg:
    art: str  # E1..E4
    p: dict[str, float] = field(default_factory=dict)


STANDARD: dict[str, dict[str, float]] = {
    "E1": {"fenster": 48, "volfaktor": 1.5, "atr_stop": 2.0},
    "E2": {"fenster": 24, "puffer": 0.25},
    "E3": {"rsi_grenze": 40, "atr_stop": 1.5},
    "E4": {"bb_n": 20, "anteil": 0.2, "fenster": 120, "volfaktor": 1.5, "atr_stop": 1.5},
}
GANZZAHL = {"fenster", "bb_n"}


#: Ausstiegsmodelle. tp = Ziel in R; be = Einstand ab R; ch = Chandelier-ATR-Faktor;
#: ch_ab_be = Chandelier erst nach Einstand; teil = (R, Anteil) Teilverkauf.
AUSSTIEGE: dict[str, dict[str, Any]] = {
    "X1": {"tp": 2.0, "be": None, "ch": None, "ch_ab_be": False, "teil": None},
    "X2": {"tp": None, "be": 1.0, "ch": 3.0, "ch_ab_be": True, "teil": None},
    "X3": {"tp": None, "be": 1.0, "ch": 3.0, "ch_ab_be": True, "teil": (2.0, 0.5)},
    "X4": {"tp": 3.0, "be": 1.5, "ch": None, "ch_ab_be": False, "teil": None},
    "X5": {"tp": None, "be": None, "ch": 2.0, "ch_ab_be": False, "teil": None},
}


@dataclass(frozen=True)
class Kosten:
    seite_pct: float = 0.30
    leih_pct_tag: float = 0.05
    #: Einstieg per Limit (Retest): nur Gebuehr, keine Slippage
    limit_pct: float | None = None
    #: Futures: Funding pro Tag als Kosten fuer Long UND Short (V5, konservativ)
    funding_pct_tag: float = 0.0


# ------------------------------------------------------------------ Richtung (4H)


def richtung_4h(r4: Reihe) -> np.ndarray:
    """+1 Long erlaubt, -1 Short erlaubt, 0 keine Richtung — je 4H-Kerze (nach ihrem Schluss)."""
    e = ema(r4.c, 50)
    out = np.zeros(len(e), dtype=int)
    for j in range(56, len(e)):
        if r4.c[j] > e[j] and e[j] > e[j - 6]:
            out[j] = 1
        elif r4.c[j] < e[j] and e[j] < e[j - 6]:
            out[j] = -1
    return out


def richtung_zu_1h(r1: Reihe, r4: Reihe, ri4: np.ndarray, tf: int = H) -> np.ndarray:
    """Richtung, die am SCHLUSS jeder Setup-Kerze (Laenge tf) bekannt ist — letzte
    abgeschlossene 4H-Kerze. Bei tf = 4H ist das die Setup-Kerze selbst."""
    schluss = r1.t + tf
    j = np.searchsorted(r4.t, schluss - H4, side="right") - 1
    out = np.where(j >= 0, ri4[np.clip(j, 0, None)], 0)
    return out


# ------------------------------------------------------------------ Signale (1H)


def signale(
    r1: Reihe, ri: np.ndarray, e: Einstieg, tag_ri: np.ndarray | None = None,
    niveau_aus: list[np.ndarray] | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Gibt (seite, stop) je 1H-Kerze zurueck: seite +1/-1/0, stop als Preis (nan = keiner).
    Der Stop bezieht sich auf den Signalschluss; die Simulation prueft ihn gegen den echten
    Einstieg (naechste 15M-Eroeffnung) und verwirft Trades mit Stop auf der falschen Seite."""
    p = {**STANDARD[e.art], **e.p}
    a = atr(r1)
    c, h, low, v = r1.c, r1.h, r1.l, r1.v
    n = len(c)
    seite = np.zeros(n, dtype=int)
    stop = np.full(n, np.nan)
    if e.art == "E1":
        f = int(p["fenster"])
        hoch, tief = roll_vor(h, f, np.max), roll_vor(low, f, np.min)
        vs = roll_vor(v, 20, np.mean)
        vol_ok = v > p["volfaktor"] * vs
        lang = (c > hoch) & vol_ok & (ri == 1)
        kurz = (c < tief) & vol_ok & (ri == -1)
        if p.get("bestaetigung"):  # V3 B1: starke Ausbruchskerze
            spanne = np.where(h - low > 0, h - low, np.nan)
            koerper = abs(c - r1.o)
            stark = koerper > 0.5 * a
            lang &= stark & ((h - c) / spanne <= 0.3)
            kurz &= stark & ((c - low) / spanne <= 0.3)
        if p.get("nur_long"):  # V4 H-A
            kurz &= False
        if p.get("tagestrend") and tag_ri is not None:  # V3 B2
            lang &= tag_ri == 1
            kurz &= tag_ri == -1
        seite[lang], seite[kurz] = 1, -1
        stop[lang] = c[lang] - p["atr_stop"] * a[lang]
        stop[kurz] = c[kurz] + p["atr_stop"] * a[kurz]
        if niveau_aus is not None:
            nv = np.full(n, np.nan)
            nv[lang], nv[kurz] = hoch[lang], tief[kurz]
            niveau_aus.append(nv)
    elif e.art == "E2":
        f = int(p["fenster"])
        tief, hoch = roll_vor(low, f, np.min), roll_vor(h, f, np.max)
        lang = (low < tief) & (c > tief) & (ri == 1)
        kurz = (h > hoch) & (c < hoch) & (ri == -1)
        seite[lang], seite[kurz] = 1, -1
        stop[lang] = low[lang] - p["puffer"] * a[lang]
        stop[kurz] = h[kurz] + p["puffer"] * a[kurz]
    elif e.art == "E3":
        g = p["rsi_grenze"]
        r = rsi(c)
        vor = np.concatenate([[np.nan], r[:-1]])
        lang = (vor < g) & (r >= g) & (ri == 1)
        kurz = (vor > 100 - g) & (r <= 100 - g) & (ri == -1)
        seite[lang], seite[kurz] = 1, -1
        stop[lang] = c[lang] - p["atr_stop"] * a[lang]
        stop[kurz] = c[kurz] + p["atr_stop"] * a[kurz]
    elif e.art == "E4":
        bn, f = int(p["bb_n"]), int(p["fenster"])
        from numpy.lib.stride_tricks import sliding_window_view

        mitte = np.full(n, np.nan)
        sd = np.full(n, np.nan)
        if n >= bn:
            w = sliding_window_view(c, bn)
            mitte[bn - 1 :] = w.mean(axis=1)
            sd[bn - 1 :] = w.std(axis=1)
        oben, unten = mitte + 2 * sd, mitte - 2 * sd
        breite = (oben - unten) / mitte
        vor_breite = np.concatenate([[np.nan], breite[:-1]])
        grenze = roll_vor(breite, f, lambda x, axis: np.nanquantile(x, p["anteil"], axis=axis))
        # grenze[i] nutzt breite[i-f..i-1]; verglichen wird die Vorkerze (i-1) mit dem Fenster davor
        grenze_vor = np.concatenate([[np.nan], grenze[:-1]])
        eng = vor_breite <= grenze_vor
        vs = roll_vor(v, 20, np.mean)
        vol_ok = v > p["volfaktor"] * vs
        lang = eng & (c > oben) & vol_ok & (ri == 1)
        kurz = eng & (c < unten) & vol_ok & (ri == -1)
        seite[lang], seite[kurz] = 1, -1
        stop[lang] = c[lang] - p["atr_stop"] * a[lang]
        stop[kurz] = c[kurz] + p["atr_stop"] * a[kurz]
    else:
        raise ValueError(e.art)
    seite[np.isnan(a)] = 0
    return seite, stop


# ------------------------------------------------------------------ Simulation


@dataclass
class Trade:
    coin: str
    einstieg_t: int
    seite: int
    einstieg: float
    stop: float
    ausstieg_t: int = 0
    ausstieg: float = 0.0
    grund: str = ""
    r: float = 0.0
    brutto_pct: float = 0.0
    risiko_pct: float = 0.0
    stunden: float = 0.0


def simuliere(
    coin: str,
    r1: Reihe,
    r4: Reihe,
    r15: Reihe,
    e: Einstieg,
    ausstieg: str,
    kosten: Kosten,
    von_ms: int,
    bis_ms: int,
    tf: int = H,
    offene: list[dict[str, Any]] | None = None,
    rd: Reihe | None = None,
    maske: np.ndarray | None = None,
    frueh_h: int | None = None,
    limit_schluss: bool = False,
    max_h: int = 96,
) -> list[Trade]:
    """V6-Zusaetze (Standard: aus): ``maske`` je Setup-Kerze (False = Signal verwerfen),
    ``frueh_h`` schliesst einen Trade nach so vielen Stunden, wenn er dann im Minus ist,
    ``limit_schluss`` steigt per Limit zum Signalschluss ein (1 h gueltig, der Kurs muss
    den Preis durchschreiten). ``max_h``: laengste Haltedauer in Stunden.

    ``r1`` ist die Setup-Reihe mit Kerzenlaenge ``tf`` (V1: 1H, V2: 4H).

    ``offene``: Liste, in die eine am Datenende noch offene Position geschrieben wird
    (Paper-Betrieb). Im Backtest bleibt sie ``None`` — offene Trades zaehlen dort nicht."""
    ri4 = richtung_4h(r4)
    e50 = ema(r4.c, 50)
    ri1 = richtung_zu_1h(r1, r4, ri4, tf)
    tag_ri = None
    if rd is not None and len(rd.t):
        # Tagestrend (V3 B2): letzter ABGESCHLOSSENER Tag, Schluss gegen EMA20(Tag)
        ed = ema(rd.c, 20)
        tri = np.where(rd.c > ed, 1, np.where(rd.c < ed, -1, 0))
        jd = np.searchsorted(rd.t, r1.t + tf - 86_400_000, side="right") - 1
        tag_ri = np.where(jd >= 0, tri[np.clip(jd, 0, None)], 0)
    niveaus: list[np.ndarray] = []
    seite, stop = signale(r1, ri1, e, tag_ri, niveaus)
    if maske is not None:
        seite = np.where(maske, seite, 0)
    niveau = niveaus[0] if niveaus else None
    retest = bool(e.p.get("retest"))
    a1 = atr(r1)
    X = AUSSTIEGE[ausstieg]
    t15 = r15.t
    trades: list[Trade] = []
    frei_ab = 0  # ms: naechstes Signal erst nach dem letzten Ausstieg
    for i in np.nonzero(seite)[0]:
        schluss = int(r1.t[i] + tf)
        if schluss < von_ms or schluss >= bis_ms or schluss < frei_ab:
            continue
        k = int(np.searchsorted(t15, schluss))
        if k >= len(t15) or t15[k] != schluss:
            continue  # Luecke in den Daten: kein Trade statt Schaetzung
        s = int(seite[i])
        ein_kosten = kosten.seite_pct
        if retest:
            # V3 B3: Limit am Ausbruchsniveau, 12 h gueltig; ohne Ruecklauf kein Trade
            nv = float(niveau[i]) if niveau is not None else float("nan")
            if not np.isfinite(nv) or not np.isfinite(a1[i]):
                continue
            gefuellt = None
            jj = k
            while jj < len(t15) and t15[jj] < schluss + 12 * H:
                if (s == 1 and r15.l[jj] <= nv) or (s == -1 and r15.h[jj] >= nv):
                    gefuellt = jj
                    break
                jj += 1
            if gefuellt is None:
                continue
            k = gefuellt
            o = float(r15.o[k])
            ein = min(o, nv) if s == 1 else max(o, nv)  # Limit fuellt zum Niveau oder besser
            st = ein - s * float({**STANDARD[e.art], **e.p}["atr_stop"]) * float(a1[i])
            ein_kosten = kosten.limit_pct if kosten.limit_pct is not None else kosten.seite_pct
        elif limit_schluss:
            nv = float(r1.c[i])
            kk = next((j for j in range(k, min(k + 4, len(t15))) if t15[j] < schluss + H
                       and ((s == 1 and r15.l[j] < nv) or (s == -1 and r15.h[j] > nv))), None)
            if kk is None:
                continue
            k, ein, st = kk, nv, float(stop[i])
            ein_kosten = kosten.limit_pct if kosten.limit_pct is not None else kosten.seite_pct
        else:
            ein = float(r15.o[k])
            st = float(stop[i])
        if not np.isfinite(st) or (s == 1 and st >= ein) or (s == -1 and st <= ein):
            continue
        start_t = int(t15[k])
        risiko = abs(ein - st) / ein
        einheit = abs(ein - st)
        ziel = ein + s * X["tp"] * einheit if X["tp"] else None
        teil_kurs = ein + s * X["teil"][0] * einheit if X["teil"] else None
        teil_anteil = X["teil"][1] if X["teil"] else 0.0
        teil_preis: float | None = None
        tr = Trade(coin, schluss, s, ein, st, risiko_pct=risiko * 100)
        akt_stop = st
        einstand = False
        bester_schluss = ein
        ende = schluss + max_h * H
        raus_preis, raus_t, grund = None, None, ""
        j = k
        while j < len(t15):
            t = int(t15[j])
            if t >= ende:
                raus_preis, raus_t, grund = float(r15.o[j]), t, "zeit"
                break
            if frueh_h is not None and t == schluss + frueh_h * H and s * (r15.o[j] - ein) < 0:
                raus_preis, raus_t, grund = float(r15.o[j]), t, "frueh"
                break
            hi, lo = float(r15.h[j]), float(r15.l[j])
            # 1) Stop zuerst
            if (s == 1 and lo <= akt_stop) or (s == -1 and hi >= akt_stop):
                gap = (s == 1 and r15.o[j] < akt_stop) or (s == -1 and r15.o[j] > akt_stop)
                raus_preis = float(r15.o[j]) if gap else akt_stop
                raus_t, grund = t, ("einstand" if einstand and akt_stop == ein else "stop")
                break
            # 2) Ziel
            if ziel is not None and ((s == 1 and hi >= ziel) or (s == -1 and lo <= ziel)):
                raus_preis, raus_t, grund = ziel, t, "ziel"
                break
            # 2b) Teilverkauf (V3 X3)
            if teil_kurs is not None and teil_preis is None and (
                (s == 1 and hi >= teil_kurs) or (s == -1 and lo <= teil_kurs)
            ):
                teil_preis = teil_kurs
            ende_kerze = t + M15
            # 3) Einstand ab be R (gilt ab der naechsten Kerze)
            if X["be"] is not None and not einstand:
                if (s == 1 and hi >= ein + X["be"] * einheit) or (s == -1 and lo <= ein - X["be"] * einheit):
                    einstand = True
                    akt_stop = max(akt_stop, ein) if s == 1 else min(akt_stop, ein)
            # 4) Schluss der Setup-Kerze: Chandelier; 4H-Schluss: Ungueltigkeit
            if ende_kerze % H == 0:
                i1 = int(np.searchsorted(r1.t, ende_kerze - tf))
                if ende_kerze % tf == 0 and i1 < len(r1.t) and r1.t[i1] == ende_kerze - tf:
                    bester_schluss = max(bester_schluss, r1.c[i1]) if s == 1 else min(bester_schluss, r1.c[i1])
                    if X["ch"] and (einstand or not X["ch_ab_be"]) and np.isfinite(a1[i1]):
                        ch = bester_schluss - s * X["ch"] * a1[i1]
                        akt_stop = max(akt_stop, ch) if s == 1 else min(akt_stop, ch)
                if ende_kerze % H4 == 0:
                    j4 = int(np.searchsorted(r4.t, ende_kerze - H4))
                    # Ungueltig: 4H-Schluss auf der falschen Seite der EMA50
                    if j4 < len(r4.t) and r4.t[j4] == ende_kerze - H4 and s * (r4.c[j4] - e50[j4]) < 0:
                        if j + 1 < len(t15):
                            raus_preis, raus_t, grund = float(r15.o[j + 1]), int(t15[j + 1]), "ungueltig"
                        break
            j += 1
        if raus_preis is None:
            if offene is not None:
                offene.append({
                    "coin": coin, "einstieg_t": schluss, "seite": s, "einstieg": ein,
                    "stop_start": st, "stop": akt_stop, "einstand": einstand,
                    "ziel": ziel, "risiko_pct": risiko * 100, "spaetestens_t": ende,
                    "teil_verkauft": teil_preis is not None,
                    "letzter_kurs": float(r15.c[-1]) if len(r15.c) else None,
                })
            break  # Daten zu Ende: offener Trade wird nicht gezaehlt
        # Ergebnis: ggf. Teil zum Teilkurs, Rest zum Ausstieg
        anteil_teil = teil_anteil if teil_preis is not None else 0.0
        brutto = s * (anteil_teil * (teil_preis or ein) + (1 - anteil_teil) * raus_preis - ein) / ein * 100
        std = (raus_t - schluss) / H
        aus_wert = anteil_teil * (teil_preis or ein) / ein + (1 - anteil_teil) * raus_preis / ein
        k_pct = ein_kosten + kosten.seite_pct * aus_wert
        tage_drin = (raus_t - start_t) / H / 24
        leih = (kosten.leih_pct_tag * tage_drin if s == -1 else 0.0) + kosten.funding_pct_tag * tage_drin
        netto = brutto - k_pct - leih
        tr.ausstieg, tr.ausstieg_t, tr.grund = raus_preis, raus_t, grund
        tr.brutto_pct, tr.stunden = brutto, std
        tr.r = netto / (risiko * 100)
        trades.append(tr)
        frei_ab = raus_t + tf  # neues Signal fruehestens an der naechsten Setup-Kerze danach
    return trades


def variiere(e: Einstieg, schluessel: str, faktor: float) -> Einstieg:
    p = {**STANDARD[e.art], **e.p}
    w = p[schluessel] * faktor
    p[schluessel] = round(w) if schluessel in GANZZAHL else w
    return replace(e, p=p)
