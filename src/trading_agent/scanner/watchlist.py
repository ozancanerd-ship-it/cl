"""Die Wachliste — was aus einem Signal wird, nachdem es einmal da war.

Ozans Satz, der dieses Modul ausgeloest hat: „und er gibt mir dann das buy signal
oder wenn der wert getroffen ist, will nicht selber alarme erstellen."

Bis hierher meldete das System nur, dass ein Setup **entstanden** ist. Was danach
passiert — Kurs erreicht den Einstieg, laeuft ins erste Ziel, dreht in den Stop — war
seine Sache. Genau das soll es nicht sein.

WIE ES ARBEITET

Jedes handelbare Setup wandert automatisch auf die Wachliste. Bei jeder Pruefung
bekommt die Liste das **Hoch und Tief seit der letzten Pruefung** (nicht nur den
Schlusskurs) und leitet daraus die Zustandsuebergaenge ab:

    WARTET_AUF_EINSTIEG → EINSTIEG_ERREICHT → AKTIV → TP1 → TP2 → TP3 → ZIEL_ERREICHT
                       ↘ ABGELAUFEN                 ↘ STOP
                                                    ↘ INVALIDIERT

Jeder Uebergang wird **genau einmal** gemeldet. Der Zustand liegt in einer Datei und
wird zwischen den Laeufen mitgeschleppt; ohne ihn wuerde jeder Lauf alles neu melden.

ZWEI EHRLICHE EINSCHRAENKUNGEN

1. **Reihenfolge innerhalb eines Fensters ist nicht bekannt.** Wenn zwischen zwei
   Pruefungen sowohl das Ziel als auch der Stop beruehrt wurden, sagt ein Hoch/Tief
   nicht, was zuerst kam. Die Wachliste nimmt dann den **Stop** an. Das ist die
   pessimistische Annahme, und sie ist die richtige: eine Statistik, die sich im
   Zweifel den Gewinn gutschreibt, waere geschoent.
2. **Die Pruefung laeuft im Takt, nicht in Echtzeit.** Ein Treffer um 14:23 erreicht
   dich beim naechsten Lauf. Fuer Swing-Trades ueber Tage ist das kein Unterschied;
   fuer Scalping waere es einer.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from pathlib import Path
from typing import Any

#: Nach so vielen Tagen ohne Einstieg wird ein Setup verworfen. Ein Chartbild von
#: vor zwei Wochen beschreibt den Markt nicht mehr.
HALTBARKEIT = timedelta(days=10)

#: Ein Setup, dessen Stop naeher als das am Einstieg liegt, kommt gar nicht erst auf
#: die Liste. Der Grund sind die Kosten: rund 0,2 % Gebuehren hin und zurueck plus
#: Spread. Bei UUSDT lag der Stop 0,06 % entfernt — auf dem Papier ein
#: Chance-Risiko-Verhaeltnis von 1:25, in Wirklichkeit ein sicherer Verlust, und in
#: der App kam als Positionsgroesse "9.992 EUR Einsatz" bei 1.200 EUR Kapital heraus.
MIN_STOP_ANTEIL = 0.003  # 0,3 %

#: Ab dieser Abweichung gilt der Einstiegsplan als ueberholt und wird durch den
#: frischen ersetzt (in Prozent des Einstiegs).
#:
#: Ozans Einwand, woertlich: „wenn da einfach nur ein Wert liegt, der dann so krass
#: gesunken ist, dass der Wert auf einmal gar keinen Sinn ergibt". Genau so war es
#: gebaut — eine aufgenommene Wache behielt ihre Zahlen fuer immer. Vor dem Einstieg
#: ist der Plan aber ein Vorschlag und gehoert aktualisiert; erst ab dem Einstieg ist
#: er ein Vertrag und muss fest bleiben, sonst ist kein Ergebnis mehr messbar.
PLAN_VERALTET_PCT = 1.5


class Zustand(StrEnum):
    WARTET = "wartet_auf_einstieg"
    AKTIV = "aktiv"
    ZIEL_ERREICHT = "ziel_erreicht"
    STOP = "stop"
    INVALIDIERT = "invalidiert"
    ABGELAUFEN = "abgelaufen"


#: Zustaende, aus denen es kein Zurueck gibt.
ENDZUSTAENDE = frozenset(
    {Zustand.ZIEL_ERREICHT, Zustand.STOP, Zustand.INVALIDIERT, Zustand.ABGELAUFEN}
)


@dataclass(slots=True)
class Wache:
    """Ein beobachtetes Setup mit seinen Marken."""

    instrument: str
    klasse: str
    richtung: str  # "long" | "short"
    note: str
    einstieg: float
    einstieg_art: str
    stop: float
    tp1: float | None
    tp2: float | None
    tp3: float | None
    score: float
    rr: float | None
    erwartet_pct: float | None
    zustand: str = Zustand.WARTET.value
    erreicht: list[str] = field(default_factory=list)
    aufgenommen: str = ""
    zuletzt: str = ""
    einstiegskurs: float | None = None
    bestes_r: float = 0.0
    schlechtestes_r: float = 0.0
    #: Name des Setups ("Ruecksetzer im Trend"). Ohne Namen kein Alarm — genau daran
    #: haben die ersten Meldungen gekrankt: Zahlen ohne erkennbare Handelsidee.
    setup: str = ""
    #: Ein Satz, warum dieser Trade ueberhaupt Sinn ergibt.
    these: str = ""
    #: Was passieren muss, bevor eingestiegen wird.
    trigger: str = ""
    #: Relative Staerke innerhalb der eigenen Klasse, 0..100.
    rs: float | None = None
    #: Ausgeschriebener Name und Handelsort aus dem Scan. Ozans Vorgabe: jeder Wert mit
    #: vollem Namen und der App, in der er ihn findet — ein Alarm „LINKUSD" zwingt ihn,
    #: erst nachzuschlagen, was das ist und wo er es kauft.
    name: str = ""
    broker: str = ""
    #: Euro je Dollar zum Zeitpunkt der Aufnahme — fuer den Euro-Gegenwert im Alarm.
    eurusd: float | None = None
    #: Wann der Einstieg AUFS TELEFON ging (ISO-Zeit), leer = nie. Nur fuer diese Trades
    #: klingeln danach Ziel, Stop und Ausstieg — fuer alle anderen hat Ozan nichts im Markt.
    gemeldet: str = ""
    #: Warum der Einstieg NICHT aufs Telefon ging — steht in der App, damit ein
    #: ausbleibender Alarm erklaerbar ist.
    tor_grund: str = ""
    #: Der Schutz-Stop laut Plan: nach Ziel 1 der Einstieg, nach Ziel 2 das Ziel 1.
    #: Der urspruengliche ``stop`` bleibt unveraendert — an ihm haengt das R, und eine
    #: Statistik, deren Massstab wandert, misst nichts.
    schutz: float | None = None
    #: Die Position ist laut Plan draussen (Schutz-Stop oder Ausstieg). Ab dann klingelt
    #: zu diesem Trade nichts mehr; beobachtet und gezaehlt wird trotzdem weiter.
    raus: bool = False
    #: Kurs beim vorzeitigen Ausstieg (Analyse gedreht).
    ausstiegskurs: float | None = None
    #: Was zum Zeitpunkt der Aufnahme bekannt war (Vertrauen, ATR-Bewegung, Momentum,
    #: Quartalszahlen, Marktlage). NUR Messung fuer spaetere Auswertung, steuert nichts.
    kontext: dict | None = None
    #: Welche Ziele erreicht waren, als der Schutz-Stop die Position laut Plan beendet
    #: hat, und wo dieser Schutz-Stop lag. Die Wache laeuft danach weiter — ``erreicht``
    #: waechst also womoeglich noch. Bis zum 27.09. zaehlte die Bilanz auch Ziele, die
    #: ERST NACH dem Ausstieg kamen: Ziel 1, zurueck auf Einstand (raus), spaeter Ziel 3
    #: ging als +2,17 R in die Statistik, obwohl der Plan nur +0,33 R gebracht hat.
    raus_erreicht: list[str] | None = None
    raus_kurs: float | None = None
    #: Umsatz der letzten 24 Stunden bei der Aufnahme (USD/USDT). Nur fuer den Hinweis
    #: im Kaufalarm, dass ein duenner Markt eine Limit-Order braucht.
    umsatz_24h: float | None = None

    @property
    def long(self) -> bool:
        return self.richtung == "long"

    @property
    def risiko(self) -> float:
        return abs(self.einstieg - self.stop)

    def r_bei(self, kurs: float) -> float | None:
        """Wie viele R der Trade gerade steht — die einzige Groesse, die Trades vergleichbar macht."""
        basis = self.einstiegskurs if self.einstiegskurs is not None else self.einstieg
        if self.risiko <= 0:
            return None
        weg = (kurs - basis) if self.long else (basis - kurs)
        return weg / self.risiko

    def as_dict(self) -> dict[str, Any]:
        return {
            "instrument": self.instrument,
            "klasse": self.klasse,
            "richtung": self.richtung,
            "note": self.note,
            "einstieg": self.einstieg,
            "einstieg_art": self.einstieg_art,
            "stop": self.stop,
            "tp1": self.tp1,
            "tp2": self.tp2,
            "tp3": self.tp3,
            "score": self.score,
            "rr": self.rr,
            "erwartet_pct": self.erwartet_pct,
            "zustand": self.zustand,
            "erreicht": list(self.erreicht),
            "aufgenommen": self.aufgenommen,
            "zuletzt": self.zuletzt,
            "einstiegskurs": self.einstiegskurs,
            "bestes_r": round(self.bestes_r, 2),
            "schlechtestes_r": round(self.schlechtestes_r, 2),
            "setup": self.setup,
            "these": self.these,
            "trigger": self.trigger,
            "rs": self.rs,
            "name": self.name,
            "broker": self.broker,
            "eurusd": self.eurusd,
            "gemeldet": self.gemeldet,
            "tor_grund": self.tor_grund,
            "schutz": self.schutz,
            "raus": self.raus,
            "ausstiegskurs": self.ausstiegskurs,
            "kontext": self.kontext,
            "raus_erreicht": (list(self.raus_erreicht) if self.raus_erreicht is not None else None),
            "raus_kurs": self.raus_kurs,
            "umsatz_24h": self.umsatz_24h,
        }

    @property
    def wer(self) -> str:
        """„Chainlink (LINK)" — voller Name, Kuerzel in Klammern. Ohne Namen das Paar."""
        from trading_agent.scanner.alarm_tor import basis

        kurz = basis(self.instrument)
        if self.name and self.name.upper() != kurz:
            return f"{self.name} ({kurz})"
        return self.instrument

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> Wache:
        bekannt = set(cls.__slots__)
        return cls(**{k: v for k, v in d.items() if k in bekannt})


