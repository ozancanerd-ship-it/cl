"""Paper-Phase der Kurzfrist-Engine (Start 17.12.2026) — TEST, keine Kaufempfehlung.

Kandidat: V2 E1 (4H-Ausbruch mit Volumen, nachgezogener Stop), genau wie im Backtest
(docs/PRAEREGISTRIERUNG-KURZFRIST-ENGINE-V2-2026-12.md). Er hat den Backtest NICHT
bestanden (OOS -0,06 R nach 0,6 % Kosten); die Paper-Phase misst ihn auf neuen Daten.

Jeder Lauf rechnet mit demselben Code wie der Backtest (``engine.simuliere``) ueber das
juengste Fenster neu. Abgeschlossene Trades werden gespeichert und nie wieder veraendert;
die offene Position wird jedes Mal neu bestimmt. Kurse: Kraken (USD), weil Bybit von den
GitHub-Laeufern aus gesperrt ist. Gebuehr wie Bybit EU: 0,25 % je Seite + 0,05 % Slippage
(Ergebnis zusaetzlich mit 0,1 % je Seite fuer den Vergleich).

Die Simulation nimmt den Stop- bzw. Ausstiegskurs der 15M-Kerze — so, als waere die Order
an der Boerse gelegen. Echte Ausfuehrung kann davon abweichen (Slippage ist eingerechnet).
"""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np

from trading_agent.kurzfrist import sofort
from trading_agent.kurzfrist.engine import (
    H4,
    M15,
    STANDARD,
    Einstieg,
    Kosten,
    Reihe,
    atr,
    ema,
    richtung_4h,
    simuliere,
)

START_MS = int(datetime(2026, 12, 17, tzinfo=UTC).timestamp() * 1000)
KANDIDATEN = {
    "v2": {"name": "V2 E1 · 4H-Ausbruch mit Volumen, nachgezogener Stop",
           "einstieg": "E1", "p": {"fenster": 12}, "ausstieg": "X2",
           "backtest": "Prüfung 2024–2026: −0,06 R je Trade nach Kosten (nicht bestanden)"},
    # V3-Hauptkandidat (docs/KURZFRIST-ENGINE-V3-2026-12-ERGEBNIS.md), laeuft daneben
    "v3": {"name": "V3 B4-X2 · 4H-Ausbruch mit starker Kerze und Tagestrend, nachgezogener Stop",
           "einstieg": "E1", "p": {"fenster": 12, "bestaetigung": True, "tagestrend": True},
           "ausstieg": "X2",
           "backtest": ("Prüfung 2024–2026: +0,02 R je Trade mit Bybit-EU-Spotkosten; "
                        "+0,14 R mit Futures-Kosten (Kraken). Beides nicht bestanden")},
    # Sofort-Signal (docs/PRAEREGISTRIERUNG-V8-SOFORT-2026-12.md): zweite Test-Spur neben V3
    "v8": {"name": "V8 S1 · V3-Regel, jede volle Stunde auf der laufenden 4H-Kerze geprüft",
           "einstieg": "E1", "p": {"fenster": 12, "bestaetigung": True, "tagestrend": True},
           "ausstieg": "X2", "sofort": True,
           "start_ms": int(datetime(2026, 12, 27, 16, tzinfo=UTC).timestamp() * 1000),
           "backtest": "Prüfung 2024–2026: +0,15 R je Trade mit Futures-Kosten (Kraken), von null nicht unterscheidbar"},
}
KANDIDAT = KANDIDATEN["v2"]
COINS = {"BTC": "XBTUSD", "ETH": "ETHUSD", "SOL": "SOLUSD"}
KOSTEN = Kosten(0.30, 0.05)
KOSTEN_NIEDRIG = Kosten(0.15, 0.05)  # Vergleich: 0,1 % Gebuehr + 0,05 % Slippage
# Futures (Kraken EU, Stufe 1): 0,05 % Taker + 0,05 % Slippage je Seite, Funding 0,03 %/Tag (V5)
KOSTEN_FUTURES = Kosten(0.10, 0.0, funding_pct_tag=0.03)
HINWEIS = ("TEST — Paper-Phase. Keine Kaufempfehlung. Der Kandidat hat den Backtest nach "
           "Kosten nicht bestanden und wird hier auf neuen Daten gemessen.")

Holer = Callable[[str, int], list[list[Any]]]


