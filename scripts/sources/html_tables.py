"""Fuente genérica de tablas HTML por jugador (pensada para dartsdatabase.co.uk u otra web
con listados de partidos), configurable desde manual/sources.json.

No conozco con certeza la estructura HTML actual de cada web, así que en lugar de
selectores fijos se detectan las columnas por el TEXTO de la cabecera:
  fecha (date/fecha), torneo (event/tournament), ronda (round), rival (opponent/rival),
  marcador (score/result), media (avg/average), 180s, checkout (co%/checkout).
Si una página no tiene una tabla reconocible, se ignora y queda anotado en meta.json.

Antes de activar una fuente, revisa sus términos de uso. robots.txt se respeta siempre.
"""
from __future__ import annotations

import re
from datetime import datetime

from bs4 import BeautifulSoup

from lib.common import log, slugify, to_float, to_int
from lib.http import Fetcher

HEADERS = {
    "date": ("date", "fecha"), "event": ("event", "tournament", "torneo", "competition"),
    "round": ("round", "ronda", "stage"), "opp": ("opponent", "rival", "vs", "opp"),
    "score": ("score", "result", "resultado"), "avg": ("avg", "average", "3da", "media"),
    "opp_avg": ("opp avg", "opponent avg", "oppavg"), "s180": ("180",), "co": ("co%", "checkout", "co %"),
}
TIER_WORDS = [
    ("worlds", ("world championship", "world darts championship")),
    ("tv_major", ("matchplay", "grand prix", "grand slam", "players championship finals", "premier league",
                  "masters", "uk open", "european championship", "world cup", "world series finals")),
    ("floor", ("players championship",)),
    ("euro_tour", ("european tour", "open", "trophy", "darts championship", "classic", "grand prix of")),
]
ROUND_MAP = {"final": "F", "semi": "SF", "quarter": "QF", "last 16": "R3", "last 32": "R2", "last 64": "R1",
             "last 128": "R1", "first round": "R1", "second round": "R2", "third round": "R3", "fourth round": "R4"}


def tier_of(event: str) -> str:
    e = (event or "").lower()
    for tier, words in TIER_WORDS:
        if any(w in e for w in words):
            if tier == "floor" and "finals" in e:
                return "tv_major"
            return tier
    return "other"


def round_of(txt: str) -> str | None:
    t = (txt or "").lower()
    for k, v in ROUND_MAP.items():
        if k in t:
            return v
    return txt or None


def parse_date(s: str) -> str | None:
    s = s.strip()
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d %b %Y", "%d %B %Y", "%d/%m/%y"):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            pass
    return None


def detect_columns(header_cells: list[str]) -> dict:
    cols = {}
    for i, h in enumerate(header_cells):
        hl = h.lower().strip()
        for key, words in HEADERS.items():
            if key not in cols and any(w == hl or w in hl for w in words):
                if key == "avg" and ("opp" in hl or "rival" in hl):
                    cols.setdefault("opp_avg", i)
                    continue
                cols[key] = i
                break
    return cols


def player_matches(f: Fetcher, url: str, player_id: str, max_age_hours=24) -> list[dict]:
    html = f.get(url, max_age_hours=max_age_hours)
    if not html:
        return []
    soup = BeautifulSoup(html, "lxml")
    out = []
    for table in soup.find_all("table"):
        rows = table.find_all("tr")
        if len(rows) < 3:
            continue
        cols = detect_columns([c.get_text(" ", strip=True) for c in rows[0].find_all(["th", "td"])])
        if not {"date", "opp", "score"} <= cols.keys():
            continue
        for tr in rows[1:]:
            cells = [c.get_text(" ", strip=True) for c in tr.find_all(["td", "th"])]
            if len(cells) <= max(cols.values()):
                continue
            date = parse_date(cells[cols["date"]])
            sc = re.findall(r"\d+", cells[cols["score"]])
            if not date or len(sc) < 2:
                continue
            s1, s2 = int(sc[0]), int(sc[1])
            opp_name = cells[cols["opp"]]
            opp = slugify(opp_name)
            event = cells[cols["event"]] if "event" in cols else ""
            st1 = {"avg": to_float(cells[cols["avg"]])} if "avg" in cols else {}
            st2 = {"avg": to_float(cells[cols["opp_avg"]])} if "opp_avg" in cols else {}
            if "s180" in cols:
                st1["s180"] = to_int(cells[cols["s180"]])
            if "co" in cols:
                st1["checkout_pct"] = to_float(cells[cols["co"]].replace("%", ""))
            out.append({
                "id": f"ht_{player_id}_{opp}_{date}_{s1}{s2}", "date": date, "event": event or None,
                "tier": tier_of(event), "round": round_of(cells[cols["round"]]) if "round" in cols else None,
                "format": {"type": "sets" if "world championship" in event.lower() else "legs", "best_of": None},
                "p1": player_id, "p2": opp, "names": {opp: opp_name},
                "score": [s1, s2], "winner": player_id if s1 > s2 else opp,
                "stats": {"p1": {k: v for k, v in st1.items() if v is not None},
                          "p2": {k: v for k, v in st2.items() if v is not None}},
                "pressure": {"decider": abs(s1 - s2) == 1}, "source": url.split("/")[2],
            })
        if out:
            break
    log(f"{url}: {len(out)} partidos")
    return out
