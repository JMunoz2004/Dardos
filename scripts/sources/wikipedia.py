"""Fuente Wikipedia (API MediaWiki, contenido CC BY-SA).

Lee el WIKITEXT de la página del Mundial y extrae los partidos de las plantillas de
cuadro ({{...TeamBracket...}}), que usan parámetros con nombre estable:
    |RD1-team01=...  |RD1-score01=3  |RD1-team02=...  |RD1-score02=1
Los equipos 01/02, 03/04… de una misma ronda (RDn) se enfrentan entre sí.
Si en el texto del jugador aparece una media (p. ej. "''(98.45)''"), se recoge.

No depende de los títulos de ronda: los partidos se casan después con el cuadro por
la PAREJA de jugadores. Si la página cambia de formato y no se encuentra nada, se
devuelve una lista vacía y el pipeline conserva los datos que ya había.
"""
from __future__ import annotations

import re
from urllib.parse import quote

from lib.common import log, slugify
from lib.http import Fetcher

# /w/api.php está bloqueado en robots.txt; /wiki/<título>?action=raw está permitido y
# devuelve el wikitext tal cual.
RAW = "https://en.wikipedia.org/wiki/{title}"
PARAM_RE = re.compile(r"\|\s*RD(\d+)-(team|score|seed)(\d+)\s*=")
LINK_RE = re.compile(r"\[\[(?:[^\]|]*\|)?([^\]]+)\]\]")
AVG_RE = re.compile(r"(?<![\d.])(\d{2,3}\.\d{1,2})(?![\d.])")
TEMPLATE_RE = re.compile(r"\{\{\s*([^|}]*Bracket[^|}]*)", re.I)


def page_title(edition_year: int) -> str:
    return f"{edition_year} PDC World Darts Championship"


def fetch_wikitext(f: Fetcher, title: str, max_age_hours: float) -> str | None:
    url = RAW.format(title=quote(title.replace(" ", "_")))
    txt = f.get(url + "?action=raw", max_age_hours=max_age_hours)
    if not txt or "{{" not in txt:
        if txt is not None:
            log("wikipedia: respuesta inesperada para", title)
        return None
    return txt


TPL_RE = re.compile(r"\{\{([^{}]*)\}\}")
SKIP_PARTS = {"pdcflag", "flagathlete", "flagicon", "dartsrankings", "nowrap", "small"}


def name_from_templates(raw: str) -> str | None:
    """{{#invoke:DartsRankings|pdcflag|Gary Anderson|avg=99.44}} → Gary Anderson"""
    for inner in TPL_RE.findall(raw):
        parts = [x.strip() for x in inner.split("|")]
        for part in parts[1:]:
            low = part.lower()
            if not part or "=" in part or low in SKIP_PARTS or re.fullmatch(r"[A-Z]{2,3}", part) \
                    or re.fullmatch(r"[\d.]+", part):
                continue
            if re.search(r"[A-Za-zÀ-ÿ]", part):
                return LINK_RE.sub(r"\1", part)
    return None


def clean_name(raw: str) -> str | None:
    links = LINK_RE.findall(raw)
    tname = name_from_templates(raw)
    if tname and not links:
        return re.sub(r"\s+", " ", tname).strip()
    if links:
        cand = [l for l in links if not re.fullmatch(r"[A-Z]{2,3}", l)]
        name = cand[-1] if cand else links[-1]
    else:
        name = re.sub(r"\{\{[^}]*\}\}|''+|<[^>]+>|\([^)]*\)", "", raw)
    name = re.sub(r"\s+", " ", name).strip()
    return name or None


def first_int(raw: str) -> int | None:
    """Primer número suelto de la casilla, ignorando notas <ref>, <sup> y plantillas."""
    raw = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<sup.*?</sup>|\{\{efn.*?\}\}", "", raw or "", flags=re.S | re.I)
    m = re.search(r"(?<![\d.])(\d{1,2})(?![\d.])", raw)
    return int(m.group(1)) if m else None