def kraken_holer(pair: str, minuten: int) -> list[list[Any]]:
    import httpx

    r = httpx.get("https://api.kraken.com/0/public/OHLC",
                  params={"pair": pair, "interval": minuten}, timeout=30)
    r.raise_for_status()
    j = r.json()
    if j.get("error"):
        raise RuntimeError(f"Kraken: {j['error']}")
    res = j["result"]
    return next(v for k, v in res.items() if k != "last")


def zu_reihe(roh: list[list[Any]], kerze_ms: int, jetzt_ms: int) -> Reihe:
    """Kraken-Zeilen -> Reihe; die noch laufende Kerze faellt weg."""
    z = [x for x in roh if int(x[0]) * 1000 + kerze_ms <= jetzt_ms]
    a = np.array([[int(x[0]) * 1000, *(float(x[i]) for i in (1, 2, 3, 4, 6))] for x in z])
    if not len(a):
        e = np.array([])
        return Reihe(e.astype(np.int64), e, e, e, e, e)
    return Reihe(a[:, 0].astype(np.int64), a[:, 1], a[:, 2], a[:, 3], a[:, 4], a[:, 5])


def _trade_dict(t: Any, k_niedrig: float, k_futures: float = float("nan")) -> dict[str, Any]:
    return {"coin": t.coin, "einstieg_t": t.einstieg_t, "seite": t.seite,
            "einstieg": t.einstieg, "stop": t.stop, "ausstieg_t": t.ausstieg_t,
            "ausstieg": t.ausstieg, "grund": t.grund, "r": round(t.r, 3),
            "r_kosten_niedrig": round(k_niedrig, 3), "r_futures": round(k_futures, 3),
            "brutto_pct": round(t.brutto_pct, 3),
            "risiko_pct": round(t.risiko_pct, 3), "stunden": round(t.stunden, 1)}


def _kerzen(r: Reihe, von: int, bis: int) -> list[list[float]]:
    """4H-Kerzen [t, o, h, l, c] im Fenster — fuer die Zeichnung in der App."""
    m = (r.t >= von) & (r.t < bis)
    return [[int(t), *(float(f"{x:.6g}") for x in z)]
            for t, *z in zip(r.t[m], r.o[m], r.h[m], r.l[m], r.c[m], strict=True)]


def verlauf_ergaenzen(t: dict[str, Any], r4: Reihe, r15: Reihe, jetzt_ms: int) -> None:
    """Journal-Angaben zu einem abgeschlossenen Trade: bestes/schlechtestes R unterwegs und
    die Kerzen rund um den Trade. Nur Beschreibung — Ergebnis und Kurse bleiben unberuehrt.

    MFE/MAE kommen aus den 15M-Kerzen; reichen die nicht mehr so weit zurueck (Kraken gibt
    7,5 Tage), bleiben die Felder leer statt geschaetzt. Der Ausstiegskurs begrenzt die
    letzte Kerze: was danach in derselben Kerze passierte, gehoert nicht zum Trade."""
    if t.get("verlauf_fertig"):
        return
    ein, aus, s = int(t["einstieg_t"]), int(t["ausstieg_t"]), int(t["seite"])
    einheit = abs(t["einstieg"] - t["stop"])
    if "mfe_r" not in t and len(r15.t) and int(r15.t[0]) <= ein and einheit > 0:
        m = (r15.t >= ein) & (r15.t < aus)
        guenstig = [t["einstieg"], t["ausstieg"]]
        schlecht = [t["einstieg"], t["ausstieg"]]
        if m.any():
            guenstig.append(float(r15.h[m].max() if s == 1 else r15.l[m].min()))
            schlecht.append(float(r15.l[m].min() if s == 1 else r15.h[m].max()))
        t["mfe_r"] = round(max(s * (x - t["einstieg"]) / einheit for x in guenstig), 2)
        t["mae_r"] = round(min(s * (x - t["einstieg"]) / einheit for x in schlecht), 2)
    t["kerzen"] = _kerzen(r4, ein - 24 * H4, aus + 7 * H4)
    if jetzt_ms >= aus + 8 * H4:
        t["verlauf_fertig"] = True


