"""Partidos de todo el circuito PDC desde Wikipedia (licencia CC BY-SA).

Para cada temporada se leen las páginas "<año> in PDC" y "<año> PDC Pro Tour", que
enlazan a cada torneo (majors televisados, European Tour y World Series). De cada
torneo se extraen los cuadros ({{...Bracket...}}) con marcador y media de cada jugador.

Los Players Championships (suelo) no tienen cuadros en Wikipedia; el European Tour
hace de referencia de "presión baja" en el índice de presión.
"""
from __future__ import annotations

import re
from datetime import date

from lib.common import log
from lib.http import Fetcher
from sources.wikipedia import fetch_wikitext, parse_brackets

MAJORS = [
    ("World Matchplay", "tv_major"), ("World Grand Prix (darts)", "tv_major"), ("Grand Slam of Darts", "tv_major"),
    ("Players Championship Finals", "tv_major"), ("UK Open", "tv_major"), ("Premier League Darts", "tv_major"),
    ("European Championship (darts)", "tv_major"), ("Masters (darts)", "tv_major"), ("PDC World Masters", "tv_major"),
    ("World Series of Darts Finals", "tv_major"),
]
EXCLUDE = re.compile(r"World Darts Championship|World Cup|Women|Youth|Development|Challenge|series|Asian|"
                     r"North American|Qualif|Order of Merit|Pro Tour|in PDC|in darts|Championship League|"
                     r"Lakeside|BDO|WDF|Senior", re.I)
EURO_TOUR = re.compile(r"Darts (Open|Trophy|Grand Prix|Matchplay)|Dutch Darts Championship|German Darts Championship|"
                       r"European Darts|International Darts Open", re.I)
WORLD_SERIES = re.compile(r"Darts Masters", re.I)
MONTHS = {m: i for i, m in enumerate(["january", "february", "march", "april", "may", "june", "july", "august",
                                       "september", "october", "november", "december"], 1)}
SET_EVENTS = re.compile(r"World Grand Prix", re.I)


def classify(title: str) -> str | None:
    if EXCLUDE.search(title):
        return None
    t = title[5:]
    for name, tier in MAJORS:
        if t == name:
            return tier
    if WORLD_SERIES.search(t):
        return "other"
    if EURO_TOUR.search(t):
        return "euro_tour"
    return None


def discover(f: Fetcher, year: int, max_age_hours: float) -> dict[str, str]:
    titles = {f"{year} {name}": tier for name, tier in MAJORS}
    for hub in (f"{year} in PDC", f"{year} PDC Pro Tour", f"{year} PDC European Tour", f"{year} World Series of Darts"):
        wt = fetch_wikitext(f, hub, max_age_hours)
        if not wt:
            continue
        for link in set(re.findall(r"\[\[(%d [^\]|#]+)" % year, wt)):
            tier = classify(link.strip())
            if tier:
                titles[link.strip()] = tier
    return titles


def event_date(wt: str, year: int) -> str:
    """Último día del torneo según el infobox; nunca en el futuro ni fuera de su temporada."""
    m = re.search(r"\|\s*dates?\s*=\s*([^\n]*)", wt)
    txt = (m.group(1) if m else "").lower()
    dt = _parse_dates(txt, year)
    if dt is None or dt.year != year or dt > date.today():
        dt = min(date(year, 7, 15), date.today())
    return dt.isoformat()


def _parse_dates(txt: str, year: int):
    tpl = re.findall(r"(\d{4})\|(\d{1,2})\|(\d{1,2})", txt)  # {{start date|2026|1|30}}
    if tpl:
        y, mo, d = tpl[-1]
        try:
            return date(int(y), int(mo), int(d))
        except ValueError:
            pass
    found = re.findall(r"(\d{1,2})\s+(january|february|march|april|may|june|july|august|september|october|november|december)\s*(\d{4})?", txt)
    if found:
        d, mon, y = found[-1]
        try:
            return date(int(y or year), MONTHS[mon], int(d))
        except ValueError:
            pass
    mm = re.findall(r"(january|february|march|april|may|june|july|august|september|october|november|december)", txt)
    return date(year, MONTHS[mm[-1]], 15) if mm else None


def round_label(rd: int, n_rounds: int) -> str:
    k = n_rounds - rd
    return {0: "F", 1: "SF", 2: "QF"}.get(k, f"L{2 ** (k + 1)}")


def event_matches(f: Fetcher, title: str, tier: str, year: int, aliases: dict, max_age_hours: float) -> list[dict]:
    wt = fetch_wikitext(f, title, max_age_hours)
    if not wt:
        return []
    when = event_date(wt, year)
    ms = parse_brackets(wt)
    n_by_tmpl: dict = {}
    for m in ms:
        n_by_tmpl[m["template_idx"]] = max(n_by_tmpl.get(m["template_idx"], 0), m["rd"])
    is_pl = "Premier League" in title
    sets = bool(SET_EVENTS.search(title))
    out = []
    for k, m in enumerate(ms):
        p1, p2 = aliases.get(m["p1"], m["p1"]), aliases.get(m["p2"], m["p2"])
        win = max(m["score"])
        rnd = None if is_pl and n_by_tmpl[m["template_idx"]] <= 3 else round_label(m["rd"], n_by_tmpl[m["template_idx"]])
        out.append({
            "id": f"wk_{title.replace(' ', '_')}_{k}", "date": when, "event": title[5:], "tier": tier, "round": rnd,
            "format": {"type": "sets" if sets else "legs", "best_of": win * 2 - 1},
            "p1": p1, "p2": p2, "names": {p1: m["names"][m["p1"]], p2: m["names"][m["p2"]]},
            "score": m["score"], "winner": p1 if m["score"][0] > m["score"][1] else p2,
            "stats": {"p1": {"avg": m["avg"][0]} if m["avg"][0] else {}, "p2": {"avg": m["avg"][1]} if m["avg"][1] else {}},
            "pressure": {"decider": min(m["score"]) == win - 1},
            "source": "wikipedia-eventos",
        })
    return out


def circuit_history(f: Fetcher, years: range, aliases: dict, current_year: int) -> tuple[list[dict], dict]:
    out, per_event = [], {}
    for y in years:
        age = 24 * 30 if y < current_year else 24 * 3
        for title, tier in sorted(discover(f, y, age).items()):
            ms = event_matches(f, title, tier, y, aliases, age)
            if ms:
                per_event[title] = len(ms)
            out += ms
        log(f"wikipedia circuito {y}: {sum(v for k, v in per_event.items() if k.startswith(str(y)))} partidos")
    return out, per_event