@dataclass(frozen=True, slots=True)
class Ereignis:
    """Ein Zustandsuebergang, der eine Meldung wert ist."""

    #: NEUES_SETUP | PLAN_AKTUALISIERT | EINSTIEG | TP | STOP | SCHUTZ | AUSSTIEG |
    #: INVALIDIERT | ABGELAUFEN
    art: str
    instrument: str
    dringend: bool
    titel: str
    text: str
    dedup_key: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "art": self.art,
            "instrument": self.instrument,
            "dringend": self.dringend,
            "titel": self.titel,
            "text": self.text,
        }


def kontext_aus_zeile(z: dict[str, Any], markt: dict[str, Any] | None = None) -> dict[str, Any]:
    """Kompakte Momentaufnahme fuer die spaetere Frage: welche Merkmale sagten das Ergebnis voraus?"""

    def _num(v: Any) -> float | None:
        try:
            return round(float(v), 4) if v is not None else None
        except (TypeError, ValueError):
            return None

    setup = z.get("setup") if isinstance(z.get("setup"), dict) else {}
    info = z.get("info") if isinstance(z.get("info"), dict) else {}
    zahlen = info.get("zahlen") if isinstance(info.get("zahlen"), dict) else {}
    halte = z.get("halte") if isinstance(z.get("halte"), dict) else {}
    ren = (z.get("zusatz") or {}).get("renditen") if isinstance(z.get("zusatz"), dict) else None
    ren = ren if isinstance(ren, dict) else {}
    markt = markt or {}
    return {
        "confidence": _num(z.get("confidence")),
        "bewegung_atr": _num(z.get("bewegung_atr")),
        "bewegung_pct": _num(z.get("bewegung_pct")),
        "qualitaet": setup.get("qualitaet"),
        "atr_pct": _num(halte.get("atr_pct")),
        "r21": _num(ren.get("r21")),
        "r63": _num(ren.get("r63")),
        "sektor_rang": _num(info.get("sektor_rang")),
        "sektor_von": _num(info.get("sektor_von")),
        "zahlen_in_tagen": _num(zahlen.get("tage")),
        "termin_sperre": bool(z.get("termin_sperre")),
        "n_warnungen": len(z.get("warnungen") or []),
        "makro_regime": markt.get("makro_regime"),
        "angst_gier": _num(markt.get("angst_gier")),
        "btc_funding_jahr_pct": _num(markt.get("btc_funding_jahr_pct")),
    }


def _fmt(v: float | None) -> str:
    """Preis mit deutschem Komma — wie in der App.

    Bis 01.10. stand hier ``57.78`` mit Punkt, in derselben Meldung wie „+6,2 %" und
    „≈ 49,31 €". Auf dem Handy liest man das als zwei verschiedene Zahlensysteme.
    """
    if v is None:
        return "—"
    from trading_agent.scanner.plan import preis_de

    return preis_de(float(v))


def _r(v: float, stellen: int = 2) -> str:
    """„+1,57 R" — R mit Vorzeichen und deutschem Komma."""
    return f"{v:+.{stellen}f} R".replace(".", ",")