def schritt(
    stand: dict[str, Any], jetzt_ms: int, holer: Holer = kraken_holer,
    kandidat: dict[str, Any] | None = None,
) -> dict[str, Any]:
    KANDIDAT = kandidat or KANDIDATEN["v2"]
    stand = dict(stand or {})
    stand.setdefault("start_ms", KANDIDAT.get("start_ms", START_MS))
    stand.setdefault("trades", [])
    bekannt = {(t["coin"], t["einstieg_t"]) for t in stand["trades"]}
    e = Einstieg(KANDIDAT["einstieg"], KANDIDAT["p"])
    offen_alle: list[dict[str, Any]] = []
    status: dict[str, Any] = {}
    fehler: list[str] = []
    for coin, pair in COINS.items():
        try:
            r4 = zu_reihe(holer(pair, 240), H4, jetzt_ms)
            r15 = zu_reihe(holer(pair, 15), M15, jetzt_ms)
            rd = zu_reihe(holer(pair, 1440), 86_400_000, jetzt_ms) if KANDIDAT["p"].get("tagestrend") else None
        except Exception as ex:  # ein Coin faellt aus, die anderen laufen weiter
            fehler.append(f"{coin}: {ex}")
            continue
        if len(r4.t) < 80 or len(r15.t) < 50:
            fehler.append(f"{coin}: zu wenige Kerzen")
            continue
        letzte = [t for t in stand["trades"] if t["coin"] == coin]
        von = max(stand["start_ms"], int(r15.t[0]) + 8 * H4)  # Fenster der 15M-Daten
        if letzte:
            zuletzt = max(t["ausstieg_t"] for t in letzte)
            von = max(von, sofort.naechstes_fenster(zuletzt) if KANDIDAT.get("sofort") else zuletzt + H4)
        sig = sofort.signale(r15, r4, rd, laufend=True) if KANDIDAT.get("sofort") and rd is not None else None

        def rechne(kosten: Kosten, offene: list[dict[str, Any]] | None = None, *, coin: str = coin, r4: Reihe = r4,
                   r15: Reihe = r15, rd: Reihe | None = rd, von: int = von, sig: Any = sig) -> list[Any]:
            if sig is not None:
                return sofort.verwalte(coin, sig, r15, r4, kosten, von, jetzt_ms, offene)
            return simuliere(coin, r4, r4, r15, e, KANDIDAT["ausstieg"], kosten, von, jetzt_ms, H4, offene, rd=rd)

        offene: list[dict[str, Any]] = []
        neu = rechne(KOSTEN, offene)
        neu_n = {(t.einstieg_t, t.seite): t for t in rechne(KOSTEN_NIEDRIG)}
        neu_f = {(t.einstieg_t, t.seite): t for t in rechne(KOSTEN_FUTURES)}
        for t in neu:
            if (coin, t.einstieg_t) not in bekannt:
                tn = neu_n.get((t.einstieg_t, t.seite))
                tf_ = neu_f.get((t.einstieg_t, t.seite))
                stand["trades"].append(_trade_dict(t, tn.r if tn else float("nan"), tf_.r if tf_ else float("nan")))
                nk = sofort.nachkauf_r(tf_, r15, KOSTEN_FUTURES) if tf_ else None
                stand["trades"][-1]["r_nachkauf"] = None if nk is None else round(nk, 3)
        offen_alle.extend(offene)
        for td in stand["trades"]:
            if td["coin"] == coin:
                verlauf_ergaenzen(td, r4, r15, jetzt_ms)
        ri = richtung_4h(r4)
        a4 = atr(r4)
        f = int(KANDIDAT["p"]["fenster"])
        status[coin] = {
            "kurs": float(r15.c[-1]),
            "richtung": int(ri[-1]),
            "ausbruch_oben": float(r4.h[-f:].max()),
            "ausbruch_unten": float(r4.l[-f:].min()),
            "volumen_noetig": float(1.5 * r4.v[-20:].mean()),
            "volumen_letzte": float(r4.v[-1]),
            "atr_4h": float(a4[-1]),
            "ema50": float(ema(r4.c, 50)[-1]),
            # Stop, wie ihn die Engine beim Ausbruch setzen wuerde (Abstand in Dollar)
            "stop_abstand": float({**STANDARD["E1"], **KANDIDAT["p"]}["atr_stop"] * a4[-1]),
            # Tagestrend wie in engine.simuliere: letzter abgeschlossener Tag gegen EMA20
            "tagestrend": (int(np.sign(rd.c[-1] - ema(rd.c, 20)[-1])) if rd is not None and len(rd.t) else None),
            "kerzen": _kerzen(r4, int(r4.t[-1]) - 47 * H4, jetzt_ms),
            "laufend": sofort.laufende_kerze(r15, r4) if KANDIDAT.get("sofort") else None,
            "letzte_4h": datetime.fromtimestamp((int(r4.t[-1]) + H4) / 1000, UTC).isoformat(),
        }
    stand["trades"].sort(key=lambda t: t["einstieg_t"])
    stand["offen"] = offen_alle
    stand["status"] = status
    stand["fehler"] = fehler
    stand["stand"] = datetime.fromtimestamp(jetzt_ms / 1000, UTC).isoformat()
    stand["kandidat"] = KANDIDAT["name"]
    stand["backtest"] = KANDIDAT.get("backtest", "")
    stand["hinweis"] = HINWEIS
    stand["quelle"] = "Kraken (USD), 4H/15M; Kosten wie Bybit EU 0,25 % je Seite + 0,05 % Slippage"
    rs = [t["r"] for t in stand["trades"]]
    stand["bilanz"] = {
        "n": len(rs),
        "summe_r": round(sum(rs), 2),
        "mittel_r": round(sum(rs) / len(rs), 3) if rs else None,
        "treffer": round(sum(1 for x in rs if x > 0) / len(rs), 3) if rs else None,
        "aussage": "zu wenige Trades fuer eine Aussage (unter 30)" if len(rs) < 30 else "",
    }
    rf = [t.get("r_futures") for t in stand["trades"] if isinstance(t.get("r_futures"), (int, float))
          and t.get("r_futures") == t.get("r_futures")]
    stand["bilanz_futures"] = {"n": len(rf), "summe_r": round(sum(rf), 2),
                               "mittel_r": round(sum(rf) / len(rf), 3) if rf else None}
    return stand


