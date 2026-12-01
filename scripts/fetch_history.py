"""Reúne el histórico de partidos en data/matches.json desde todas las fuentes activas:

  1. manual/matches/*.csv        (siempre; la más fiable)
  2. Wikipedia: Mundiales desde sources.json → wikipedia_worlds.from_year
  3. Tablas de resultados por jugador (dartsdatabase u otra), si se activa en sources.json

Fusiona sin duplicar (misma pareja + mismo marcador en ±10 días) y rellena huecos de
estadísticas con la fuente más completa. Si una fuente falla, se conservan los datos
que ya había: nunca se vacía matches.json.

    python scripts/fetch_history.py              # todo
    python scripts/fetch_history.py --only csv   # solo CSV (rápido, sin red)
"""
from __future__ import annotations

import argparse
from datetime import date, datetime

from lib.common import DATA, MANUAL, log, now_utc, read_csv, read_json, slugify, touch_meta, write_json
from lib.http import Fetcher
from sources import csv_manual, html_tables, wikipedia, wikipedia_events

PRIORITY = {"csv": 3, "dartsdatabase": 2, "wikipedia-eventos": 1, "wikipedia": 1, "ejemplo": 0}


def prio(m):
    src = (m.get("source") or "").split(":")[0]
    for k, v in PRIORITY.items():
        if k in src:
            return v
    return 1


def key(m):
    pair = tuple(sorted((m["p1"], m["p2"])))
    return pair, tuple(sorted(m["score"]))


def orient(m, p1):
    """Devuelve el partido con p1 en primer lugar."""
    if m["p1"] == p1:
        return m
    return {**m, "p1": m["p2"], "p2": m["p1"], "score": m["score"][::-1],
            "stats": {"p1": (m.get("stats") or {}).get("p2", {}), "p2": (m.get("stats") or {}).get("p1", {})},
            "pressure": {**(m.get("pressure") or {}),
                         **({"comeback": {"p1": "p2", "p2": "p1"}[m["pressure"]["comeback"]]}
                            if (m.get("pressure") or {}).get("comeback") in ("p1", "p2") else {})}}


def fill(base: dict, extra: dict) -> dict:
    out = dict(base)
    for k, v in extra.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = fill(out[k], v)
        elif out.get(k) in (None, "", {}, []):
            out[k] = v
    return out


def merge_all(existing: list[dict], incoming: list[dict]) -> list[dict]:
    index: dict = {}
    for m in existing + incoming:
        k = key(m)
        d = datetime.strptime(m["date"], "%Y-%m-%d").date()
        bucket = index.setdefault(k, [])
        hit = next((x for x in bucket if abs((x[0] - d).days) <= 10), None)
        if hit is None:
            bucket.append([d, m])
            continue
        old = hit[1]
        if prio(m) > prio(old):
            hit[1] = fill(m, orient(old, m["p1"]))
        else:
            hit[1] = fill(old, orient(m, old["p1"]))
        hit[0] = datetime.strptime(hit[1]["date"], "%Y-%m-%d").date()
    out = [m for bucket in index.values() for _, m in bucket]
    out.sort(key=lambda m: (m["date"], m["id"]))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=["csv", "wikipedia", "events", "tables"])
    args = ap.parse_args()

    cfg = read_json(DATA / "config.json")
    src_cfg = read_json(MANUAL / "sources.json", {})
    aliases = {k: v for k, v in (src_cfg.get("aliases") or {}).items() if k != "comment"}
    existing = (read_json(DATA / "matches.json", {"matches": []}) or {}).get("matches", [])
    f = Fetcher()
    incoming, status = [], {}

    if args.only in (None, "csv"):
        rows = csv_manual.load()
        incoming += rows
        status["csv"] = len(rows)

    wk = src_cfg.get("wikipedia_worlds", {})
    if args.only in (None, "wikipedia") and wk.get("enabled"):
        first = max(wk.get("from_year", 2008), cfg["history"]["worlds_from_year"])
        last = int(cfg["final_date"][:4]) - 1  # el Mundial en curso va por update_results.py
        rows = wikipedia.worlds_history(f, range(first, last + 1), aliases)
        incoming += rows
        status["wikipedia"] = len(rows)

    we = src_cfg.get("wikipedia_events", {})
    if args.only in (None, "events") and we.get("enabled"):
        first = max(we.get("from_year", 2015), cfg["history"]["from_year"])
        current = int(cfg["final_date"][:4]) - 1  # temporada en curso (2026)
        rows, per_event = wikipedia_events.circuit_history(f, range(first, current + 1), aliases, current)
        incoming += rows
        status["wikipedia_events"] = len(rows)
        status["wikipedia_events_torneos"] = len(per_event)

    pt = src_cfg.get("player_tables", {})
    if args.only in (None, "tables") and pt.get("enabled"):
        n = 0
        for r in read_csv(MANUAL / "players_meta.csv"):
            if r.get("dartsdatabase_key"):
                url = pt["url_template"].format(key=r["dartsdatabase_key"])
                rows = html_tables.player_matches(f, url, slugify(r["name"]), pt.get("max_age_hours", 20))
                for m in rows:
                    m["p2"] = aliases.get(m["p2"], m["p2"])
                incoming += rows
                n += len(rows)
        status["player_tables"] = n

    # Una fuente que se ha vuelto a descargar sustituye a sus datos anteriores
    refreshed = {k for k, v in status.items() if v and k in ("wikipedia", "wikipedia_events", "player_tables")}
    sources_of = {"wikipedia": {"wikipedia"}, "wikipedia_events": {"wikipedia-eventos"},
                  "player_tables": {"www.dartsdatabase.co.uk"}}
    drop = set().union(*(sources_of[r] for r in refreshed)) if refreshed else set()
    existing = [m for m in existing if (m.get("source") or "") not in drop]

    min_date = date(cfg["history"]["from_year"], 1, 1).isoformat()
    incoming = [m for m in incoming if m["date"] >= min_date or m.get("tier") == "worlds"]
    merged = merge_all(existing, incoming)
    if len(merged) < len(existing) or (existing and not merged):
        raise SystemExit("matches.json se reduciría: se aborta para no perder datos")
    changed = write_json(DATA / "matches.json", {
        "generated_utc": now_utc(),
        "note": "Generado por scripts/fetch_history.py. No editar a mano: usa manual/matches/*.csv.",
        "matches": merged}, schema="matches", compact=True)
    touch_meta(history_update_utc=now_utc(), history_sources=status, history_errors=f.errors[-20:],
               history_matches=len(merged))
    log(f"matches.json {'actualizado' if changed else 'sin cambios'}: {len(merged)} partidos ({status})")


if __name__ == "__main__":
    main()
