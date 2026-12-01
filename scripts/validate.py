"""Valida todos los JSON de data/ antes de publicar. Sale con código 1 si algo falla,
y el workflow entonces NO hace commit (los datos publicados siguen intactos).

    python scripts/validate.py
"""
from __future__ import annotations

import json
import sys

from lib.common import DATA, log, validate

CHECKS = {"draw.json": "draw", "results.json": "results", "odds.json": "odds",
          "players.json": "players", "matches.json": "matches"}


def main() -> int:
    errors = []
    loaded = {}
    for fname in ["config.json", "draw.json", "results.json", "odds.json", "players.json", "matches.json",
                  "predictions.json", "h2h.json", "backtest.json", "meta.json"]:
        p = DATA / fname
        if not p.exists():
            if fname in ("config.json", "draw.json", "players.json"):
                errors.append(f"falta {fname}")
            continue
        try:
            loaded[fname] = json.loads(p.read_text(encoding="utf-8"))
        except ValueError as e:
            errors.append(f"{fname}: JSON inválido ({e})")
            continue
        if fname in CHECKS:
            try:
                validate(loaded[fname], CHECKS[fname])
            except Exception as e:  # jsonschema.ValidationError
                errors.append(f"{fname}: {str(e).splitlines()[0]}")

    cfg, draw = loaded.get("config.json"), loaded.get("draw.json")
    res, players = loaded.get("results.json"), loaded.get("players.json")
    if cfg and draw and res:
        bo = {r["id"]: r["best_of_sets"] for r in cfg["rounds"]}
        ids = {m["id"] for m in draw["matches"]}
        for mid, r in res.get("results", {}).items():
            if mid not in ids:
                errors.append(f"results.json: el partido {mid} no existe en draw.json")
                continue
            need = (bo[mid.split('-')[0]] + 1) // 2
            sc = r.get("score", [])
            if not r.get("walkover") and (len(sc) != 2 or max(sc) != need or min(sc) >= need):
                errors.append(f"results.json: {mid} marcador {sc} imposible a mejor de {bo[mid.split('-')[0]]} sets")
    if draw and players:
        known = {p["id"] for p in players["players"]}
        missing = [pid for pid in draw["players"] if pid not in known]
        if missing:
            errors.append(f"players.json: faltan {len(missing)} jugadores del cuadro ({', '.join(missing[:5])}…)")
    pred = loaded.get("predictions.json")
    if pred and not pred.get("tournament"):
        errors.append("predictions.json sin simulación de torneo")

    for e in errors:
        log("ERROR", e)
    if errors:
        return 1
    log("validación OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