NAMEN = {"BTC": "Bitcoin", "ETH": "Ethereum", "SOL": "Solana"}
MELDEFRIST_MS = 90 * 60_000  # die App laesst Uebungstrades zwei Stunden lang zu
APP_URL = "https://ozancanerd-ship-it.github.io/cl/#6"


def _usd(x: float) -> str:
    s = f"{x:,.0f}" if abs(x) >= 10_000 else f"{x:,.2f}"
    return s.replace(",", "_").replace(".", ",").replace("_", ".") + " $"


def einstieg_melden(stand: dict[str, Any], jetzt_ms: int, notifier: Any, schon: set[tuple[str, int]] | None = None, probelauf: bool = False) -> int:
    """Eine Nachricht je NEUEM Test-Einstieg, nie fuer Ausstiege (Ozan, 29.10.: nur Einstiege).

    Gemerkt wird im gespeicherten Stand, sonst kaeme dieselbe Meldung in jedem Lauf. Kam sie
    ueber keinen Kanal durch, wird nichts gemerkt und der naechste Lauf versucht es erneut.

    ``schon``: (Coin, Seite), die das Sofort-Signal bereits gemeldet hat. Derselbe Ausbruch
    klingelt am Kerzenende nicht ein zweites Mal."""
    from trading_agent.ops.notify import Notification, Severity

    gemeldet = list(stand.get("gemeldet") or [])
    n = 0
    for o in stand.get("offen") or []:
        key = f"{o['coin']}:{o['einstieg_t']}"
        if key in gemeldet or not 0 <= jetzt_ms - int(o["einstieg_t"]) <= MELDEFRIST_MS:
            continue
        if (o["coin"], int(o["seite"])) in (schon or set()):
            gemeldet.append(key)
            continue
        if not notifier.active_sinks:
            break
        wort = "Long" if int(o["seite"]) == 1 else "Short"
        ein, stop = float(o["einstieg"]), float(o["stop_start"])
        abstand = f"{abs(ein - stop) / ein * 100:.1f}".replace(".", ",")
        uhr = datetime.fromtimestamp(int(o["einstieg_t"]) / 1000, UTC).strftime("%d.%m. %H:%M UTC")
        vorher = sum(x.sent for x in notifier.sinks)
        note = Notification(
            severity=Severity.CRITICAL,
            title=f"TEST: {NAMEN[o['coin']]} {wort}, Übungssignal vom {uhr}",
            body=(f"Einstieg {_usd(ein)}, Stop {_usd(stop)} ({abstand} % Abstand)."
                  "\n\nNur eine Übung mit Spielgeld, kein Kaufrat: Die Strategie ist nach Kosten noch "
                  f"nicht bestätigt. In der App unter Handeln{', Probelauf, innerhalb von 30 Minuten' if probelauf else ' zwei Stunden lang'} annehmen oder ablehnen: {APP_URL}"),
            dedup_key=f"kurzfrist:{key}",
        )
        try:
            notifier.notify(note)
        except Exception as ex:  # ein Kanal faellt aus; entscheidend ist, ob einer durchkam
            print(f"Kanal gestoert: {type(ex).__name__}")
        if sum(x.sent for x in notifier.sinks) == vorher:
            continue
        gemeldet.append(key)
        n += 1
    stand["gemeldet"] = gemeldet[-30:]
    return n


