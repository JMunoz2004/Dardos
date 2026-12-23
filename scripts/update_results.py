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
from sources.flashscore import name_key

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("bp", HERE / "build_players.py")
bp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bp)


def row_keys(m: dict, aliases: dict) -> tuple[str, str]:
    if m.get("key_pair"):
        return tuple(m["key_pair"])
    nm = m.get("names") or {}
    p1, p2 = aliases.get(m["p1"], m["p1"]), aliases.get(m["p2"], m["p2"])
    return name_key(nm.get(m["p1"], p1.replace("-", " "))), name_key(nm.get(m["p2"], p2.replace("-", " ")))


def stats_predicate(pairs: dict, results: dict, names: dict):
    """Para Flashscore: pedir la ficha de estadísticas solo de partidos del cuadro sin media o sin 180s."""
    wanted = set()
    for mid, (a, b) in pairs.items():
        if not a or not b:
            continue
        st = (results["results"].get(mid) or {}).get("stats") or {}
        a_st = st.get("a") or {}
        if a_st.get("avg") is None or a_st.get("s180") is None:  # falta la media o los 180s
            wanted.add(frozenset((name_key(names.get(a, a)), name_key(names.get(b, b)))))
    return lambda row: frozenset(row["key_pair"]) in wanted


def fetch_source(src: dict, f: Fetcher, cfg: dict, args, need_stats=None) -> list[dict] | None:
    """Devuelve partidos [{p1, p2, score, avg}] o None si la fuente no responde.
    Para añadir una fuente nueva, añade su rama aquí y su nombre en config.json → results_sources."""
    name = src["name"]
    if name == "flashscore":
        url = src["url"]
        if not f.allowed(url):
            log("flashscore: robots.txt no permite", url)
            return None
        from sources import flashscore
        rows = flashscore.fetch(url, need_stats=need_stats if src.get("stats", True) else None,
                                max_stats=src.get("max_stats", 24), log=log)
        return rows or None  # página sin partidos terminados → siguiente fuente
    if name == "wikipedia":
        title = args.page or wikipedia.page_title(int(cfg["final_date"][:4]))
        wt = wikipedia.fetch_wikitext(f, title, max_age_hours=0.2)
        return None if not wt else wikipedia.parse_brackets(wt)
    if name == "csv":
        # plan B manual: manual/resultados_mundial.csv con columnas p1,p2,score1,score2[,avg1,avg2]
        from lib.common import read_csv, slugify, to_float, to_int
        rows = read_csv(MANUAL / "resultados_mundial.csv")
        if not rows:
            return None
        return [{"p1": slugify(r["p1"]), "p2": slugify(r["p2"]), "score": [to_int(r["score1"]), to_int(r["score2"])],
                 "avg": [to_float(r.get("avg1")), to_float(r.get("avg2"))]} for r in rows if r.get("p1")]
    log(f"fuente desconocida en results_sources: {name}")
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

    sources = [x if isinstance(x, dict) else {"name": x} for x in (cfg.get("results_sources") or ["wikipedia"])]
    f = Fetcher()
    pairs_now = bp.resolve_bracket(draw, results)
    names = {pid: p["name"] for pid, p in draw["players"].items()}
    # Se consultan todas las fuentes; en el casado manda la de mayor prioridad y las demás
    # solo rellenan los partidos que a esa le falten.
    responses, tried = [], []
    for src in sources:
        rows = fetch_source(src, f, cfg, args, need_stats=stats_predicate(pairs_now, results, names))
        tried.append(f"{src['name']}: {'sin respuesta' if rows is None else f'{len(rows)} partidos'}")
        if rows is not None:
            responses.append((src["name"], rows))
    if responses and responses[0][0] != sources[0]["name"]:
        print(f"::notice title=Resultados del Mundial::{sources[0]['name']} sin respuesta; se usan las fuentes de respaldo. " + "; ".join(tried))
    found = [dict(r, _src=name) for name, rows in reversed(responses) for r in rows] if responses else None
    used = ", ".join(name for name, _ in responses)
    if found is None:
        msg = "Ninguna fuente de resultados ha respondido (" + "; ".join(tried) + "). results.json no se modifica."
        print(f"::warning title=Resultados del Mundial::{msg}")
        touch_meta(results_check_utc=now_utc(), results_status=msg, results_errors=f.errors[-10:])
        log(msg)
        return
    # Índice por apellido+inicial: casa "Van Gerwen M." (Flashscore) y "Michael van Gerwen" (Wikipedia)
    by_pair = {}
    for m in found:
        k1, k2 = row_keys(m, aliases)
        by_pair[frozenset((k1, k2))] = {**m, "k1": k1, "k2": k2}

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
            ka, kb = name_key(names.get(a, a)), name_key(names.get(b, b))
            m = by_pair.get(frozenset((ka, kb)))
            if not m or ka == kb:
                continue
            same = m["k1"] == ka
            score = m["score"] if same else m["score"][::-1]
            avg = m["avg"] if same else m["avg"][::-1]
            extra = m.get("stats")
            if extra:
                extra = extra if same else {"a": extra["b"], "b": extra["a"]}
            rnd = mid.split("-")[0]
            if not valid_score(score, bo[rnd]):
                log(f"{mid}: marcador {score} no válido para mejor de {bo[rnd]}; se ignora")
                continue
            entry = dict(cur or {})
            entry.update({"score": score, "source": m.get("_src", used)})
            if m.get("start_utc"):
                entry["start_utc"] = m["start_utc"]
            stats = entry.get("stats") or {"a": {}, "b": {}}
            if avg[0]:
                stats.setdefault("a", {})["avg"] = avg[0]
            if avg[1]:
                stats.setdefault("b", {})["avg"] = avg[1]
            for side in ("a", "b"):
                for kk, vv in ((extra or {}).get(side) or {}).items():
                    if vv is not None:
                        stats.setdefault(side, {})[kk] = vv
            entry["stats"] = stats
            if entry != cur:
                results["results"][mid] = entry
                new_this_pass += 1
        added += new_this_pass
        if not new_this_pass:
            break

    # Horario de los próximos partidos (Flashscore) → data/schedule.json
    fs_src = next((x for x in sources if x["name"] == "flashscore" and x.get("fixtures_url")), None)
    if fs_src and f.allowed(fs_src["fixtures_url"]):
        from sources import flashscore as fsmod
        fx = fsmod.fetch_fixtures(fs_src["fixtures_url"], log=log)
        if fx:
            sched = read_json(DATA / "schedule.json", {"matches": {}}) or {"matches": {}}
            pairs = bp.resolve_bracket(draw, results)
            idx = {frozenset(x["key_pair"]): x["start_utc"] for x in fx}
            n_new = 0
            for mid, (a, b) in pairs.items():
                if not a or not b or mid in results["results"]:
                    continue
                t = idx.get(frozenset((name_key(names.get(a, a)), name_key(names.get(b, b)))))
                if t and sched["matches"].get(mid) != t:
                    sched["matches"][mid] = t
                    n_new += 1
            if n_new:
                sched["updated_utc"] = now_utc()
                write_json(DATA / "schedule.json", sched)
            log(f"horario: {n_new} partidos con hora nueva")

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