def parse_brackets(wikitext: str) -> list[dict]:
    """Devuelve partidos {p1, p2, names, score, avg, rd, template}. Sin fechas ni ronda oficial."""
    out = []
    # trocea por plantilla para no mezclar RD1 de cuadros distintos
    starts = [m.start() for m in TEMPLATE_RE.finditer(wikitext)] + [len(wikitext)]
    for i in range(len(starts) - 1):
        chunk = wikitext[starts[i]:starts[i + 1]]
        tmpl = TEMPLATE_RE.match(chunk).group(1).strip()
        slots: dict[tuple[int, int], dict] = {}
        found = list(PARAM_RE.finditer(chunk))
        for k, mt in enumerate(found):
            end = found[k + 1].start() if k + 1 < len(found) else len(chunk)
            val = chunk[mt.end():end].split("\n|")[0].strip()
            while val.endswith("}}") and val.count("{{") < val.count("}}"):  # cierre de la plantilla del cuadro
                val = val[:-2].rstrip()
            rd, kind, idx = mt.groups()
            slots.setdefault((int(rd), int(idx)), {})[kind] = val
        for (rd, idx), s in sorted(slots.items()):
            if idx % 2 == 0:
                continue
            o = slots.get((rd, idx + 1))
            if not o or "team" not in s or "team" not in o:
                continue
            sc1, sc2 = first_int(s.get("score", "")), first_int(o.get("score", ""))
            if sc1 is None or sc2 is None or max(sc1, sc2) > 7:
                continue
            n1, n2 = clean_name(s["team"]), clean_name(o["team"])
            if not n1 or not n2 or sc1 < 0 or sc2 < 0 or sc1 == sc2:
                continue
            a1, a2 = AVG_RE.findall(s["team"]), AVG_RE.findall(o["team"])
            out.append({
                "p1": slugify(n1), "p2": slugify(n2), "names": {slugify(n1): n1, slugify(n2): n2},
                "score": [sc1, sc2],
                "avg": [float(a1[-1]) if a1 else None, float(a2[-1]) if a2 else None],
                "rd": rd, "template": tmpl, "template_idx": i,
            })
    log(f"wikipedia: {len(out)} partidos con marcador encontrados")
    return out


def round_from_best_of(best_of: int, edition: int) -> str:
    if best_of >= 13:
        return "F"
    if best_of == 11:
        return "SF"
    if best_of == 9:
        return "QF"
    if best_of == 7:
        return "R3" if edition >= 2020 else "R2"
    return "R1"


def worlds_history(f: Fetcher, years: range, aliases: dict) -> list[dict]:
    """Partidos de Mundiales pasados para matches.json (fecha aproximada por ronda)."""
    approx_date = {"R1": "12-16", "R2": "12-20", "R3": "12-28", "R4": "12-30", "QF": "01-01", "SF": "01-02", "F": "01-03"}
    out = []
    for y in years:
        wt = fetch_wikitext(f, page_title(y), max_age_hours=24 * 365)
        if not wt:
            continue
        for m in parse_brackets(wt):
            p1, p2 = aliases.get(m["p1"], m["p1"]), aliases.get(m["p2"], m["p2"])
            sets_to_win = max(m["score"])
            bo = sets_to_win * 2 - 1
            rnd = round_from_best_of(bo, y)
            md = approx_date[rnd]
            date = f"{y if md.startswith('01') else y - 1}-{md}"
            out.append({
                "id": f"wc{y}_{rnd}_{p1}_{p2}", "date": date, "event": f"Mundial {y}", "tier": "worlds",
                "round": rnd, "format": {"type": "sets", "best_of": bo},
                "p1": p1, "p2": p2, "names": {p1: m["names"][m["p1"]], p2: m["names"][m["p2"]]},
                "score": m["score"], "winner": p1 if m["score"][0] > m["score"][1] else p2,
                "stats": {"p1": {"avg": m["avg"][0]} if m["avg"][0] else {},
                          "p2": {"avg": m["avg"][1]} if m["avg"][1] else {}},
                "pressure": {"decider": abs(m["score"][0] - m["score"][1]) == 1 and min(m["score"]) == sets_to_win - 1},
                "source": "wikipedia",
            })
    return out