def einzeln_sichern(stand: dict[str, Any], jetzt_ms: int, ordner: Path) -> list[str]:
    """Jedes frische Signal in eine eigene Datei <Einstiegszeit>.json. raw.githubusercontent.com liefert
    bekannte Adressen bis zu 5 Minuten alt aus; eine neue Adresse ist immer aktuell. Der Probelauf
    prueft die Freigabe daran."""
    neu: dict[int, list[dict[str, Any]]] = {}
    for o in stand.get("offen") or []:
        if 0 <= jetzt_ms - int(o["einstieg_t"]) <= MELDEFRIST_MS:
            neu.setdefault(int(o["einstieg_t"]), []).append(o)
    for t, offen in neu.items():
        ordner.mkdir(parents=True, exist_ok=True)
        (ordner / f"{t}.json").write_text(json.dumps({"offen": offen, "trades": []}, ensure_ascii=False), encoding="utf-8")
    return [str(t) for t in neu]


def main() -> int:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--stand", default="data/repository_real/live/kurzfrist_paper.json")
    ap.add_argument("--web", default="web/kurzfrist_paper.json")
    ap.add_argument("--kandidat", default="v2", choices=sorted(KANDIDATEN))
    ap.add_argument("--melden", action="store_true", help="neue Test-Einstiege aufs Handy und per Mail")
    ap.add_argument("--ausser", help="Stand-Datei des Sofort-Signals: was dort schon gemeldet wurde, nicht noch einmal melden")
    ap.add_argument("--einzeln", help="Ordner: jedes frische Signal zusaetzlich als eigene Datei")
    a = ap.parse_args()
    p = Path(a.stand)
    alt = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    jetzt = int(datetime.now(UTC).timestamp() * 1000)
    neu = schritt(alt, jetzt, kandidat=KANDIDATEN[a.kandidat])
    if a.einzeln:
        einzeln_sichern(neu, jetzt, Path(a.einzeln))
    if a.melden:
        from trading_agent.ops.notify import GitHubIssueSink, Notifier, TelegramSink, WebPushSink

        schon: set[tuple[str, int]] = set()
        if a.ausser and Path(a.ausser).exists():
            x = json.loads(Path(a.ausser).read_text(encoding="utf-8"))
            schon = {(o["coin"], int(o["seite"])) for o in x.get("offen") or [] if f"{o['coin']}:{o['einstieg_t']}" in (x.get("gemeldet") or [])}
        try:  # eine gestoerte Meldung darf die Messung nicht aufhalten
            n = einstieg_melden(neu, jetzt, Notifier([WebPushSink(), GitHubIssueSink(), TelegramSink()]), schon, a.kandidat == "v8")
            print(f"Gemeldet: {n}")
        except Exception as ex:
            print(f"Melden fehlgeschlagen: {type(ex).__name__}")
    # Der gespeicherte Stand kommt ohne die laufenden Kerzen: die aendern sich bei jedem
    # Lauf und wuerden das Repo nur aufblaehen. Die App bekommt sie.
    sparsam = {**neu, "status": {c: {k: v for k, v in x.items() if k != "kerzen"}
                                 for c, x in neu["status"].items()}}
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(sparsam, ensure_ascii=False, indent=1), encoding="utf-8")
    Path(a.web).parent.mkdir(parents=True, exist_ok=True)
    Path(a.web).write_text(json.dumps(neu, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Paper: {neu['bilanz']['n']} abgeschlossen, {len(neu['offen'])} offen, Fehler: {neu['fehler']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
