"""Actualiza data/results.json con los resultados del Mundial en curso.

Fuente: página de Wikipedia de la edición (p. ej. "2027 PDC World Darts Championship"),
leída por la API. Los partidos se casan con draw.json por la PAREJA de jugadores, ronda
a ronda (el ganador de R1 aparece en R2, etc.).

Reglas de seguridad:
  - Nunca borra resultados existentes.
  - No toca entradas con "locked": true (las correcciones manuales mandan).
  - Solo acepta marcadores válidos para el formato de la ronda.

    python scripts/update_results.py
    python scripts/update_results.py --page "2027 PDC World Darts Championship"
"""
from __future__ import annotations

import argparse
import importlib.util
from pathlib import Path

from lib.common import DATA, MANUAL, log, now_utc, read_json, touch_meta, write_json
from lib.http import Fetcher
from sources import wikipedia

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("bp", HERE / "build_players.py")
bp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bp)


def fetch_source(src: str, f: Fetcher, cfg: dict, args) -> list[dict] | None:
    """Devuelve partidos [{p1, p2, score, avg}] o None si la fuente no responde.
    Para añadir una fuente nueva, añade su rama aquí y su nombre en config.json → results_sources."""
    if src == "wikipedia":
        title = args.page or wikipedia.page_title(int(cfg["final_date"][:4]))
        wt = wikipedia.fetch_wikitext(f, title, max_age_hours=0.2)
        return None if not wt else wikipedia.parse_brackets(wt)
    if src == "csv":
        # plan B manual: manual/resultados_mundial.csv con columnas p1,p2,score1,score2[,avg1,avg2]
        from lib.common import read_csv, slugify, to_float, to_int
        rows = read_csv(MANUAL / "resultados_mundial.csv")
        if not rows:
            return None
        return [{"p1": slugify(r["p1"]), "p2": slugify(r["p2"]), "score": [to_int(r["score1"]), to_int(r["score2"])],
                 "avg": [to_float(r.get("avg1")), to_float(r.get("avg2"))]} for r in rows if r.get("p1")]
    log(f"fuente desconocida en results_sources: {src}")
    return None


def valid_score(score, best_of):
    need = (best_of + 1) // 2
    return max(score) == need and min(score) < need


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--page")
    args = ap.parse_args()

    cfg = read_json(DATA / "config.json")
    draw = read_json(DATA / "draw.json")
    results = read_json(DATA / "results.json", {"results": {}}) or {"results": {}}
    results.setdefault("results", {})
    aliases = {k: v for k, v in (read_json(MANUAL / "sources.json", {}).get("aliases") or {}).items() if k != "comment"}
    bo = {r["id"]: r["best_of_sets"] for r in cfg["rounds"]}

    sources = cfg.get("results_sources") or ["wikipedia"]
    f = Fetcher()
    found, used, tried = None, None, []
    for src in sources:  # por orden de prioridad; la primera que responda manda
        rows = fetch_source(src, f, cfg, args)
        tried.append(f"{src}: {'sin respuesta' if rows is None else f'{len(rows)} partidos'}")
        if rows is not None:
            found, used = rows, src
            break
    if found is None:
        msg = "Ninguna fuente de resultados ha respondido (" + "; ".join(tried) + "). results.json no se modifica."
        print(f"::warning title=Resultados del Mundial::{msg}")
        touch_meta(results_check_utc=now_utc(), results_status=msg, results_errors=f.errors[-10:])
        log(msg)
        return
    by_pair = {}
    for m in found:
        p1, p2 = aliases.get(m["p1"], m["p1"]), aliases.get(m["p2"], m["p2"])
        by_pair[frozenset((p1, p2))] = {**m, "p1": p1, "p2": p2}

    added = 0
    for _ in range(7):  # una pasada por ronda
        pairs = bp.resolve_bracket(draw, results)
        new_this_pass = 0
        for mid, (a, b) in pairs.items():
            if not a or not b:
                continue
            cur = results["results"].get(mid)
            if cur and (cur.get("locked") or cur.get("source") == "manual"):
                continue
            m = by_pair.get(frozenset((a, b)))
            if not m:
                continue
            score = m["score"] if m["p1"] == a else m["score"][::-1]
            avg = m["avg"] if m["p1"] == a else m["avg"][::-1]
            rnd = mid.split("-")[0]
            if not valid_score(score, bo[rnd]):
                log(f"{mid}: marcador {score} no válido para mejor de {bo[rnd]}; se ignora")
                continue
            entry = dict(cur or {})
            entry.update({"score": score, "source": used})
            stats = entry.get("stats") or {"a": {}, "b": {}}
            if avg[0]:
                stats.setdefault("a", {})["avg"] = avg[0]
            if avg[1]:
                stats.setdefault("b", {})["avg"] = avg[1]
            entry["stats"] = stats
            if entry != cur:
                results["results"][mid] = entry
                new_this_pass += 1
        added += new_this_pass
        if not new_this_pass:
            break

    order = ["R1", "R2", "R3", "R4", "QF", "SF", "F"]
    results["results"] = dict(sorted(results["results"].items(),
                                     key=lambda kv: (order.index(kv[0].split("-")[0]), kv[0])))
    if added:
        results["updated_utc"] = now_utc()
    changed = write_json(DATA / "results.json", results, schema="results")
    touch_meta(results_check_utc=now_utc(),
               results_status=f"ok ({used}): {len(found)} partidos leídos, {added} nuevos o actualizados. " + "; ".join(tried),
               results_errors=f.errors[-10:])
    log("results.json", "actualizado" if changed else "sin cambios", f"(+{added})")


if __name__ == "__main__":
    main()