#: Unter diesem Tagesumsatz (USD/USDT) steht im Kaufalarm ein Hinweis zur Order-Art.
#: KEINE Sperre: in der eigenen Bilanz liefen Coins unter 1 Mio nicht schlechter als
#: der Rest (docs/LIQUIDITAET-STUDIE-2026-10.md) — der Spread kostete dort 0,01-0,04 R.
#: Was bleibt, ist die Ausfuehrung: in einem duennen Buch kostet eine Market-Order mehr
#: als der angezeigte Spread.
DUENN_UMSATZ = 1_000_000.0


def _umsatz(z: dict[str, Any]) -> float | None:
    roh = (z.get("zusatz") or {}).get("umsatz_24h")
    try:
        return float(roh) if roh is not None else None
    except (TypeError, ValueError):
        return None


def _mio(v: float) -> str:
    return f"{v / 1e6:.2f}".replace(".", ",") if v < 1e5 else f"{v / 1e6:.1f}".replace(".", ",")


def _stop_ergebnis(w: Wache) -> str:
    """Was der Stop laut Plan gekostet hat — nicht der schlechteste Kurs der Stunde.

    01.10., Issue #188: „Ergebnis −1,42 R" fuer Zcash. Das war der tiefste Kurs in der
    Pruefstunde, nicht das Ergebnis: mit einer Stop-Order ist man am Stop draussen
    (gemessen am tatsaechlichen Einstieg −1,11 R; die Bilanz zaehlt einen Stop als −1 R).
    Der tiefere Kurs ist trotzdem eine Information — er steht dahinter, als das, was er ist.
    """
    plan = w.r_bei(w.stop)
    satz = f"Ergebnis laut Plan {_r(plan)} (Stop-Order am Stop)" if plan is not None else ""
    if plan is not None and w.schlechtestes_r < plan - 0.05:
        satz += f"; zwischendurch lief der Kurs bis {_r(w.schlechtestes_r)}"
    if w.bestes_r > 0:
        satz += f"; bestes zwischendurch {_r(w.bestes_r)}"
    return (satz + ".") if satz else ""


def schliessen_wort(w: Wache) -> str:
    """Was man bei einem Teilausstieg TUT. Bei einem Short heisst es nicht „verkaufen".

    01.10.: „ZIEL 1 Mondelez (MDLZ) — Teil verkaufen. Ein Drittel verkaufen …" — fuer
    einen Short. Wer den Short direkt haelt, muss zurueckkaufen; wer ihn ueber einen
    Short-Schein haelt, verkauft den Schein. Beides steht jetzt da.
    """
    return "verkaufen" if w.long else "schliessen"


def _wie_short_schliessen(w: Wache, wieviel: str) -> str:
    if w.long:
        return ""
    if w.klasse == "aktien":
        return f" (beim Short-Schein: {wieviel} des Scheins verkaufen)"
    if w.klasse == "krypto":
        return f" (beim Terminkontrakt: {wieviel} zurueckkaufen)"
    return ""


def _abstand(w: Wache, v: float | None) -> str:
    """„(+6,2 %)" vom Einstieg aus gesehen — so liest man einen Plan auf dem Handy."""
    if v is None or not w.einstieg:
        return ""
    return f"({(v - w.einstieg) / w.einstieg * 100:+.1f} %)".replace(".", ",")


def _euro(w: Wache, v: float | None) -> str:
    """Der Euro-Gegenwert zur Orientierung. Ohne Wechselkurs lieber nichts als geschaetzt."""
    if v is None or not w.eurusd or w.eurusd <= 0:
        return ""
    if w.instrument.upper().endswith("EUR"):
        return ""
    e = v / w.eurusd
    n = 2 if abs(e) >= 1 else 4 if abs(e) >= 0.01 else 8
    return f"≈ {e:,.{n}f} €".replace(",", "X").replace(".", ",").replace("X", ".")


def short_hinweis(w: Wache) -> str:
    """Wie ein Short bei Ozans Handelsplaetzen ueberhaupt geht — steht im Alarm, nicht im Kopf.

    30.09.: die drei Alarme, die gerade klingelten, waren alle Aktien-Shorts mit „Short
    bei: Trade Republic". Trade Republic verkauft aber keine Aktie leer; ein Short geht
    dort nur ueber einen Short-Schein (Knock-out/Turbo). Und bei Coins geht ein Short
    nicht im Spotmarkt, sondern nur ueber einen Terminkontrakt. Ohne diesen Satz ist der
    Alarm eine Anweisung, die man so gar nicht ausfuehren kann.
    """
    if w.long:
        return ""
    if w.klasse == "aktien":
        return (
            "So geht der Short: bei Trade Republic nur ueber einen Short-Schein "
            f"(Knock-out/Turbo). Knock-out-Schwelle UEBER dem Stop ({_fmt(w.stop)}) waehlen, "
            "sonst ist der Schein weg, bevor der Plan greift. Der Hebel steckt im Schein — "
            "Einsatz entsprechend kleiner."
        )
    if w.klasse == "krypto":
        return (
            "So geht der Short: nicht im Spotmarkt, nur ueber einen Terminkontrakt "
            "(Bybit Perpetual, USDT). Ohne Hebel bzw. mit 1x handeln, dann entspricht das "
            "Risiko dem Plan."
        )
    return ""


TEST_HINWEIS = (
    "TEST, keine Kaufempfehlung: Diese Setup-Art hat den Langzeittest nach Kosten nicht "
    "bestanden. Echtgeld ist nicht freigegeben.\n\n"
)


def einstieg_text(
    w: Wache, *, kurs: float | None = None, bestaetigt: str = "", warum: str = "", bilanz: str = ""
) -> str:
    """Der Kaufalarm — vollstaendig, weil er allein auf dem Handy steht.

    Die Aufnahme auf die Wachliste klingelt nicht mehr (Ozan: nur Alarme, bei denen er
    einsteigen kann). Also muss der Einstiegsalarm selbst alles enthalten: was, wo,
    zu welchem Preis, wo raus, was es bringen kann — und warum gerade dieser Alarm
    durchs Tor kam.
    """
    aktie = w.klasse == "aktien"
    z = [
        f"{w.wer} · {'LONG' if w.long else 'SHORT'} · {w.note}",
        w.setup or ("Long-Setup" if w.long else "Short-Setup"),
        "",
    ]
    if w.broker:
        z.append(f"{'Kaufen' if w.long else 'Short'} bei: {w.broker}")
    hinweis = short_hinweis(w)
    if hinweis:
        z.append(hinweis)
    z.append(
        f"Einstieg  {_fmt(w.einstieg)} {_euro(w, w.einstieg)}".rstrip()
        + (f"   · Kurs jetzt {_fmt(kurs)}" if kurs else "")
    )

    # Bei Aktien ist der Euro-Wert der Ausfuehrungspreis (Trade Republic), also steht er
    # an jeder Marke. Bei Coins reicht er am Einstieg — gekauft wird im Dollarmarkt.
    def eur(v: float | None) -> str:
        return f" {_euro(w, v)}" if aktie and _euro(w, v) else ""

    z.append(f"Stop      {_fmt(w.stop)}{eur(w.stop)} {_abstand(w, w.stop)}")
    for name, v, rat in (
        ("Ziel 1", w.tp1, f"  → ein Drittel {schliessen_wort(w)}, Stop auf Einstieg"),
        ("Ziel 2", w.tp2, "  → zweites Drittel"),
        ("Ziel 3", w.tp3, ""),
    ):
        if v is not None:
            z.append(f"{name}    {_fmt(v)}{eur(v)} {_abstand(w, v)}{rat}")
    if w.rr:
        z.append(f"Chance-Risiko 1:{w.rr:.1f}".replace(".", ","))
    if aktie and w.eurusd:
        z.append("Trade Republic handelt in Euro — die Euro-Werte sind umgerechnet.")
    if w.klasse == "krypto" and w.umsatz_24h is not None and w.umsatz_24h < DUENN_UMSATZ:
        z.append(
            f"Duenner Markt: nur {_mio(w.umsatz_24h)} Mio USD Umsatz am Tag. Ein- und "
            "Ausstieg mit Limit-Order, nicht zum Marktpreis — sonst kostet allein die "
            "Order einen Teil des Gewinns."
        )
    if bestaetigt:
        z += ["", f"Bestaetigt: {bestaetigt}"]
    if warum:
        z += ["", f"Warum dieser Alarm: {warum}"]
    if bilanz:
        z += [f"Bisher: {bilanz}", "Das ist gezaehlte Vergangenheit, kein Versprechen."]
    return "\n".join(z)


