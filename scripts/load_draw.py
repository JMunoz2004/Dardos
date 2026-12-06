"""Genera data/draw.json a partir del CSV del sorteo (manual/draw_<edición>.csv).

El CSV lleva los 64 partidos de primera ronda EN ORDEN DE CUADRO (de arriba abajo):
los partidos 1-2 se cruzan en segunda ronda, 3-4, etc. Cada pareja de partidos
consecutivos alimenta el siguiente partido, hasta la final.

Uso:
    python scripts/load_draw.py                       # usa manual/draw_2026-27.csv
    python scripts/load_draw.py --csv manual/otro.csv
"""
from __future__ import annotations

import argparse
from pathlib import Path

from lib.common import DATA, MANUAL, log, now_utc, read_csv, read_json, slugify, write_json

ROUND_IDS = ["R1", "R2", "R3", "R4", "QF", "SF", "F"]


def build(csv_path: Path) -> dict:
    rows = read_csv(csv_path)
    rows.sort(key=lambda r: int(r["pos"]))
    if len(rows) != 64:
        raise SystemExit(f"Se esperaban 64 partidos de primera ronda y hay {len(rows)}")

    matches = []
    players = {}
    for i, r in enumerate(rows, start=1):
        a, b = slugify(r["player_a"]), slugify(r["player_b"])
        players[a] = {"name": r["player_a"], "category": r.get("cat_a") or "ranked",
                      "seed": int(r["seed_a"]) if r.get("seed_a") else None}
        players[b] = {"name": r["player_b"], "category": r.get("cat_b") or "qualifier", "seed": None}
        matches.append({
            "id": f"R1-{i:02d}", "round": "R1", "quarter": int(r.get("quarter") or 0) or None,
            "a": a, "b": b, "seed_a": players[a]["seed"],
            "scheduled_utc": r.get("scheduled_utc") or None,
            "session_order": int(r["session_order"]) if r.get("session_order") else None,
        })

    prev = [m["id"] for m in matches]
    for rid in ROUND_IDS[1:]:
        cur = []
        for k in range(0, len(prev), 2):
            mid = f"{rid}-{k // 2 + 1:02d}"
            matches.append({"id": mid, "round": rid, "from": [prev[k], prev[k + 1]],
                            "scheduled_utc": None})
            cur.append(mid)
        prev = cur

    return {
        "edition": read_json(DATA / "config.json", {}).get("edition", ""),
        "status": "confirmado",
        "source": "Sorteo oficial PDC (30/11/2026) y orden de juego de primera ronda (01/12/2026)",
        "generated_utc": now_utc(),
        "players": players,
        "matches": matches,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", default=str(MANUAL / "draw_2026-27.csv"))
    args = ap.parse_args()
    draw = build(Path(args.csv))
    old = read_json(DATA / "draw.json")
    if old:  # conserva horarios ya conocidos si el CSV no los trae
        known = {m["id"]: m.get("scheduled_utc") for m in old.get("matches", [])}
        for m in draw["matches"]:
            m["scheduled_utc"] = m["scheduled_utc"] or known.get(m["id"])
        draw["generated_utc"] = old.get("generated_utc", draw["generated_utc"]) \
            if {**old, "generated_utc": None} == {**draw, "generated_utc": None} else draw["generated_utc"]
    changed = write_json(DATA / "draw.json", draw, schema="draw")
    log("draw.json", "actualizado" if changed else "sin cambios", f"({len(draw['matches'])} partidos)")


if __name__ == "__main__":
    main()
