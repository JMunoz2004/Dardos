"""Calibración completa: prueba varias vidas medias de recencia (reconstruyendo los
snapshots de jugadores sin mirar el futuro) y, para cada una, la rejilla de parámetros
del modelo (scripts/calibrate.mjs). Solo informa; no cambia config.json.

    python scripts/calibrate.py --half-lives 90 180 365
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

from lib.common import DATA, ROOT, read_json

HERE = Path(__file__).resolve().parent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--half-lives", nargs="+", type=int, default=[90, 180, 365])
    ap.add_argument("--from-year", type=int, default=2016)
    args = ap.parse_args()
    cfg_path = DATA / "config.json"
    original = cfg_path.read_text(encoding="utf-8")
    try:
        for hl in args.half_lives:
            cfg = json.loads(original)
            cfg["history"]["recency_half_life_days"] = hl
            cfg_path.write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            shutil.rmtree(DATA / "snapshots", ignore_errors=True)
            matches = read_json(DATA / "matches.json")["matches"]
            starts = {}
            for m in matches:
                if m.get("tier") == "worlds":
                    y = int(m["date"][:4]) + (1 if int(m["date"][5:7]) >= 11 else 0)
                    if y >= args.from_year:
                        starts[y] = min(starts.get(y, "9999"), m["date"])
            for y, start in sorted(starts.items()):
                subprocess.run([sys.executable, str(HERE / "build_players.py"), "--cutoff", start,
                                "--out", str(DATA / "snapshots" / f"players_{y}.json")], check=True, cwd=HERE,
                               stderr=subprocess.DEVNULL)
            subprocess.run(["node", str(HERE / "calibrate.mjs"), "--from", str(args.from_year), "--tag", f"vida_media={hl}"],
                           check=True, cwd=ROOT)
    finally:
        cfg_path.write_text(original, encoding="utf-8")


if __name__ == "__main__":
    main()