def _plan_text(w: Wache) -> str:
    """Der Alarmtext. Er fuehrt mit dem Setup, nicht mit dem Score.

    Ein Alarm, der mit "Score 63" anfaengt, zwingt den Leser, sich die Handelsidee
    selbst zusammenzureimen. Der Name des Setups und ein Satz zur These beantworten
    dagegen sofort die einzige Frage, die zaehlt: was ist das hier, und warum jetzt.
    """
    kopf = w.setup or ("Long-Setup" if w.long else "Short-Setup")
    zeilen = [
        f"{w.wer}  {'LONG' if w.long else 'SHORT'}  [{w.note}]",
        kopf,
        "",
        f"Einstieg  {_fmt(w.einstieg)}  ({w.einstieg_art})",
        f"Stop      {_fmt(w.stop)}",
    ]
    for name, v in (("Ziel 1", w.tp1), ("Ziel 2", w.tp2), ("Ziel 3", w.tp3)):
        if v is not None:
            r = w.r_bei(v)
            zeilen.append(f"{name}    {_fmt(v)}" + (f"   ({_r(r, 1)})" if r else ""))
    if w.rr:
        zeilen.append(f"CRV       1:{w.rr:.2f}".replace(".", ","))
    if w.einstieg > 0:
        zeilen.append(
            f"Risiko    {w.risiko / w.einstieg * 100:.1f} % vom Einstieg".replace(".", ",")
        )
    if w.rs is not None:
        zeilen.append(f"Rel. St.  {w.rs:.0f}/100 in der eigenen Klasse")
    if w.these:
        zeilen += ["", w.these]
    if w.trigger:
        zeilen += ["", f"Ausloeser: {w.trigger}"]
    return "\n".join(zeilen)


#: Das Gedaechtnis der Bilanz (02.10.).
#:
#: Die Wachliste ist nach Instrument geschluesselt. Kam ein Wert nach einem
#: abgeschlossenen Trade wieder auf die Liste, ueberschrieb die neue Wache die alte — und
#: mit ihr den Trade. Dazu warf ``aufraeumen`` alles ueber 60 abgeschlossene Wachen weg.
#: Nachgezaehlt aus der Git-Historie: 355 eingegangene, abgeschlossene Trades seit 05.09.,
#: in der Bilanz standen noch 38. Verschwunden waren ausgerechnet Verlierer, die wieder
#: aufgenommen wurden — Zcash zweimal ausgestoppt, beide Male als Alarm aufs Handy, und die
#: App zeigte „Deine Alarme: 3 Trades, +1,5 R" statt 8 Trades, +1,9 R. Eine Bilanz, die
#: ihre Verlierer vergisst, rechnet sich schoen.
#:
#: Jetzt geht kein eingegangener Trade mehr verloren: was ueberschrieben oder aufgeraeumt
#: wird, kommt ins Archiv. ``ARCHIV_STAMM`` ist der aus der Git-Historie rekonstruierte
#: Altbestand (fest, wird nie geschrieben), ``ARCHIV_LAUFEND`` waechst Zeile fuer Zeile.
ARCHIV_STAMM = Path("data/repository_real/archiv/wachen_historie_2026-10-02.json")
ARCHIV_LAUFEND = Path("data/repository_real/live/wachen_archiv.jsonl")


def archiv_schluessel(d: dict[str, Any]) -> str:
    return f"{d.get('instrument')}|{d.get('aufgenommen')}"


def archiv_laden(stamm: Path | None = None, laufend: Path | None = None) -> list[dict[str, Any]]:
    """Altbestand und laufendes Archiv, ohne Doppel (der spaetere Eintrag gewinnt)."""
    aus: dict[str, dict[str, Any]] = {}
    st = ARCHIV_STAMM if stamm is None else stamm
    lf = ARCHIV_LAUFEND if laufend is None else laufend
    try:
        if st.is_file():
            for d in json.loads(st.read_text(encoding="utf-8")):
                if isinstance(d, dict):
                    aus[archiv_schluessel(d)] = d
    except (OSError, ValueError):
        pass
    try:
        if lf.is_file():
            for zeile in lf.read_text(encoding="utf-8").splitlines():
                zeile = zeile.strip()
                if not zeile:
                    continue
                try:
                    d = json.loads(zeile)
                except ValueError:
                    continue
                if isinstance(d, dict):
                    aus[archiv_schluessel(d)] = d
    except OSError:
        pass
    return list(aus.values())


def archiv_anhaengen(eintraege: list[dict[str, Any]], laufend: Path | None = None) -> int:
    """Neue Archiv-Eintraege anhaengen — jeder Trade genau einmal."""
    if not eintraege:
        return 0
    lf = ARCHIV_LAUFEND if laufend is None else laufend
    schon = {archiv_schluessel(d) for d in archiv_laden(Path("/nonexistent"), lf)}
    neu = [d for d in eintraege if archiv_schluessel(d) not in schon]
    if not neu:
        return 0
    lf.parent.mkdir(parents=True, exist_ok=True)
    with lf.open("a", encoding="utf-8") as fh:
        for d in neu:
            fh.write(json.dumps(d, ensure_ascii=False, sort_keys=True) + "\n")
    return len(neu)


def mit_archiv(stand: dict[str, Any] | None, archiv: list[dict[str, Any]]) -> dict[str, Any]:
    """Der Wachlisten-Zustand plus alle archivierten Trades — fuer Bilanz und Alarm-Tor.

    Was noch auf der Liste steht, gewinnt; ein archivierter Trade kommt nur dazu, wenn
    derselbe Trade (Instrument + Aufnahmezeit) nicht mehr auf der Liste steht.
    """
    roh = (stand or {}).get("wachen") or {}
    wachen: dict[str, Any] = dict(roh) if isinstance(roh, dict) else {}
    da = {archiv_schluessel(v) for v in wachen.values() if isinstance(v, dict)}
    for a in archiv:
        k = archiv_schluessel(a)
        if k not in da:
            wachen[f"archiv:{k}"] = a
            da.add(k)
    return {**(stand or {}), "wachen": wachen}


class Wachliste:
    """Haelt die beobachteten Setups und leitet aus Kursbewegungen Ereignisse ab."""

    def __init__(self, wachen: dict[str, Wache] | None = None) -> None:
        self.wachen: dict[str, Wache] = dict(wachen or {})
        #: In diesem Lauf archivierte Trades — der Aufrufer haengt sie mit
        #: :func:`archiv_anhaengen` an die Archivdatei an.
        self.archiv_neu: list[dict[str, Any]] = []

    def _archivieren(self, w: Wache | None) -> None:
        if w is not None and w.zustand in ENDZUSTAENDE and w.einstiegskurs is not None:
            self.archiv_neu.append(w.as_dict())

    # ------------------------------------------------------------------ laden/speichern
    @classmethod
    def from_dict(cls, d: dict[str, Any] | None) -> Wachliste:
        roh = (d or {}).get("wachen") or {}
        return cls({k: Wache.from_dict(v) for k, v in roh.items() if isinstance(v, dict)})

    def as_dict(self) -> dict[str, Any]:
        return {
            "stand": datetime.now(UTC).isoformat(),
            "wachen": {k: w.as_dict() for k, w in self.wachen.items()},
        }

    @property
    def offen(self) -> list[Wache]:
        return [w for w in self.wachen.values() if w.zustand not in ENDZUSTAENDE]

    # ------------------------------------------------------------------ aufnehmen
    def aufnehmen(
        self,
        zeilen: list[dict[str, Any]],
        *,
        jetzt: datetime,
        markt: dict[str, Any] | None = None,
    ) -> list[Ereignis]:
        """Neue handelbare Setups aus dem Scan uebernehmen. Bestehende nicht ueberschreiben.

        Bewusst kein Update laufender Wachen: ein Setup, das schon beobachtet wird, behaelt
        seine Marken. Sonst wandert der Stop mit jedem Scan, und hinterher weiss niemand,
        gegen welchen Plan das Ergebnis gemessen wurde.
        """
        from trading_agent.scanner.exposure import Grenzen, pruefe

        neu: list[Ereignis] = []
        """Wie viel darf ueberhaupt noch dazukommen?

        Am 11. September standen 40 Positionen gleichzeitig offen, 22 davon dieselbe
        Krypto-Wette; am 9. wurden elf an einem Tag ausgestoppt. Der Deckel greift
        deshalb VOR der Aufnahme, nicht hinterher.

        ABER: hier stand bis zum 17.09. ``Grenzen()`` — also der Deckel fuer ein ECHTES
        Depot: hoechstens acht offene Positionen. Die Wachliste ist aber kein Depot,
        sondern die Beobachtungsliste, aus der die Kaufsignale entstehen. Der Effekt war
        verheerend und hat lange niemand gesehen:

        Am 17.09. standen sechs Wachen auf "aktiv" — seit dem 13. und 15. September, ohne
        Stop und ohne Ziel zu treffen. Damit waren sechs der acht Plaetze belegt, bei
        Long sogar fuenf von sechs. Der Scanner fand weiter Setups, nur aufgenommen
        wurde fast keines mehr, und was nicht aufgenommen wird, kann auch nie einen
        Einstiegsalarm ausloesen. Ozans Beobachtung "ich kriege keine Kaufsignale" war
        also voellig richtig, und die Ursache war dieser Deckel — nicht die Zustellung.

        Beobachten kostet nichts. Was Geld kostet, ist KAUFEN, und darueber entscheidet
        Ozan; das Depot hat seine eigenen Grenzen im Portfolio-Reiter (Klumpen,
        Buendel, Hebel). Die Beobachtungsliste bekommt deshalb eigene, weite Grenzen.
        Gegen Flut schuetzt nicht der Deckel, sondern die Notenschwelle: gemeldet wird
        erst ab A-, und das bleibt so.
        """
        """Und am 01.10. derselbe Fehler noch einmal, eine Stufe hoeher: 30 Wachen standen
        auf „aktiv", 22 davon Aktien, die langsam laufen. Die Grenze von 24 war voll — seit
        dem 29.09. abends kam KEIN neues Setup mehr auf die Liste, auch kein Krypto-Setup,
        und ohne Aufnahme gibt es keinen Einstiegsalarm. Ozan: „eine Woche lang keinen
        richtigen guten Trade". Jetzt hat jede Klasse ihren eigenen Platz (30), damit
        langsame Aktien-Trades nie wieder die Coins aussperren; gegen die Flut innerhalb
        einer Klasse und Richtung bleibt der Buendel-Deckel. Risiko- und Anteilsregel sind
        so gestellt, dass sie vor den Zaehl-Deckeln nie greifen (60 × 0,5 % = 30 %,
        60 × 1,6 % = 96 %).
        """
        grenzen = Grenzen(
            max_offen=60,
            max_je_klasse=30,
            max_je_richtung=40,
            # Zwoelf gleichgerichtete Setups derselben Klasse duerfen beobachtet werden.
            # Dass zwoelf Kryptolongs im Kern EINE Wette sind, ist wahr — aber das ist
            # eine Aussage ueber das Depot, und dort steht sie auch: der Portfolio-Reiter
            # misst den Gleichlauf und raet vom Nachlegen ins selbe Buendel ab. Die
            # Beobachtungsliste deshalb blind zu machen, hilft niemandem.
            max_je_buendel=16,
            max_risiko_pct=30.0,
            # Die Regel, die tatsaechlich zugeschlagen hat. Mit den Depotwerten
            # (25 % je Position, 100 % gesamt) ist die Liste schon bei VIER Wachen
            # "voll investiert" — ab der fuenften lautete die Antwort woertlich:
            # "Das Kapital ist ausgelastet. Mehr ginge nur auf Kredit." Fuer eine
            # Beobachtungsliste ist das sinnlos: Beobachten bindet kein Kapital.
            # 1,6 % je Wache mal 60 Plaetze ergibt 96 % — die Regel bindet damit nie,
            # bevor einer der echten Deckel oben greift.
            max_anteil_je_position=0.016,
            max_anteil_gesamt=1.0,
        )
        laufend: list[dict[str, Any]] = [
            {"klasse": v.klasse, "richtung": v.richtung}
            for v in self.wachen.values()
            if v.zustand == Zustand.AKTIV.value
        ]
        alt_einstieg = {
            k: v.einstieg for k, v in self.wachen.items() if v.zustand == Zustand.WARTET.value
        }
        from trading_agent.scanner.alarm_tor import basis as _basis

        for z in zeilen:
            name = str(z.get("instrument") or "")
            if not name or not z.get("handelbar"):
                continue
            # Derselbe Coin nur EINMAL. Am 20. und 21.09. standen LINKUSD und LINKUSDT,
            # ETCUSD und ETCUSDT, ETHUSD und ETHUSDT, KASUSD und KASUSDT gleichzeitig auf
            # der Liste — dieselbe Wette zweimal, mit zwei Alarmen. Wer zuerst da war,
            # bleibt; das zweite Paar wird nicht aufgenommen.
            b = _basis(name)
            if any(
                k != name and _basis(k) == b and v.zustand not in ENDZUSTAENDE
                for k, v in self.wachen.items()
            ):
                continue
            vorhanden = self.wachen.get(name)
            if vorhanden is not None and vorhanden.zustand not in ENDZUSTAENDE:
                # Laufender Trade: Plan bleibt, wie er war.
                if vorhanden.zustand != Zustand.WARTET.value:
                    continue
                # Der Umsatz gehoert nicht zum Vertrag (Einstieg, Stop, Ziele bleiben fest)
                # und darf frisch sein — er steht nur als Hinweis im Kaufalarm. So bekommen
                # auch Wachen von vor dem 01.10. (damals ohne Umsatz gespeichert) den
                # Hinweis zum duennen Markt, wenn ihr Einstieg kommt.
                frisch = _umsatz(z)
                if frisch is not None:
                    vorhanden.umsatz_24h = frisch
                neuer_einstieg = z.get("einstieg")
                if neuer_einstieg is None or vorhanden.einstieg <= 0:
                    continue
                abweichung = abs(float(neuer_einstieg) - vorhanden.einstieg) / vorhanden.einstieg
                if abweichung * 100.0 < PLAN_VERALTET_PCT:
                    continue
                # Der Plan ist ueberholt — er wird unten neu gebaut.
                del self.wachen[name]
                vorhanden = None
            einstieg = z.get("einstieg")
            stop = z.get("invalidierung")
            if einstieg is None or stop is None:
                continue
            # Ein Setup, fuer das kein Platz mehr ist, wird gar nicht erst aufgenommen.
            # Es bleibt in der Rangliste sichtbar — es klingelt nur nicht.
            if not pruefe(
                {"klasse": z.get("klasse"), "richtung": z.get("richtung")}, laufend, grenzen
            ).ja:
                continue
            setup = z.get("setup") or {}
            # Die Ziele kommen aus dem Handelsplan, nicht roh aus der Liquiditaetsliste.
            # Der Plan sorgt dafuer, dass Ziel 1 nie naeher liegt als der Stop weg ist —
            # sonst steht im Alarm ein Chance-Risiko, das es so nie gab.
            pl = z.get("plan") or {}
            w = Wache(
                instrument=name,
                klasse=str(z.get("klasse") or ""),
                richtung=str(z.get("richtung") or ""),
                note=str(z.get("note") or z.get("urteil") or ""),
                einstieg=float(einstieg),
                einstieg_art=str(z.get("einstieg_art") or "sofort"),
                stop=float(stop),
                tp1=pl.get("tp1", z.get("ziel")),
                tp2=pl.get("tp2", z.get("tp2")),
                tp3=pl.get("tp3", z.get("tp3")),
                score=float(z.get("score") or 0.0),
                rr=pl.get("crv", z.get("rr")),
                erwartet_pct=z.get("erwartete_bewegung_pct"),
                aufgenommen=jetzt.isoformat(),
                zuletzt=jetzt.isoformat(),
                setup=str(setup.get("name") or ""),
                these=str(setup.get("these") or ""),
                trigger=str(setup.get("trigger") or ""),
                rs=z.get("rs"),
                name=str(z.get("name") or ""),
                broker=str(z.get("broker") or ""),
                eurusd=(float(z["eurusd"]) if z.get("eurusd") else None),
                umsatz_24h=_umsatz(z),
                kontext=kontext_aus_zeile(z, markt),
            )
            if w.risiko <= 0 or w.richtung not in ("long", "short"):
                continue
            if w.einstieg > 0 and w.risiko / w.einstieg < MIN_STOP_ANTEIL:
                continue
            ersetzt = alt_einstieg.get(name)
            # Ein abgeschlossener Trade desselben Werts wird nicht einfach ueberschrieben.
            self._archivieren(self.wachen.get(name))
            self.wachen[name] = w
            # Was gerade aufgenommen wurde, zaehlt ab sofort mit. Vorher wurde
            # ``laufend`` einmal VOR der Schleife gebaut und nie fortgeschrieben — der
            # Deckel sah also nur die bereits aktiven Wachen und konnte einen einzelnen
            # Scan-Durchgang gar nicht begrenzen. Zusammen mit der Kapitalregel ergab
            # das die schlechteste aller Kombinationen: entweder alles oder nichts.
            laufend.append({"klasse": w.klasse, "richtung": w.richtung})
            sofort = w.einstieg_art == "sofort"
            neu.append(
                Ereignis(
                    art="PLAN_AKTUALISIERT" if ersetzt is not None else "NEUES_SETUP",
                    instrument=name,
                    dringend=w.note in ("A+", "A", "A_PLUS", "A_MINUS", "A−"),
                    titel=(
                        f"Plan angepasst  {name}"
                        if ersetzt is not None
                        else f"{w.note} {'BUY' if w.long else 'SELL'}  {name}"
                    ),
                    text=(
                        (
                            f"Der Einstieg wandert von {_fmt(ersetzt)} auf "
                            f"{_fmt(w.einstieg)} — der Markt ist weitergelaufen, der alte "
                            "Wert passt nicht mehr.\n\n"
                            if ersetzt is not None
                            else ""
                        )
                        + _plan_text(w)
                        + (
                            "\n\nEinstieg liegt beim aktuellen Kurs."
                            if sofort
                            else f"\n\nNoch nicht einsteigen — warten, bis {_fmt(w.einstieg)} erreicht ist."
                        )
                    ),
                    dedup_key=(
                        f"plan:{name}:{w.einstieg:.8g}"
                        if ersetzt is not None
                        else f"setup:{name}:{w.note}:{w.richtung}"
                    ),
                )
            )
        return neu

    # ------------------------------------------------------------------ pruefen
    def pruefen(
        self,
        kurse: dict[str, dict[str, float]],
        *,
        jetzt: datetime,
        kerzen: dict[str, list[Any]] | None = None,
    ) -> list[Ereignis]:
        """``kurse`` je Instrument: ``{"hoch":…, "tief":…, "letzter":…}`` seit der letzten Pruefung.

        ``kerzen`` sind die geschlossenen Kerzen desselben Fensters. Sind sie da, entscheidet
        ``scanner.trigger`` ueber den Einstieg — eine beruehrte Marke allein reicht dann
        nicht mehr. Fehlen sie, bleibt es beim alten Verhalten; ein fehlender Kurs-Feed
        darf nicht dazu fuehren, dass gar nichts mehr passiert.
        """
        from trading_agent.scanner.trigger import pruefe_einstieg

        kerzen = kerzen or {}
        ereignisse: list[Ereignis] = []
        for name, w in list(self.wachen.items()):
            if w.zustand in ENDZUSTAENDE:
                continue
            k = kurse.get(name)
            if k is None:
                # Keine Kurse — nur die Haltbarkeit pruefen, sonst nichts behaupten.
                ereignisse += self._haltbarkeit(w, jetzt)
                continue
            hoch, tief = float(k.get("hoch", 0.0)), float(k.get("tief", 0.0))
            letzter = float(k.get("letzter", 0.0))
            if hoch <= 0 or tief <= 0:
                continue
            w.zuletzt = jetzt.isoformat()

            if w.zustand == Zustand.WARTET.value:
                getroffen = tief <= w.einstieg if w.long else hoch >= w.einstieg

                # Bestaetigung, wo Kerzen vorliegen. Der Befund dahinter: 29 von 58
                # abgeschlossenen Trades kamen nie auch nur 0,3 R ins Plus — sie liefen
                # ab der ersten Minute gegen uns, weil bei blosser Beruehrung gekauft
                # wurde. Ein Wasserfall geht durch jede Marke unter sich hindurch.
                b = None
                reihe = kerzen.get(name) or []
                if getroffen and len(reihe) >= 2:
                    b = pruefe_einstieg(
                        reihe,
                        einstieg=w.einstieg,
                        lang=w.long,
                        atr=abs(w.einstieg - w.stop) / 1.5,
                    )
                    if b.hinfaellig:
                        w.zustand = Zustand.INVALIDIERT.value
                        ereignisse.append(
                            Ereignis(
                                art="INVALIDIERT",
                                instrument=name,
                                dringend=False,
                                titel=f"Setup gebrochen  {name}",
                                text=b.hinfaellig,
                                dedup_key=f"gebrochen:{name}:{w.aufgenommen}",
                            )
                        )
                        continue
                    if not b.ja:
                        # Marke erreicht, aber nicht bestaetigt: weiter warten statt
                        # blind einzusteigen. Das kostet Einstiegskurs und verhindert
                        # genau die Trades, die nie funktioniert haben.
                        ereignisse += self._haltbarkeit(w, jetzt)
                        continue

                if getroffen:
                    w.zustand = Zustand.AKTIV.value
                    w.einstiegskurs = b.kurs if (b is not None and b.kurs) else w.einstieg
                    ereignisse.append(
                        Ereignis(
                            art="EINSTIEG",
                            instrument=name,
                            dringend=True,
                            # 24.12.2026: kein Setup hat die Pruefung nach Kosten bestanden,
                            # Echtgeld ist nicht freigegeben. Ein Alarm, auf dem nur
                            # "KAUFEN" steht, waere eine Empfehlung, die es nicht gibt.
                            titel=(f"TEST · {'KAUFEN' if w.long else 'SHORT'}  {w.wer}  {w.note}"),
                            text=TEST_HINWEIS + einstieg_text(
                                w,
                                kurs=letzter,
                                bestaetigt=(b.grund.capitalize() + ".") if b is not None else "",
                            ),
                            dedup_key=f"einstieg:{name}:{w.aufgenommen}",
                        )
                    )
                else:
                    ereignisse += self._haltbarkeit(w, jetzt)
                    continue

            if w.zustand != Zustand.AKTIV.value:
                continue

            r = w.r_bei(hoch if w.long else tief)
            if r is not None:
                w.bestes_r = max(w.bestes_r, r)
            r_schlecht = w.r_bei(tief if w.long else hoch)
            if r_schlecht is not None:
                w.schlechtestes_r = min(w.schlechtestes_r, r_schlecht)

            # Der Schutz-Stop laut Plan (nach Ziel 1 der Einstieg, nach Ziel 2 das Ziel 1).
            # Er wird VOR dem urspruenglichen Stop geprueft: wer dem Plan folgt, ist dort
            # schon raus. Bis zum 26.09. meldete die Wachliste nach Ziel 1 nur noch den
            # alten Stop — also einen Verlust von −1 R fuer eine Position, die laut
            # eigenem Rat laengst bei ±0 geschlossen war (HBAR am 23.09.).
            #
            # Die Wache laeuft danach fuer die Statistik weiter (der Vergleich „ganz"
            # gegen „drittel" in der Bilanz braucht den echten Verlauf); nur klingeln
            # tut zu diesem Trade nichts mehr.
            if w.schutz is not None and not w.raus:
                schutz_beruehrt = tief <= w.schutz if w.long else hoch >= w.schutz
                if schutz_beruehrt:
                    w.raus = True
                    w.raus_erreicht = list(w.erreicht)
                    w.raus_kurs = w.schutz
                    nach_tp2 = "TP2" in w.erreicht
                    ergebnis = (1.0 + 2.0 + 1.0) / 3.0 if nach_tp2 else 1.0 / 3.0
                    ereignisse.append(
                        Ereignis(
                            art="SCHUTZ",
                            instrument=name,
                            dringend=True,
                            titel=f"RAUS  {w.wer} — nachgezogener Stop",
                            text=(
                                f"{w.wer} ist zurueck bei {_fmt(w.schutz)} — dort liegt laut "
                                f"Plan dein Stop seit {'Ziel 2' if nach_tp2 else 'Ziel 1'}.\n"
                                f"Der Rest ist damit raus, "
                                + ("bei Ziel 1." if nach_tp2 else "ohne Verlust.")
                                + "\nErgebnis des ganzen Trades: rund "
                                + f"{ergebnis:+.2f} R".replace(".", ",")
                                + " (Teilverkaeufe eingerechnet)."
                            ),
                            dedup_key=f"schutz:{name}:{w.aufgenommen}",
                        )
                    )

            # Stop zuerst pruefen. Wenn im selben Fenster Ziel UND Stop beruehrt wurden,
            # ist nicht bekannt, was zuerst kam — und dann ist die pessimistische Annahme
            # die einzige, die eine Statistik nicht schoenrechnet.
            # Messartefakt-Schutz: das Kursfenster beginnt VOR der Aufnahme. Eine Wache, die in
            # diesem Lauf erst entstanden ist, darf nicht von Kursen gestoppt werden, die vor
            # ihrer Existenz lagen (67 Sofort-Stops vom 06.-11.09., Start == Ende, MFE 0).
            # Sie wird im naechsten Lauf voll geprueft; der Einstiegsalarm bleibt unberuehrt.
            neu_in_diesem_lauf = w.aufgenommen == jetzt.isoformat()
            stop_beruehrt = (
                False if neu_in_diesem_lauf else (tief <= w.stop if w.long else hoch >= w.stop)
            )
            if stop_beruehrt:
                w.zustand = Zustand.STOP.value
                ereignisse.append(
                    Ereignis(
                        art="STOP",
                        instrument=name,
                        dringend=True,
                        titel=f"STOP  {w.wer} — raus",
                        text=(
                            f"{w.wer} hat den Stop bei {_fmt(w.stop)} beruehrt — raus.\n"
                            + _stop_ergebnis(w)
                            + "\nDie These ist damit beendet."
                        ),
                        dedup_key=f"stop:{name}:{w.aufgenommen}",
                    )
                )
                continue

            for marke, ziel in (("TP1", w.tp1), ("TP2", w.tp2), ("TP3", w.tp3)):
                if ziel is None or marke in w.erreicht:
                    continue
                getroffen = hoch >= ziel if w.long else tief <= ziel
                if not getroffen:
                    continue
                w.erreicht.append(marke)
                letztes = marke == "TP3" or (marke == "TP2" and w.tp3 is None)
                basis_kurs = w.einstiegskurs if w.einstiegskurs is not None else w.einstieg
                if marke == "TP1":
                    w.schutz = basis_kurs
                elif marke == "TP2" and w.tp1 is not None:
                    w.schutz = w.tp1
                tun = schliessen_wort(w)
                rat = {
                    "TP1": f"Ein Drittel {tun}"
                    + _wie_short_schliessen(w, "ein Drittel")
                    + f" und den Stop auf den Einstieg ({_fmt(basis_kurs)}) ziehen — ab "
                    "hier kann der Trade nicht mehr verlieren.",
                    "TP2": f"Zweites Drittel {tun}"
                    + _wie_short_schliessen(w, "das zweite Drittel")
                    + f". Rest laufen lassen, Stop auf Ziel 1 ({_fmt(w.tp1)}) nachziehen.",
                    "TP3": f"Letztes Ziel erreicht — Rest {tun}"
                    + _wie_short_schliessen(w, "den Rest")
                    + ". Das war der Plan.",
                }[marke]
                nummer = marke[-1]
                r_ziel = w.r_bei(ziel)
                ereignisse.append(
                    Ereignis(
                        art="TP",
                        instrument=name,
                        dringend=marke != "TP3",
                        titel=f"ZIEL {nummer}  {w.wer} — "
                        + (f"Rest {tun}" if marke == "TP3" else f"Teil {tun}"),
                        text=(
                            f"{w.wer} hat Ziel {nummer} bei {_fmt(ziel)} erreicht"
                            + (f" ({_r(r_ziel)})" if r_ziel is not None else "")
                            + f".\n{rat}"
                        ),
                        dedup_key=f"{marke.lower()}:{name}:{w.aufgenommen}",
                    )
                )
                if letztes:
                    w.zustand = Zustand.ZIEL_ERREICHT.value
        return ereignisse

    def _haltbarkeit(self, w: Wache, jetzt: datetime) -> list[Ereignis]:
        # Nur ein Setup, das noch auf seinen Einstieg WARTET, kann ablaufen. Bis 30.09. lief
        # diese Pruefung auch fuer laufende Trades, sobald ein Lauf keinen Kurs hatte — eine
        # Aktie, die zehn Tage nach der Aufnahme am Wochenende ohne Kurs dastand, wurde
        # mitten im Trade mit 0 R beendet, samt der Meldung, der Einstieg sei nie erreicht.
        if w.zustand != Zustand.WARTET.value:
            return []
        try:
            seit = datetime.fromisoformat(w.aufgenommen)
        except ValueError:
            return []
        if jetzt - seit < HALTBARKEIT:
            return []
        w.zustand = Zustand.ABGELAUFEN.value
        return [
            Ereignis(
                art="ABGELAUFEN",
                instrument=w.instrument,
                dringend=False,
                titel=f"Setup abgelaufen  {w.instrument}",
                text=(
                    f"{w.instrument} hat den Einstieg bei {_fmt(w.einstieg)} in "
                    f"{HALTBARKEIT.days} Tagen nicht erreicht. Das Chartbild von damals "
                    "beschreibt den Markt nicht mehr — die Wache endet."
                ),
                dedup_key=f"abgelaufen:{w.instrument}:{w.aufgenommen}",
            )
        ]

    # ------------------------------------------------------------------ Invalidierung
    def gegen_scan(self, zeilen: list[dict[str, Any]], *, jetzt: datetime) -> list[Ereignis]:
        """Setups verwerfen, deren Grundlage der neue Scan nicht mehr hergibt."""
        nach_name = {str(z.get("instrument")): z for z in zeilen}
        ereignisse: list[Ereignis] = []
        for name, w in self.wachen.items():
            if w.zustand in ENDZUSTAENDE:
                continue
            z = nach_name.get(name)
            if z is None:
                continue
            richtung_neu = str(z.get("richtung") or "")
            if richtung_neu and richtung_neu != w.richtung:
                # Vorher stand hier ``dringend=w.zustand == AKTIV`` — ausgewertet NACHDEM
                # der Zustand schon auf „invalidiert" gesetzt war. Ein laufender Trade,
                # dessen Analyse gedreht hat, war damit nie dringend und ging nie aufs
                # Telefon: genau der Moment, in dem man raus sollte, blieb stumm.
                lief = w.zustand == Zustand.AKTIV.value
                w.zustand = Zustand.INVALIDIERT.value
                if lief:
                    kurs = z.get("kurs")
                    w.ausstiegskurs = float(kurs) if kurs else None
                    r = w.r_bei(float(kurs)) if kurs else None
                    ereignisse.append(
                        Ereignis(
                            art="AUSSTIEG",
                            instrument=name,
                            dringend=True,
                            titel=f"AUSSTEIGEN  {w.wer} — Analyse gedreht",
                            text=(
                                f"Die Analyse zu {w.wer} dreht auf {richtung_neu.upper()}, "
                                f"der Trade laeuft {w.richtung.upper()}.\n"
                                "Laut Plan heisst ein Strukturbruch gegen die Richtung: raus, "
                                "auch wenn der Stop noch nicht erreicht ist."
                                + (f"\nKurs {_fmt(float(kurs))}" if kurs else "")
                                + (f", Stand {r:+.2f} R".replace(".", ",") if r is not None else "")
                                + (
                                    ""
                                    if not w.erreicht
                                    else f" (erreicht: {', '.join(w.erreicht)})"
                                )
                                + "."
                            ),
                            dedup_key=f"ausstieg:{name}:{w.aufgenommen}",
                        )
                    )
                    continue
                ereignisse.append(
                    Ereignis(
                        art="INVALIDIERT",
                        instrument=name,
                        dringend=False,
                        titel=f"Setup ungueltig  {w.wer}",
                        text=(
                            f"Die Analyse dreht auf {richtung_neu.upper()}, die Wache lief auf "
                            f"{w.richtung.upper()}. Kein Einstieg mehr auf dieser Grundlage."
                        ),
                        dedup_key=f"invalid:{name}:{w.aufgenommen}",
                    )
                )
        return ereignisse

    def aufraeumen(self, *, behalten: int = 60) -> int:
        """Abgeschlossene Wachen begrenzen, damit die Datei nicht endlos waechst."""
        fertig = [(w.zuletzt, k) for k, w in self.wachen.items() if w.zustand in ENDZUSTAENDE]
        fertig.sort(reverse=True)
        weg = [k for _, k in fertig[behalten:]]
        for k in weg:
            self._archivieren(self.wachen[k])
            del self.wachen[k]
        return len(weg)


__all__ = [
    "ARCHIV_LAUFEND",
    "ARCHIV_STAMM",
    "DUENN_UMSATZ",
    "ENDZUSTAENDE",
    "HALTBARKEIT",
    "MIN_STOP_ANTEIL",
    "PLAN_VERALTET_PCT",
    "Ereignis",
    "Wache",
    "Wachliste",
    "Zustand",
    "archiv_anhaengen",
    "archiv_laden",
    "archiv_schluessel",
    "einstieg_text",
    "mit_archiv",
    "schliessen_wort",
]
